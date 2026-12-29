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
