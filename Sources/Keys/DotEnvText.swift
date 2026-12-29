import Foundation

/// A set's `.env` as it is shown to be read: which piece of the text is what, and what a copy of
/// any part of it takes. A hidden secret shows as a mask, and copying any of the mask takes the
/// whole value: dots pasted in a file would break it with nobody noticing.
struct DotEnvText: Equatable {
    struct Piece: Equatable {
        enum Kind { case key, equals, value, comment, lineBreak }
        let kind: Kind
        /// What is on screen, and what the file says there. They differ for a masked value.
        let shown: String
        let written: String
        let secret: Bool
        /// The line it is on; a line break is on the one it ends.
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
    /// The variable each line has; nil for a comment or a blank line.
    let lines: [Variable?]
    /// What is on screen.
    let string: String

    init(_ set: EnvironmentSet, revealing: Bool) {
        var pieces: [Piece] = []
        var lines: [Variable?] = []
        var string = ""
        // Counted along the way: asking the string each time would go through all of it again.
        var length = 0
        func add(_ kind: Piece.Kind, _ shown: String, written: String? = nil, secret: Bool = false) {
            guard !shown.isEmpty else { return }
            let range = NSRange(location: length, length: shown.utf16.count)
            length += range.length
            pieces.append(Piece(kind: kind, shown: shown, written: written ?? shown, secret: secret, line: lines.count - 1, range: range))
            string += shown
        }
        func startLine(_ variable: Variable?) {
            if !lines.isEmpty { add(.lineBreak, "\n") }
            lines.append(variable)
        }
        /// A comment, with the value of a secret it gives masked like any other.
        func addComment(_ text: String) {
            guard let part = DotEnv.secretPart(ofComment: text, isSecret: set.isSecret) else { return add(.comment, text) }
            add(.comment, String(text[..<part.lowerBound]))
            add(.comment, revealing ? String(text[part]) : DotEnv.mask, written: String(text[part]), secret: true)
        }
        let text = set.asText
        for variable in text.variables {
            for line in variable.above {
                startLine(nil)
                addComment(line)
            }
            startLine(variable)
            for line in DotEnv.displayLines([variable], revealing: revealing) {
                add(.key, line.key)
                add(.equals, "=")
                add(.value, line.value, written: DotEnv.quoted(variable.value), secret: variable.isSecret)
            }
            if !variable.comment.isEmpty { addComment(" # \(variable.comment)") }
        }
        for line in text.below {
            startLine(nil)
            addComment(line)
        }
        self.pieces = pieces
        self.lines = lines
        self.string = string
    }

    init(_ variables: [Variable], revealing: Bool) {
        self.init(EnvironmentSet(name: "", variables: variables), revealing: revealing)
    }

    /// Whether any secret is in it, in a value or in a comment.
    var hasSecrets: Bool { pieces.contains(where: \.secret) }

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
        guard let variable = variable(ofLine: line), !variable.value.isEmpty else { return nil }
        return Copy(text: variable.value, secret: variable.isSecret)
    }

    /// A variable's line, `KEY=value`, without the comment at its end; or a line that is all a
    /// comment. Nil for a blank one.
    func wholeLine(_ line: Int) -> Copy? {
        guard let variable = variable(ofLine: line) else {
            let parts = pieces.filter { $0.line == line && $0.kind == .comment }
            return parts.isEmpty ? nil : Copy(text: parts.map(\.written).joined(), secret: parts.contains(where: \.secret))
        }
        return Copy(text: "\(variable.key)=\(DotEnv.quoted(variable.value))", secret: variable.isSecret && !variable.value.isEmpty)
    }

    private func variable(ofLine line: Int) -> Variable? {
        lines.indices.contains(line) ? lines[line] : nil
    }

    /// The name or the value a double click at `location` is on, whole whatever is in it; past the
    /// end of a line, the last thing in it. Nil anywhere else, such as in a comment, which has
    /// words of its own.
    func word(at location: Int) -> NSRange? {
        guard let index = pieces.firstIndex(where: { NSLocationInRange(location, $0.range) }) ?? pieces.indices.last else { return nil }
        var piece = pieces[index]
        if piece.kind == .lineBreak, index > 0, pieces[index - 1].line == piece.line { piece = pieces[index - 1] }
        return piece.kind == .key || piece.kind == .value ? piece.range : nil
    }

    /// `range` with all of any mask it takes a part of.
    func withWholeMasks(_ range: NSRange) -> NSRange {
        pieces.filter { $0.masked && NSIntersectionRange($0.range, range).length > 0 }.reduce(range) { NSUnionRange($0, $1.range) }
    }
}
