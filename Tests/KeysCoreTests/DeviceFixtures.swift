// Device list and pairing helpers (Foundation and CryptoKit stay out of the test files).
import CryptoKit
import Foundation
@testable import KeysCore

/// A device with both its keys, as a Mac or iPhone would hold them (in memory here).
struct PairedDevice {
    let id: UUID
    let signing = P256.Signing.PrivateKey()
    let agreement = P256.KeyAgreement.PrivateKey()
    /// A device, or (with `id`) the same id with new keys.
    init(id: UUID = UUID()) { self.id = id }
    var signer: DeviceSigner { DeviceSigner(deviceID: id, softwareKey: signing) }
    /// (Always at the same time, so the same device reads the same in every list.)
    func record(addedBy: UUID? = nil, role: DeviceRecord.Role = .app) -> DeviceRecord {
        DeviceRecord(deviceID: id, role: role, name: "Mac", signingKey: signing.publicKey, agreementKey: agreement.publicKey, addedAt: Date(timeIntervalSince1970: 1_798_329_600), addedBy: addedBy ?? id)
    }
    func request() -> PairingRequest {
        PairingRequest(deviceID: id, name: "iPhone", signingKey: signing.publicKey, agreementKey: agreement.publicKey)
    }
}

/// `DeviceList.write` with a new kit where the format asks for one: the first list, and a rotation.
func writeList(_ contents: DeviceListContents, with key: VaultKey, accountID: UUID, after previous: DeviceList.State?, vault: ChainHead, signer: DeviceSigner) throws -> DeviceList {
    try .write(contents, with: key, accountID: accountID, after: previous, vault: vault, newKit: key.epoch == previous?.head.epoch ? nil : RecoveryKey().kit(), signer: signer)
}

/// The list after `previous` as the server takes one from a device: next in its chain, at the same
/// epoch, with the same kit, and signed. What it says (nothing that opens, for nil) is up to whoever
/// writes it: this checks none of it.
func forgedList(_ contents: DeviceListContents?, with key: VaultKey, accountID: UUID, after previous: DeviceList.State, vault: ChainHead, signer: DeviceSigner, change: (inout DeviceList) -> Void = { _ in }) throws -> DeviceList {
    var list = DeviceList(accountID: accountID, version: previous.head.version + 1, previousHash: previous.head.hash, keyEpoch: previous.head.epoch, vault: vault, kit: previous.kit, signerID: signer.deviceID, sealed: Data(), signature: Data())
    change(&list)
    list.sealed = try contents.map { try CloudSeal.seal(CanonicalJSON.write($0), using: key.key, authenticating: list.header) } ?? KeyEnvelope.randomBytes(300)
    list.signature = try signer.sign(list.signedBytes, for: .deviceList)
    return list
}

func listSummary(_ state: DeviceList.State) -> String { "\(state.contents.devices.count) devices, v\(state.head.version)" }
func listSummary(_ walked: [DeviceList.State]) -> String { walked.last.map(listSummary) ?? "none" }

enum ListScenario {
    case firstList, firstListSignerNotListed, addedByTrusted, signedByStranger
    case rolledBack, forked, skipped
    case removedWithoutRotation, removedWithRotation, removedDeviceReadsNext, keysSwappedWithoutRotation
    case epochJumps, epochGoesDown, rotationDropsRetiredKeys
    case tampered, otherAccount, duplicateDevice, sharedSigningKey, invalidKey, longName, heavyName
    case walkAcrossRotation, forgedChainByRemovedDevice, forgedChainBeforeTheRealOne, staleDeviceHeldBack
    case anchored, anchoredElsewhere
    case vaultMovesOn, firstListAfterAVersion, vaultGoesBack, vaultForked, vaultUnderALaterKey
}

/// Runs a device-list scenario: what the list read last says, or the failure.
func deviceList(_ scenario: ListScenario) -> String {
    describe {
        let key = VaultKey(), newKey = VaultKey(epoch: 2)
        let mac = PairedDevice(), phone = PairedDevice(), stranger = PairedDevice()
        let first = DeviceListContents(devices: [mac.record()])
        // After the phone is removed: the Mac alone, under epoch 2, keeping epoch 1's key.
        let rotated = DeviceListContents(devices: [mac.record()], retiredKeys: [RetiredKey(key)])
        if scenario == .firstListSignerNotListed {
            return listSummary(try writeList(first, with: key, accountID: account, after: nil, vault: .start, signer: stranger.signer).open(with: key, accountID: account, after: nil))
        }
        let v1 = try writeList(first, with: key, accountID: account, after: nil, vault: .start, signer: mac.signer)
        let s1 = try v1.open(with: key, accountID: account, after: nil)
        let both = DeviceListContents(devices: [mac.record(), phone.record(addedBy: mac.id)])
        func next(_ contents: DeviceListContents, _ key: VaultKey, after state: DeviceList.State, by signer: DeviceSigner = mac.signer) throws -> DeviceList.State {
            try writeList(contents, with: key, accountID: account, after: state, vault: .start, signer: signer).open(with: key, accountID: account, after: state)
        }
        func with(_ change: (inout DeviceRecord) -> Void) -> DeviceListContents {
            var record = phone.record(addedBy: mac.id)
            change(&record)
            return DeviceListContents(devices: [mac.record(), record])
        }
        switch scenario {
        case .firstList: return listSummary(s1)
        case .firstListSignerNotListed: return "unreachable"
        case .addedByTrusted: return listSummary(try next(both, key, after: s1))
        case .signedByStranger:
            // Someone holding the vault key but not in the list (a device removed before a
            // rotation finished, say) writes a list adding itself: the signature stops it.
            let withStranger = DeviceListContents(devices: [mac.record(), stranger.record()])
            return listSummary(try next(withStranger, key, after: s1, by: stranger.signer))
        case .rolledBack:
            let s2 = try next(both, key, after: s1)
            return listSummary(try v1.open(with: key, accountID: account, after: s2))
        case .forked:
            let s2 = try next(both, key, after: s1)
            let other = try writeList(first, with: key, accountID: account, after: s1, vault: .start, signer: mac.signer)
            return listSummary(try other.open(with: key, accountID: account, after: s2))
        case .skipped:
            let s2 = try next(both, key, after: s1)
            let v3 = try writeList(rotated, with: newKey, accountID: account, after: s2, vault: .start, signer: mac.signer)
            return listSummary(try v3.open(with: newKey, accountID: account, after: s1))
        case .removedWithoutRotation:
            return listSummary(try next(first, key, after: try next(both, key, after: s1)))
        case .removedWithRotation:
            return listSummary(try next(rotated, newKey, after: try next(both, key, after: s1)))
        case .removedDeviceReadsNext:
            // The phone, removed, still has only the old key.
            let s2 = try next(both, key, after: s1)
            let v3 = try writeList(rotated, with: newKey, accountID: account, after: s2, vault: .start, signer: mac.signer)
            return listSummary(try v3.open(with: key, accountID: account, after: s2))
        case .keysSwappedWithoutRotation:
            // Same id, new keys: the old keys may be in someone else's hands now.
            let swapped = DeviceListContents(devices: [mac.record(), PairedDevice(id: phone.id).record(addedBy: mac.id)])
            return listSummary(try next(swapped, key, after: try next(both, key, after: s1)))
        case .epochJumps:
            return listSummary(try next(both, VaultKey(epoch: 3), after: s1))
        case .epochGoesDown:
            return listSummary(try next(both, key, after: try next(rotated, newKey, after: s1)))
        case .rotationDropsRetiredKeys:
            return listSummary(try next(first, newKey, after: try next(both, key, after: s1)))
        case .tampered:
            var v2 = try writeList(both, with: key, accountID: account, after: s1, vault: .start, signer: mac.signer)
            v2.sealed[v2.sealed.count - 1] ^= 1
            return listSummary(try v2.open(with: key, accountID: account, after: s1))
        case .otherAccount:
            return listSummary(try v1.open(with: key, accountID: otherAccount, after: nil))
        case .duplicateDevice:
            return listSummary(try next(DeviceListContents(devices: [mac.record(), mac.record()]), key, after: s1))
        case .sharedSigningKey:
            return listSummary(try next(with { $0.signingKey = mac.record().signingKey }, key, after: s1))
        case .invalidKey:
            return listSummary(try next(with { $0.agreementKey = Data(repeating: 4, count: 65) }, key, after: s1))
        case .longName:
            return listSummary(try next(with { $0.name = String(repeating: "a", count: 129) }, key, after: s1))
        case .heavyName:
            // One character, thousands of bytes: the cap is in bytes.
            return listSummary(try next(with { $0.name = "a" + String(repeating: "\u{301}", count: 2000) }, key, after: s1))
        case .walkAcrossRotation, .forgedChainByRemovedDevice, .forgedChainBeforeTheRealOne, .staleDeviceHeldBack:
            // v1 and v2 under epoch 1, v3 (phone removed) under epoch 2.
            let v2 = try writeList(both, with: key, accountID: account, after: s1, vault: .start, signer: mac.signer)
            let s2 = try v2.open(with: key, accountID: account, after: s1)
            let v3 = try writeList(rotated, with: newKey, accountID: account, after: s2, vault: .start, signer: mac.signer)
            // The removed phone, with the server, writes a chain of its own under the key it kept,
            // trusting a device of the server's.
            let server = PairedDevice()
            let theirs = DeviceListContents(devices: [phone.record(), server.record(addedBy: phone.id)])
            let f1 = try writeList(theirs, with: key, accountID: account, after: nil, vault: .start, signer: phone.signer)
            let f2 = try writeList(theirs, with: key, accountID: account, after: try f1.open(with: key, accountID: account, after: nil), vault: .start, signer: phone.signer)
            let forgedNext = try writeList(both, with: key, accountID: account, after: s2, vault: .start, signer: phone.signer)
            switch scenario {
            // A device that got the newest key by password or recovery kit, reading from the start.
            case .walkAcrossRotation: return listSummary(try DeviceList.walk([v1, v2, v3], from: nil, with: newKey, accountID: account))
            case .forgedChainByRemovedDevice: return listSummary(try DeviceList.walk([f1, f2], from: nil, with: newKey, accountID: account))
            case .forgedChainBeforeTheRealOne: return listSummary(try DeviceList.walk([f1, f2, v3], from: nil, with: newKey, accountID: account))
            // A device at v2 that already holds epoch 2's key, shown a v3 the phone wrote.
            default: return listSummary(try DeviceList.walk([forgedNext], from: s2, with: newKey, accountID: account))
            }
        case .anchored, .anchoredElsewhere:
            // A device paired at v2 starts from the head its pairing names, with no chain of its own.
            let v2 = try writeList(both, with: key, accountID: account, after: s1, vault: .start, signer: mac.signer)
            let anchor = scenario == .anchored ? v2.head : v1.head
            return listSummary(try v2.openAnchored(at: anchor, with: key, accountID: account))
        case .vaultMovesOn, .firstListAfterAVersion, .vaultGoesBack, .vaultForked, .vaultUnderALaterKey:
            func version(_ number: UInt64, epoch: UInt32 = 1, _ byte: UInt8 = 1) -> ChainHead { ChainHead(version: number, hash: Data(repeating: byte, count: 32), epoch: epoch) }
            func next(at vault: ChainHead, after state: DeviceList.State?) throws -> DeviceList.State {
                try writeList(first, with: key, accountID: account, after: state, vault: vault, signer: mac.signer).open(with: key, accountID: account, after: state)
            }
            if scenario == .firstListAfterAVersion { return listSummary(try next(at: version(1), after: nil)) }
            if scenario == .vaultUnderALaterKey { return listSummary(try next(at: version(5, epoch: 2), after: s1)) }
            let s2 = try next(at: version(5), after: s1)
            let then = scenario == .vaultGoesBack ? version(4) : scenario == .vaultForked ? version(5, 2) : version(7)
            return listSummary(try next(at: then, after: s2))
        }
    }
}

enum KitScenario {
    case addsAnApp, thenTheLostMacGoes
    case addsABrowser, addsTwo, addsNone, removes, renames, respells, rotates, putsItFirst
    case writesTheVault, sendsKeys
    case otherKey, oldKit, oldKitSigns
    case keptByARotation, replacedWithoutOne, sharesADevicesID, sharesADevicesKey, badKey
}

/// What the recovery kit gets done: the only Mac is lost, and the person has the printed key, which
/// opens the vault key, and a new Mac.
func recoveryKit(_ scenario: KitScenario) -> String {
    describe {
        let key = VaultKey(), nextKey = VaultKey(epoch: 2), printed = RecoveryKey()
        let lost = PairedDevice(), new = PairedDevice(), other = PairedDevice()
        let kit = printed.kit(), kitSigner = printed.signer(as: kit)
        var firstKit = kit
        if scenario == .sharesADevicesID { firstKit.kitID = lost.id }
        if scenario == .sharesADevicesKey { firstKit.signingKey = lost.signing.publicKey.x963Representation }
        if scenario == .badKey { firstKit.signingKey = Data(repeating: 4, count: 65) }
        var asItWas = lost.record()
        if scenario == .respells { asItWas.name = "Escrit\u{F3}rio" }
        let first = DeviceListContents(devices: [asItWas])
        let l1 = try DeviceList.write(first, with: key, accountID: account, after: nil, vault: .start, newKit: firstKit, signer: lost.signer)
        let s1 = try l1.open(with: key, accountID: account, after: nil)
        let v1 = try CloudBlob.seal(vaultSaying("v1"), with: key, accountID: account, under: s1, after: .start, device: lost.signer)

        func byKit(_ devices: [DeviceRecord], key: VaultKey = key, retired: [RetiredKey] = [], newKit: RecoveryKit? = nil) throws -> String {
            let list = try DeviceList.write(DeviceListContents(devices: devices, retiredKeys: retired), with: key, accountID: account, after: s1, vault: v1.head, newKit: newKit, signer: kitSigner)
            return listSummary(try list.open(with: key, accountID: account, after: s1))
        }
        switch scenario {
        case .addsAnApp, .thenTheLostMacGoes:
            // On the new Mac: the envelope, the lists from the first, the vault's versions, then its own list.
            let opened = try KeyEnvelope.recoveryKey(printed, sealing: key, accountID: account).open(recoveryKey: printed, accountID: account, currentEpoch: 0)
            let read = try DeviceList.walk([l1], from: nil, with: opened, accountID: account)
            _ = try v1.open(with: opened, accountID: account, lists: read, after: .start)
            let l2 = try DeviceList.adding(new.record(), with: printed, vaultKey: opened, accountID: account, after: read[0], vault: v1.head)
            // Any other device reads it as it reads any list, and sees the kit was used.
            let lists = try DeviceList.walk([l2], from: s1, with: key, accountID: account)
            let v2 = try CloudBlob.seal(vaultSaying("v2"), with: opened, accountID: account, under: lists[1], after: v1.head, device: new.signer)
            let read2 = try whatVaultSays(v2.open(with: key, accountID: account, lists: lists, after: v1.head))
            if scenario == .addsAnApp { return "\(listSummary(lists)), added by \(lists[1].contents.devices[1].addedBy == kit.kitID ? "the kit" : "another"), writes \(read2)" }
            let alone = DeviceListContents(devices: [lists[1].contents.devices[1]], retiredKeys: [RetiredKey(key)])
            let l3 = try DeviceList.write(alone, with: nextKey, accountID: account, after: lists[1], vault: v2.head, newKit: RecoveryKey().kit(), signer: new.signer)
            return listSummary(try DeviceList.walk([l1, l2, l3], from: nil, with: nextKey, accountID: account))
        case .addsABrowser: return try byKit([lost.record(), new.record(addedBy: kit.kitID, role: .browser)])
        case .addsTwo: return try byKit([lost.record(), new.record(addedBy: kit.kitID), other.record(addedBy: kit.kitID)])
        case .addsNone: return try byKit([lost.record()])
        case .putsItFirst: return try byKit([new.record(addedBy: kit.kitID), lost.record()])
        case .renames:
            var renamed = lost.record()
            renamed.name = "Another"
            return try byKit([renamed, new.record(addedBy: kit.kitID)])
        case .respells:
            var respelled = asItWas
            respelled.name = "Escrito\u{301}rio"
            return try byKit([respelled, new.record(addedBy: kit.kitID)])
        case .removes: return try byKit([new.record(addedBy: kit.kitID)], key: nextKey, retired: [RetiredKey(key)], newKit: RecoveryKey().kit())
        case .rotates: return try byKit([lost.record(), new.record(addedBy: kit.kitID)], key: nextKey, retired: [RetiredKey(key)], newKit: RecoveryKey().kit())
        case .writesTheVault:
            return "\(try CloudBlob.seal(vaultSaying("v2"), with: key, accountID: account, under: s1, after: v1.head, device: kitSigner).head.version)"
        case .sendsKeys:
            let l2 = try DeviceList.write(DeviceListContents(devices: [lost.record()], retiredKeys: [RetiredKey(key)]), with: nextKey, accountID: account, after: s1, vault: v1.head, newKit: kitAgain(kit), signer: lost.signer)
            let delivery = try KeyDelivery.seal(.init(secretKey: AccountSecretKey(), vaultKey: nextKey), to: lost.id, agreementKey: lost.record().agreementKey, accountID: account, list: l2.head, from: kitSigner)
            return listSummary(try DeviceList.receiveRotation(delivery, lists: [l2], from: s1, holding: key, as: lost.signer, agreementKey: lost.agreement, accountID: account).lists)
        case .otherKey:
            return listSummary(try DeviceList.adding(new.record(), with: RecoveryKey(), vaultKey: key, accountID: account, after: s1, vault: v1.head).open(with: key, accountID: account, after: s1))
        case .oldKit, .oldKitSigns:
            let rotated = DeviceListContents(devices: [lost.record()], retiredKeys: [RetiredKey(key)])
            let s2 = try DeviceList.write(rotated, with: nextKey, accountID: account, after: s1, vault: v1.head, newKit: RecoveryKey().kit(), signer: lost.signer).open(with: nextKey, accountID: account, after: s1)
            if scenario == .oldKit { return listSummary(try DeviceList.adding(new.record(), with: printed, vaultKey: nextKey, accountID: account, after: s2, vault: v1.head).open(with: nextKey, accountID: account, after: s2)) }
            // Even holding the new vault key, what the old kit signs counts for nothing.
            let theirs = DeviceListContents(devices: [lost.record(), new.record(addedBy: kit.kitID)], retiredKeys: [RetiredKey(key)])
            return listSummary(try DeviceList.write(theirs, with: nextKey, accountID: account, after: s2, vault: v1.head, signer: kitSigner).open(with: nextKey, accountID: account, after: s2))
        case .keptByARotation:
            return listSummary(try DeviceList.write(DeviceListContents(devices: [lost.record()], retiredKeys: [RetiredKey(key)]), with: nextKey, accountID: account, after: s1, vault: v1.head, newKit: printed.kit(), signer: lost.signer).open(with: nextKey, accountID: account, after: s1))
        case .replacedWithoutOne:
            return listSummary(try DeviceList.write(first, with: key, accountID: account, after: s1, vault: v1.head, newKit: RecoveryKey().kit(), signer: lost.signer).open(with: key, accountID: account, after: s1))
        case .sharesADevicesID, .sharesADevicesKey, .badKey: return listSummary(s1)
        }
    }
}

/// A new kit under the id of the one it replaces.
private func kitAgain(_ kit: RecoveryKit) -> RecoveryKit { RecoveryKey().kit(id: kit.kitID) }

enum RoleScenario {
    case browserWrites, browserAdds, browserStartsAnAccount, browserSendsKeys, browserPairs, browserInvites, browserSignsTheInvite, browserBecomesAnApp, unknownRole
    case addedByAnother, anotherAdder, anotherDate, renamed
}

/// What each role may do, and what a list says of who added whom: a Mac and, beside it, a browser.
func role(_ scenario: RoleScenario) -> String {
    describe {
        let key = VaultKey(), nextKey = VaultKey(epoch: 2)
        let mac = PairedDevice(), browser = PairedDevice(), phone = PairedDevice()
        if scenario == .browserStartsAnAccount {
            return listSummary(try writeList(DeviceListContents(devices: [browser.record(role: .browser)]), with: key, accountID: account, after: nil, vault: .start, signer: browser.signer).open(with: key, accountID: account, after: nil))
        }
        let both = [mac.record(), browser.record(addedBy: mac.id, role: .browser)]
        let s1 = try writeList(DeviceListContents(devices: both), with: key, accountID: account, after: nil, vault: .start, signer: mac.signer).open(with: key, accountID: account, after: nil)
        func next(_ devices: [DeviceRecord], by signer: DeviceSigner = mac.signer) throws -> String {
            listSummary(try writeList(DeviceListContents(devices: devices), with: key, accountID: account, after: s1, vault: .start, signer: signer).open(with: key, accountID: account, after: s1))
        }
        func changed(_ change: (inout DeviceRecord) -> Void) throws -> String {
            var devices = both
            change(&devices[1])
            return try next(devices)
        }
        switch scenario {
        case .browserStartsAnAccount: return "unreachable"
        case .browserWrites:
            let v1 = try CloudBlob.seal(vaultSaying("v1"), with: key, accountID: account, under: s1, after: .start, device: browser.signer)
            return try whatVaultSays(v1.open(with: key, accountID: account, lists: [s1], after: .start))
        case .browserAdds: return try next(both + [phone.record(addedBy: browser.id)], by: browser.signer)
        case .browserSendsKeys:
            let list = try writeList(DeviceListContents(devices: both, retiredKeys: [RetiredKey(key)]), with: nextKey, accountID: account, after: s1, vault: .start, signer: mac.signer)
            let delivery = try KeyDelivery.seal(.init(secretKey: AccountSecretKey(), vaultKey: nextKey), to: mac.id, agreementKey: mac.record().agreementKey, accountID: account, list: list.head, from: browser.signer)
            return listSummary(try DeviceList.receiveRotation(delivery, lists: [list], from: s1, holding: key, as: mac.signer, agreementKey: mac.agreement, accountID: account).lists)
        case .browserPairs:
            // The browser plays the trusted side of a pairing, with a list the Mac wrote.
            let request = phone.request()
            let session = try TrustedDeviceSession(commitment: request.digest, sender: browser.signer, accountID: account)
            _ = try session.reveal(request)
            let s2 = try writeList(DeviceListContents(devices: both + [phone.record(addedBy: mac.id)]), with: key, accountID: account, after: s1, vault: .start, signer: mac.signer).open(with: key, accountID: account, after: s1)
            return "\(try session.deliver(secretKey: AccountSecretKey(), vaultKey: key, list: s2).list.version)"
        case .browserInvites, .browserSignsTheInvite:
            // The same, but skipping what its own side would refuse: the new device refuses it.
            let list = DeviceListContents(devices: both + [phone.record(addedBy: mac.id)])
            var l2 = try writeList(list, with: key, accountID: account, after: s1, vault: .start, signer: mac.signer)
            if scenario == .browserSignsTheInvite {
                l2.signerID = browser.id
                l2.sealed = try CloudSeal.seal(CanonicalJSON.write(list), using: key.key, authenticating: l2.header)
                l2.signature = try browser.signer.sign(l2.signedBytes, for: .deviceList)
                return listSummary(try l2.openAnchored(at: l2.head, with: key, accountID: account))
            }
            let session = NewDeviceSession(deviceID: phone.id, name: "Mac", signingKey: phone.signing.publicKey, agreementKey: phone.agreement)
            let ephemeral = P256.KeyAgreement.PrivateKey()
            _ = try session.answer(PairingChallenge(commitment: session.commitment, sender: browser.signer, ephemeral: ephemeral, accountID: account))
            let delivery = try KeyDelivery.seal(.init(secretKey: AccountSecretKey(), vaultKey: key), to: phone.id, agreementKey: phone.record().agreementKey, accountID: account, list: l2.head, from: browser.signer, ephemeral: ephemeral)
            return listSummary(try session.finish(delivery, list: l2).state)
        case .browserBecomesAnApp: return try changed { $0.role = .app }
        case .unknownRole:
            let text = String(decoding: try JSONEncoder().encode(both), as: UTF8.self).replacingOccurrences(of: #""role":"browser""#, with: #""role":"admin""#)
            return (try? JSONDecoder().decode([DeviceRecord].self, from: Data(text.utf8))) == nil && text.contains("admin") ? "unreadable" : "read"
        case .addedByAnother: return try next(both + [phone.record(addedBy: browser.id)])
        case .anotherAdder: return try changed { $0.addedBy = $0.deviceID }
        case .anotherDate: return try changed { $0.addedAtMillis += 1 }
        case .renamed: return try changed { $0.name = "Trabalho" }
        }
    }
}

/// A new device reading the vault from the version its device list names, instead of trusting the
/// first one the server hands it: the next version opens; a fork of it doesn't.
func readFromTheListsVersion(fork: Bool) -> String {
    describe {
        let key = VaultKey(), mac = PairedDevice(), phone = PairedDevice()
        let s1 = try writeList(DeviceListContents(devices: [mac.record()]), with: key, accountID: account, after: nil, vault: .start, signer: mac.signer).open(with: key, accountID: account, after: nil)
        let v1 = try CloudBlob.seal(vaultSaying("v1"), with: key, accountID: account, under: s1, after: .start, device: mac.signer)
        let l2 = try writeList(DeviceListContents(devices: [mac.record(), phone.record(addedBy: mac.id)]), with: key, accountID: account, after: s1, vault: v1.head, signer: mac.signer)
        // The phone holds this list alone, as a pairing leaves it.
        let state = try l2.openAnchored(at: l2.head, with: key, accountID: account)
        let first = try whatVaultSays(v1.open(with: key, accountID: account, lists: [state], after: state.vault))
        var v2 = try CloudBlob.seal(vaultSaying("v2"), with: key, accountID: account, under: state, after: v1.head, device: mac.signer)
        if fork {
            v2.link.previousHash = Data(repeating: 1, count: 32)
            try v2.sign(as: mac)
        }
        return "\(first), \(try whatVaultSays(v2.open(with: key, accountID: account, lists: [state], after: state.vault)))"
    }
}

// MARK: Pairing

/// The codes each side shows when the server relays honestly, and when it reveals a request that
/// isn't the one committed to.
func pairingCodes(revealOther: Bool) -> (new: String?, trusted: String?) {
    let phone = PairedDevice(), mac = PairedDevice()
    let request = phone.request()
    let challenge = PairingChallenge(commitment: request.digest, sender: mac.signer, ephemeral: .init(), accountID: account)
    var revealed = request
    if revealOther { revealed.agreementKey = P256.KeyAgreement.PrivateKey().publicKey.x963Representation }
    return (challenge.confirmationCode(for: request), challenge.confirmationCode(for: revealed))
}

func pairingCodeIsSixDigits() -> Bool {
    let request = PairedDevice().request()
    let code = PairingChallenge(commitment: request.digest, sender: PairedDevice().signer, ephemeral: .init(), accountID: account).confirmationCode(for: request)
    return code?.count == 6 && code?.allSatisfy(\.isNumber) == true
}

/// A server in the middle of a pairing, standing in for each side to the other: it commits its own
/// request to the Mac (and so knows the code the Mac shows), then grinds the challenge it sends the
/// phone, `tries` times, for one whose code it predicts matches. It can't know the phone's nonce
/// before it sends that challenge, so its prediction is a guess: how many of `rounds` attacks end
/// with both sides showing the same code.
func relayGrindingWins(rounds: Int, tries: Int) -> Int {
    var wins = 0
    for _ in 0..<rounds {
        let phone = PairedDevice(), mac = PairedDevice(), relay = PairedDevice()
        let phoneRequest = phone.request(), relayRequest = relay.request()
        let macChallenge = PairingChallenge(commitment: relayRequest.digest, sender: mac.signer, ephemeral: .init(), accountID: account)
        guard let macCode = macChallenge.confirmationCode(for: relayRequest) else { continue }
        var toPhone = PairingChallenge(commitment: phoneRequest.digest, sender: relay.signer, ephemeral: .init(), accountID: account)
        let guessedNonce = KeyEnvelope.randomBytes(32)
        for _ in 0..<tries where toPhone.code(nonce: guessedNonce) != macCode {
            toPhone.challenge = KeyEnvelope.randomBytes(32)
        }
        if toPhone.confirmationCode(for: phoneRequest) == macCode { wins += 1 }
    }
    return wins
}

enum PairingCase {
    case right, otherSender, otherEphemeral, otherAccount, tampered, listWithoutTheNewDevice
    case challengedAgain, revealedTwice, wrongRevealEndsIt, finishedTwice
}

/// A whole pairing through both sessions: the phone commits, the Mac challenges, the phone
/// reveals, both show the code, the Mac adds the phone to the list and sends it the keys bound to
/// that list. On the phone: "keys match, 2 devices, v2" (the list it starts from), or the failure.
func pairing(_ pairingCase: PairingCase) -> String {
    describe {
        let phone = PairedDevice(), mac = PairedDevice(), relay = PairedDevice()
        let key = VaultKey(), secret = AccountSecretKey()
        let s1 = try writeList(DeviceListContents(devices: [mac.record()]), with: key, accountID: account, after: nil, vault: .start, signer: mac.signer).open(with: key, accountID: account, after: nil)

        let newDevice = NewDeviceSession(deviceID: phone.id, name: "iPhone", signingKey: phone.signing.publicKey, agreementKey: phone.agreement)
        let trusted = try TrustedDeviceSession(commitment: newDevice.commitment, sender: mac.signer, accountID: account)
        let (revealed, phoneCode) = try newDevice.answer(trusted.challenge)
        if pairingCase == .challengedAgain {
            // A relay that learned the nonce from the reveal comes back with a challenge of its own.
            _ = try newDevice.answer(PairingChallenge(commitment: newDevice.commitment, sender: relay.signer, ephemeral: .init(), accountID: account))
        }
        if pairingCase == .wrongRevealEndsIt {
            _ = try? trusted.reveal(PairedDevice().request())
        }
        let macCode = try trusted.reveal(revealed)
        if pairingCase == .revealedTwice { _ = try trusted.reveal(revealed) }
        guard phoneCode == macCode else { return "codes differ" }

        let devices = pairingCase == .listWithoutTheNewDevice ? [mac.record()] : [mac.record(), try trusted.record()]
        let v2 = try writeList(DeviceListContents(devices: devices), with: key, accountID: account, after: s1, vault: .start, signer: mac.signer)
        let s2 = try v2.open(with: key, accountID: account, after: s1)
        var delivery: KeyDelivery
        switch pairingCase {
        case .otherSender:
            delivery = try KeyDelivery.seal(.init(secretKey: secret, vaultKey: key), to: phone.id, agreementKey: revealed.agreementKey, accountID: account, list: v2.head, from: relay.signer)
        case .otherEphemeral:
            delivery = try KeyDelivery.seal(.init(secretKey: secret, vaultKey: key), to: phone.id, agreementKey: revealed.agreementKey, accountID: account, list: v2.head, from: mac.signer)
        default:
            delivery = try trusted.deliver(secretKey: secret, vaultKey: key, list: s2)
        }
        if pairingCase == .otherAccount { delivery.accountID = otherAccount }
        if pairingCase == .tampered { delivery.sealed[delivery.sealed.count - 1] ^= 1 }

        let paired = try newDevice.finish(delivery, list: v2)
        if pairingCase == .finishedTwice { _ = try newDevice.finish(delivery, list: v2) }
        let matches = paired.secretKey == secret && paired.vaultKey.rawRepresentation == key.rawRepresentation
        return "\(matches ? "keys match" : "keys differ"), \(listSummary(paired.state))"
    }
}

enum RotationCase { case stays, removedReadsIt, replayed, listSwapped, byANewerDevice, wrongRetiredKey, recipientKeysChanged }

/// The Mac removes the phone and rotates the vault key, delivering the new one to the iPad, which
/// stays and is at v1. What the iPad (or the phone, trying the iPad's delivery) ends up with.
/// With `byANewerDevice`, a Mac added at v2 (which the iPad hasn't seen) does the rotation at v3.
func rotation(_ rotationCase: RotationCase) -> String {
    describe {
        let mac = PairedDevice(), phone = PairedDevice(), pad = PairedDevice(), newMac = PairedDevice()
        let key = VaultKey(), newKey = VaultKey(epoch: 2)
        let all = DeviceListContents(devices: [mac.record(), phone.record(addedBy: mac.id), pad.record(addedBy: mac.id)])
        let s1 = try writeList(all, with: key, accountID: account, after: nil, vault: .start, signer: mac.signer).open(with: key, accountID: account, after: nil)
        var padRecord = pad.record(addedBy: mac.id)
        if rotationCase == .recipientKeysChanged { padRecord.signingKey = PairedDevice().signing.publicKey.x963Representation }
        let retired = rotationCase == .wrongRetiredKey ? RetiredKey(epoch: 1, key: VaultKey().rawRepresentation) : RetiredKey(key)
        var lists: [DeviceList] = []
        var before = s1, rotator = mac
        if rotationCase == .byANewerDevice {
            let withNewMac = DeviceListContents(devices: all.devices + [newMac.record(addedBy: mac.id)])
            let v2 = try writeList(withNewMac, with: key, accountID: account, after: s1, vault: .start, signer: mac.signer)
            before = try v2.open(with: key, accountID: account, after: s1)
            lists.append(v2)
            rotator = newMac
        }
        let staying = before.contents.devices.filter { $0.deviceID != phone.id }.map { $0.deviceID == pad.id ? padRecord : $0 }
        let last = try writeList(DeviceListContents(devices: staying, retiredKeys: [retired]), with: newKey, accountID: account, after: before, vault: .start, signer: rotator.signer)
        lists.append(last)
        let v2 = last
        let delivery = try KeyDelivery.seal(.init(secretKey: AccountSecretKey(), vaultKey: newKey), to: pad.id, agreementKey: pad.record().agreementKey, accountID: account, list: last.head, from: rotator.signer)

        switch rotationCase {
        case .stays, .byANewerDevice, .wrongRetiredKey, .recipientKeysChanged:
            let received = try DeviceList.receiveRotation(delivery, lists: lists, from: s1, holding: key, as: pad.signer, agreementKey: pad.agreement, accountID: account)
            return "epoch \(received.vaultKey.epoch), \(listSummary(received.lists))"
        case .removedReadsIt:
            return listSummary(try DeviceList.receiveRotation(delivery, lists: [v2], from: s1, holding: key, as: phone.signer, agreementKey: phone.agreement, accountID: account).lists)
        case .replayed:
            let received = try DeviceList.receiveRotation(delivery, lists: [v2], from: s1, holding: key, as: pad.signer, agreementKey: pad.agreement, accountID: account)
            return listSummary(try DeviceList.receiveRotation(delivery, lists: [v2], from: received.lists.last!, holding: received.vaultKey, as: pad.signer, agreementKey: pad.agreement, accountID: account).lists)
        case .listSwapped:
            // The server hands over the real delivery with a list the removed phone wrote instead.
            let theirs = try writeList(all, with: key, accountID: account, after: s1, vault: .start, signer: phone.signer)
            return listSummary(try DeviceList.receiveRotation(delivery, lists: [theirs], from: s1, holding: key, as: pad.signer, agreementKey: pad.agreement, accountID: account).lists)
        }
    }
}
