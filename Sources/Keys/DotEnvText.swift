import Foundation

/// A set's `.env` as it is shown to be read: which piece of the text is what, and what a copy of
/// any part of it takes. A hidden secret shows as a mask, and copying any of the mask takes the
/// whole value: dots pasted in a file would break it with nobody noticing.
struct DotEnvText: Equatable {
    struct Piece: Equatable {
        enum Kind { case key, equals, value, lineBreak }
        let kind: Kind
        /// What is on screen, and what the file says there. They differ for a masked value.
        let shown: String
        let written: String
        let secret: Bool
        let line: Int
        /// Where `shown` is in `string`, in UTF-16 units as AppKit counts them.
        let range: NSRange

        var masked: Bool { shown != written }
    }

    struct Copy: Equatable {
        let text: String
        /// Whether a secret's value is in it, whole or in part.
        let secret: Bool
    }

    let pieces: [Piece]
    /// The variables with a line, in order.
    let variables: [Variable]
    /// What is on screen.
    let string: String

    init(_ variables: [Variable], revealing: Bool) {
        let named = variables.filter { !$0.key.isEmpty }
        var pieces: [Piece] = []
        var string = ""
        func add(_ kind: Piece.Kind, _ shown: String, written: String? = nil, secret: Bool = false, line: Int) {
            guard !shown.isEmpty else { return }
            let range = NSRange(location: string.utf16.count, length: shown.utf16.count)
            pieces.append(Piece(kind: kind, shown: shown, written: written ?? shown, secret: secret, line: line, range: range))
            string += shown
        }
        for (index, line) in DotEnv.displayLines(named, revealing: revealing).enumerated() {
            if index > 0 { add(.lineBreak, "\n", line: index - 1) }
            add(.key, line.key, line: index)
            add(.equals, "=", line: index)
            add(.value, line.value, written: DotEnv.quoted(named[index].value), secret: named[index].isSecret, line: index)
        }
        self.pieces = pieces
        self.variables = named
        self.string = string
    }

    /// What copying these parts of the text takes; nil when they hold nothing.
    func copy(of ranges: [NSRange]) -> Copy? {
        var text = ""
        var secret = false
        for range in ranges {
            for piece in pieces {
                let part = NSIntersectionRange(piece.range, range)
                guard part.length > 0 else { continue }
                let inside = NSRange(location: part.location - piece.range.location, length: part.length)
                text += piece.masked ? piece.written : (piece.shown as NSString).substring(with: inside)
                secret = secret || piece.secret
            }
        }
        return text.isEmpty ? nil : Copy(text: text, secret: secret)
    }

    /// A line's value alone, as the variable has it: without the quotes the file may need.
    func value(ofLine line: Int) -> Copy? {
        guard variables.indices.contains(line), !variables[line].value.isEmpty else { return nil }
        return Copy(text: variables[line].value, secret: variables[line].isSecret)
    }

    /// A line as the file has it, `KEY=value`.
    func wholeLine(_ line: Int) -> Copy? {
        guard variables.indices.contains(line) else { return nil }
        let variable = variables[line]
        return Copy(text: "\(variable.key)=\(DotEnv.quoted(variable.value))", secret: variable.isSecret && !variable.value.isEmpty)
    }

    /// The name or the value a double click at `location` is on, whole whatever is in it; past the
    /// end of a line, the last thing in it. Nil on the "=".
    func word(at location: Int) -> NSRange? {
        guard let index = pieces.firstIndex(where: { NSLocationInRange(location, $0.range) }) ?? pieces.indices.last else { return nil }
        let piece = pieces[index].kind == .lineBreak && index > 0 ? pieces[index - 1] : pieces[index]
        return piece.kind == .equals ? nil : piece.range
    }

    /// `range` with all of any mask it takes a part of.
    func withWholeMasks(_ range: NSRange) -> NSRange {
        pieces.filter { $0.masked && NSIntersectionRange($0.range, range).length > 0 }.reduce(range) { NSUnionRange($0, $1.range) }
    }
}
