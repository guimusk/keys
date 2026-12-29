// A device removed, and every key changed with it, as one value (`KeyRotation`).
import CryptoKit
import Foundation
@testable import KeysCore

enum RemovalScenario {
    case newestStays, farBehindStays, writerNeverHeardBack, browserStays, nobodyLeaves
    case newMacWithThePassword, newMacWithTheKit
    case oldPasskeyEnvelope, oldPasswordEnvelope, oldKitEnvelope
    case sheetBeforeLast, sheetInForce, listsNotReadFromTheFirst
    case whoGetsTheKeys, oldSecretKey, oldKit, oldLoginSecret, removedOpensTheVault, removedTakesAnothersKeys, removedWritesOn
    case madeAgainWithTheSameSheet
    case removesAStranger, removesItself, byABrowser, sameSecretKey, behindOnTheVault, behindOnTheLists, lastEpoch, wrongPassword
    case appWithoutTheSecretKey
}

/// A Mac, a phone, an iPad and a browser, the vault at v3, and the phone removed. What whoever the
/// scenario names ends up with, or the failure.
func removal(_ scenario: RemovalScenario) -> String {
    describe {
        let mac = PairedDevice(), phone = PairedDevice(), pad = PairedDevice(), browser = PairedDevice()
        let key = VaultKey(), secretKey = AccountSecretKey(), printed = RecoveryKey(), password = "açaí com granola"
        let rounds = MasterPassword.iterationRange.lowerBound

        // The account so far. The iPad stopped at the first list and v1.
        let two = DeviceListContents(devices: [mac.record(), pad.record(addedBy: mac.id)])
        let l1 = try DeviceList.write(two, with: key, accountID: account, after: nil, vault: .start, newKit: printed.kit(), signer: mac.signer)
        let s1 = try l1.open(with: key, accountID: account, after: nil)
        let v1 = try CloudBlob.seal(vaultSaying("v1"), with: key, accountID: account, under: s1, after: .start, device: mac.signer)
        let all = DeviceListContents(devices: two.devices + [phone.record(addedBy: mac.id), browser.record(addedBy: mac.id, role: .browser)])
        let l2 = try DeviceList.write(all, with: key, accountID: account, after: s1, vault: v1.head, signer: mac.signer)
        let s2 = try l2.open(with: key, accountID: account, after: s1)
        let v2 = try CloudBlob.seal(vaultSaying("v2"), with: key, accountID: account, under: s2, after: v1.head, device: phone.signer)
        let v3 = try CloudBlob.seal(vaultSaying("v3"), with: key, accountID: account, under: s2, after: v2.head, device: mac.signer)

        var held = AccountState(accountID: account, vaultKey: key, secretKey: secretKey, list: s2, vault: v3.head)
        let sheet = RecoverySheet()
        var gone: Set = [phone.id], writer = mac.signer
        switch scenario {
        case .nobodyLeaves: gone = []
        case .removesAStranger: gone = [UUID()]
        case .removesItself: gone = [mac.id]
        case .byABrowser: writer = browser.signer
        case .sameSecretKey: held.secretKey = sheet.secretKey
        case .behindOnTheVault: held.vault = .start
        case .behindOnTheLists: held.vaultKey = VaultKey(epoch: 2)
        case .lastEpoch: held.vaultKey = VaultKey(epoch: .max)
        case .madeAgainWithTheSameSheet:
            // Another device wrote v4 first: refused, read, and made again.
            _ = try KeyRotation.make(removing: gone, from: held, lists: [s1, s2], vault: vaultSaying("v4"), password: password, serverSalt: accountSalt, iterations: rounds, sheet: sheet, device: writer)
            held.vault = try CloudBlob.seal(vaultSaying("other"), with: key, accountID: account, under: s2, after: v3.head, device: pad.signer).head
        default: break
        }
        let typed = scenario == .wrongPassword ? "acai com granola" : password
        let made = try KeyRotation.make(removing: gone, from: held, lists: [s1, s2], vault: vaultSaying("v4"), password: typed, serverSalt: accountSalt, iterations: rounds, sheet: sheet, device: writer)
        let rotation = made.rotation, all3 = [l1, l2, rotation.list]

        /// What a device that stays reads, from the lists and the version it stopped at.
        func receive(_ device: PairedDevice, lists: [DeviceList], from state: DeviceList.State, after vault: ChainHead, then versions: [CloudBlob], delivery: KeyDelivery? = nil) throws -> String {
            guard let delivery = delivery ?? rotation.deliveries.first(where: { $0.recipientID == device.id }) else { return "nothing sent" }
            let received = try DeviceList.receiveRotation(delivery, lists: lists, from: state, holding: key, as: device.signer, agreementKey: device.agreement, accountID: account)
            var head = vault
            for version in versions { head = try version.link.verify(accountID: account, lists: received.lists, after: head) }
            let text = try whatVaultSays(rotation.blob.open(with: received.vaultKey, accountID: account, lists: received.lists, after: head))
            let secret = received.secretKey == sheet.secretKey ? "the new secret key" : received.secretKey == nil ? "no secret key" : "another secret key"
            return "\(text), \(listSummary(received.lists)), \(secret)"
        }
        /// What a new Mac reads with the vault key an envelope gave it: every list, and the vault
        /// from the version the newest one names.
        func readAnew(with opened: VaultKey) throws -> String {
            let lists = try DeviceList.walk(all3, from: nil, with: opened, accountID: account)
            let text = try whatVaultSays(rotation.blob.open(with: opened, accountID: account, lists: lists, after: lists.last!.vault))
            return "\(text), \(listSummary(lists))"
        }

        switch scenario {
        case .newestStays, .nobodyLeaves: return try receive(pad, lists: [rotation.list], from: s2, after: v3.head, then: [])
        case .farBehindStays: return try receive(pad, lists: [l2, rotation.list], from: s1, after: v1.head, then: [v2, v3])
        case .writerNeverHeardBack:
            // The Mac sent it, and stopped: it is as it was before, with the server ahead of it.
            return try receive(mac, lists: [rotation.list], from: s2, after: v3.head, then: [])
        case .browserStays: return try receive(browser, lists: [rotation.list], from: s2, after: v3.head, then: [])
        case .newMacWithThePassword:
            return try readAnew(with: rotation.envelopes[0].open(password: password, secretKey: sheet.secretKey, accountID: account, currentEpoch: 0))
        case .newMacWithTheKit:
            return try readAnew(with: rotation.envelopes[1].open(recoveryKey: sheet.recovery, accountID: account, currentEpoch: 0))
        case .oldSecretKey:
            return "epoch \(try rotation.envelopes[0].open(password: password, secretKey: secretKey, accountID: account, currentEpoch: 0).epoch)"
        case .oldKit:
            return "epoch \(try rotation.envelopes[1].open(recoveryKey: printed, accountID: account, currentEpoch: 0).epoch)"
        case .oldPasskeyEnvelope:
            // A passkey gives the same key as before: what the device holds is all that stops it.
            let prf = KeyEnvelope.randomBytes(32)
            let envelope = try KeyEnvelope.passkey(prfOutput: prf, credentialID: Data("credential".utf8), prfSalt: KeyEnvelope.randomBytes(32), sealing: key, accountID: account)
            func opened(holding list: DeviceList.State) -> String { describe { "epoch \(try envelope.open(prfOutput: prf, accountID: account, list: list).epoch)" } }
            return "\(opened(holding: s2)) before it, \(opened(holding: made.held.list)) after"
        case .oldPasswordEnvelope:
            // On a new Mac, which holds no list to tell it by.
            let envelope = try KeyEnvelope.password(password, secretKey: secretKey, sealing: key, accountID: account, serverSalt: accountSalt, iterations: rounds)
            return "epoch \(try envelope.open(password: password, secretKey: sheet.secretKey, accountID: account, currentEpoch: 0).epoch)"
        case .oldKitEnvelope:
            let envelope = try KeyEnvelope.recoveryKey(printed, sealing: key, accountID: account)
            return "epoch \(try envelope.open(recoveryKey: sheet.recovery, accountID: account, currentEpoch: 0).epoch)"
        case .sheetBeforeLast, .sheetInForce, .listsNotReadFromTheFirst:
            // The keys changed again, with a sheet the person already had.
            let first = RecoverySheet(recovery: printed, secretKey: secretKey), read = scenario == .listsNotReadFromTheFirst ? [made.held.list] : [s1, s2, made.held.list]
            let again = try KeyRotation.make(from: made.held, lists: read, vault: vaultSaying("v5"), password: password, serverSalt: accountSalt, iterations: rounds, sheet: scenario == .sheetInForce ? sheet : first, device: mac.signer)
            return "made, epoch \(again.held.vaultKey.epoch)"
        case .oldLoginSecret, .wrongPassword:
            // What the server checks against: the account's real password.
            let old = try MasterPassword.derive(password, secretKey: secretKey, accountID: account, serverSalt: accountSalt, iterations: rounds).loginSecret
            return "\(old == rotation.loginSecret ? "signs in until now" : "refused by the server"), \(old == rotation.newLoginSecret ? "and still" : "not after")"
        case .removedOpensTheVault:
            // Its key, said to be the new one: only the seal is in the way.
            let posing = try VaultKey(rawRepresentation: key.rawRepresentation, epoch: 2)
            return try whatVaultSays(rotation.blob.open(with: posing, accountID: account, lists: [s1, s2, made.held.list], after: v3.head))
        case .whoGetsTheKeys:
            let names = [mac.id: "the Mac", phone.id: "the phone", pad.id: "the iPad", browser.id: "the browser"]
            return rotation.deliveries.map { names[$0.recipientID] ?? "a stranger" }.joined(separator: ", ")
        case .removedTakesAnothersKeys:
            // Under the iPad's id: only the iPad's own key is in the way.
            guard let theirs = rotation.deliveries.first(where: { $0.recipientID == pad.id }) else { return "nothing sent" }
            return "epoch \(try theirs.open(as: pad.id, agreementKey: phone.agreement, accountID: account, senderKey: mac.signer.publicKey).vaultKey.count)"
        case .removedWritesOn:
            let theirs = try CloudBlob.seal(vaultSaying("theirs"), with: key, accountID: account, under: s2, after: v3.head, device: phone.signer)
            return try whatVaultSays(theirs.open(with: made.held.vaultKey, accountID: account, lists: [s1, s2, made.held.list], after: v3.head))
        case .madeAgainWithTheSameSheet:
            let opened = try rotation.envelopes[1].open(recoveryKey: sheet.recovery, accountID: account, currentEpoch: 2)
            return "v\(made.held.vault.version), \(sheet.recovery.kit(id: made.held.list.kit.kitID) == made.held.list.kit ? "the same kit" : "another kit"), epoch \(opened.epoch)"
        case .appWithoutTheSecretKey:
            let delivery = try KeyDelivery.seal(.init(secretKey: nil, vaultKey: made.held.vaultKey), to: pad.id, agreementKey: pad.record().agreementKey, accountID: account, list: rotation.list.head, from: mac.signer)
            return try receive(pad, lists: [rotation.list], from: s2, after: v3.head, then: [], delivery: delivery)
        case .removesAStranger, .removesItself, .byABrowser, .sameSecretKey, .behindOnTheVault, .behindOnTheLists, .lastEpoch:
            return "made"
        }
    }
}
