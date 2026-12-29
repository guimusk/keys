import CryptoKit
import Foundation

/// A device the account trusts: what it may do, its signing key (whose signatures mark what it
/// writes), its key-agreement key (to receive keys when paired or when the vault key rotates), and
/// who added it.
public struct DeviceRecord: Codable, Equatable, Hashable, Sendable {
    /// Names are capped in UTF-8 bytes (a single character can weigh any number of bytes).
    public static let maximumNameBytes = 128

    /// What a device may do. A role this version doesn't know makes the list unreadable, rather
    /// than a device trusted with who knows what. So a new role comes with a new
    /// `DeviceList.format`: older apps then say they need updating, and don't take the list for one
    /// to go around (`AccountReading`).
    public enum Role: String, Codable, Sendable {
        /// The Keys app: writes the vault, and says who else may (the device lists, the keys sent).
        case app
        /// A browser: writes the vault, and nothing else. Its code comes from a server each time.
        case browser
    }

    public var deviceID: UUID
    public var role: Role
    /// Shown to the person; the app displays it sanitized (no control or bidi characters).
    public var name: String
    /// P256 signing public key, X9.63.
    public var signingKey: Data
    /// P256 key-agreement public key, X9.63.
    public var agreementKey: Data
    public var addedAtMillis: Int64
    /// The device that signed the list it came in with (itself, for the first), or the kit.
    public var addedBy: UUID

    public init(deviceID: UUID, role: Role = .app, name: String, signingKey: P256.Signing.PublicKey, agreementKey: P256.KeyAgreement.PublicKey, addedAt: Date = Date(), addedBy: UUID) {
        self.deviceID = deviceID
        self.role = role
        self.name = Self.bounded(name)
        self.signingKey = signingKey.x963Representation
        self.agreementKey = agreementKey.x963Representation
        addedAtMillis = Int64((addedAt.timeIntervalSince1970 * 1000).rounded(.down))
        self.addedBy = addedBy
    }

    /// `name`, cut at a whole character so it fits the cap.
    static func bounded(_ name: String) -> String {
        var bounded = ""
        for character in name {
            guard bounded.utf8.count + character.utf8.count <= maximumNameBytes else { break }
            bounded.append(character)
        }
        return bounded
    }

    /// What makes a device the same device: its id, its role and both its keys. Swapping a key under
    /// the same id is a removal plus an addition, and needs a rotation like any removal.
    var identity: String { "\(deviceID.uuidString.lowercased())|\(role.rawValue)|\(signingKey.base64EncodedString())|\(agreementKey.base64EncodedString())" }

    /// Whether this is the device with these keys.
    func matches(_ deviceID: UUID, signingKey: Data, agreementKey: Data) -> Bool {
        self.deviceID == deviceID && self.signingKey == signingKey && self.agreementKey == agreementKey
    }
}

/// The recovery kit in use, as the device lists name it: who the printed recovery key is, once
/// it signs. It is no device. It writes no version of the vault and sends no keys: all it can sign
/// that a device takes is a list that adds one device, so whoever lost every Mac gets a new one
/// trusted, and every device sees that the kit was used. To the server alone it can also stand in
/// for a lost authenticator (`RecoveryKey.confirm`, `AuthenticatorChange`).
///
/// The kit is replaced with the vault key, and only then: a kit lost or seen by a device removed
/// neither opens nor signs what comes after, and the kit in hand opens the newest key or none (a
/// server can't pass an old one off on it).
public struct RecoveryKit: Codable, Equatable, Hashable, Sendable {
    public var kitID: UUID
    /// P256 signing public key, X9.63 (`RecoveryKey.signingKey`).
    public var signingKey: Data
}

extension RecoveryKey {
    /// This key as a new kit, for the account's first list or a rotation.
    public func kit(id: UUID = UUID()) -> RecoveryKit {
        RecoveryKit(kitID: id, signingKey: signingKey.publicKey.x963Representation)
    }

    /// Signs as `kit` (what it signs is refused if this isn't its key).
    func signer(as kit: RecoveryKit) -> DeviceSigner {
        DeviceSigner(deviceID: kit.kitID, softwareKey: signingKey)
    }
}

/// A vault key of an earlier epoch, kept in the device list so a device holding the newest key can
/// still read what was sealed before a rotation (and a device paired after one can walk the chain).
/// Each rotation carries every earlier one forward and adds the epoch it leaves.
public struct RetiredKey: Codable, Equatable, Hashable, Sendable {
    public var epoch: UInt32
    public var key: Data

    public init(epoch: UInt32, key: Data) {
        self.epoch = epoch
        self.key = key
    }

    public init(_ vaultKey: VaultKey) {
        self.init(epoch: vaultKey.epoch, key: vaultKey.rawRepresentation)
    }
}

/// What a device list says, once opened: the devices trusted, and the keys of earlier epochs.
public struct DeviceListContents: Codable, Equatable, Sendable {
    public var devices: [DeviceRecord]
    public var retiredKeys: [RetiredKey]

    public init(devices: [DeviceRecord], retiredKeys: [RetiredKey] = []) {
        self.devices = devices
        self.retiredKeys = retiredKeys
    }

    /// The signing key of a device listed, or nil: whose versions of the vault count.
    public func signingKey(of deviceID: UUID) -> P256.Signing.PublicKey? {
        devices.first { $0.deviceID == deviceID }.flatMap { try? P256.Signing.PublicKey(x963Representation: $0.signingKey) }
    }

    /// The same, for what only an app may sign: the device lists and the keys sent to a device.
    func managingKey(of deviceID: UUID) -> P256.Signing.PublicKey? {
        devices.contains { $0.deviceID == deviceID && $0.role == .app } ? signingKey(of: deviceID) : nil
    }

    /// The vault key of `epoch`, from the retired keys (or nil).
    public func retiredKey(epoch: UInt32) -> VaultKey? {
        retiredKeys.first { $0.epoch == epoch }.flatMap { try? VaultKey(rawRepresentation: $0.key, epoch: $0.epoch) }
    }

    /// Ids, keys and names in bounds; no id or key twice, the kit's included; every key a valid
    /// P256 point; retired keys of earlier epochs only, each once, oldest first.
    func validate(epoch: UInt32, kit: RecoveryKit, limits: DeviceList.Limits) throws {
        guard !devices.isEmpty, devices.count <= limits.devices, (try? P256.Signing.PublicKey(x963Representation: kit.signingKey)) != nil else { throw KeysCore.Failure.unknownFormat }
        guard Set(devices.map(\.deviceID) + [kit.kitID]).count == devices.count + 1,
              Set(devices.map(\.signingKey) + [kit.signingKey]).count == devices.count + 1,
              Set(devices.map(\.agreementKey)).count == devices.count else { throw KeysCore.Failure.unknownFormat }
        for device in devices {
            guard device.name.utf8.count <= DeviceRecord.maximumNameBytes,
                  (try? P256.Signing.PublicKey(x963Representation: device.signingKey)) != nil,
                  (try? P256.KeyAgreement.PublicKey(x963Representation: device.agreementKey)) != nil else { throw KeysCore.Failure.unknownFormat }
        }
        guard zip(retiredKeys, retiredKeys.dropFirst()).allSatisfy({ $0.epoch < $1.epoch }),
              retiredKeys.allSatisfy({ $0.key.count == 32 && $0.epoch < epoch }) else { throw KeysCore.Failure.unknownFormat }
    }
}

/// A device list as the server stores it: sealed under the vault key (which the server lacks, so
/// it can neither read nor forge one), signed by a device already trusted, and chained like the
/// vault's versions, whose newest it names (see `VaultLink`). Removing a device (or changing one's
/// keys) requires the next key epoch, so what's written after it left is sealed under a key it
/// never had. The recovery kit can sign one too, only to add a device (see `RecoveryKit`).
///
/// A device reads lists only through `AccountReading.read`, or `walk` for the lists alone (or
/// `open`, one at a time, under the key it holds), so where it ends up is always a list sealed under its own key: as long as that key is the current
/// one, someone holding only an earlier key (a removed device) can't make it stop at a list of its
/// own. A key that came from the newest kit is always the current one, and so is one a password
/// envelope opened with the newest secret key: both change with it (`KeyRotation`). What a passkey
/// gives never changes, so its envelope opens only for a device that already holds a list.
public struct DeviceList: Codable, Equatable, Sendable {
    public static let format = CloudFormat(.devices)
    /// The most a list may name and weigh sealed: far more than anyone needs, far below what would
    /// hurt. One signed by the recovery kit may go past what a device's may, or a stolen Mac could
    /// fill the list and leave no room for the one that is to replace it.
    struct Limits {
        let devices: Int
        let sealed: Int
        static let device = Limits(devices: 1000, sealed: 1 << 20)
        static let kit = Limits(devices: 1001, sealed: 5 << 18)
    }

    public var format = DeviceList.format
    public var accountID: UUID
    public var version: UInt64
    public var previousHash: Data
    public var keyEpoch: UInt32
    /// The vault's newest version when this was written (`start` before any): those after it name
    /// this list or a later one, and a new device reads the vault from it.
    public var vault: ChainHead
    /// The recovery kit in use. In the clear, so the server too can tell what the kit signed.
    public var kit: RecoveryKit
    /// A device of the list before this one (of this one, for the first), or its kit.
    public var signerID: UUID
    public var sealed: Data
    public var signature: Data

    var header: Data {
        Data("\(format)|\(accountID.uuidString.lowercased())|\(version)|\(previousHash.base64EncodedString())|\(keyEpoch)|\(vault.text)|\(kit.kitID.uuidString.lowercased())|\(kit.signingKey.base64EncodedString())|\(signerID.uuidString.lowercased())".utf8)
    }

    var signedBytes: Data { KeysCore.signedBytes(header, sealing: sealed) }

    public var head: ChainHead { ChainHead(version: version, hash: Data(SHA256.hash(data: signedBytes)), epoch: keyEpoch) }

    /// What a device keeps of a list it accepted: where its chain stood, the vault version it was
    /// written at, the kit in use, what it said, and its format: nothing after it may be in an
    /// earlier one (`CloudFormat`). That comes first, so an app put back to a version too old for it
    /// can't read this and knows why (`newerFormat`), instead of going on from it or starting over.
    public struct State: Codable, Equatable, Sendable {
        public let format: CloudFormat
        public let head: ChainHead
        public let vault: ChainHead
        public let kit: RecoveryKit
        public let contents: DeviceListContents

        init(format: CloudFormat, head: ChainHead, vault: ChainHead, kit: RecoveryKit, contents: DeviceListContents) {
            self.format = format
            self.head = head
            self.vault = vault
            self.kit = kit
            self.contents = contents
        }
    }

    /// Writes `contents` as the list after `previous` (nil for the account's first list), at
    /// `vault`, the newest version of the vault, signed by `signer`, who must be in `previous` (or,
    /// for the first, in `contents`). A rotation (the next epoch) must carry the earlier retired
    /// keys and add the previous epoch's. It and the first list take a `newKit`; any other keeps
    /// the one there is. (The server takes a rotation's list only with the rest of it:
    /// `KeyRotation`.)
    public static func write(_ contents: DeviceListContents, with vaultKey: VaultKey, accountID: UUID, after previous: State?, vault: ChainHead, newKit: RecoveryKit? = nil, signer: DeviceSigner) throws -> DeviceList {
        let parent = previous?.head ?? .start
        guard parent.version < UInt64.max, let kit = newKit ?? previous?.kit else { throw KeysCore.Failure.unknownFormat }
        var list = DeviceList(
            accountID: accountID, version: parent.version + 1, previousHash: parent.hash, keyEpoch: vaultKey.epoch,
            vault: vault, kit: kit, signerID: signer.deviceID, sealed: Data(), signature: Data()
        )
        list.sealed = try CloudSeal.seal(CanonicalJSON.write(contents), using: vaultKey.key, authenticating: list.header)
        list.signature = try signer.sign(list.signedBytes, for: .deviceList)
        // What a reader would refuse, the writer refuses first.
        _ = try list.open(with: vaultKey, accountID: accountID, after: previous)
        return list
    }

    /// The list that gets `device` trusted with the recovery kit alone, when no device already
    /// trusted is at hand: the one after `previous`, the newest (read from the first with the
    /// vault key the kit opened), the same but for `device`. Devices lost are removed afterwards,
    /// by this one.
    public static func adding(_ device: DeviceRecord, with recovery: RecoveryKey, vaultKey: VaultKey, accountID: UUID, after previous: State, vault: ChainHead) throws -> DeviceList {
        var contents = previous.contents, device = device
        device.addedBy = previous.kit.kitID
        contents.devices.append(device)
        return try write(contents, with: vaultKey, accountID: accountID, after: previous, vault: vault, signer: recovery.signer(as: previous.kit))
    }

    /// The next list, under the key this device holds: this account's, the next link of the chain
    /// it holds (`previous`; nil only for the account's first list), signed by an app the
    /// previous list trusted, or by its kit (checked before anything is decrypted or decoded), at
    /// the same epoch or the next one (the next at least when a device left or changed keys). A
    /// list under an earlier epoch than the key held is refused here; `walk` reads those.
    public func open(with vaultKey: VaultKey, accountID expected: UUID, after previous: State?) throws -> State {
        try open(with: vaultKey, accountID: expected, after: previous, retired: nil)
    }

    /// `open`, reading a list under an earlier epoch with the matching key from `retired` (the
    /// contents of a list already authenticated under the key held).
    func open(with vaultKey: VaultKey, accountID expected: UUID, after previous: State?, retired: DeviceListContents?) throws -> State {
        try checkShape()
        guard accountID == expected else { throw KeysCore.Failure.cannotOpen }
        let known = previous?.head ?? .start
        if version < known.version { throw KeysCore.Failure.rolledBack }
        if version == known.version {
            guard let previous, head.hash == known.hash else { throw KeysCore.Failure.forked }
            return previous
        }
        guard version == known.version + 1 else { throw KeysCore.Failure.missingVersions }
        guard previousHash == known.hash else { throw KeysCore.Failure.forked }
        if keyEpoch < known.epoch { throw KeysCore.Failure.rolledBack }
        // The format never goes back either, and goes up only with the key: what is left in the one
        // before (an envelope, say) then opens nothing that comes after.
        if let previous, format != previous.format {
            if format.number < previous.format.number { throw KeysCore.Failure.rolledBack }
            if keyEpoch == known.epoch { throw KeysCore.Failure.rotationRequired }
        }
        // One step at a time: a jump would let a device push the epoch out of reach.
        guard previous == nil ? keyEpoch >= 1 : keyEpoch <= known.epoch + 1 else { throw KeysCore.Failure.unknownFormat }
        // The vault moves forward between lists, or not at all; the first list comes before any
        // version. What it had reached was under the list before this one, or an earlier one.
        let vaultKnown = previous?.vault ?? .start
        if vault.version < vaultKnown.version || vault.epoch < vaultKnown.epoch { throw KeysCore.Failure.rolledBack }
        if vault.version == vaultKnown.version, vault != vaultKnown { throw KeysCore.Failure.forked }
        guard previous == nil ? vault == .start : vault.epoch <= known.epoch else { throw KeysCore.Failure.unknownFormat }

        // A new key comes with a new kit, and a new kit with a new key: the old one opens the old.
        if let previous {
            if keyEpoch == known.epoch, kit != previous.kit { throw KeysCore.Failure.rotationRequired }
            if keyEpoch != known.epoch, kit.signingKey == previous.kit.signingKey { throw KeysCore.Failure.unknownFormat }
        }

        // A list after the first: its signer is checked before anything is opened or decoded.
        let byKit = signerID == previous?.kit.kitID
        if let previous {
            let kitKey = try? P256.Signing.PublicKey(x963Representation: previous.kit.signingKey)
            guard let signerKey = byKit ? kitKey : previous.contents.managingKey(of: signerID),
                  DeviceSigner.verify(signature, of: signedBytes, for: .deviceList, by: signerKey) else { throw KeysCore.Failure.untrustedSignature }
        }

        let key: VaultKey
        if keyEpoch == vaultKey.epoch {
            key = vaultKey
        } else if keyEpoch < vaultKey.epoch, let older = retired?.retiredKey(epoch: keyEpoch) {
            key = older
        } else if keyEpoch < vaultKey.epoch {
            throw KeysCore.Failure.rolledBack
        } else {
            throw KeysCore.Failure.cannotOpen
        }
        let contents = try decrypt(with: key)

        if let previous {
            // A device dropped, or its keys changed, keeps what it had: what comes after must be
            // under the next epoch.
            let before = Set(previous.contents.devices.map(\.identity))
            let after = Set(contents.devices.map(\.identity))
            if !before.subtracting(after).isEmpty, keyEpoch != known.epoch + 1 { throw KeysCore.Failure.rotationRequired }
            // The kit adds one app to the list as it was, and does nothing else. (Compared as written:
            // Swift takes two spellings of an accent for one name, and the web vault doesn't.)
            if byKit {
                guard keyEpoch == known.epoch, try CanonicalJSON.write(Array(contents.devices.dropLast())) == CanonicalJSON.write(previous.contents.devices),
                      contents.devices.last?.role == .app else { throw KeysCore.Failure.untrustedSignature }
            }
            // Retired keys only ever grow, by the epoch just left, so the newest list holds them all.
            let had = Set(previous.contents.retiredKeys), has = Set(contents.retiredKeys)
            if keyEpoch == known.epoch {
                guard has == had else { throw KeysCore.Failure.unknownFormat }
            } else {
                guard had.isSubset(of: has), has.count == had.count + 1,
                      has.subtracting(had).first?.epoch == known.epoch else { throw KeysCore.Failure.unknownFormat }
            }
        } else {
            // The first list: by a device it lists itself.
            guard let signerKey = contents.managingKey(of: signerID),
                  DeviceSigner.verify(signature, of: signedBytes, for: .deviceList, by: signerKey) else { throw KeysCore.Failure.untrustedSignature }
        }
        // Who added a device, and when, is said once, by whoever signed it in: the person is shown it.
        let listed = Dictionary(uniqueKeysWithValues: (previous?.contents.devices ?? []).map { ($0.identity, $0) })
        for device in contents.devices {
            let before = listed[device.identity]
            guard device.addedBy == before?.addedBy ?? signerID,
                  device.addedAtMillis == before?.addedAtMillis ?? device.addedAtMillis else { throw KeysCore.Failure.unknownFormat }
        }
        return State(format: format, head: head, vault: vault, kit: kit, contents: contents)
    }

    private var limits: Limits { signerID == kit.kitID ? .kit : .device }

    private func checkShape() throws {
        try format.check(.devices)
        guard previousHash.count == 32, vault.hash.count == 32, kit.signingKey.count == 65, sealed.count <= limits.sealed else { throw KeysCore.Failure.unknownFormat }
    }

    /// Reads `lists` (consecutive, oldest first) after `start` (nil: from the account's first
    /// list, as a device that got the vault key by password or recovery kit does), with the key
    /// this device holds. The last list must be sealed under exactly that key: only devices holding
    /// it could have written it, and since each list names the hash of the one before, it vouches
    /// for the whole chain behind it, whose earlier epochs open with the keys it retired. Someone
    /// holding only an older key can't make a device stop short at a list of its own, as long as
    /// the key held is the current one (see the note on `DeviceList`). Returns each list accepted,
    /// `start` first: what the vault's versions are checked against (`VaultLink.verify`), the last
    /// being the one in force. One refused anywhere stops it all (`AccountReading` reads up to there).
    public static func walk(_ lists: [DeviceList], from start: State?, with vaultKey: VaultKey, accountID: UUID) throws -> [State] {
        guard let last = lists.last else {
            guard let start, start.head.epoch == vaultKey.epoch else { throw KeysCore.Failure.rolledBack }
            return [start]
        }
        try last.checkShape()
        guard last.accountID == accountID else { throw KeysCore.Failure.unknownFormat }
        if last.keyEpoch < vaultKey.epoch { throw KeysCore.Failure.rolledBack }
        guard last.keyEpoch == vaultKey.epoch else { throw KeysCore.Failure.cannotOpen }
        let newest = try last.decrypt(with: vaultKey)
        var states = start.map { [$0] } ?? []
        for list in lists {
            let state = try list.open(with: vaultKey, accountID: accountID, after: states.last, retired: newest)
            // (The list already held, sent again, is the same one.)
            if state != states.last { states.append(state) }
        }
        guard states.last?.head == last.head else { throw KeysCore.Failure.forked }
        return states
    }

    /// What opens the lists of earlier epochs among `lists`: the keys kept by the first under
    /// `vaultKey`, which replaced the last of them. Its own turn to be checked comes with the rest:
    /// until then its keys only open what is checked in turn too.
    static func retired(in lists: [DeviceList], with vaultKey: VaultKey) -> DeviceListContents? {
        lists.first { $0.keyEpoch == vaultKey.epoch && (try? $0.checkShape()) != nil }.flatMap { try? $0.decrypt(with: vaultKey) }
    }

    /// The list a pairing delivery names: trusted because the delivery (whose sender the person
    /// confirmed with the code) names its head, so a new device starts from it with no chain of
    /// its own. Reached only through `NewDeviceSession`, which also checks that it lists both
    /// devices.
    func openAnchored(at anchor: ChainHead, with vaultKey: VaultKey, accountID expected: UUID) throws -> State {
        try checkShape()
        guard accountID == expected else { throw KeysCore.Failure.unknownFormat }
        guard head == anchor, keyEpoch == vaultKey.epoch else { throw KeysCore.Failure.forked }
        let contents = try decrypt(with: vaultKey)
        guard let signerKey = contents.managingKey(of: signerID),
              DeviceSigner.verify(signature, of: signedBytes, for: .deviceList, by: signerKey) else { throw KeysCore.Failure.untrustedSignature }
        return State(format: format, head: head, vault: vault, kit: kit, contents: contents)
    }

    private func decrypt(with key: VaultKey) throws -> DeviceListContents {
        let contents: DeviceListContents
        do {
            let data = try CloudSeal.open(sealed, using: key.key, authenticating: header)
            contents = try CanonicalJSON.read(DeviceListContents.self, from: data)
        } catch {
            throw KeysCore.Failure.cannotOpen
        }
        try contents.validate(epoch: keyEpoch, kit: kit, limits: limits)
        return contents
    }

    /// What a device that stays receives when the keys change (`KeyRotation`), the one that wrote
    /// it included if it stopped before hearing back: the delivery, and the lists from the one
    /// after `current` to the one the delivery names, read with the new key. The new key must be
    /// newer than the one held (an old delivery replayed is refused); the list reached must be the
    /// delivery's, keep the key held among its retired keys, list this device with its own keys,
    /// and list the sender, whose signature on the delivery is checked against it (so a rotation
    /// by a device added since `current` is taken too). Nothing received is used before that
    /// signature checks out. An app must get the new secret key as well, or it could never sign in
    /// again.
    public static func receiveRotation(_ delivery: KeyDelivery, lists: [DeviceList], from current: State, holding held: VaultKey, as me: DeviceSigner, agreementKey: P256.KeyAgreement.PrivateKey, accountID: UUID) throws -> (vaultKey: VaultKey, secretKey: AccountSecretKey?, lists: [State]) {
        guard delivery.list.epoch > held.epoch, delivery.list.version > current.head.version else { throw KeysCore.Failure.rolledBack }
        guard lists.last?.head == delivery.list else { throw KeysCore.Failure.forked }
        let payload = try delivery.openUnverified(as: me.deviceID, agreementKey: agreementKey, accountID: accountID)
        let vaultKey = try VaultKey(rawRepresentation: payload.vaultKey, epoch: payload.keyEpoch)
        let states = try walk(lists, from: current, with: vaultKey, accountID: accountID)
        guard let state = states.last, state.head == delivery.list,
              let senderKey = state.contents.managingKey(of: delivery.senderID),
              DeviceSigner.verify(delivery.signature, of: delivery.signedBytes, for: .keyDelivery, by: senderKey),
              let mine = state.contents.devices.first(where: { $0.matches(me.deviceID, signingKey: me.publicKey.x963Representation, agreementKey: agreementKey.publicKey.x963Representation) })
        else { throw KeysCore.Failure.untrustedSignature }
        let secretKey = payload.secretKey.flatMap(AccountSecretKey.init(bytes:))
        guard mine.role == .browser || secretKey != nil else { throw KeysCore.Failure.unknownFormat }
        // The rotation kept the key it replaced, so whoever walks later can read what came before.
        if held.epoch == current.head.epoch, state.contents.retiredKey(epoch: held.epoch)?.rawRepresentation != held.rawRepresentation {
            throw KeysCore.Failure.unknownFormat
        }
        return (vaultKey, secretKey, states)
    }
}

// MARK: Delivering keys to one device

/// Keys sent to one listed device, readable only by it: sealed to its key-agreement key with an
/// ephemeral key (ECDH, HKDF, AES-256-GCM), signed by the sending device, and bound to the
/// account and to the device list (head) that lists the recipient. Used when pairing and when the
/// keys change (`KeyRotation`, to each device that stays): the vault key and, except to a browser,
/// the account secret key. The server relays it and learns nothing.
public struct KeyDelivery: Codable, Equatable, Sendable {
    public static let format = CloudFormat(.delivery)

    public var format = KeyDelivery.format
    public var accountID: UUID
    public var recipientID: UUID
    public var senderID: UUID
    /// The device list (as written with the recipient in it) the recipient checks itself against.
    public var list: ChainHead
    /// X9.63, 65 bytes.
    public var ephemeralKey: Data
    public var sealed: Data
    public var signature: Data

    public struct Payload: Codable, Equatable, Sendable {
        public var secretKey: Data?
        public var vaultKey: Data
        public var keyEpoch: UInt32

        public init(secretKey: AccountSecretKey?, vaultKey: VaultKey) {
            self.secretKey = secretKey?.bytes
            self.vaultKey = vaultKey.rawRepresentation
            keyEpoch = vaultKey.epoch
        }
    }

    var bound: Data {
        Data("\(format)|\(accountID.uuidString.lowercased())|\(recipientID.uuidString.lowercased())|\(senderID.uuidString.lowercased())|\(list.text)|".utf8) + ephemeralKey
    }

    var signedBytes: Data { KeysCore.signedBytes(bound, sealing: sealed) }

    /// Seals keys for `recipient` (its agreement key), from `sender`, with `ephemeral` (a fresh
    /// one per delivery; for pairing, the one whose public half went into the confirmation code).
    public static func seal(_ payload: Payload, to recipient: UUID, agreementKey: Data, accountID: UUID, list: ChainHead, from sender: DeviceSigner, ephemeral: P256.KeyAgreement.PrivateKey = P256.KeyAgreement.PrivateKey()) throws -> KeyDelivery {
        guard let recipientKey = try? P256.KeyAgreement.PublicKey(x963Representation: agreementKey), payload.keyEpoch == list.epoch else { throw KeysCore.Failure.unknownFormat }
        var delivery = KeyDelivery(accountID: accountID, recipientID: recipient, senderID: sender.deviceID, list: list, ephemeralKey: ephemeral.publicKey.x963Representation, sealed: Data(), signature: Data())
        let key = try Self.key(ephemeral.sharedSecretFromKeyAgreement(with: recipientKey), delivery.bound)
        delivery.sealed = try CloudSeal.seal(CanonicalJSON.write(payload), using: key, authenticating: delivery.bound)
        delivery.signature = try sender.sign(delivery.signedBytes, for: .keyDelivery)
        return delivery
    }

    /// The payload, on the recipient, once the delivery is to it, for this account, signed by
    /// `senderKey`, and opens with its agreement key. Who `senderKey` is decides everything: use
    /// `NewDeviceSession.finish` when pairing and `DeviceList.receiveRotation` on a rotation.
    func open(as recipient: UUID, agreementKey: P256.KeyAgreement.PrivateKey, accountID expected: UUID, senderKey: P256.Signing.PublicKey) throws -> Payload {
        try checkShape(as: recipient, accountID: expected)
        guard DeviceSigner.verify(signature, of: signedBytes, for: .keyDelivery, by: senderKey) else { throw KeysCore.Failure.untrustedSignature }
        return try openUnverified(as: recipient, agreementKey: agreementKey, accountID: expected)
    }

    private func checkShape(as recipient: UUID, accountID expected: UUID) throws {
        try format.check(.delivery)
        guard ephemeralKey.count == 65, list.hash.count == 32, sealed.count <= 4096 else { throw KeysCore.Failure.unknownFormat }
        guard accountID == expected, recipientID == recipient else { throw KeysCore.Failure.cannotOpen }
    }

    /// The payload before the signature is checked: only for `receiveRotation`, which learns who
    /// may sign from the lists the payload's key opens, and checks it before using anything.
    func openUnverified(as recipient: UUID, agreementKey: P256.KeyAgreement.PrivateKey, accountID expected: UUID) throws -> Payload {
        try checkShape(as: recipient, accountID: expected)
        guard let ephemeral = try? P256.KeyAgreement.PublicKey(x963Representation: ephemeralKey) else { throw KeysCore.Failure.unknownFormat }
        do {
            let key = try Self.key(agreementKey.sharedSecretFromKeyAgreement(with: ephemeral), bound)
            let payload = try CanonicalJSON.read(Payload.self, from: CloudSeal.open(sealed, using: key, authenticating: bound))
            guard payload.vaultKey.count == 32, payload.secretKey.map({ $0.count == 16 }) ?? true, payload.keyEpoch == list.epoch else { throw KeysCore.Failure.unknownFormat }
            return payload
        } catch {
            throw KeysCore.Failure.cannotOpen
        }
    }

    static func key(_ secret: SharedSecret, _ bound: Data) throws -> SymmetricKey {
        secret.hkdfDerivedSymmetricKey(using: SHA256.self, salt: Data(SHA256.hash(data: bound)), sharedInfo: Data("keys-cloud/key-delivery/2".utf8), outputByteCount: 32)
    }
}

// MARK: Pairing

/// What a new device offers to be added: its id and name, its two public keys, and a nonce. It is
/// first sent only as a commitment (its digest), revealed after the trusted device's challenge, so
/// no one relaying it can steer the confirmation code.
public struct PairingRequest: Codable, Equatable, Sendable {
    public var deviceID: UUID
    public var name: String
    public var signingKey: Data
    public var agreementKey: Data
    public var nonce: Data

    public init(deviceID: UUID, name: String, signingKey: P256.Signing.PublicKey, agreementKey: P256.KeyAgreement.PublicKey) {
        self.deviceID = deviceID
        self.name = DeviceRecord.bounded(name)
        self.signingKey = signingKey.x963Representation
        self.agreementKey = agreementKey.x963Representation
        nonce = KeyEnvelope.randomBytes(32)
    }

    /// The request's identity, and its commitment: every field, length-prefixed.
    public var digest: Data {
        Data(SHA256.hash(data: lengthPrefixed(Data("keys-cloud/pairing-request/1".utf8), [Data(deviceID.uuidString.lowercased().utf8), Data(name.utf8), signingKey, agreementKey, nonce])))
    }

    /// The record the paired device goes into the list as.
    public func record(addedBy: UUID, at date: Date = Date()) throws -> DeviceRecord {
        guard nonce.count == 32,
              let signing = try? P256.Signing.PublicKey(x963Representation: signingKey),
              let agreement = try? P256.KeyAgreement.PublicKey(x963Representation: agreementKey) else { throw KeysCore.Failure.unknownFormat }
        return DeviceRecord(deviceID: deviceID, name: name, signingKey: signing, agreementKey: agreement, addedAt: date, addedBy: addedBy)
    }
}

/// The trusted device's answer to a commitment, sent before the request is revealed: a random
/// challenge, its signing key and id (whose signature the new device will check on the keys sent
/// later), the ephemeral key it will seal them with, and the account. The account's format comes
/// first: a new device whose app is too old for it stops here and says so (`newerFormat`), before it
/// is in any list.
public struct PairingChallenge: Codable, Equatable, Sendable {
    public static let format = CloudFormat(.pairing)

    public var format = PairingChallenge.format
    public var commitment: Data
    public var challenge: Data
    public var senderID: UUID
    public var senderSigningKey: Data
    public var ephemeralKey: Data
    public var accountID: UUID

    init(commitment: Data, sender: DeviceSigner, ephemeral: P256.KeyAgreement.PrivateKey, accountID: UUID) {
        self.commitment = commitment
        challenge = KeyEnvelope.randomBytes(32)
        senderID = sender.deviceID
        senderSigningKey = sender.publicKey.x963Representation
        ephemeralKey = ephemeral.publicKey.x963Representation
        self.accountID = accountID
    }

    var isWellFormed: Bool {
        commitment.count == 32 && challenge.count == 32
            && (try? P256.Signing.PublicKey(x963Representation: senderSigningKey)) != nil
            && ephemeralKey.count == 65 && (try? P256.KeyAgreement.PublicKey(x963Representation: ephemeralKey)) != nil
    }

    /// Six digits both devices show once the request is revealed. They cover the request's nonce
    /// (secret until the reveal, and fixed by the commitment before the challenge was sent) and
    /// everything the trusted device sent (fixed before the nonce was known). A party in between
    /// must pick what it sends one side before it can compute the code that side will show, so it
    /// can't make the two sides agree except by a one-in-a-million guess per attempt, as long as
    /// each side answers once per pairing (which `NewDeviceSession` and `TrustedDeviceSession`
    /// enforce). A request that doesn't match the commitment gives no code.
    func confirmationCode(for request: PairingRequest) -> String? {
        guard request.digest == commitment, request.nonce.count == 32 else { return nil }
        return code(nonce: request.nonce)
    }

    /// The code for a given nonce: internal, so tests can play the relay that guesses it.
    func code(nonce: Data) -> String {
        let digest = SHA256.hash(data: lengthPrefixed(Data("keys-cloud/pairing-code/1".utf8), [Data(format.description.utf8), nonce, commitment, challenge, Data(senderID.uuidString.lowercased().utf8), senderSigningKey, ephemeralKey, Data(accountID.uuidString.lowercased().utf8)]))
        let value = Data(digest).prefix(4).reduce(UInt32(0)) { ($0 << 8) | UInt32($1) }
        let code = String(value % 1_000_000)
        return String(repeating: "0", count: 6 - code.count) + code
    }
}

/// The new device's side of one pairing. It makes its own request (and nonce), and each step
/// happens once: it answers one challenge (a second, even after a failure, means a new session),
/// and takes one delivery. That is what keeps a relay to a single one-in-a-million guess.
///
/// 1. send `commitment`; 2. `answer` the challenge: send the request back, show the code;
/// 3. once the person confirms both codes match, `finish` with the delivery and the list it names.
public final class NewDeviceSession {
    public let request: PairingRequest
    private let agreementKey: P256.KeyAgreement.PrivateKey
    private var challenge: PairingChallenge?
    private var ended = false

    /// A new request, with a nonce of its own: a nonce, once revealed, never serves another session.
    public init(deviceID: UUID, name: String, signingKey: P256.Signing.PublicKey, agreementKey: P256.KeyAgreement.PrivateKey) {
        request = PairingRequest(deviceID: deviceID, name: name, signingKey: signingKey, agreementKey: agreementKey.publicKey)
        self.agreementKey = agreementKey
    }

    public var commitment: Data { request.digest }

    /// The request to reveal and the code to show, for the one challenge this session answers.
    public func answer(_ challenge: PairingChallenge) throws -> (request: PairingRequest, code: String) {
        guard !ended, self.challenge == nil else { throw KeysCore.Failure.pairingEnded }
        do { try challenge.format.check(.pairing) } catch {
            ended = true
            throw error
        }
        guard challenge.isWellFormed, let code = challenge.confirmationCode(for: request) else {
            ended = true
            throw KeysCore.Failure.untrustedSignature
        }
        self.challenge = challenge
        return (request, code)
    }

    /// The keys, and the list to start from, once the codes matched: from the device that sent the
    /// challenge, sealed with its ephemeral key, for this account, naming a list that holds both
    /// devices as they presented themselves. Once, whatever the outcome.
    public func finish(_ delivery: KeyDelivery, list: DeviceList) throws -> (secretKey: AccountSecretKey, vaultKey: VaultKey, state: DeviceList.State) {
        guard !ended, let challenge else { throw KeysCore.Failure.pairingEnded }
        ended = true
        guard delivery.senderID == challenge.senderID, delivery.ephemeralKey == challenge.ephemeralKey, delivery.accountID == challenge.accountID,
              let senderKey = try? P256.Signing.PublicKey(x963Representation: challenge.senderSigningKey) else { throw KeysCore.Failure.untrustedSignature }
        let payload = try delivery.open(as: request.deviceID, agreementKey: agreementKey, accountID: challenge.accountID, senderKey: senderKey)
        guard let secretKey = payload.secretKey.flatMap(AccountSecretKey.init(bytes:)) else { throw KeysCore.Failure.unknownFormat }
        let vaultKey = try VaultKey(rawRepresentation: payload.vaultKey, epoch: payload.keyEpoch)
        let state = try list.openAnchored(at: delivery.list, with: vaultKey, accountID: challenge.accountID)
        guard state.contents.managingKey(of: challenge.senderID)?.x963Representation == challenge.senderSigningKey,
              state.contents.devices.contains(where: { $0.matches(request.deviceID, signingKey: request.signingKey, agreementKey: request.agreementKey) }) else { throw KeysCore.Failure.untrustedSignature }
        return (secretKey, vaultKey, state)
    }
}

/// The trusted device's side of one pairing, started by the person (one session per time they
/// choose to add a device; the app ignores any other commitment meanwhile, so a relay can't open
/// many and keep the one whose code happens to match). Each step happens once; a request that
/// doesn't match the commitment ends it.
///
/// 1. take the new device's commitment, send `challenge`; 2. `reveal` the request: show the code;
/// 3. once the person confirms both codes match, write the list with `record()` in it, then
/// `deliver` the keys.
public final class TrustedDeviceSession {
    public let challenge: PairingChallenge
    private let sender: DeviceSigner
    private let ephemeral = P256.KeyAgreement.PrivateKey()
    private var request: PairingRequest?
    private var ended = false

    public init(commitment: Data, sender: DeviceSigner, accountID: UUID) throws {
        guard commitment.count == 32 else { throw KeysCore.Failure.unknownFormat }
        self.sender = sender
        challenge = PairingChallenge(commitment: commitment, sender: sender, ephemeral: ephemeral, accountID: accountID)
    }

    /// The code to show for the revealed request.
    public func reveal(_ request: PairingRequest) throws -> String {
        guard !ended, self.request == nil else { throw KeysCore.Failure.pairingEnded }
        guard let code = challenge.confirmationCode(for: request), (try? request.record(addedBy: sender.deviceID)) != nil else {
            ended = true
            throw KeysCore.Failure.untrustedSignature
        }
        self.request = request
        return code
    }

    /// The new device's record, for the list.
    public func record(at date: Date = Date()) throws -> DeviceRecord {
        guard !ended, let request else { throw KeysCore.Failure.pairingEnded }
        return try request.record(addedBy: sender.deviceID, at: date)
    }

    /// The keys for the new device, bound to `list`: the list this device wrote with it and
    /// accepted (what `open` returned), under `vaultKey`. Once.
    public func deliver(secretKey: AccountSecretKey, vaultKey: VaultKey, list state: DeviceList.State) throws -> KeyDelivery {
        guard !ended, let request else { throw KeysCore.Failure.pairingEnded }
        ended = true
        guard state.head.epoch == vaultKey.epoch,
              state.contents.managingKey(of: sender.deviceID)?.x963Representation == challenge.senderSigningKey,
              state.contents.devices.contains(where: { $0.matches(request.deviceID, signingKey: request.signingKey, agreementKey: request.agreementKey) }) else { throw KeysCore.Failure.unknownFormat }
        return try KeyDelivery.seal(.init(secretKey: secretKey, vaultKey: vaultKey), to: request.deviceID, agreementKey: request.agreementKey, accountID: challenge.accountID, list: state.head, from: sender, ephemeral: ephemeral)
    }
}

/// Fields joined with a 4-byte big-endian length before each, after a label.
func lengthPrefixed(_ label: Data, _ fields: [Data]) -> Data {
    var data = label
    for field in fields {
        var length = UInt32(field.count).bigEndian
        data += Data(bytes: &length, count: 4) + field
    }
    return data
}

extension AccountSecretKey {
    public init?(bytes: Data) {
        guard bytes.count == 16 else { return nil }
        self.bytes = bytes
    }
}
