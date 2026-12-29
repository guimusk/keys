import CryptoKit
import Foundation

/// What a device takes of the account as the server shows it: both chains, read in the one order
/// they have, up to the first thing written that it refuses. This is how a device catches up, and
/// how a new one starts.
///
/// The server can't tell a device list that opens from one that doesn't, nor who is trusted. So a
/// trusted device in the wrong hands can add a list nobody opens, and one signed in and never
/// trusted can add a version nobody takes. Every device refuses it, and none can write after it,
/// since what comes next has to follow on from it. The way on is a rotation from the point reached
/// here (`KeyRotation.make`), without whoever wrote it, sent as one that goes around: the server
/// drops what came after that point in the same write.
///
/// That holds together because every device refuses the same things. What is checked is what was
/// written, never a clock, nor anything only one device knows. A new device starts at the version
/// its newest list names, so every other takes the word of a list it accepts too: a version it
/// would refuse counts once a trusted device went on from it. So nobody who stays holds what is
/// dropped, and a device made to drop something good is caught by the others (`forked`). What can't
/// be a device's doing, since the server takes none of it (a gap, two histories, another account),
/// is no reason to go around anything: it is thrown, and so is what another version of the app may
/// understand (`newerFormat`), or a later key opens (`cannotOpen`: see `receiveRotation`).
public struct AccountReading: Equatable, Sendable {
    /// Something a device wrote that no device takes. Nothing after it counts either.
    public struct Refused: Equatable, Sendable {
        public enum Item: Equatable, Sendable { case list, version }

        public enum Writer: Equatable, Sendable {
            /// A device trusted until now, by its own signature: the one to remove.
            case device(UUID)
            /// Whoever has the recovery sheet.
            case recoveryKit
            /// Nobody trusted, under this id: a device that only signed in, for the server to forget.
            case stranger(UUID)
        }

        public let item: Item
        public let version: UInt64
        public let writer: Writer
        public let failure: KeysCore.Failure
    }

    /// The device lists accepted, those held before first: the last is the one in force, and all of
    /// them are what the next versions are checked against.
    public let lists: [DeviceList.State]
    /// The vault's newest version accepted.
    public let vault: ChainHead
    /// What stopped the reading, or nil when it got to the end.
    public let refused: Refused?
    /// Where both chains ended, what was refused included.
    public let seen: Seen

    /// What a rotation that goes around says it saw (`around`). It is made from what was read, not
    /// from what the server says there is: a refusal that comes from reading only a part of the
    /// account, where the rest might vouch for it, then gets nobody removed.
    public struct Seen: Codable, Equatable, Sendable {
        public let list: ChainHead
        public let vault: ChainHead
    }

    /// Reads `lists` and `versions` (each consecutive, oldest first), which follow what the device
    /// holds: the lists `known` and the vault at `held`, under `vaultKey`. A new device, with the
    /// key an envelope gave it, holds neither. It reads every list from the first, and the vault
    /// from the version the newest one accepted names.
    ///
    /// As with `DeviceList.walk`, the last list accepted must be under exactly the key held, so
    /// nobody with only an older one can make a device stop short at a list of theirs.
    public static func read(lists: [DeviceList], versions: [VaultLink], from known: [DeviceList.State] = [], vault held: ChainHead? = nil, with vaultKey: VaultKey, accountID: UUID) throws -> AccountReading {
        var states = known, vault = held, links = versions[...]
        let retired = DeviceList.retired(in: lists, with: vaultKey)

        /// The versions up to `last`: what stopped them, if anything. One nobody trusted signed
        /// counts once they lead up to what a list accepted names (or `next`, about to be).
        func readVersions(upTo last: UInt64 = .max, vouchedBy next: ChainHead? = nil) throws -> Refused? {
            if vault == nil, let start = states.last?.vault {
                vault = start
                links = links.drop { $0.version <= start.version }
            }
            lazy var named = states.map(\.vault) + (next.map { [$0] } ?? [])
            var stopped: (refused: Refused, reached: ChainHead)?
            while let link = links.first, let head = vault, link.version <= last {
                do {
                    vault = try link.verify(accountID: accountID, lists: states, after: head)
                } catch KeysCore.Failure.untrustedSignature {
                    // (Checked last. The rest that can be wrong with it, the server doesn't take.)
                    if stopped == nil { stopped = (Refused(item: .version, version: link.version, writer: .stranger(link.deviceID), failure: .untrustedSignature), head) }
                    vault = link.head
                }
                links = links.dropFirst()
                if stopped != nil, let vault, named.contains(vault) { stopped = nil }
            }
            guard let stopped, let end = vault else { return nil }
            // Whether a list vouches for it is further on than what is here, or it names another.
            if named.contains(where: { $0.version > end.version }) { throw KeysCore.Failure.missingVersions }
            if let next, next.version == end.version { throw KeysCore.Failure.forked }
            vault = stopped.reached
            return stopped.refused
        }

        /// What was written before `list` comes first, and has to be what it names.
        func readVersions(before list: DeviceList, accepted: Bool) throws -> Refused? {
            if let refused = try readVersions(upTo: list.vault.version, vouchedBy: accepted ? list.vault : nil) { return refused }
            guard let vault, vault.version >= list.vault.version else { throw KeysCore.Failure.missingVersions }
            guard vault == list.vault else { throw KeysCore.Failure.forked }
            return nil
        }

        func readAll() throws -> Refused? {
            for list in lists {
                let opened = Result { try list.open(with: vaultKey, accountID: accountID, after: states.last, retired: retired) }
                if let last = states.last, list.version > last.head.version, vault != nil, let refused = try readVersions(before: list, accepted: (try? opened.get()) != nil) { return refused }
                do {
                    let state = try opened.get()
                    // (The list already held, sent again, is the same one.)
                    if state != states.last { states.append(state) }
                } catch let failure as KeysCore.Failure where states.last.map({ list.follows($0, accountID: accountID) }) ?? false {
                    // (A new device hasn't read the versions before it yet.)
                    return try readVersions(before: list, accepted: false) ?? Refused(item: .list, version: list.version, writer: list.writer(after: states.last), failure: failure)
                }
            }
            return try readVersions()
        }

        let refused = try readAll()
        guard let last = states.last, last.head.epoch == vaultKey.epoch else { throw KeysCore.Failure.rolledBack }
        let reached = vault ?? last.vault
        return AccountReading(lists: states, vault: reached, refused: refused, seen: Seen(list: lists.last?.head ?? last.head, vault: versions.last?.head ?? reached))
    }
}

extension DeviceList {
    /// Whether this is the next list as the server checks it before taking one from a device: what
    /// is wrong with it then is what the device wrote.
    fileprivate func follows(_ previous: State, accountID expected: UUID) -> Bool {
        format == previous.format && accountID == expected && version == previous.head.version + 1 && previousHash == previous.head.hash
            && keyEpoch == previous.head.epoch && kit == previous.kit
    }

    fileprivate func writer(after previous: State?) -> AccountReading.Refused.Writer {
        func signed(by key: P256.Signing.PublicKey?) -> Bool { key.map { DeviceSigner.verify(signature, of: signedBytes, for: .deviceList, by: $0) } ?? false }
        if signerID == kit.kitID, signed(by: try? P256.Signing.PublicKey(x963Representation: kit.signingKey)) { return .recoveryKit }
        return signed(by: previous?.contents.signingKey(of: signerID)) ? .device(signerID) : .stranger(signerID)
    }
}
