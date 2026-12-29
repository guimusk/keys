import CryptoKit
import Foundation

/// A device's signed word for how far it has read the account: the newest device list and the
/// newest version of the vault it accepted. Each app sends one when it catches up, and the others
/// see from it who knows of the last change of keys, a device removed say.
///
/// Without it, "removed" would be the server's word. A device that hasn't read the removal still
/// trusts the one removed, and a server on that one's side could keep it there for good, going on
/// with what the removed device writes. It can't make up a receipt, though: all it can do is not
/// show one, and then the person sees which of their devices never confirmed.
///
/// A browser gives none. Its code comes from the server each time, so its word on this would be
/// the server's.
public struct ReadReceipt: Codable, Equatable, Sendable {
    public static let format = CloudFormat(.receipt)

    public var format = ReadReceipt.format
    public var accountID: UUID
    public var deviceID: UUID
    /// The newest device list it accepted.
    public var list: ChainHead
    /// The newest version of the vault it accepted: from before `list`, if it took the new keys and
    /// couldn't read on (its session had ended).
    public var vault: ChainHead
    /// The newest format its app reads (`CloudFormat.current`). The account goes up to a later one
    /// once every app says it reads it, or whoever has an older one is locked out until it's updated.
    public var reads: UInt32
    /// Milliseconds since 1970, as written by the device (its clock: shown, never trusted).
    public var createdAtMillis: Int64
    /// P256 ECDSA by the device, over `signedBytes`.
    public var signature: Data

    public var createdAt: Date { Date(timeIntervalSince1970: Double(createdAtMillis) / 1000) }

    var signedBytes: Data {
        Data("\(format)|\(accountID.uuidString.lowercased())|\(deviceID.uuidString.lowercased())|\(list.text)|\(vault.text)|\(reads)|\(createdAtMillis)".utf8)
    }

    /// The word of `device`, an app in the list it holds, for what it holds.
    public init(of held: AccountState, by device: DeviceSigner, at date: Date = Date()) throws {
        guard held.list.contents.managingKey(of: device.deviceID)?.x963Representation == device.publicKey.x963Representation else { throw KeysCore.Failure.untrustedSignature }
        accountID = held.accountID
        deviceID = device.deviceID
        list = held.list.head
        vault = held.vault
        reads = CloudFormat.current
        createdAtMillis = Int64((date.timeIntervalSince1970 * 1000).rounded(.down))
        signature = Data()
        signature = try device.sign(signedBytes, for: .receipt)
    }
}

extension ReadReceipt {
    /// What one device's receipt says to another.
    public struct Standing: Equatable, Sendable {
        public enum Answer: Equatable, Sendable {
            /// It had read the last change of keys when it signed, and trusted none of the devices
            /// removed until then.
            case confirmed
            /// Nothing from it says so. It may be off, or the server may be keeping it in the dark.
            case waiting
            /// It took a history that isn't this one: the server showed the two different things.
            /// Which of them was misled, neither can tell.
            case parted
        }

        public let deviceID: UUID
        public let answer: Answer
        /// It names a list or a version later than this device has read. Read on: if there is
        /// nothing more to read, the server is hiding it from this one.
        public let isAhead: Bool
        /// The receipt that says so, or nil if there is none from it.
        public let receipt: ReadReceipt?
    }

    /// Where every app in the list in force stands, but for `me`, by what they signed. A receipt
    /// from anyone else, or that its device didn't sign as it is, is as if there were none.
    ///
    /// `lists` are those this device accepted, oldest first (`AccountReading.lists`): all of them,
    /// or from the last change of keys. A receipt counts only when it names one of these: a device
    /// removed can change the keys too, for whoever still trusts it, so the epoch alone says
    /// nothing. (A device just paired holds one list: it reads them from the first before this.)
    /// `vault` is the newest version this device accepted.
    public static func standings(_ receipts: [ReadReceipt], but me: UUID, lists: [DeviceList.State], vault: ChainHead, accountID: UUID) -> [Standing] {
        guard let inForce = lists.last else { return [] }
        return inForce.contents.devices.filter { $0.role == .app && $0.deviceID != me }.map { device in
            let key = inForce.contents.managingKey(of: device.deviceID)
            let signed = receipts.filter { receipt in
                (try? receipt.format.check(.receipt)) != nil && receipt.accountID == accountID && receipt.deviceID == device.deviceID
                    && key.map { DeviceSigner.verify(receipt.signature, of: receipt.signedBytes, for: .receipt, by: $0) } ?? false
            }
            // The server keeps one of each. Shown more, one that parted is never talked over.
            let standings = signed.map { $0.standing(lists: lists, inForce: inForce, vault: vault) }
            return standings.first { $0.answer == .parted } ?? standings.first { $0.answer == .confirmed } ?? standings.first
                ?? Standing(deviceID: device.deviceID, answer: .waiting, isAhead: false, receipt: nil)
        }
    }

    private func standing(lists: [DeviceList.State], inForce: DeviceList.State, vault newest: ChainHead) -> Standing {
        let parted = lists.contains { $0.head.version == list.version && $0.head != list }
            || (lists.map(\.vault) + [newest]).contains { $0.version == vault.version && $0 != vault }
            // A version from after a list, that isn't under it: the list wasn't read yet, or the keys
            // it changed aren't the version's. Whoever read the two in order takes no such version.
            || lists.contains { $0.vault.version < vault.version && ($0.head.version > list.version || $0.head.epoch > vault.epoch) }
        let confirmed = list.epoch == inForce.head.epoch && lists.contains { $0.head == list }
        return Standing(
            deviceID: deviceID, answer: parted ? .parted : confirmed ? .confirmed : .waiting,
            isAhead: list.version > inForce.head.version || vault.version > newest.version, receipt: self
        )
    }
}
