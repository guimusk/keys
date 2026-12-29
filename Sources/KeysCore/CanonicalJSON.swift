import Foundation

/// The one way JSON is written before it is sealed: RFC 8785 (the JSON Canonicalization Scheme), so
/// names in order, no spaces, and each character escaped only where it has to be. Two limits on top,
/// where languages differ: numbers are whole and within ±(2⁵³ − 1), which JavaScript holds exactly,
/// and names are visible ASCII without quotes or backslashes, whose order is the same everywhere.
///
/// Whoever reads refuses anything else. So what one device reads is what every other does: nothing
/// can be said twice, once for the app and once for the web vault (`cloud/core` has the same rules,
/// and `cloud/vectors/canonical.json` holds both to them).
enum CanonicalJSON {
    /// `value`, written. (`JSONEncoder` can be told to write this way; `check` is what makes sure.)
    static func write(_ value: some Encodable) throws -> Data {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
        let data = try encoder.encode(value)
        try check(data)
        return data
    }

    /// What `data` says, if that is how this version writes it: the very same bytes. A field it
    /// doesn't know is then refused rather than dropped.
    static func read<Value: Codable>(_ type: Value.Type, from data: Data) throws -> Value {
        let value = try JSONDecoder().decode(type, from: data)
        guard try write(value) == data else { throw KeysCore.Failure.unknownFormat }
        return value
    }

    /// Whether `data` is JSON of any shape written that way: what the vault says is for the vault to
    /// know. It builds no values from the bytes, since a vault can weigh many megabytes.
    static func check(_ data: Data) throws {
        guard String(validating: data, as: UTF8.self) != nil,
              data.withUnsafeBytes({ bytes in
                  var reader = Reader(bytes: bytes)
                  return reader.value(depth: 0) && reader.position == bytes.count
              }) else { throw KeysCore.Failure.unknownFormat }
    }

    private struct Reader {
        /// How far lists and objects may be inside one another. (Each language stops somewhere of its own.)
        static let maximumDepth = 64
        static let largestInteger: UInt64 = (1 << 53) - 1

        let bytes: UnsafeRawBufferPointer
        var position = 0

        var next: UInt8? { position < bytes.count ? bytes[position] : nil }

        mutating func take(_ word: StaticString) -> Bool {
            word.withUTF8Buffer { word in
                guard bytes[position...].starts(with: word) else { return false }
                position += word.count
                return true
            }
        }

        mutating func value(depth: Int) -> Bool {
            switch next {
            case UInt8(ascii: "{"): depth < Self.maximumDepth && object(depth: depth)
            case UInt8(ascii: "["): depth < Self.maximumDepth && array(depth: depth)
            case UInt8(ascii: "\""): string()
            case UInt8(ascii: "t"): take("true")
            case UInt8(ascii: "f"): take("false")
            case UInt8(ascii: "n"): take("null")
            default: integer()
            }
        }

        mutating func array(depth: Int) -> Bool {
            position += 1
            if take("]") { return true }
            repeat {
                guard value(depth: depth + 1) else { return false }
            } while take(",")
            return take("]")
        }

        mutating func object(depth: Int) -> Bool {
            position += 1
            if take("}") { return true }
            var last: Slice<UnsafeRawBufferPointer>?
            repeat {
                guard let name = name(), last?.lexicographicallyPrecedes(name) ?? true, take(":"), value(depth: depth + 1) else { return false }
                last = name
            } while take(",")
            return take("}")
        }

        mutating func name() -> Slice<UnsafeRawBufferPointer>? {
            guard take("\"") else { return nil }
            let start = position
            while let byte = next, (0x21...0x7E).contains(byte), byte != UInt8(ascii: "\""), byte != UInt8(ascii: "\\") { position += 1 }
            let name = bytes[start..<position]
            return !name.isEmpty && take("\"") ? name : nil
        }

        mutating func string() -> Bool {
            position += 1
            while let byte = next, byte >= 0x20 {
                position += 1
                if byte == UInt8(ascii: "\"") { return true }
                if byte == UInt8(ascii: "\\"), !escaped() { return false }
            }
            return false
        }

        /// What follows a backslash: only what can't be written without one, and the short way if there is one.
        mutating func escaped() -> Bool {
            guard let byte = next else { return false }
            if #""\bfnrt"#.utf8.contains(byte) {
                position += 1
                return true
            }
            guard take("u00"), let first = next, first == UInt8(ascii: "0") || first == UInt8(ascii: "1") else { return false }
            position += 1
            guard let second = next, "0123456789abcdef".utf8.contains(second) else { return false }
            position += 1
            return first == UInt8(ascii: "1") || !"89acd".utf8.contains(second)
        }

        mutating func integer() -> Bool {
            let isNegative = take("-")
            if take("0") { return !isNegative }
            var magnitude: UInt64 = 0
            let start = position
            while let byte = next, (UInt8(ascii: "0")...UInt8(ascii: "9")).contains(byte) {
                magnitude = magnitude * 10 + UInt64(byte - UInt8(ascii: "0"))
                guard magnitude <= Self.largestInteger else { return false }
                position += 1
            }
            return position > start
        }
    }
}
