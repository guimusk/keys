import CryptoKit
import Foundation

/// The cryptography of Keys Cloud: what goes to the server, and how the devices that may read it
/// open it. The server only ever holds what this module seals; it holds no key that opens it, and
/// what it holds can't be used to test guesses at the master password (see `AccountSecretKey`).
///
/// ```
/// master password ─PBKDF2─┐
/// account secret key ─────┴─HKDF─┐
/// recovery key ───────────HKDF───┼─► wrapping key ─► opens ─► vault key (epoch n) ─► seals ─► each version
/// passkey (PRF) ──────────HKDF───┘
/// ```
///
/// Each version names the hash of the one before it, so a server can neither replay, fork nor
/// skip versions unnoticed, and the device list it was written under, and each is signed by the
/// device that wrote it. Everything is
/// CryptoKit, on macOS and iOS alike; every format says its number, so it can change later (`CloudFormat`).
public enum KeysCore {
    /// Errors that say nothing about a secret: a wrong password and a tampered file read alike.
    public enum Failure: Error, Equatable {
        /// The key doesn't open it, or it was changed since it was sealed.
        case cannotOpen
        /// Not something this module wrote, or with parameters out of bounds (too few rounds, a
        /// short salt, a key of the wrong size).
        case unknownFormat
        /// In a later format than this version reads (`CloudFormat`): the app has to be updated, and
        /// writes nothing until then.
        case newerFormat
        /// Not signed by a device the account trusts, or the signature doesn't match.
        case untrustedSignature
        /// Older than what this device already saw: the server may be replaying it.
        case rolledBack
        /// Same version number as one already seen but different content, or not following on
        /// from it: the server may be showing different histories to different devices.
        case forked
        /// Later than the next version: the versions in between have to be read first.
        case missingVersions
        /// A vault version that names a device list this device hasn't read: read the lists first.
        /// A server that says there is none is hiding a change, a device removed say.
        case missingDeviceList
        /// A device list that drops a device, or goes up to another format, without moving to a
        /// newer key epoch: the key from before would still open what comes after.
        case rotationRequired
        /// A pairing step taken twice, or after the pairing failed: start again with a new request.
        case pairingEnded
        /// A recovery sheet that is or was in force, given as a new one: a device removed may know it.
        case oldSheet
    }
}

/// The key that seals the vault's contents, and its epoch: it is replaced (with the next epoch)
/// when a device is removed or a way in may have leaked, so what someone held before stops
/// opening what comes after. Never sent anywhere unwrapped: devices keep it in their keychain, the
/// server holds only envelopes.
public struct VaultKey: Sendable {
    public let key: SymmetricKey
    public let epoch: UInt32

    /// A new random key, for a new account (epoch 1) or a rotation (the next epoch).
    public init(epoch: UInt32 = 1) {
        key = SymmetricKey(size: .bits256)
        self.epoch = epoch
    }

    public init(rawRepresentation data: Data, epoch: UInt32) throws {
        guard data.count == 32 else { throw KeysCore.Failure.unknownFormat }
        key = SymmetricKey(data: data)
        self.epoch = epoch
    }

    public var rawRepresentation: Data { key.withUnsafeBytes { Data($0) } }
}

/// Where a chain (the vault's versions, or the device lists) stands at one version, and the key
/// epoch it reached, which never goes back down the chain.
public struct ChainHead: Codable, Equatable, Sendable {
    public let version: UInt64
    /// SHA-256 of that version's signed bytes (never of its signature, which a server could rewrite).
    public let hash: Data
    public let epoch: UInt32

    public init(version: UInt64, hash: Data, epoch: UInt32) {
        self.version = version
        self.hash = hash
        self.epoch = epoch
    }

    /// Before any version: the first one names this as its parent.
    public static let start = ChainHead(version: 0, hash: Data(repeating: 0, count: 32), epoch: 0)

    /// As it goes into a header.
    var text: String { "\(version)|\(hash.base64EncodedString())|\(epoch)" }
}

extension KeysCore {
    /// What a device signs, for everything sealed: the header and the hash of what is sealed. The
    /// hash rather than the bytes, so a signature can be checked without them.
    static func signedBytes(_ header: Data, sealedHash: Data) -> Data {
        header + Data("|\(sealedHash.base64EncodedString())".utf8)
    }

    static func signedBytes(_ header: Data, sealing sealed: Data) -> Data {
        signedBytes(header, sealedHash: Data(SHA256.hash(data: sealed)))
    }
}

/// Everything about one version of the vault but its contents: which account, which version, the
/// hash of the version before (so versions form a chain), the device list it was written under,
/// which device wrote it and when, and the hash of what is sealed. The device signs exactly this,
/// so the chain can be checked from the links alone, without fetching every old vault.
///
/// The vault's versions and the device lists name each other: a version names the list in force,
/// a list names the newest version when it was written (`DeviceList.vault`). That puts both in one
/// order everyone can check, so each version has exactly one list it can name. A removed device
/// can't slip a version in after it left, even with the server's help, to anyone who has the list
/// that removed it; and a server that hides that list is given away by the next version, which
/// names it.
public struct VaultLink: Codable, Equatable, Sendable {
    public var format = CloudBlob.format
    public var accountID: UUID
    /// Counts up by one with each version the server accepts.
    public var version: UInt64
    /// `ChainHead.hash` of the version before.
    public var previousHash: Data
    /// The device list in force: who may write, and (its epoch) the vault key this is sealed under.
    public var list: ChainHead
    public var deviceID: UUID
    /// Milliseconds since 1970, as written by the device (its clock: shown, never trusted).
    public var createdAtMillis: Int64
    /// SHA-256 of `CloudBlob.sealed`.
    public var sealedHash: Data
    /// P256 ECDSA by the writing device, over `signedBytes` (see `DeviceSigner.Purpose`).
    public var signature: Data

    public var createdAt: Date { Date(timeIntervalSince1970: Double(createdAtMillis) / 1000) }

    /// The header as bound into the seal and the signature. A fixed text layout rather than JSON,
    /// so every platform (Swift now, the web app later) produces the same bytes; no field can
    /// contain the separator (UUIDs, decimal numbers, base64).
    var header: Data {
        Data("\(format)|\(accountID.uuidString.lowercased())|\(version)|\(previousHash.base64EncodedString())|\(list.text)|\(deviceID.uuidString.lowercased())|\(createdAtMillis)".utf8)
    }

    var signedBytes: Data { KeysCore.signedBytes(header, sealedHash: sealedHash) }

    /// Where the chain stands once this version is accepted.
    public var head: ChainHead { ChainHead(version: version, hash: Data(SHA256.hash(data: signedBytes)), epoch: list.epoch) }

    /// Checks that this version is this account's and the next link of the chain this device holds
    /// (`known`): the same version again only if it is the very same, otherwise exactly the one
    /// after, naming the list that was in force and signed by a device in it. `lists` are the ones
    /// this device accepted, oldest first (what `DeviceList.walk` returns): all of them, or from
    /// the newest one that names `known` or an earlier version. It decrypts nothing, so a device
    /// catching up walks versions sealed under keys it no longer holds. A new device starts from
    /// the version its newest list names. Returns where the chain stands after it.
    @discardableResult
    public func verify(accountID expected: UUID, lists: [DeviceList.State], after known: ChainHead) throws -> ChainHead {
        try format.check(.blob)
        guard previousHash.count == 32, sealedHash.count == 32 else { throw KeysCore.Failure.unknownFormat }
        guard accountID == expected else { throw KeysCore.Failure.cannotOpen }
        if version < known.version { throw KeysCore.Failure.rolledBack }
        let head = head
        // The lists and the versions must tell one history: what a list names is what is here.
        for named in lists.map(\.vault) {
            if named.version == known.version, named != known { throw KeysCore.Failure.forked }
            if named.version == version, named != head { throw KeysCore.Failure.forked }
        }
        if version == known.version {
            guard head == known else { throw KeysCore.Failure.forked }
            return known
        }
        guard version == known.version + 1 else { throw KeysCore.Failure.missingVersions }
        guard previousHash == known.hash else { throw KeysCore.Failure.forked }

        guard let newest = lists.last, list.version <= newest.head.version,
              let inForce = lists.last(where: { $0.vault.version < version }) else { throw KeysCore.Failure.missingDeviceList }
        // An older one was already replaced: only someone who left, or hasn't heard, names it.
        if list.version < inForce.head.version { throw KeysCore.Failure.rolledBack }
        guard list == inForce.head else { throw KeysCore.Failure.forked }
        // In the format of its list, and no other.
        if format.number < inForce.format.number { throw KeysCore.Failure.rolledBack }
        guard format.number == inForce.format.number else { throw KeysCore.Failure.unknownFormat }
        guard let writer = inForce.contents.signingKey(of: deviceID),
              DeviceSigner.verify(signature, of: signedBytes, for: .blob, by: writer) else { throw KeysCore.Failure.untrustedSignature }
        return head
    }
}

/// One version of the vault as the server stores it: its link, and the contents sealed with the
/// vault key, the link's header authenticated with them.
public struct CloudBlob: Codable, Equatable, Sendable {
    public static let format = CloudFormat(.blob)
    /// Contents are padded to a multiple of this, so the size seen says little about the vault.
    static let paddingBlock = 4096

    public var link: VaultLink
    /// AES-256-GCM (`CloudSeal`): nonce, ciphertext and tag, over the padded contents.
    public var sealed: Data

    /// Where the chain stands once this version is accepted.
    public var head: ChainHead { link.head }

    /// Seals `contents` (the vault, as `CanonicalJSON`) as the version after `parent`, written by
    /// `device` under `list`, the newest list it accepted, with that list's vault key.
    public static func seal(_ contents: Data, with vaultKey: VaultKey, accountID: UUID, under list: DeviceList.State, after parent: ChainHead, device: DeviceSigner, at date: Date = Date()) throws -> CloudBlob {
        guard parent.version < UInt64.max else { throw KeysCore.Failure.unknownFormat }
        // Under the key in force: a retired one stays retired.
        if vaultKey.epoch < list.head.epoch { throw KeysCore.Failure.rolledBack }
        guard vaultKey.epoch == list.head.epoch else { throw KeysCore.Failure.missingDeviceList }
        // The list was written with a later version in hand: read that far first.
        guard parent.version >= list.vault.version else { throw KeysCore.Failure.missingVersions }
        try CanonicalJSON.check(contents)
        var link = VaultLink(
            accountID: accountID, version: parent.version + 1, previousHash: parent.hash, list: list.head,
            deviceID: device.deviceID, createdAtMillis: Int64((date.timeIntervalSince1970 * 1000).rounded(.down)),
            sealedHash: Data(), signature: Data()
        )
        let sealed = try CloudSeal.seal(pad(contents), using: vaultKey.key, authenticating: link.header)
        link.sealedHash = Data(SHA256.hash(data: sealed))
        link.signature = try device.sign(link.signedBytes, for: .blob)
        // What a reader would refuse, the writer refuses first.
        try link.verify(accountID: accountID, lists: [list], after: parent)
        return CloudBlob(link: link, sealed: sealed)
    }

    /// The contents of the version to read: its link checked (`VaultLink.verify`), then sealed as
    /// the link says, under exactly the key held (an older epoch is a retired key: refused).
    public func open(with vaultKey: VaultKey, accountID expected: UUID, lists: [DeviceList.State], after known: ChainHead) throws -> Data {
        try link.verify(accountID: expected, lists: lists, after: known)
        if link.list.epoch < vaultKey.epoch { throw KeysCore.Failure.rolledBack }
        return try contents(with: vaultKey)
    }

    /// What is sealed, once the link is known to be good: as the link says, under exactly its key.
    fileprivate func contents(with vaultKey: VaultKey) throws -> Data {
        guard Data(SHA256.hash(data: sealed)) == link.sealedHash else { throw KeysCore.Failure.untrustedSignature }
        guard link.list.epoch == vaultKey.epoch else { throw KeysCore.Failure.cannotOpen }
        do {
            let contents = try Self.unpad(CloudSeal.open(sealed, using: vaultKey.key, authenticating: link.header))
            try CanonicalJSON.check(contents)
            return contents
        } catch {
            throw KeysCore.Failure.cannotOpen
        }
    }

    /// The length (8 bytes, big-endian), the contents, then zeros up to a whole block.
    static func pad(_ contents: Data) -> Data {
        var length = UInt64(contents.count).bigEndian
        var padded = Data(bytes: &length, count: 8) + contents
        let remainder = padded.count % paddingBlock
        if remainder != 0 { padded.append(Data(repeating: 0, count: paddingBlock - remainder)) }
        return padded
    }

    static func unpad(_ padded: Data) throws -> Data {
        guard padded.count >= 8 else { throw KeysCore.Failure.cannotOpen }
        let length = padded.prefix(8).reduce(UInt64(0)) { ($0 << 8) | UInt64($1) }
        guard length <= UInt64(padded.count - 8) else { throw KeysCore.Failure.cannotOpen }
        // A copy, so its indices start at 0 like any other Data.
        let contents = Data(padded.dropFirst(8).prefix(Int(length)))
        // Nothing hidden after them, nor a block to spare: padded as this version pads.
        guard pad(contents) == padded else { throw KeysCore.Failure.cannotOpen }
        return contents
    }
}

extension AccountState {
    /// The contents of an earlier version of the vault, to bring back what was in it: the server
    /// keeps some for a while, for when a device in the wrong hands empties the vault, or writes
    /// something that doesn't open. To bring it back is to write it again as the next version, or in
    /// the rotation that removes that device (`KeyRotation.make`).
    ///
    /// `later` is the links of every version after it, up to the one this device holds. Each names
    /// the hash of the one before, so the one held, already accepted, answers for all of them. What
    /// comes back is what was in the vault then, whoever has left since and however many times the
    /// key changed: the newest device list has the keys from before.
    public func open(_ earlier: CloudBlob, before later: [VaultLink]) throws -> Data {
        try earlier.link.format.check(.blob)
        guard earlier.link.accountID == accountID else { throw KeysCore.Failure.cannotOpen }
        guard earlier.head.version <= vault.version, vault.version - earlier.head.version == UInt64(later.count) else { throw KeysCore.Failure.missingVersions }
        var hash = vault.hash
        for link in later.reversed() {
            guard link.head.hash == hash else { throw KeysCore.Failure.forked }
            hash = link.previousHash
        }
        guard earlier.head.hash == hash else { throw KeysCore.Failure.forked }
        let epoch = earlier.link.list.epoch
        guard let key = epoch == vaultKey.epoch ? vaultKey : list.contents.retiredKey(epoch: epoch) else { throw KeysCore.Failure.cannotOpen }
        return try earlier.contents(with: key)
    }
}

/// A device's signing key, which marks what it writes. On a Mac or iPhone it lives in the Secure
/// Enclave (P256 is the curve it supports); tests use one in memory. Every signature is over a
/// purpose label first, so a signature made for one use can never pass for another (say, a server
/// asking the device to sign a login challenge shaped like a vault version).
public struct DeviceSigner: Sendable {
    public enum Purpose: String, Sendable {
        case blob = "keys-cloud/sign/blob/1"
        case deviceList = "keys-cloud/sign/device-list/1"
        case keyDelivery = "keys-cloud/sign/key-delivery/1"
        /// Signing in: proves to the server that the device holds its key (`LoginProof`).
        case login = "keys-cloud/sign/login/1"
        /// The recovery kit in place of an authenticator code (`KitConfirmation.swift`).
        case kitRotation = "keys-cloud/sign/kit-rotation/1"
        case authenticator = "keys-cloud/sign/authenticator/1"
        /// How far a device has read (`ReadReceipt`).
        case receipt = "keys-cloud/sign/receipt/1"
    }

    public let deviceID: UUID
    public let publicKey: P256.Signing.PublicKey
    private let signer: @Sendable (Data) throws -> Data

    /// A key in the Secure Enclave, which never leaves it.
    public init(deviceID: UUID, secureEnclaveKey: SecureEnclave.P256.Signing.PrivateKey) {
        self.deviceID = deviceID
        publicKey = secureEnclaveKey.publicKey
        signer = { try secureEnclaveKey.signature(for: $0).rawRepresentation }
    }

    /// A key in memory: for tests, and for platforms without a Secure Enclave.
    public init(deviceID: UUID, softwareKey: P256.Signing.PrivateKey) {
        self.deviceID = deviceID
        publicKey = softwareKey.publicKey
        signer = { try softwareKey.signature(for: $0).rawRepresentation }
    }

    public func sign(_ data: Data, for purpose: Purpose) throws -> Data {
        try signer(Self.labelled(data, purpose))
    }

    public static func verify(_ signature: Data, of data: Data, for purpose: Purpose, by publicKey: P256.Signing.PublicKey) -> Bool {
        guard let ecdsa = try? P256.Signing.ECDSASignature(rawRepresentation: signature) else { return false }
        return publicKey.isValidSignature(ecdsa, for: labelled(data, purpose))
    }

    private static func labelled(_ data: Data, _ purpose: Purpose) -> Data {
        Data(purpose.rawValue.utf8) + Data([0]) + data
    }
}

/// What a device sends when it signs in or signs up, so the server ties the session to the
/// device's signing key: the server keeps the key, and takes versions, device lists and deliveries
/// only when signed by a key it holds for the account. A stolen session token alone, without the
/// key in the device's Secure Enclave, can't write anything. The statement is bound to the account,
/// the device and the time (the server accepts a few minutes of clock drift, and each sign-in also
/// spends a one-time authenticator code).
public struct LoginProof: Codable, Equatable, Sendable {
    public var deviceID: UUID
    /// P256, X9.63.
    public var signingKey: Data
    /// Seconds since 1970.
    public var timestamp: Int64
    public var signature: Data

    public init(signer: DeviceSigner, accountID: UUID, at date: Date = Date()) throws {
        deviceID = signer.deviceID
        signingKey = signer.publicKey.x963Representation
        timestamp = Int64(date.timeIntervalSince1970.rounded(.down))
        signature = try signer.sign(Self.statement(accountID: accountID, deviceID: deviceID, timestamp: timestamp), for: .login)
    }

    static func statement(accountID: UUID, deviceID: UUID, timestamp: Int64) -> Data {
        Data("keys-cloud/login/1|\(accountID.uuidString.lowercased())|\(deviceID.uuidString.lowercased())|\(timestamp)".utf8)
    }

    /// Whether the proof is good for `accountID` (the server's check, here for the shared vectors).
    func isValid(accountID: UUID) -> Bool {
        guard let key = try? P256.Signing.PublicKey(x963Representation: signingKey) else { return false }
        return DeviceSigner.verify(signature, of: Self.statement(accountID: accountID, deviceID: deviceID, timestamp: timestamp), for: .login, by: key)
    }
}
