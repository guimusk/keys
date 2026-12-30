import Foundation

/// Reads and writes `.env` files the way the common loaders (dotenv for Node, python-dotenv,
/// Docker Compose) understand them.
enum DotEnv {
    struct Entry: Equatable {
        var key: String
        var value: String
        /// The lines right above it: comments with their "#", and "" for a blank one.
        var above: [String] = []
        /// The comment at the end of its line, without the "#".
        var comment = ""
    }

    /// A part of a text, for its colors.
    struct Token {
        enum Kind { case key, equals, value, comment }
        let kind: Kind
        /// Where it is, in characters.
        let range: Range<Int>
        /// The variable it belongs to; "" for a comment.
        let key: String
    }

    private struct Reading {
        var entries: [Entry] = []
        /// The comments and blank lines after the last entry.
        var below: [String] = []
        var invalid: [Int] = []
        var tokens: [Token] = []
    }

    /// The entries in `text`, in order, repeats included. Lines that aren't `KEY=value` are skipped.
    ///
    /// - `export KEY=value` is accepted.
    /// - Unquoted values end at a ` #` comment and are trimmed.
    /// - 'Single' and `backtick` quotes are literal; "double" quotes understand \n, \r, \t, \" and \\.
    ///   Any quoted value may span several lines, as private keys often do.
    /// - The first matching quote closes a value only when nothing but a comment follows it. Otherwise
    ///   the line is a plain value ('it's fine'), so a stray quote never swallows the lines after it.
    static func parse(_ text: String) -> [Entry] {
        read(text).entries
    }

    /// The comments and blank lines after the last variable in `text`.
    static func linesBelow(_ text: String) -> [String] {
        read(text).below
    }

    /// The parts of `text`, in order; what isn't a variable or a comment has none.
    static func tokens(_ text: String) -> [Token] {
        read(text).tokens
    }

    /// The numbers (from 1) of the lines in `text` that can't be taken as they are, so an edit with
    /// a typo can be refused instead of losing a variable: those `parse` would skip although they
    /// aren't blank or a `#` comment, and values that open with a quote nothing closes. The lines
    /// inside a quoted value that spans several lines are part of it, not mistakes.
    static func invalidLines(_ text: String) -> [Int] {
        read(text).invalid
    }

    private static func read(_ text: String) -> Reading {
        // One for one, so a token's place here is its place in the text.
        let characters = text.map { $0 == "\r\n" ? "\n" : $0 }
        var reading = Reading()
        /// The comments and blank lines since the last entry.
        var waiting: [String] = []
        var index = 0
        var line = 1
        var counted = 0

        /// Notes the line `position` is on. Positions come in order.
        func markInvalid(at position: Int) {
            line += characters[counted..<position].filter { $0 == "\n" }.count
            counted = position
            reading.invalid.append(line)
        }

        func restOfLine() -> String {
            var line = ""
            while index < characters.count, characters[index] != "\n" {
                line.append(characters[index])
                index += 1
            }
            return line
        }

        /// Notes the comment that starts at `position` and goes to the end of the line, and gives
        /// it without the "#".
        func comment(at position: Int) -> String {
            var end = position
            while end < characters.count, characters[end] != "\n" { end += 1 }
            reading.tokens.append(Token(kind: .comment, range: position..<end, key: ""))
            return oneLine(String(characters[position..<end].drop { $0 == "#" }))
        }

        while index < characters.count {
            // The key, up to the first "=" on the line.
            let lineStart = index
            var head = ""
            while index < characters.count, characters[index] != "=", characters[index] != "\n" {
                head.append(characters[index])
                index += 1
            }
            var key = head.trimmingCharacters(in: .whitespaces)
            let isComment = key.hasPrefix("#")
            if isComment {
                _ = comment(at: lineStart)
                index = lineStart
                waiting.append(oneLine(restOfLine()))
                index += 1
                continue
            }
            guard index < characters.count, characters[index] == "=" else {
                if !key.isEmpty {
                    markInvalid(at: lineStart)
                } else if index < characters.count {
                    waiting.append("")
                }
                index += 1
                continue
            }
            let equals = index
            index += 1
            if key.hasPrefix("export ") {
                key = String(key.dropFirst("export ".count)).trimmingCharacters(in: .whitespaces)
            }
            guard isValidKey(key) else {
                markInvalid(at: lineStart)
                _ = restOfLine()
                index += 1
                continue
            }
            reading.tokens.append(Token(kind: .key, range: lineStart..<equals, key: key))
            reading.tokens.append(Token(kind: .equals, range: equals..<index, key: key))

            let afterEquals = index
            while index < characters.count, characters[index] == " " || characters[index] == "\t" {
                index += 1
            }
            var value = ""
            /// Where the comment at the end of the line starts, if there is one.
            var commentStart: Int?
            let start = index
            if index < characters.count, let quote = ["\"", "'", "`"].first(where: { $0 == characters[index] }) {
                index += 1
                var found = false
                while index < characters.count {
                    let character = characters[index]
                    if character == quote {
                        found = true
                        index += 1
                        break
                    }
                    if quote == "\"", character == "\\", index + 1 < characters.count {
                        let next = characters[index + 1]
                        switch next {
                        case "n": value.append("\n")
                        case "r": value.append("\r")
                        case "t": value.append("\t")
                        case "\"", "\\": value.append(next)
                        default: value.append(character); value.append(next)
                        }
                        index += 2
                        continue
                    }
                    value.append(character)
                    index += 1
                }
                let closed = index
                let rest = found ? restOfLine().trimmingCharacters(in: .whitespaces) : ""
                // A file made for the shell may end the line with ";".
                let after = rest.hasPrefix(";") ? rest.dropFirst().trimmingCharacters(in: .whitespaces) : rest
                if !found || !(after.isEmpty || after.hasPrefix("#")) {
                    // That quote closes nothing: only this line is the value, without the pair of
                    // quotes around it if it has one.
                    index = start
                    let whole = restOfLine().trimmingCharacters(in: .whitespaces)
                    let plain = found ? withoutComment(whole) : whole
                    if let unquoted = inside(plain, quote) {
                        value = unquoted
                        if plain != whole { commentStart = commentIndex(in: characters, from: start) }
                    } else if let unquoted = inside(whole, quote) {
                        value = unquoted
                    } else {
                        value = plain
                        if plain != whole { commentStart = commentIndex(in: characters, from: start) }
                        markInvalid(at: lineStart)
                    }
                } else if after.hasPrefix("#") {
                    commentStart = characters[closed...].firstIndex(of: "#")
                }
            } else if start > afterEquals, index < characters.count, characters[index] == "#" {
                // KEY= # a comment, and no value.
                commentStart = index
                _ = restOfLine()
            } else {
                commentStart = commentIndex(in: characters, from: start)
                value = withoutComment(restOfLine())
            }
            reading.tokens.append(Token(kind: .value, range: start..<(commentStart ?? index), key: key))
            reading.entries.append(Entry(key: key, value: value, above: waiting, comment: commentStart.map(comment(at:)) ?? ""))
            waiting = []
            // The line break that ends it: what comes after is another line.
            index += 1
        }
        reading.below = trimmedBelow(waiting)
        return reading
    }

    /// `text` as a single line: some characters break lines on screen though not in a file.
    static func oneLine(_ text: String) -> String {
        text.components(separatedBy: .newlines).joined(separator: " ").trimmingCharacters(in: .whitespaces)
    }

    /// `lines` without the blank ones at the end, which separate nothing.
    static func trimmedBelow(_ lines: [String]) -> [String] {
        Array(lines.prefix((lines.lastIndex { !$0.isEmpty } ?? -1) + 1))
    }

    /// Where a plain value that starts at `start` has its comment (see `withoutComment`).
    private static func commentIndex(in characters: [Character], from start: Int) -> Int? {
        let end = characters[start...].firstIndex(of: "\n") ?? characters.count
        for space in [" ", "\t"] as [Character] {
            if let found = (start..<end).first(where: { characters[$0] == space && $0 + 1 < end && characters[$0 + 1] == "#" }) { return found + 1 }
        }
        return nil
    }

    /// A plain value up to its ` #` comment, trimmed.
    private static func withoutComment(_ text: String) -> String {
        guard let comment = text.range(of: " #") ?? text.range(of: "\t#") else { return text.trimmingCharacters(in: .whitespaces) }
        return text[..<comment.lowerBound].trimmingCharacters(in: .whitespaces)
    }

    /// What is between the `quote` at each end of `text`; nil when it isn't at both.
    private static func inside(_ text: String, _ quote: Character) -> String? {
        guard text.count >= 2, text.first == quote, text.last == quote else { return nil }
        return String(text.dropFirst().dropLast())
    }

    /// `entries` as a `.env` file that `parse` (and the usual loaders) read back unchanged, then the
    /// lines `below` them.
    static func format(_ entries: [Entry], below: [String] = []) -> String {
        let lines = entries.flatMap { entry in
            entry.above + ["\(entry.key)=\(quoted(entry.value))" + (entry.comment.isEmpty ? "" : " # \(entry.comment)")]
        } + below
        return lines.joined(separator: "\n") + (lines.isEmpty ? "" : "\n")
    }

    /// `entries` with each key once, where it first shows up: the last value wins, as dotenv loaders
    /// do, and no comment is lost with the line that goes.
    static func unrepeated(_ entries: [Entry]) -> [Entry] {
        var order: [String] = []
        var last: [String: Entry] = [:]
        for var entry in entries {
            if let earlier = last[entry.key] {
                entry.above = earlier.above + entry.above
                if entry.comment.isEmpty { entry.comment = earlier.comment }
            } else {
                order.append(entry.key)
            }
            last[entry.key] = entry
        }
        return order.compactMap { last[$0] }
    }

    /// The names a comment gives a value to, as `# OLD_TOKEN=…` does.
    static func names(inComment comment: String) -> [String] {
        guard comment.contains("=") else { return [] }
        return comment.matches(of: #/([A-Za-z_][A-Za-z0-9_.\-]*)\s*=\s*/#).filter { $0.range.upperBound < comment.endIndex }.map { String($0.output.1) }
    }

    /// The part of a comment that gives a secret's value, as in `# OLD_TOKEN=…`: what is after the
    /// "=" of the first name `isSecret` says is one, to the end. A secret written any other way
    /// can't be told from the rest.
    static func secretPart(ofComment comment: String, isSecret: (String) -> Bool) -> Range<String.Index>? {
        guard comment.contains("=") else { return nil }
        for match in comment.matches(of: #/([A-Za-z_][A-Za-z0-9_.\-]*)\s*=\s*/#) where match.range.upperBound < comment.endIndex {
            if isSecret(String(match.output.1)) { return match.range.upperBound..<comment.endIndex }
        }
        return nil
    }

    /// A comment's line as shown: the value of a secret in it masked unless `revealing`.
    static func shown(comment: String, revealing: Bool, isSecret: (String) -> Bool) -> String {
        guard !revealing, let part = secretPart(ofComment: comment, isSecret: isSecret) else { return comment }
        return comment[..<part.lowerBound] + mask
    }

    /// What a comment's line says, without its "#".
    static func commentText(_ line: String) -> String {
        line.drop { $0 == " " }.dropFirst().trimmingCharacters(in: .whitespaces)
    }

    /// Plain when that is safe, in single quotes when the value has no single quote or line break
    /// (they keep `$` from being expanded by loaders that do), double quotes with escapes otherwise.
    static func quoted(_ value: String) -> String {
        let plain = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-./:@,+=%")
        if value.unicodeScalars.allSatisfy(plain.contains) { return value }
        // By scalar: a Windows line break is one character, neither "\n" nor "\r".
        if !value.unicodeScalars.contains(where: { $0 == "'" || $0 == "\n" || $0 == "\r" }) { return "'\(value)'" }
        var escaped = String.UnicodeScalarView()
        for scalar in value.unicodeScalars {
            switch scalar {
            case "\\", "\"": escaped.append(contentsOf: ["\\", scalar])
            case "\n": escaped.append(contentsOf: ["\\", "n"])
            case "\r": escaped.append(contentsOf: ["\\", "r"])
            default: escaped.append(scalar)
            }
        }
        return "\"\(String(escaped))\""
    }

    /// One line of an environment shown as a `.env` file: the key, and the value as it would be
    /// written, or `masked` instead of a secret value until the person asks to see it.
    struct DisplayLine: Equatable {
        var key: String
        var value: String
        var masked: Bool
    }

    /// The same mask for every hidden value, so the screen doesn't tell how long a secret is.
    static let mask = "••••••••"

    /// `variables` as the lines of the `.env` file `format` would write, with secret values masked
    /// unless `revealing`. Variables without a name are left out, as they are from the file.
    static func displayLines(_ variables: [Variable], revealing: Bool) -> [DisplayLine] {
        variables.filter { !$0.key.isEmpty }.map { variable in
            let hidden = variable.isSecret && !revealing && !variable.value.isEmpty
            return DisplayLine(key: variable.key, value: hidden ? mask : quoted(variable.value), masked: hidden)
        }
    }

    // MARK: Turning lines into comments

    /// An edit to a text: what goes in place of a range, and what is selected after it.
    struct Edit: Equatable {
        let range: NSRange
        let text: String
        let selection: NSRange
    }

    /// Makes comments of the lines `selection` touches, or lines again when they are all comments.
    /// Blank ones are left alone. Nil when there is nothing to do.
    ///
    /// A value that spans several lines goes with all of them, on one line as `format` writes it:
    /// line by line, only the first would be known for a secret and hidden.
    static func togglingComments(in text: String, at selection: NSRange) -> Edit? {
        let string = text as NSString
        func start(ofLineAt place: Int) -> Int {
            let end = string.range(of: "\n", options: [.backwards, .literal], range: NSRange(location: 0, length: place))
            return end.location == NSNotFound ? 0 : NSMaxRange(end)
        }
        func end(ofLineAt place: Int) -> Int {
            let end = string.range(of: "\n", options: .literal, range: NSRange(location: place, length: string.length - place))
            return end.location == NSNotFound ? string.length : end.location
        }
        var first = start(ofLineAt: selection.location)
        // A selection that ends where a line begins doesn't touch it.
        var last = end(ofLineAt: selection.length > 0 ? NSMaxRange(selection) - 1 : selection.location)

        /// The variables with a value over several lines that the selection touches, by their start.
        var long: [Int: Int] = [:]
        for place in placesOfLongValues(in: text) {
            let place = (start: start(ofLineAt: place.location), end: end(ofLineAt: NSMaxRange(place)))
            guard place.start <= last, place.end >= first else { continue }
            long[place.start] = place.end
            first = min(first, place.start)
            last = max(last, place.end)
        }

        // In a file from Windows, the whole line break stays out.
        if last > first, string.character(at: last - 1) == 13 { last -= 1 }

        var lines: [String] = []
        var place = first
        while place <= last {
            let end = min(long[place] ?? end(ofLineAt: place), last)
            let line = string.substring(with: NSRange(location: place, length: end - place))
            if long[place] == nil {
                lines.append(line)
            } else {
                // A "\r" left at the end, half of a Windows line break, isn't part of the variable.
                let half = line.utf16.last == 13
                lines.append(format(parse(half ? String(line.dropLast()) : line)).dropLast() + (half ? "\r" : ""))
            }
            place = end + 1
        }
        func isBlank(_ line: String) -> Bool { line.allSatisfy(\.isWhitespace) }
        func isComment(_ line: String) -> Bool { line.first { !$0.isWhitespace } == "#" }
        let written = lines.filter { !isBlank($0) }
        guard !written.isEmpty else { return nil }
        let undoing = long.isEmpty && written.allSatisfy(isComment)
        let result = lines.map { line in
            if isBlank(line) { return line }
            guard undoing, let mark = line.firstIndex(of: "#") else { return "# \(line)" }
            let rest = line[line.index(after: mark)...]
            return String(line[..<mark] + (rest.hasPrefix(" ") ? rest.dropFirst() : rest))
        }.joined(separator: "\n")

        let range = NSRange(location: first, length: last - first)
        let length = result.utf16.count
        let after = selection.length > 0
            ? NSRange(location: first, length: length)
            // The caret stays by the same letter.
            : NSRange(location: min(max(first, selection.location + length - range.length), first + length), length: 0)
        return Edit(range: range, text: result, selection: after)
    }

    /// Where the variables with a value over several lines are, from the name to the value's end.
    private static func placesOfLongValues(in text: String) -> [NSRange] {
        // Only a quoted value can, and most texts have none open at the end of a line.
        guard text.contains(where: { $0 == "\"" || $0 == "'" || $0 == "`" }) else { return [] }
        let characters = Array(text)
        var places: [NSRange] = []
        var key: Token?
        var counted = 0
        var length = 0
        /// The place in UTF-16 of a character. They come in order.
        func place(_ index: Int) -> Int {
            length += characters[counted..<index].reduce(0) { $0 + $1.utf16.count }
            counted = index
            return length
        }
        for token in tokens(text) {
            if token.kind == .key { key = token }
            guard token.kind == .value, let key, characters[token.range].contains(where: { $0 == "\n" || $0 == "\r\n" }) else { continue }
            let start = place(key.range.lowerBound)
            places.append(NSRange(location: start, length: place(token.range.upperBound) - start))
        }
        return places
    }

    static func isValidKey(_ key: String) -> Bool {
        guard let first = key.unicodeScalars.first, first == "_" || CharacterSet.letters.contains(first), first.isASCII else { return false }
        return key.unicodeScalars.allSatisfy { $0.isASCII && (CharacterSet.alphanumerics.contains($0) || "_.-".unicodeScalars.contains($0)) }
    }

    /// Writes `text` to `url` readable only by the user from the first byte: the file is created
    /// with mode 600 rather than made private after it is written, so its plaintext is never
    /// readable by others, not even for a moment. An existing file is made private before it is
    /// emptied, and a symbolic link in its place is refused rather than followed.
    static func write(_ text: String, to url: URL) throws {
        let descriptor = open(url.path, O_WRONLY | O_CREAT | O_TRUNC | O_NOFOLLOW | O_CLOEXEC, 0o600)
        guard descriptor >= 0 else { throw POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO) }
        let handle = FileHandle(fileDescriptor: descriptor, closeOnDealloc: true)
        guard fchmod(descriptor, 0o600) == 0 else { throw POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO) }
        try handle.write(contentsOf: Data(text.utf8))
        try handle.close()
    }
}

// MARK: Edited as text

extension EnvironmentDraft {
    var isChanged: Bool { text != base }

    /// Why a draft can't become its environment as it is.
    enum Problem: Error, Equatable {
        /// These lines aren't variables, or have a quote nothing closes.
        case lines([Int])
        /// The environment is no longer the one the draft started from.
        case outdated
        /// The environment has these names, which its text can't carry.
        case names([String])
    }

    /// What stops `environment` from becoming what the text says, if anything does.
    func problem(in environment: EnvironmentSet) -> Problem? {
        guard isChanged else { return nil }
        let invalid = DotEnv.invalidLines(text)
        if !invalid.isEmpty { return .lines(invalid) }
        if environment.dotEnv != base { return .outdated }
        let names = environment.namesTextCannotCarry
        return names.isEmpty ? nil : .names(names)
    }

    /// What was added or given another value since the draft began. When the text repeats a key,
    /// the last value wins.
    var changes: [DotEnv.Entry] {
        changedEntries { $0.value != $1?.value }
    }

    /// The variables whose comments were written or changed since the draft began, their values not.
    var commentChanges: [DotEnv.Entry] {
        changedEntries { $0.value == $1?.value && ($0.above != $1?.above || $0.comment != $1?.comment) }
    }

    /// The comments written after the last variable since the draft began.
    var commentsAddedBelow: [String] {
        let before = DotEnv.linesBelow(base)
        return DotEnv.linesBelow(text).filter { !before.contains($0) }
    }

    /// What the draft began with, by name.
    var began: [String: DotEnv.Entry] {
        Dictionary(uniqueKeysWithValues: DotEnv.unrepeated(DotEnv.parse(base)).map { ($0.key, $0) })
    }

    /// The entries that are `different` from the ones the draft began with.
    private func changedEntries(_ different: (DotEnv.Entry, DotEnv.Entry?) -> Bool) -> [DotEnv.Entry] {
        let before = began
        return DotEnv.unrepeated(DotEnv.parse(text)).filter { different($0, before[$0.key]) }
    }
}
