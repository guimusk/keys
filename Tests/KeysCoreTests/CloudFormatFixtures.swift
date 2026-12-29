// What a device makes of things in another format, and an account that changed to another (`CloudFormat`).
import CryptoKit
import Foundation
@testable import KeysCore

/// What reading `text` as the format of something gives: the kind and number, or the failure.
func readFormat(_ text: String) -> String {
    describe {
        let read = try JSONDecoder().decode([CloudFormat].self, from: JSONEncoder().encode([text]))
        return "\(read[0].kind) \(read[0].number)"
    }
}

/// What each thing written now says it is, as the server gets it.
func formatsWritten() -> [String] {
    [CloudBlob.format, DeviceList.format, KeyDelivery.format, ReadReceipt.format, KeyEnvelope.format, PairingChallenge.format].map {
        (try? JSONDecoder().decode([String].self, from: JSONEncoder().encode([$0])).first) ?? "failed"
    }
}

/// What this version answers to each thing in format `number`, as the server sends it: nothing else
/// in it is as it is today.
func sentInFormat(_ number: UInt32) -> [String] {
    func read<T: Decodable>(_ type: T.Type, _ kind: String, inside: String = "%") -> String {
        let item = #"{"format":"keys-cloud-\#(kind)/\#(number)","something":[1]}"#
        return describe {
            _ = try JSONDecoder().decode(T.self, from: Data(inside.replacingOccurrences(of: "%", with: item).utf8))
            return "read"
        }
    }
    return [
        read(CloudBlob.self, "blob", inside: #"{"link":%,"sealed":7}"#), read([VaultLink].self, "blob", inside: "[%]"), read([DeviceList].self, "devices", inside: "[%]"),
        read(KeyDelivery.self, "delivery"), read([ReadReceipt].self, "receipt", inside: "[%]"), read([KeyEnvelope].self, "envelope", inside: "[%]"),
    ]
}

/// What `/login/start` says the account's format is, checked.
func formatOfTheAccount(_ number: UInt32) -> String {
    describe {
        try CloudFormat.check(number)
        return "read"
    }
}

enum AnotherFormat: CaseIterable {
    case list, listAlone, listSentLast, listOfAPairing, version, earlierVersion, delivery, envelope, anotherKind
}

/// The same in memory, signed as it is, in format `number`: every way in refuses it.
func openInFormat(_ number: UInt32, _ thing: AnotherFormat) -> String {
    describe {
        let mac = PairedDevice(), key = VaultKey(), recovery = RecoveryKey(), contents = DeviceListContents(devices: [mac.record()])
        let first = try writeList(contents, with: key, accountID: account, after: nil, vault: .start, signer: mac.signer)
        let s1 = try first.open(with: key, accountID: account, after: nil)
        let next = try forgedList(contents, with: key, accountID: account, after: s1, vault: .start, signer: mac.signer) { $0.format = CloudFormat(.devices, number: number) }
        var blob = try CloudBlob.seal(Data("v1".utf8), with: key, accountID: account, under: s1, after: .start, device: mac.signer)
        switch thing {
        case .list: _ = try AccountReading.read(lists: [next], versions: [], from: [s1], vault: .start, with: key, accountID: account)
        case .listAlone: _ = try next.open(with: key, accountID: account, after: s1)
        case .listSentLast: _ = try DeviceList.walk([next], from: s1, with: key, accountID: account)
        case .listOfAPairing: _ = try next.openAnchored(at: next.head, with: key, accountID: account)
        case .version, .earlierVersion:
            blob.link.format = CloudFormat(.blob, number: number)
            try blob.sign(as: mac)
            if thing == .version { return String(decoding: try blob.open(with: key, accountID: account, lists: [s1], after: .start), as: UTF8.self) }
            let held = AccountState(accountID: account, vaultKey: key, secretKey: AccountSecretKey(), list: s1, vault: blob.head)
            _ = try held.open(blob, before: [])
        case .delivery:
            var delivery = try KeyDelivery.seal(.init(secretKey: AccountSecretKey(), vaultKey: key), to: mac.id, agreementKey: mac.record().agreementKey, accountID: account, list: s1.head, from: mac.signer)
            delivery.format = CloudFormat(.delivery, number: number)
            delivery.signature = try mac.signer.sign(delivery.signedBytes, for: .keyDelivery)
            _ = try delivery.open(as: mac.id, agreementKey: mac.agreement, accountID: account, senderKey: mac.signing.publicKey)
        case .envelope:
            var envelope = try KeyEnvelope.recoveryKey(recovery, sealing: key, accountID: account)
            envelope.format = CloudFormat(.envelope, number: number)
            _ = try envelope.open(recoveryKey: recovery, accountID: account, currentEpoch: 1)
        case .anotherKind:
            blob.link.format = CloudFormat(.receipt, number: number)
            try blob.sign(as: mac)
            _ = try blob.open(with: key, accountID: account, lists: [s1], after: .start)
        }
        return "opened"
    }
}

enum FormatChange {
    case listStays, listGoesDown, listGoesDownWithTheKeys, listGoesUp, listGoesUpWithTheKeys
    case versionStays, versionUnderALaterFormat, versionUnderAnEarlierOne
    case readsTheListGoingDown, readsTheListGoingUp, writesAfterGoingUp, sealsAfterGoingUp
    case versionUnderTheListBefore
}

/// An account whose device list in force is in an earlier or a later format than the one this
/// version writes, and what comes next in this one: the format reached and its number, or the failure.
func formatChange(_ change: FormatChange) -> String {
    describe {
        let mac = PairedDevice(), pad = PairedDevice(), key = VaultKey(), nextKey = VaultKey(epoch: 2), now = CloudFormat.current
        let both = DeviceListContents(devices: [mac.record(), pad.record(addedBy: mac.id)])
        let rotated = DeviceListContents(devices: both.devices, retiredKeys: [RetiredKey(key)])
        let s1 = try writeList(both, with: key, accountID: account, after: nil, vault: .start, signer: mac.signer).open(with: key, accountID: account, after: nil)
        /// The same list, as a device that took it in format `number` holds it.
        func held(in number: UInt32) -> DeviceList.State { .init(format: CloudFormat(.devices, number: number), head: s1.head, vault: s1.vault, kit: s1.kit, contents: s1.contents) }
        func next(after before: DeviceList.State) throws -> DeviceList { try forgedList(both, with: key, accountID: account, after: before, vault: .start, signer: mac.signer) }
        /// Written as a list with new keys is, by someone who holds `s1` in this format.
        func changeOfKeys() throws -> DeviceList { try writeList(rotated, with: nextKey, accountID: account, after: s1, vault: .start, signer: mac.signer) }
        func reached(_ list: DeviceList, with key: VaultKey, after before: DeviceList.State) throws -> String {
            let state = try list.open(with: key, accountID: account, after: before)
            return "list \(state.head.version) in format \(state.format.number)"
        }
        func summary(_ reading: AccountReading) -> String { reading.refused == nil ? "read" : "refused, to go around" }
        let v1 = try CloudBlob.seal(Data("v1".utf8), with: key, accountID: account, under: s1, after: .start, device: mac.signer)
        func version(under list: DeviceList.State) throws -> String { "v\(try v1.link.verify(accountID: account, lists: [list], after: .start).version)" }

        switch change {
        case .listStays: return try reached(next(after: s1), with: key, after: s1)
        case .listGoesDown: return try reached(next(after: s1), with: key, after: held(in: now + 1))
        case .listGoesDownWithTheKeys: return try reached(changeOfKeys(), with: nextKey, after: held(in: now + 1))
        case .listGoesUp: return try reached(next(after: s1), with: key, after: held(in: now - 1))
        case .listGoesUpWithTheKeys: return try reached(changeOfKeys(), with: nextKey, after: held(in: now - 1))
        case .versionStays: return try version(under: s1)
        case .versionUnderALaterFormat: return try version(under: held(in: now + 1))
        case .versionUnderAnEarlierOne: return try version(under: held(in: now - 1))
        case .readsTheListGoingDown: return summary(try AccountReading.read(lists: [next(after: s1)], versions: [], from: [held(in: now + 1)], vault: .start, with: key, accountID: account))
        case .readsTheListGoingUp: return summary(try AccountReading.read(lists: [next(after: s1)], versions: [], from: [held(in: now - 1)], vault: .start, with: key, accountID: account))
        case .writesAfterGoingUp:
            _ = try writeList(both, with: key, accountID: account, after: held(in: now + 1), vault: .start, signer: mac.signer)
            return "written"
        case .sealsAfterGoingUp:
            _ = try CloudBlob.seal(Data("v2".utf8), with: key, accountID: account, under: held(in: now + 1), after: .start, device: mac.signer)
            return "sealed"
        case .versionUnderTheListBefore:
            // From before the account went up: good, under the list of its time.
            let l2 = try writeList(rotated, with: nextKey, accountID: account, after: s1, vault: v1.head, signer: mac.signer).open(with: nextKey, accountID: account, after: s1)
            let later = DeviceList.State(format: CloudFormat(.devices, number: now + 1), head: l2.head, vault: l2.vault, kit: l2.kit, contents: l2.contents)
            return "v\(try v1.link.verify(accountID: account, lists: [s1, later], after: .start).version)"
        }
    }
}

/// A trusted device's challenge to a new one, in an account whose format is `number`, as the relay
/// hands it over: whole, or with nothing else in it as it is today.
func pairingInFormat(_ number: UInt32, whole: Bool = true) -> String {
    describe {
        let phone = PairedDevice()
        let session = NewDeviceSession(deviceID: phone.id, name: "iPhone", signingKey: phone.signing.publicKey, agreementKey: phone.agreement)
        guard whole else {
            _ = try JSONDecoder().decode(PairingChallenge.self, from: Data(#"{"format":"keys-cloud-pairing/\#(number)","something":1}"#.utf8))
            return "read"
        }
        var challenge = PairingChallenge(commitment: session.commitment, sender: PairedDevice().signer, ephemeral: .init(), accountID: account)
        challenge.format = CloudFormat(.pairing, number: number)
        let first = describe {
            _ = try session.answer(challenge)
            return "answered"
        }
        challenge.format = PairingChallenge.format
        return first + ", then " + describe {
            _ = try session.answer(challenge)
            return "answered"
        }
    }
}

/// Whether someone in between can change what the challenge says the account's format is.
func pairingCodeCoversTheFormat() -> Bool {
    let request = PairedDevice().request()
    var challenge = PairingChallenge(commitment: request.digest, sender: PairedDevice().signer, ephemeral: .init(), accountID: account)
    let codes = (UInt32(1)...8).map { number in
        challenge.format = CloudFormat(.pairing, number: number)
        return challenge.confirmationCode(for: request)
    }
    return Set(codes).count > 1
}

/// What an app reads of the list a device kept, in format `number`: as it is today, or with nothing
/// else in it that this version knows.
func keptInFormat(_ number: UInt32, asToday: Bool) -> String {
    describe {
        let state = list([PairedDevice()])
        let kept = DeviceList.State(format: CloudFormat(.devices, number: number), head: state.head, vault: state.vault, kit: state.kit, contents: state.contents)
        let data = asToday ? try JSONEncoder().encode(kept) : Data(#"{"format":"keys-cloud-devices/\#(number)","something":1}"#.utf8)
        return try JSONDecoder().decode(DeviceList.State.self, from: data) == kept ? "the same" : "something else"
    }
}
