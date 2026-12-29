// The cases both sides take and refuse alike (cloud/vectors/canonical.json), and what a device
// makes of something sealed another way.
import CryptoKit
import Foundation
@testable import KeysCore

private struct Cases: Decodable {
    struct JSON: Decodable { var taken: [String]; var refused: [String: String]; var refusedBytes: [String: Data] }
    struct Devices: Decodable { var taken: String; var refused: [String: [String]] }
    struct Keys: Decodable { var taken: [String]; var refused: [String: [String]] }
    var json: JSON
    var devices: Devices
    var keys: Keys
}

private func cases() throws -> Cases {
    let file = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("../../cloud/vectors/canonical.json").standardized
    return try JSONDecoder().decode(Cases.self, from: Data(contentsOf: file))
}

private func isTaken(_ body: () throws -> Void) -> Bool {
    do { try body() } catch { return false }
    return true
}

/// Every case this side doesn't answer as the file says, and how many there were.
func canonicalMismatches() -> (wrong: [String], count: Int) {
    guard let cases = try? cases() else { return (["unreadable"], 0) }
    var wrong: [String] = [], count = 0
    func check(_ name: String, taken: Bool, _ body: () throws -> Void) {
        count += 1
        if isTaken(body) != taken { wrong.append(name) }
    }
    for text in cases.json.taken { check(text, taken: true) { try CanonicalJSON.check(Data(text.utf8)) } }
    for (why, text) in cases.json.refused { check(why, taken: false) { try CanonicalJSON.check(Data(text.utf8)) } }
    for (why, data) in cases.json.refusedBytes { check(why, taken: false) { try CanonicalJSON.check(data) } }

    func devices(_ text: String) throws {
        let kit = RecoveryKey().kit()
        try CanonicalJSON.read(DeviceListContents.self, from: Data(text.utf8)).validate(epoch: 3, kit: kit, limits: .device)
    }
    check("devices", taken: true) { try devices(cases.devices.taken) }
    for (why, change) in cases.devices.refused {
        check("devices: \(why)", taken: false) { try devices(cases.devices.taken.replacingOccurrences(of: change[0], with: change[1])) }
    }
    func keys(_ text: String) throws {
        let mac = PairedDevice(), ephemeral = P256.KeyAgreement.PrivateKey()
        _ = try keysSent(Data(text.utf8), epoch: 3, to: mac, ephemeral: ephemeral).open(as: mac.id, agreementKey: mac.agreement, accountID: account, senderKey: mac.signing.publicKey)
    }
    for text in cases.keys.taken { check("keys", taken: true) { try keys(text) } }
    for (why, change) in cases.keys.refused {
        check("keys: \(why)", taken: false) { try keys(cases.keys.taken[0].replacingOccurrences(of: change[0], with: change[1])) }
    }
    return (wrong, count)
}

/// Keys sent to `mac` by itself, saying exactly `payload`.
private func keysSent(_ payload: Data, epoch: UInt32, to mac: PairedDevice, ephemeral: P256.KeyAgreement.PrivateKey) throws -> KeyDelivery {
    let list = ChainHead(version: 1, hash: Data(repeating: 1, count: 32), epoch: epoch)
    var delivery = KeyDelivery(accountID: account, recipientID: mac.id, senderID: mac.id, list: list, ephemeralKey: ephemeral.publicKey.x963Representation, sealed: Data(), signature: Data())
    let key = try KeyDelivery.key(ephemeral.sharedSecretFromKeyAgreement(with: mac.agreement.publicKey), delivery.bound)
    delivery.sealed = try CloudSeal.seal(payload, using: key, authenticating: delivery.bound)
    delivery.signature = try mac.signer.sign(delivery.signedBytes, for: .keyDelivery)
    return delivery
}

enum SealedAnotherWay {
    case list, listGoneAround, vaultOnWriting, vaultOnReading, vaultFromBefore, padding, spareBlock, notJSON
}

/// Something a trusted device sealed and signed, right but for how it is written, and what another
/// makes of it.
func sealedAnotherWay(_ thing: SealedAnotherWay) -> String {
    describe {
        let mac = PairedDevice(), key = VaultKey()
        let contents = DeviceListContents(devices: [mac.record()])
        let s1 = try writeList(contents, with: key, accountID: account, after: nil, vault: .start, signer: mac.signer).open(with: key, accountID: account, after: nil)
        func blob(_ padded: Data) throws -> CloudBlob {
            var blob = try CloudBlob.seal(vaultSaying("v1"), with: key, accountID: account, under: s1, after: .start, device: mac.signer)
            blob.sealed = try CloudSeal.seal(padded, using: key.key, authenticating: blob.link.header)
            blob.link.sealedHash = Data(SHA256.hash(data: blob.sealed))
            try blob.sign(as: mac)
            return blob
        }
        func read(_ blob: CloudBlob) throws -> String {
            _ = try blob.open(with: key, accountID: account, lists: [s1], after: .start)
            return "opened"
        }
        let twice = Data(#"{"url":"https://a.example","url":"https://b.example"}"#.utf8)
        switch thing {
        case .list, .listGoneAround:
            var list = try forgedList(contents, with: key, accountID: account, after: s1, vault: .start, signer: mac.signer)
            let text = String(decoding: try CanonicalJSON.write(contents), as: UTF8.self).replacingOccurrences(of: #""role":"app""#, with: #""role":"browser","role":"app""#)
            list.sealed = try CloudSeal.seal(Data(text.utf8), using: key.key, authenticating: list.header)
            list.signature = try mac.signer.sign(list.signedBytes, for: .deviceList)
            if thing == .list { return "\(try list.open(with: key, accountID: account, after: s1).head.version)" }
            let reading = try AccountReading.read(lists: [list], versions: [], from: [s1], vault: .start, with: key, accountID: account)
            return reading.refused.map { "refused: \($0.failure)" } ?? "taken"
        case .vaultOnWriting:
            _ = try CloudBlob.seal(twice, with: key, accountID: account, under: s1, after: .start, device: mac.signer)
            return "sealed"
        case .vaultOnReading: return try read(blob(CloudBlob.pad(twice)))
        case .vaultFromBefore:
            let earlier = try blob(CloudBlob.pad(twice))
            _ = try AccountState(accountID: account, vaultKey: key, secretKey: AccountSecretKey(), list: s1, vault: earlier.head).open(earlier, before: [])
            return "opened"
        case .padding:
            var padded = CloudBlob.pad(vaultSaying("v1"))
            padded[padded.count - 1] = 1
            return try read(blob(padded))
        case .spareBlock: return try read(blob(CloudBlob.pad(vaultSaying("v1")) + Data(repeating: 0, count: CloudBlob.paddingBlock)))
        case .notJSON: return try read(blob(CloudBlob.pad(Data("v1".utf8))))
        }
    }
}

/// Every character that is written in a way of its own, alone and beside others, as this side
/// writes it: whether it is then taken, and read back the same.
func charactersReadBack() -> Bool {
    let characters = (0...0xFF).compactMap(Unicode.Scalar.init).map { String($0) } + ["\u{2028}", "\u{2029}", "\u{FEFF}", "\u{FFFF}", "🔑", "e\u{301}", "é", "https://a.example/b", characterRun]
    guard let written = try? CanonicalJSON.write(characters), let read = try? CanonicalJSON.read([String].self, from: written) else { return false }
    // By their bytes: Swift takes "é" for the same text however it is made.
    return read.map { Array($0.utf8) } == characters.map { Array($0.utf8) }
}

/// What would be sealed and then read by nobody, tried: how many of them were written.
func unreadableWritten() -> Int {
    [
        { try CanonicalJSON.write([Int64(1) << 53]) }, { try CanonicalJSON.write([1.5]) },
        { try CanonicalJSON.write(["a b": 1]) }, { try CanonicalJSON.write(["é": 1]) },
    ].count { (write: () throws -> Data) in (try? write()) != nil }
}

private let characterRun = String(String.UnicodeScalarView((0...0x7F).compactMap(Unicode.Scalar.init)))
