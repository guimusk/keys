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
