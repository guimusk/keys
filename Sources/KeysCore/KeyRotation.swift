import Foundation

/// What a device holds of its account: the keys, and where both chains stood when it last read them.
public struct AccountState: Sendable {
    public var accountID: UUID
    public var vaultKey: VaultKey
    public var secretKey: AccountSecretKey
    /// The device list in force.
    public var list: DeviceList.State
    /// The vault's newest version.
    public var vault: ChainHead

    public init(accountID: UUID, vaultKey: VaultKey, secretKey: AccountSecretKey, list: DeviceList.State, vault: ChainHead) {
        self.accountID = accountID
        self.vaultKey = vaultKey
        self.secretKey = secretKey
        self.list = list
        self.vault = vault
    }
}

/// The sheet the person keeps: the recovery key and the account secret key, both new. It is made
/// before the rotation that puts it in force and has to be in the person's hands before that is
/// sent: the sheet they had stops working the moment the server takes it. Until it does, that one
/// is the good one, so the person keeps both and destroys the old one only once the rotation is
/// known to be taken. One refused because another device wrote first is made again with the same
/// sheet, typed back in if the app was closed meanwhile.
public struct RecoverySheet: Equatable, Sendable {
    public let recovery: RecoveryKey
    public let secretKey: AccountSecretKey

    public init(recovery: RecoveryKey = RecoveryKey(), secretKey: AccountSecretKey = AccountSecretKey()) {
        self.recovery = recovery
        self.secretKey = secretKey
    }
}

/// Every key of the account changed at once, for a device removed or for someone who wants new
/// keys with nobody leaving. The keys a removed device knew (the vault key, the account secret key
/// and so the way to sign in, the kit) open nothing that comes after, and sign nothing that a
/// device that read the removal takes. One that hasn't read it yet still trusts the device
/// removed, so a server on that device's side could go on showing it what the device writes: the
/// others then never see it confirm the removal (`ReadReceipt`).
///
/// It is one value because it is one write: the server takes all of it or none, so there is never
/// a key in force without the vault under it, an envelope that opens it, and the new keys waiting
/// for each device that stays. The device that writes it is sent them too. If it stops before
/// hearing back, either nothing changed, or it collects its keys like any other
/// (`DeviceList.receiveRotation`), which takes no session: only the device's own key.
///
/// A passkey's envelope can't be made here (only the passkey gives what seals it), so the ones
/// there were go, and each is added again afterwards.
///
/// It follows on from the point its device reached. When something no device takes was written after
/// that (`AccountReading.refused`), it is sent as a rotation that goes around: the server drops what
/// came after that point, all of it by devices that leave, in the same write. Whoever reads it finds
/// chains with nothing missing and nothing to skip.
public struct KeyRotation: Codable, Equatable, Sendable {
    /// The recovery kit's list that gets the device writing this trusted (`DeviceList.adding`), for
    /// whoever has no other left: the one before `list`. In one write, so the device removed has no
    /// moment in between to write in.
    public var adding: DeviceList?
    /// Without who left, under the new vault key, naming the vault's version before `blob`.
    public var list: DeviceList
    /// The vault, sealed under the new key: the version after, naming `list`.
    public var blob: CloudBlob
    /// The new vault key sealed with the password and the new secret key, and with the new kit.
    public var envelopes: [KeyEnvelope]
    /// The new keys, to each device in `list`. The server forgets every other.
    public var deliveries: [KeyDelivery]
    /// What signs in until now, from the same typed password as the new one: were it mistyped,
    /// the server would refuse all of this instead of leaving the person with a password they
    /// don't know.
    public var loginSecret: Data
    /// What signs in from here on.
    public var newLoginSecret: Data

    /// The rotation that takes out `gone` (none, to change the keys alone), written by `device`
    /// from what it holds, which must be the newest there is (the server refuses it otherwise:
    /// read what's missing and make it again), unless it is to go around what came after, which no
    /// device takes. `lists` is every list of the account, from the first to `held.list`
    /// (`AccountReading.lists`): a sheet any of them had in force is refused (`oldSheet`), since a
    /// device removed may know it. So a device that was paired, which holds only the list it was
    /// given, reads them from the first before this. `adding` is the kit's list that put `device` in
    /// `held.list`, if it isn't on the server yet. `contents` is the vault as of `held.vault`, or
    /// as it was before the device removed spoiled it (`AccountState.open`). The password is the
    /// current one, and its salt and rounds the account's. Returns what this device holds once the
    /// server has taken it, and not before.
    public static func make(removing gone: Set<UUID> = [], adding: DeviceList? = nil, from held: AccountState, lists: [DeviceList.State], vault contents: Data, password: String, serverSalt: Data, iterations: Int, sheet: RecoverySheet, device: DeviceSigner, at date: Date = Date()) throws -> (rotation: KeyRotation, held: AccountState) {
        let accountID = held.accountID, before = held.list.contents
        let staying = before.devices.filter { !gone.contains($0.deviceID) }
        // (They are consecutive, so as many as the last one's number is all of them.)
        guard lists.last == held.list, UInt64(lists.count) == held.list.head.version else { throw KeysCore.Failure.missingVersions }
        // By the key: a kit's id is new each time it is made.
        let newKit = sheet.recovery.kit()
        guard !lists.contains(where: { $0.kit.signingKey == newKit.signingKey }) else { throw KeysCore.Failure.oldSheet }
        guard staying.count + gone.count == before.devices.count, held.vaultKey.epoch < .max, sheet.secretKey != held.secretKey, adding.map({ $0.head == held.list.head }) ?? true else { throw KeysCore.Failure.unknownFormat }

        let vaultKey = VaultKey(epoch: held.vaultKey.epoch + 1)
        let next = DeviceListContents(devices: staying, retiredKeys: before.retiredKeys + [RetiredKey(held.vaultKey)])
        let list = try DeviceList.write(next, with: vaultKey, accountID: accountID, after: held.list, vault: held.vault, newKit: newKit, signer: device)
        let state = try list.open(with: vaultKey, accountID: accountID, after: held.list)
        let blob = try CloudBlob.seal(contents, with: vaultKey, accountID: accountID, under: state, after: held.vault, device: device, at: date)

        let old = try MasterPassword.derive(password, secretKey: held.secretKey, accountID: accountID, serverSalt: serverSalt, iterations: iterations)
        let new = try MasterPassword.derive(password, secretKey: sheet.secretKey, accountID: accountID, serverSalt: serverSalt, iterations: iterations)
        let rotation = KeyRotation(
            adding: adding, list: list, blob: blob,
            envelopes: [
                try .password(new, sealing: vaultKey, accountID: accountID, serverSalt: serverSalt, iterations: iterations),
                try .recoveryKey(sheet.recovery, sealing: vaultKey, accountID: accountID),
            ],
            deliveries: try staying.map { recipient in
                // A browser gets the vault key alone: only the app ever holds the secret key.
                let payload = KeyDelivery.Payload(secretKey: recipient.role == .app ? sheet.secretKey : nil, vaultKey: vaultKey)
                return try KeyDelivery.seal(payload, to: recipient.deviceID, agreementKey: recipient.agreementKey, accountID: accountID, list: state.head, from: device)
            },
            loginSecret: old.loginSecret, newLoginSecret: new.loginSecret
        )
        return (rotation, AccountState(accountID: accountID, vaultKey: vaultKey, secretKey: sheet.secretKey, list: state, vault: blob.head))
    }
}
