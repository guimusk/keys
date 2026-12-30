// Helpers that need Foundation, kept apart from the tests (see Fixtures.swift).
import Foundation
@testable import Keys

/// Adds a variable to fill in, twice, to a project whose variables show as a `.env` file: how many
/// rows it has then, and whether they still show as a file. In throwaway defaults.
func addingBlankVariableTwice() -> (rows: Int, asDotEnv: Bool) {
    let suite = "keys.tests.variables.\(UUID().uuidString)"
    guard let defaults = UserDefaults(suiteName: suite) else { return (0, true) }
    defer { defaults.removePersistentDomain(forName: suite) }
    defaults.set(true, forKey: EnvironmentSection.asDotEnvKey)
    var project = Project(name: "Loja")
    project.addBlankVariable(showingIn: defaults)
    project.addBlankVariable(showingIn: defaults)
    return (project.environments[0].variables.count, defaults.bool(forKey: EnvironmentSection.asDotEnvKey))
}

/// Whether an access put through `change` gets a new edit date.
func isStamped(_ change: (inout Credential) -> Void) -> Bool {
    let before = Credential(username: "admin", updatedAt: Date(timeIntervalSinceReferenceDate: 0))
    var after = before
    change(&after)
    return after.stamped(comparedTo: before, at: Date(timeIntervalSinceReferenceDate: 100)).updatedAt != before.updatedAt
}

/// What the views in `file` let be selected: the line that turns selection on or, when that is a
/// modifier on a line of its own, the `Text` above it.
func selectableText(in file: String) -> [String] {
    let url = URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        .appendingPathComponent("Sources/Keys/\(file)")
    let lines = ((try? String(contentsOf: url, encoding: .utf8)) ?? "").components(separatedBy: "\n").map { $0.trimmingCharacters(in: .whitespaces) }
    return lines.indices.filter { lines[$0].contains(".textSelection(.enabled)") }.map { index in
        guard lines[index].hasPrefix(".") else { return lines[index] }
        return lines[..<index].last { $0.hasPrefix("Text(") } ?? lines[index]
    }
}

// MARK: Sets

func shopWithSets(_ names: String...) -> Project {
    Project(name: "Shop", environments: names.map { EnvironmentSet(name: $0) })
}

/// Variables to fill in added to the middle one of three sets, to one that isn't there, and to a
/// project with no sets, in throwaway defaults.
func blankVariablesAdded() -> (counts: [Int], toOneThatIsGone: EnvironmentSet.ID?, inAProjectWithNone: [String]) {
    let suite = "keys.tests.sets.\(UUID().uuidString)"
    guard let defaults = UserDefaults(suiteName: suite) else { return ([], nil, []) }
    defer { defaults.removePersistentDomain(forName: suite) }
    var shop = shopWithSets("a", "b", "c")
    shop.addBlankVariable(to: shop.environments[1].id, showingIn: defaults)
    let gone = shop.addBlankVariable(to: UUID(), showingIn: defaults)
    var none = shopWithSets()
    none.addBlankVariable(showingIn: defaults)
    return (shop.environments.map(\.variables.count), gone, none.environments.map(\.name))
}

/// The middle one of three sets, with a variable and a draft, deleted and then put back twice.
@MainActor
func setDeletedAndPutBack() -> (deleted: String, back: String, draftIsBack: Bool) {
    func layout(_ vault: Vault) -> String {
        vault.projects[0].environments.map { set in
            "\(set.name):" + set.variables.map { " \($0.key)=\($0.value)" }.joined()
        }.joined(separator: " | ")
    }
    let vault = Vault(previewing: .unlocked)
    var shop = shopWithSets("a", "b", "c")
    shop.environments[1].variables = [Variable(key: "X", value: "1")]
    let id = shop.environments[1].id
    vault.projects = [shop]
    vault.drafts[id] = EnvironmentDraft(base: "X=1\n", text: "X=2")
    vault.deleteSet(id, from: shop.id)
    let deleted = layout(vault)
    let undo = Toaster.shared.current?.action
    undo?()
    undo?()
    return (deleted, layout(vault), vault.draftsToKeep[id]?.text == "X=2")
}

func setsAfterSaving(_ project: Project) -> Bool {
    let contents = VaultContents(projects: [project])
    return (try? Vault.decode(Vault.encode(contents))) == contents
}

// MARK: Comments

/// The set of a project, as text, after merging two copies of it, the first changed last.
func commentsAfterMerging(newer: String, older: String) -> String {
    var set = EnvironmentSet(name: "production")
    set.replaceVariables(with: DotEnv.parse(older), below: DotEnv.linesBelow(older))
    let before = Project(name: "Shop", environments: [set], updatedAt: Date(timeIntervalSinceReferenceDate: 0))
    var after = before
    after.updatedAt = Date(timeIntervalSinceReferenceDate: 100)
    after.environments[0].replaceVariables(with: DotEnv.parse(newer), below: DotEnv.linesBelow(newer))
    return VaultContents(projects: [before]).merging(VaultContents(projects: [after])).contents.projects[0].environments[0].dotEnv
}

/// Of `count` made-up texts, those that lose or change something the second time they are saved,
/// or whose comments aren't all there after the first. The same texts every time.
func textsThatChangeWhenSavedAgain(_ count: Int) -> [String] {
    var state: UInt64 = 7
    func next(_ bound: Int) -> Int {
        state = state &* 6_364_136_223_846_793_005 &+ 1_442_695_040_888_963_407
        return Int(state >> 33) % bound
    }
    let keys = ["A", "B_TOKEN", "C.D", "export E", "F-1"]
    let values = ["", "1", "'a # b'", "\"x\\ny\"", "it's", "`q`", "a b", "#x", "\"open", "'a' b", "é🚀", "\"two\nlines\"", "$X \"y\" 'z'"]
    let comments = ["# note", "#", "## B_TOKEN=old", "# it's \"x", "  # in", "# a = b # c", "#é🚀"]
    var wrong: [String] = []
    for _ in 0..<count {
        var written: [String] = []
        let text = (0..<(1 + next(8))).map { _ -> String in
            switch next(5) {
            case 0: return ["", "  ", "\t"][next(3)]
            case 1, 2:
                let comment = comments[next(comments.count)]
                written.append(comment.trimmingCharacters(in: .whitespaces))
                return comment
            default:
                let line = "\(keys[next(keys.count)])=\(values[next(values.count)])"
                return next(3) == 0 ? line + " " + comments[next(comments.count)] : line
            }
        }.joined(separator: next(4) == 0 ? "\r\n" : "\n")
        var set = EnvironmentSet(name: "")
        set.replaceVariables(with: DotEnv.parse(text), below: DotEnv.linesBelow(text))
        var again = set
        again.replaceVariables(with: DotEnv.parse(set.dotEnv), below: DotEnv.linesBelow(set.dotEnv))
        let kept = set.variables.flatMap(\.above) + set.below
        // A quote left open can take the lines after it into its value.
        let allThere = text.contains("\"") || text.contains("'") || written.sorted() == kept.filter { !$0.isEmpty }.sorted()
        if again != set || !allThere || !DotEnv.invalidLines(set.dotEnv).isEmpty { wrong.append(text) }
    }
    return wrong
}

/// `text`, with the selection between "[" and "]", after ⌘/, marked the same way.
func toggled(_ text: String) -> String? {
    let start = (text as NSString).range(of: "[").location
    let end = (text as NSString).range(of: "]").location - 1
    let plain = text.replacingOccurrences(of: "[", with: "").replacingOccurrences(of: "]", with: "")
    guard let edit = DotEnv.togglingComments(in: plain, at: NSRange(location: start, length: end - start)) else { return nil }
    let result = NSMutableString(string: (plain as NSString).replacingCharacters(in: edit.range, with: edit.text))
    result.insert("]", at: NSMaxRange(edit.selection))
    result.insert("[", at: edit.selection.location)
    return result as String
}

/// Of `count` made-up texts, those ⌘/ twice on a made-up selection doesn't leave as they were.
/// Without quotes: a value over several lines comes back on one.
func textsThatSlashTwiceChanges(_ count: Int) -> [String] {
    var state: UInt64 = 11
    func next(_ bound: Int) -> Int {
        state = state &* 6_364_136_223_846_793_005 &+ 1_442_695_040_888_963_407
        return Int(state >> 33) % bound
    }
    // Nor "##": out of one comment, it is still another.
    let lines = ["A=1", "  B=2", "# note", "#tight", "", "  ", "é🚀=x", "words", "C=1 # x"]
    var wrong: [String] = []
    for _ in 0..<count {
        let written = (0..<(1 + next(6))).map { _ in lines[next(lines.count)] }
        let text = written.joined(separator: next(3) == 0 ? "\r\n" : "\n") as NSString
        let start = next(text.length + 1)
        let selection = NSRange(location: start, length: next(text.length - start + 1))
        guard let once = DotEnv.togglingComments(in: text as String, at: selection) else { continue }
        let after = text.replacingCharacters(in: once.range, with: once.text)
        // "#tight" on its own comes back as "# tight": the same comment.
        guard let twice = DotEnv.togglingComments(in: after, at: once.selection) else { wrong.append(text as String); continue }
        let back = (after as NSString).replacingCharacters(in: twice.range, with: twice.text)
        if back.replacingOccurrences(of: "# tight", with: "#tight") != text as String { wrong.append(text as String) }
    }
    return wrong
}

func variableNames(_ matches: [QuickMatch]) -> [String] {
    matches.compactMap { if case .variable(let variable, _) = $0.item { variable.key } else { nil } }
}

/// How a set shows a comment with a value of PIN, a secret only the older copy knew of, after a
/// backup brings back the variable the comment is of.
func commentHiddenAfterMerging() throws -> String {
    var set = EnvironmentSet(name: "production", variables: [Variable(key: "B", value: "1", isSecret: false)])
    var project = Project(name: "Shop", environments: [set], updatedAt: Date(timeIntervalSinceReferenceDate: 100))
    let newer = VaultContents(projects: [project])
    set.variables.append(Variable(key: "A", value: "1", isSecret: false, above: ["# PIN=1111"]))
    set.secretNames = ["PIN"]
    project.environments = [set]
    project.updatedAt = Date(timeIntervalSinceReferenceDate: 0)
    let merged = newer.merging(VaultContents(projects: [project])).contents.projects[0].environments[0]
    return DotEnvText(merged, revealing: false).string
}
