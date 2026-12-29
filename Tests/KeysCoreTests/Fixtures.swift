// Helpers that need Foundation and CryptoKit. Test files import only Testing (with Foundation next
// to it, the `_Testing_Foundation` overlay is missing under the Command Line Tools), so they call
// these and compare plain values.
import CryptoKit
import Foundation
@testable import KeysCore

let account = UUID()
let otherAccount = UUID()
/// The salt an account is given when it signs up.
let accountSalt = Data(repeating: 6, count: 32)

func hex(_ data: Data) -> String { data.map { String(format: "%02x", $0) }.joined() }

/// PBKDF2-HMAC-SHA256 of `password` with `salt`, as hex.
func pbkdf2Hex(_ password: String, salt: String, iterations: Int) -> String {
    (try? hex(MasterPassword.pbkdf2(password, salt: Data(salt.utf8), iterations: iterations))) ?? "failed"
}

/// A device list as accepted, trusting `devices`, without the sealing: what versions are checked
/// against.
func list(_ devices: [PairedDevice], version: UInt64 = 1, epoch: UInt32 = 1, at vault: ChainHead = .start) -> DeviceList.State {
    DeviceList.State(format: DeviceList.format, head: ChainHead(version: version, hash: Data(repeating: UInt8(version), count: 32), epoch: epoch), vault: vault, kit: RecoveryKey().kit(), contents: DeviceListContents(devices: devices.map { $0.record() }))
}

extension CloudBlob {
    /// Signs the link again after a change, as a writer that makes its own rules would.
    mutating func sign(as device: PairedDevice, for purpose: DeviceSigner.Purpose = .blob) throws {
        link.signature = try device.signer.sign(link.signedBytes, for: purpose)
    }
}

/// A vault that says one thing, and what a vault like that says.
func vaultSaying(_ text: String) -> Data { Data("\"\(text)\"".utf8) }
func whatVaultSays(_ contents: Data) throws -> String { try JSONDecoder().decode(String.self, from: contents) }

func describe(_ body: () throws -> String) -> String {
    do { return try body() } catch { return "\(error)" }
}

enum BlobChange {
    case none, sealedByte, sealedSwapped, version, otherAccount, untrustedDevice, otherKey
    case olderThanKnown, sameVersionOtherContent, sameVersionSameContent, skipsAhead, wrongParent
    case oldEpoch, laterEpoch, hugeDate, signedForAnotherPurpose
}

/// A chain of versions 1 and 2; version 2 (or a variant of it) is opened by a device that holds
/// version 1 (or 2), as `change` sets up. The text read, or the failure.
func blobChain(_ change: BlobChange) -> String {
    describe {
        let key = VaultKey(), device = PairedDevice()
        var trusted = list([device])
        func seal(_ text: String, after parent: ChainHead) throws -> CloudBlob {
            try CloudBlob.seal(vaultSaying(text), with: key, accountID: account, under: trusted, after: parent, device: device.signer)
        }
        let v1 = try seal("v1", after: .start)
        var v2 = try seal("v2", after: v1.head)
        var known = v1.head
        var openKey = key, openAccount = account
        switch change {
        case .none: break
        case .sealedByte: v2.sealed[v2.sealed.count - 1] ^= 1
        case .sealedSwapped: v2.sealed = v1.sealed
        case .version: v2.link.version = 3; known = ChainHead(version: 2, hash: v1.head.hash, epoch: 1)
        case .otherAccount: openAccount = otherAccount
        case .untrustedDevice: trusted = list([PairedDevice()])
        case .otherKey: openKey = VaultKey()
        case .olderThanKnown: known = v2.head; v2 = v1
        case .sameVersionOtherContent: known = v2.head; v2 = try seal("fork", after: v1.head)
        case .sameVersionSameContent: known = v2.head
        case .skipsAhead: known = .start
        case .wrongParent: v2 = try seal("fork", after: ChainHead(version: 1, hash: Data(repeating: 9, count: 32), epoch: 1))
        case .oldEpoch: openKey = try VaultKey(rawRepresentation: key.rawRepresentation, epoch: 2)
        case .laterEpoch: openKey = try VaultKey(rawRepresentation: key.rawRepresentation, epoch: 0)
        case .hugeDate:
            var json = try JSONSerialization.jsonObject(with: JSONEncoder().encode(v2)) as! [String: Any]
            var link = json["link"] as! [String: Any]
            link["createdAtMillis"] = 1e300
            json["link"] = link
            guard let data = try? JSONSerialization.data(withJSONObject: json),
                  let read = try? JSONDecoder().decode(CloudBlob.self, from: data) else { return "refused when read" }
            v2 = read
        case .signedForAnotherPurpose: try v2.sign(as: device, for: .deviceList)
        }
        return try whatVaultSays(v2.open(with: openKey, accountID: openAccount, lists: [trusted], after: known))
    }
}

enum NamedList {
    case inForce, notReadYet, replaced, replacedByTheRemovedDevice, anotherPastByTheRemovedDevice, sameNumberOtherList, notWrittenYet, listNamesAnotherVersion, onlyLaterListsHeld
}

/// The phone wrote version 1 under the first list; the Mac then removed it (list 2, a new key,
/// written at version 1) and wrote version 2. Another Mac, holding version 1, is given version 2
/// (or what `named` puts in its place). What it reads, or the failure.
func versionNaming(_ named: NamedList) -> String {
    describe {
        let old = VaultKey(), new = VaultKey(epoch: 2), mac = PairedDevice(), phone = PairedDevice()
        let first = list([mac, phone])
        let v1 = try CloudBlob.seal(vaultSaying("v1"), with: old, accountID: account, under: first, after: .start, device: phone.signer)
        let second = list([mac], version: 2, epoch: 2, at: v1.head)
        var v2 = try CloudBlob.seal(vaultSaying("v2"), with: new, accountID: account, under: second, after: v1.head, device: mac.signer)
        var held = [first, second], known = v1.head
        switch named {
        case .inForce: break
        // The server hides the second list, and with it that the phone was removed.
        case .notReadYet: held = [first]
        // A Mac that hasn't heard, and the phone with the key it kept and the server's help.
        case .replaced: v2 = try CloudBlob.seal(vaultSaying("v2"), with: old, accountID: account, under: first, after: v1.head, device: mac.signer)
        case .replacedByTheRemovedDevice: v2 = try CloudBlob.seal(vaultSaying("v2"), with: old, accountID: account, under: first, after: v1.head, device: phone.signer)
        case .anotherPastByTheRemovedDevice:
            // Another version 1, as if from before it left: not the one the second list names.
            known = .start
            v2 = try CloudBlob.seal(vaultSaying("fork"), with: old, accountID: account, under: first, after: .start, device: phone.signer)
        case .sameNumberOtherList:
            v2.link.list = ChainHead(version: 2, hash: Data(repeating: 9, count: 32), epoch: 2)
            try v2.sign(as: mac)
        case .notWrittenYet:
            // Version 1 can't name the list written after it.
            v2 = v1
            v2.link.list = second.head
            try v2.sign(as: mac)
            held[1] = list([mac], version: 2, epoch: 2, at: v2.head)
            known = .start
        case .listNamesAnotherVersion: held[1] = list([mac], version: 2, epoch: 2, at: ChainHead(version: 1, hash: Data(repeating: 9, count: 32), epoch: 1))
        case .onlyLaterListsHeld: held = [second]; known = .start; v2 = v1
        }
        // With the key it is under, so that only what it names can stop it.
        return try whatVaultSays(v2.open(with: v2.link.list.epoch == 1 ? old : new, accountID: account, lists: held, after: known))
    }
}

/// A device holding only the newest key, catching up from links alone on a chain whose first
/// version is by a device since removed, under the key before: it walks version 1 without its
/// contents, then opens version 2.
func catchingUpAfterARemoval() -> String {
    describe {
        let old = VaultKey(), new = VaultKey(epoch: 2), mac = PairedDevice(), phone = PairedDevice()
        let first = list([mac, phone])
        let v1 = try CloudBlob.seal(vaultSaying("v1"), with: old, accountID: account, under: first, after: .start, device: phone.signer)
        let lists = [first, list([mac], version: 2, epoch: 2, at: v1.head)]
        let v2 = try CloudBlob.seal(vaultSaying("v2"), with: new, accountID: account, under: lists[1], after: v1.head, device: mac.signer)
        let head = try v1.link.verify(accountID: account, lists: lists, after: .start)
        // v1 itself can't be read with the new key: it is a retired epoch.
        let readingOld = describe { _ = try v1.open(with: new, accountID: account, lists: lists, after: .start); return "opened" }
        return "\(try whatVaultSays(v2.open(with: new, accountID: account, lists: lists, after: head))), v1: \(readingOld)"
    }
}

enum WriterCase { case retiredKey, keyAheadOfTheList, behindTheList, notListed }

/// Sealing what a reader would refuse: under a key older than the list's or newer, before reading
/// as far as the list did, or by a device it doesn't hold.
func sealing(_ writerCase: WriterCase) -> String {
    describe {
        let device = PairedDevice()
        let v1 = ChainHead(version: 1, hash: Data(repeating: 1, count: 32), epoch: 1)
        let inForce = list([device], version: 2, epoch: 2, at: v1)
        let epoch: UInt32 = writerCase == .retiredKey ? 1 : writerCase == .keyAheadOfTheList ? 3 : 2
        _ = try CloudBlob.seal(
            vaultSaying("v2"), with: VaultKey(epoch: epoch), accountID: account, under: inForce, after: writerCase == .behindTheList ? .start : v1,
            device: writerCase == .notListed ? PairedDevice().signer : device.signer
        )
        return "sealed"
    }
}

/// The opened contents' first byte, read by index 0.
func firstByteOfOpened() -> UInt8? {
    let key = VaultKey(), device = PairedDevice()
    guard let blob = try? CloudBlob.seal(Data("[1,2]".utf8), with: key, accountID: account, under: list([device]), after: .start, device: device.signer),
          let data = try? blob.open(with: key, accountID: account, lists: [list([device])], after: .start) else { return nil }
    return data[0]
}

/// Whether a blob read back from JSON (as the server returns it) still opens.
func blobSurvivesJSON() -> Bool {
    let key = VaultKey(), device = PairedDevice()
    guard let blob = try? CloudBlob.seal(vaultSaying("x"), with: key, accountID: account, under: list([device]), after: .start, device: device.signer),
          let json = try? JSONEncoder().encode(blob),
          let read = try? JSONDecoder().decode(CloudBlob.self, from: json) else { return false }
    return (try? read.open(with: key, accountID: account, lists: [list([device])], after: .start)) == vaultSaying("x")
}

/// The sealed sizes of contents of `lengths` bytes, and whether each reads back whole.
func paddedSizes(_ lengths: [Int]) -> (sizes: [Int], intact: Bool) {
    let key = VaultKey(), device = PairedDevice()
    var sizes: [Int] = [], intact = true
    for length in lengths {
        let contents = vaultSaying(String(repeating: "A", count: length - 2))
        guard let blob = try? CloudBlob.seal(contents, with: key, accountID: account, under: list([device]), after: .start, device: device.signer) else { return ([], false) }
        sizes.append(blob.sealed.count)
        intact = intact && (try? blob.open(with: key, accountID: account, lists: [list([device])], after: .start)) == contents
    }
    return (sizes, intact)
}

// MARK: Envelopes

let secretKey = AccountSecretKey()

/// Seals a vault key with `password` and opens it as asked: "same key" when it gives back the key
/// sealed, else the failure.
func passwordEnvelope(password: String = "correct horse battery", attempt: String = "correct horse battery", secret: AccountSecretKey = secretKey, openAs accountID: UUID = account) -> String {
    describe {
        let key = VaultKey()
        let envelope = try KeyEnvelope.password(password, secretKey: secretKey, sealing: key, accountID: account, serverSalt: accountSalt, iterations: MasterPassword.iterationRange.lowerBound)
        let opened = try envelope.open(password: attempt, secretKey: secret, accountID: accountID, currentEpoch: 1)
        return opened.rawRepresentation == key.rawRepresentation ? "same key" : "other key"
    }
}

/// An envelope whose stored round count or salt was changed after sealing.
func passwordEnvelopeChanged(iterations: Int? = nil, saltLength: Int? = nil) -> String {
    describe {
        var envelope = try KeyEnvelope.password("pw-long-enough", secretKey: secretKey, sealing: VaultKey(), accountID: account, serverSalt: accountSalt, iterations: MasterPassword.iterationRange.lowerBound)
        guard case .password(let salt, let rounds) = envelope.method else { return "not a password envelope" }
        envelope.method = .password(serverSalt: saltLength.map { Data(repeating: 1, count: $0) } ?? salt, iterations: iterations ?? rounds)
        _ = try envelope.open(password: "pw-long-enough", secretKey: secretKey, accountID: account, currentEpoch: 1)
        return "opened"
    }
}

/// Deriving with parameters a server might send, before any work: "derived" or the failure.
func deriveWith(iterations: Int, saltLength: Int) -> String {
    describe {
        _ = try MasterPassword.derive("pw", secretKey: secretKey, accountID: account, serverSalt: Data(repeating: 3, count: saltLength), iterations: iterations)
        return "derived"
    }
}

/// The login secrets two accounts get from the same password and the same server salt: whether
/// they differ (the salt is bound to each account).
func sameServerSaltGivesDifferentSecrets() -> Bool {
    let salt = Data(repeating: 5, count: 16)
    let iterations = MasterPassword.iterationRange.lowerBound
    guard let a = try? MasterPassword.derive("pw", secretKey: secretKey, accountID: UUID(), serverSalt: salt, iterations: iterations),
          let b = try? MasterPassword.derive("pw", secretKey: secretKey, accountID: UUID(), serverSalt: salt, iterations: iterations) else { return false }
    return a.loginSecret != b.loginSecret
}

/// The login secret and wrapping key from one password: whether they differ, whether deriving
/// twice gives the same, and whether another secret key gives another login secret.
func loginSecretIsApart() -> (differs: Bool, stable: Bool, needsSecretKey: Bool) {
    let salt = Data(repeating: 7, count: 16)
    let iterations = MasterPassword.iterationRange.lowerBound
    guard let a = try? MasterPassword.derive("pw", secretKey: secretKey, accountID: account, serverSalt: salt, iterations: iterations),
          let b = try? MasterPassword.derive("pw", secretKey: secretKey, accountID: account, serverSalt: salt, iterations: iterations),
          let c = try? MasterPassword.derive("pw", secretKey: AccountSecretKey(), accountID: account, serverSalt: salt, iterations: iterations) else { return (false, false, false) }
    let wrapping = a.wrappingKey.withUnsafeBytes { Data($0) }
    return (wrapping != a.loginSecret, a.loginSecret == b.loginSecret, a.loginSecret != c.loginSecret)
}

/// Whether a password envelope is under the salt and rounds the account was given (the server
/// refuses any other).
func envelopeUsesTheAccountsSalt() -> Bool {
    let iterations = MasterPassword.iterationRange.lowerBound + 1
    guard let envelope = try? KeyEnvelope.password("pw", secretKey: secretKey, sealing: VaultKey(), accountID: account, serverSalt: accountSalt, iterations: iterations) else { return false }
    return envelope.method == .password(serverSalt: accountSalt, iterations: iterations)
}

/// What each kind of sealed thing answers when it says it is of the first format, which nothing
/// was ever stored in.
func firstFormats() -> [String] {
    let key = VaultKey(), mac = PairedDevice(), recovery = RecoveryKey()
    return [
        describe {
            var envelope = try KeyEnvelope.recoveryKey(recovery, sealing: key, accountID: account)
            envelope.format = CloudFormat(.envelope, number: 1)
            _ = try envelope.open(recoveryKey: recovery, accountID: account, currentEpoch: 1)
            return "opened"
        },
        describe {
            var blob = try CloudBlob.seal(vaultSaying("v1"), with: key, accountID: account, under: list([mac]), after: .start, device: mac.signer)
            blob.link.format = CloudFormat(.blob, number: 1)
            try blob.sign(as: mac)
            _ = try blob.open(with: key, accountID: account, lists: [list([mac])], after: .start)
            return "opened"
        },
        describe {
            var list = try writeList(DeviceListContents(devices: [mac.record()]), with: key, accountID: account, after: nil, vault: .start, signer: mac.signer)
            list.format = CloudFormat(.devices, number: 1)
            list.signature = try mac.signer.sign(list.signedBytes, for: .deviceList)
            _ = try list.open(with: key, accountID: account, after: nil)
            return "opened"
        },
        describe {
            var delivery = try KeyDelivery.seal(.init(secretKey: secretKey, vaultKey: key), to: mac.id, agreementKey: mac.agreement.publicKey.x963Representation, accountID: account, list: ChainHead(version: 1, hash: Data(repeating: 1, count: 32), epoch: 1), from: mac.signer)
            delivery.format = CloudFormat(.delivery, number: 1)
            delivery.signature = try mac.signer.sign(delivery.signedBytes, for: .keyDelivery)
            _ = try delivery.open(as: mac.id, agreementKey: mac.agreement, accountID: account, senderKey: mac.signing.publicKey)
            return "opened"
        },
    ]
}

/// An envelope of epoch `sealedEpoch` opened when the account is at `currentEpoch`.
func envelopeEpoch(sealed sealedEpoch: UInt32, current currentEpoch: UInt32) -> String {
    describe {
        let recovery = RecoveryKey()
        let envelope = try KeyEnvelope.recoveryKey(recovery, sealing: VaultKey(epoch: sealedEpoch), accountID: account)
        let opened = try envelope.open(recoveryKey: recovery, accountID: account, currentEpoch: currentEpoch)
        return "epoch \(opened.epoch)"
    }
}

/// An envelope's epoch changed after sealing.
func envelopeEpochChanged() -> String {
    describe {
        let recovery = RecoveryKey()
        var envelope = try KeyEnvelope.recoveryKey(recovery, sealing: VaultKey(epoch: 1), accountID: account)
        envelope.keyEpoch = 2
        _ = try envelope.open(recoveryKey: recovery, accountID: account, currentEpoch: 1)
        return "opened"
    }
}

func recoveryEnvelope(correctKey: Bool) -> String {
    describe {
        let vault = VaultKey(), recovery = RecoveryKey()
        let envelope = try KeyEnvelope.recoveryKey(recovery, sealing: vault, accountID: account)
        let opened = try envelope.open(recoveryKey: correctKey ? recovery : RecoveryKey(), accountID: account, currentEpoch: 1)
        return opened.rawRepresentation == vault.rawRepresentation ? "same key" : "other key"
    }
}

func passkeyEnvelope(prfLength: Int = 32, samePRF: Bool = true, otherCredential: Bool = false) -> String {
    describe {
        let vault = VaultKey()
        let prf = Data(repeating: 0, count: prfLength).isEmpty ? Data() : KeyEnvelope.randomBytes(prfLength)
        var envelope = try KeyEnvelope.passkey(prfOutput: prf, credentialID: Data("credential".utf8), prfSalt: KeyEnvelope.randomBytes(32), sealing: vault, accountID: account)
        if otherCredential, case .passkey(_, let salt) = envelope.method { envelope.method = .passkey(credentialID: Data("other".utf8), prfSalt: salt) }
        let opened = try envelope.open(prfOutput: samePRF ? prf : KeyEnvelope.randomBytes(32), accountID: account, list: list([PairedDevice()]))
        return opened.rawRepresentation == vault.rawRepresentation ? "same key" : "other key"
    }
}

/// A password envelope given a recovery key.
func envelopeOpenedTheWrongWay() -> String {
    describe {
        let envelope = try KeyEnvelope.password("pw-long-enough", secretKey: secretKey, sealing: VaultKey(), accountID: account, serverSalt: accountSalt, iterations: MasterPassword.iterationRange.lowerBound)
        _ = try envelope.open(recoveryKey: RecoveryKey(), accountID: account, currentEpoch: 1)
        return "opened"
    }
}

// MARK: Printed keys

func recoveryGroups() -> Int { RecoveryKey().text.split(separator: "-").count }
func secretKeyGroups() -> Int { AccountSecretKey().text.split(separator: "-").count }

func recoveryReadsBack(_ transform: (String) -> String) -> Bool {
    let key = RecoveryKey()
    return RecoveryKey(transform(key.text)) == key
}

func secretKeyReadsBack(_ transform: (String) -> String) -> Bool {
    let key = AccountSecretKey()
    return AccountSecretKey(transform(key.text)) == key
}

func recoveryParses(_ text: String) -> Bool { RecoveryKey(text) != nil }

/// "ç" and "í" typed as one character and as a letter with a combining mark.
let composedPassword = "açaí com granola"
let decomposedPassword = "ac\u{0327}ai\u{0301} com granola"
