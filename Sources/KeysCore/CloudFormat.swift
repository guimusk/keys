/// What a thing kept in the cloud says it is, and the number of the format it is in:
/// "keys-cloud-blob/2". All of them share one number, and the account's device list in force says
/// which: whatever is written under it is in that one and no other. The next list keeps it or goes
/// up, with a change of keys, and never goes down (`DeviceList.open`, `VaultLink.verify`). So once
/// an account leaves a format found to be weak, nobody can make a device take it again, and nothing
/// left in it opens what comes after.
///
/// An app knows a later format by three things that never change, whatever else does: the field is
/// `format`, written like this, on the same kinds of things in the same places.
///
/// The number is part of what is signed, so it can't be changed on the way.
public struct CloudFormat: Codable, Equatable, Hashable, Sendable, CustomStringConvertible {
    public enum Kind: String, Sendable {
        case blob, devices, delivery, receipt, envelope, pairing
    }

    /// The one this version reads and writes.
    public static let current: UInt32 = 2

    public let kind: Kind
    public let number: UInt32

    init(_ kind: Kind, number: UInt32 = CloudFormat.current) {
        self.kind = kind
        self.number = number
    }

    public var description: String { "keys-cloud-\(kind.rawValue)/\(number)" }

    /// Refuses another kind of thing, and a number this version doesn't read.
    func check(_ expected: Kind) throws {
        guard kind == expected else { throw KeysCore.Failure.unknownFormat }
        try Self.check(number)
    }

    /// The same, for a number the server gives before there is anything to read (`/login/start`).
    public static func check(_ number: UInt32) throws {
        if number > current { throw KeysCore.Failure.newerFormat }
        guard number == current else { throw KeysCore.Failure.unknownFormat }
    }

    /// Each thing says its format before anything else, so one in a later format is known for that
    /// (`newerFormat`), and not taken for something damaged, whatever else changed in it.
    public init(from decoder: any Decoder) throws {
        let text = try decoder.singleValueContainer().decode(String.self)
        guard let slash = text.lastIndex(of: "/"), let kind = Kind(rawValue: String(text[..<slash].dropFirst("keys-cloud-".count))),
              let number = UInt32(text[slash...].dropFirst()) else { throw KeysCore.Failure.unknownFormat }
        self.init(kind, number: number)
        // Whatever else it may be, it is written as this is, or it isn't one.
        guard description == text else { throw KeysCore.Failure.unknownFormat }
        try Self.check(number)
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.singleValueContainer()
        try container.encode(description)
    }
}
