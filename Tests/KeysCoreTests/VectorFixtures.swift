// The vectors KeysCore shares with the Keys Cloud API (cloud/vectors/vectors.json): a made-up
// account as a Mac leaves it on the server, with the throwaway keys that open it. Each side opens
// and checks all of it, so neither can change a format alone.
import CryptoKit
import Foundation
@testable import KeysCore

private struct Vectors: Codable {
    struct Account: Codable {
        var accountID: UUID
        var password: String
        var secretKey: String
        var serverSalt: Data
        var iterations: Int
        var loginSecret: Data
        var login: LoginProof
    }
    struct Keys: Codable {
        var vaultKey: Data
        var recoveryKey: String
        var prfOutput: Data
        /// The second device's id and private key-agreement key, which open the delivery.
        var recipientID: UUID
        var recipientAgreementKey: Data
    }
    struct BlobCase: Codable { var blob: CloudBlob; var hash: Data; var contents: String }
    struct ListCase: Codable { var list: DeviceList; var hash: Data; var contents: DeviceListContents }
    struct DeliveryCase: Codable { var delivery: KeyDelivery; var payload: KeyDelivery.Payload }
    /// The third device removed, confirmed by the recovery kit, and what opens the account from there on.
    struct RotationCase: Codable {
        var rotation: KeyRotation
        var kit: KitProof
        var vaultKey: Data
        var secretKey: String
        var recoveryKey: String
        var contents: String
        var devices: DeviceListContents
    }

    /// A new authenticator, set with the recovery kit before the removal. Its code is made up:
    /// whoever sends it puts in the one its seed gives at the time.
    struct AuthenticatorCase: Codable { var change: AuthenticatorChange; var uri: String }

    var note = "Written by KeysCore (KEYS_WRITE_VECTORS=1 scripts/test.sh --filter VectorTests), read by its tests and the API's. Every key here is a throwaway."
    var account: Account
    var keys: Keys
    var envelopes: [KeyEnvelope]
    var blobs: [BlobCase]
    var deviceLists: [ListCase]
    var deliveries: [DeliveryCase]
    var authenticator: AuthenticatorCase
    var rotation: RotationCase
}

private let vectorsFile = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("../../cloud/vectors/vectors.json").standardized

let writingVectors = ProcessInfo.processInfo.environment["KEYS_WRITE_VECTORS"] != nil

/// Writes the vectors anew: an account signing up on one Mac, the first version of its vault, a
/// second device added, the keys sent to it, a second version, a third device added with the
/// recovery kit, a new authenticator set with it, and the third device removed with it.
func writeVectors() throws {
    let date = Date(timeIntervalSince1970: 1_798_329_600)
    let accountID = UUID(), vaultKey = VaultKey(), secretKey = AccountSecretKey(), recovery = RecoveryKey()
    let mac = PairedDevice(), other = PairedDevice(), new = PairedDevice()
    let password = "açaí com granola, às 7h", serverSalt = KeyEnvelope.randomBytes(32), iterations = MasterPassword.iterations
    let prfOutput = KeyEnvelope.randomBytes(32)

    func record(_ device: PairedDevice, _ name: String) -> DeviceRecord {
        DeviceRecord(deviceID: device.id, name: name, signingKey: device.signing.publicKey, agreementKey: device.agreement.publicKey, addedAt: date, addedBy: mac.id)
    }
    let alone = DeviceListContents(devices: [record(mac, "Mac de casa")])
    let l1 = try DeviceList.write(alone, with: vaultKey, accountID: accountID, after: nil, vault: .start, newKit: recovery.kit(), signer: mac.signer)
    let s1 = try l1.open(with: vaultKey, accountID: accountID, after: nil)

    let blobContents = [#"{"projects":[]}"#, #"{"projects":[{"name":"Loja – produção"}]}"#]
    let v1 = try CloudBlob.seal(Data(blobContents[0].utf8), with: vaultKey, accountID: accountID, under: s1, after: .start, device: mac.signer, at: date)
    let both = DeviceListContents(devices: [record(mac, "Mac de casa"), record(other, "Mac do escritório")])
    let l2 = try DeviceList.write(both, with: vaultKey, accountID: accountID, after: s1, vault: v1.head, signer: mac.signer)
    let s2 = try l2.open(with: vaultKey, accountID: accountID, after: s1)
    let v2 = try CloudBlob.seal(Data(blobContents[1].utf8), with: vaultKey, accountID: accountID, under: s2, after: v1.head, device: mac.signer, at: date.addingTimeInterval(60))
    let l3 = try DeviceList.adding(record(new, "Mac novo"), with: recovery, vaultKey: vaultKey, accountID: accountID, after: s2, vault: v2.head)
    let s3 = try l3.open(with: vaultKey, accountID: accountID, after: s2)

    let sheet = RecoverySheet(), last = #"{"projects":[{"name":"Loja – produção"},{"name":"Blog"}]}"#
    let held = AccountState(accountID: accountID, vaultKey: vaultKey, secretKey: secretKey, list: s3, vault: v2.head)
    let removed = try KeyRotation.make(removing: [new.id], from: held, vault: Data(last.utf8), password: password, serverSalt: serverSalt, iterations: iterations, sheet: sheet, device: mac.signer, at: date.addingTimeInterval(120))

    let payload = KeyDelivery.Payload(secretKey: secretKey, vaultKey: vaultKey)
    let loginSecret = try MasterPassword.derive(password, secretKey: secretKey, accountID: accountID, serverSalt: serverSalt, iterations: iterations).loginSecret
    let authenticator = NewAuthenticator(), email = "pessoa@example.com"
    let vectors = Vectors(
        account: .init(
            accountID: accountID, password: password, secretKey: secretKey.text, serverSalt: serverSalt, iterations: iterations,
            loginSecret: loginSecret,
            login: try LoginProof(signer: mac.signer, accountID: accountID, at: date)
        ),
        keys: .init(vaultKey: vaultKey.rawRepresentation, recoveryKey: recovery.text, prfOutput: prfOutput, recipientID: other.id, recipientAgreementKey: other.agreement.rawRepresentation),
        envelopes: [
            try .password(password, secretKey: secretKey, sealing: vaultKey, accountID: accountID, serverSalt: serverSalt, iterations: iterations),
            try .recoveryKey(recovery, sealing: vaultKey, accountID: accountID),
            try .passkey(prfOutput: prfOutput, credentialID: KeyEnvelope.randomBytes(20), prfSalt: KeyEnvelope.randomBytes(32), sealing: vaultKey, accountID: accountID),
        ],
        blobs: zip([v1, v2], blobContents).map { .init(blob: $0, hash: $0.head.hash, contents: $1) },
        deviceLists: [.init(list: l1, hash: l1.head.hash, contents: alone), .init(list: l2, hash: l2.head.hash, contents: both), .init(list: l3, hash: l3.head.hash, contents: s3.contents)],
        deliveries: [.init(
            delivery: try .seal(payload, to: other.id, agreementKey: other.agreement.publicKey.x963Representation, accountID: accountID, list: l2.head, from: mac.signer),
            payload: payload
        )],
        authenticator: .init(
            change: try AuthenticatorChange(authenticator, email: email, loginSecret: loginSecret, newCode: "000000", recovery: recovery, accountID: accountID, at: date.addingTimeInterval(90)),
            uri: authenticator.uri(email: email)
        ),
        rotation: .init(rotation: removed.rotation, kit: try recovery.confirm(removed.rotation, at: date.addingTimeInterval(90)), vaultKey: removed.held.vaultKey.rawRepresentation, secretKey: sheet.secretKey.text, recoveryKey: sheet.recovery.text, contents: last, devices: removed.held.list.contents)
    )
    let encoder = JSONEncoder()
    encoder.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
    try (encoder.encode(vectors) + Data("\n".utf8)).write(to: vectorsFile)
}

/// Each vector the core no longer reads as written: empty when all is well.
func vectorMismatches() -> [String] {
    var mismatches: [String] = []
    func check(_ name: String, _ body: () throws -> Bool) {
        do { if try !body() { mismatches.append(name) } } catch { mismatches.append("\(name): \(error)") }
    }
    do {
        let all = try JSONDecoder().decode(Vectors.self, from: Data(contentsOf: vectorsFile))
        let id = all.account.accountID
        let vaultKey = try VaultKey(rawRepresentation: all.keys.vaultKey, epoch: 1)
        guard let secretKey = AccountSecretKey(all.account.secretKey), let recovery = RecoveryKey(all.keys.recoveryKey) else { return ["unreadable keys"] }

        check("login secret") {
            try MasterPassword.derive(all.account.password, secretKey: secretKey, accountID: id, serverSalt: all.account.serverSalt, iterations: all.account.iterations).loginSecret == all.account.loginSecret
        }
        check("login proof") { all.account.login.isValid(accountID: id) }
        for envelope in all.envelopes {
            check("envelope \(envelope.method)") {
                let opened = switch envelope.method {
                case .password: try envelope.open(password: all.account.password, secretKey: secretKey, accountID: id, currentEpoch: 1)
                case .recoveryKey: try envelope.open(recoveryKey: recovery, accountID: id, currentEpoch: 1)
                case .passkey: try envelope.open(prfOutput: all.keys.prfOutput, accountID: id, currentEpoch: 1)
                }
                return opened.rawRepresentation == vaultKey.rawRepresentation
            }
        }

        let lists = try DeviceList.walk(all.deviceLists.map(\.list), from: nil, with: vaultKey, accountID: id)
        for (state, item) in zip(lists, all.deviceLists) {
            check("list v\(item.list.version)") { state.contents == item.contents && state.head.hash == item.hash }
        }
        // A kit already printed must go on signing as itself.
        check("the kit's key") { lists.last.map { recovery.kit(id: $0.kit.kitID) == $0.kit } ?? false }
        var head = ChainHead.start
        for item in all.blobs {
            check("blob v\(item.blob.link.version)") {
                let contents = try item.blob.open(with: vaultKey, accountID: id, lists: lists, after: head)
                head = item.blob.head
                return contents == Data(item.contents.utf8) && head.hash == item.hash
            }
        }
        for item in all.deliveries {
            check("delivery") {
                let key = try P256.KeyAgreement.PrivateKey(rawRepresentation: all.keys.recipientAgreementKey)
                guard let list = lists.first(where: { $0.head == item.delivery.list }), let sender = list.contents.managingKey(of: item.delivery.senderID) else { return false }
                return try item.delivery.open(as: all.keys.recipientID, agreementKey: key, accountID: id, senderKey: sender) == item.payload
            }
        }
        let after = all.rotation, sent = after.rotation
        let newKey = try VaultKey(rawRepresentation: after.vaultKey, epoch: 2)
        check("the vault after a removal") {
            let walked = try DeviceList.walk(all.deviceLists.map(\.list) + [sent.list], from: nil, with: newKey, accountID: id)
            return try walked.last?.contents == after.devices && sent.blob.open(with: newKey, accountID: id, lists: walked, after: head) == Data(after.contents.utf8)
        }
        check("the ways in after a removal") {
            guard let secretKey = AccountSecretKey(after.secretKey), let recovery = RecoveryKey(after.recoveryKey) else { return false }
            let byPassword = try sent.envelopes[0].open(password: all.account.password, secretKey: secretKey, accountID: id, currentEpoch: 2)
            let byKit = try sent.envelopes[1].open(recoveryKey: recovery, accountID: id, currentEpoch: 2)
            let login = try MasterPassword.derive(all.account.password, secretKey: secretKey, accountID: id, serverSalt: all.account.serverSalt, iterations: all.account.iterations).loginSecret
            return [byPassword, byKit].allSatisfy { $0.rawRepresentation == after.vaultKey } && sent.envelopes.count == 2 && login == sent.newLoginSecret && sent.loginSecret == all.account.loginSecret
        }
        check("the keys sent after a removal") {
            let key = try P256.KeyAgreement.PrivateKey(rawRepresentation: all.keys.recipientAgreementKey)
            guard let delivery = sent.deliveries.first(where: { $0.recipientID == all.keys.recipientID }), let sender = after.devices.managingKey(of: delivery.senderID) else { return false }
            let payload = try delivery.open(as: all.keys.recipientID, agreementKey: key, accountID: id, senderKey: sender)
            return payload.vaultKey == after.vaultKey && payload.secretKey == AccountSecretKey(after.secretKey)?.bytes && sent.deliveries.count == 2
        }
        check("what the kit confirms") {
            let change = all.authenticator.change
            return recovery.confirmed(sent, with: after.kit) && change.isConfirmed(by: recovery, accountID: id) && NewAuthenticator(seed: change.seed).uri(email: change.email) == all.authenticator.uri
        }
        if [all.envelopes.count, all.deviceLists.count, all.blobs.count, all.deliveries.count] != [3, 3, 2, 1] { mismatches.append("vectors missing") }
    } catch {
        mismatches.append("unreadable: \(error)")
    }
    return mismatches
}
