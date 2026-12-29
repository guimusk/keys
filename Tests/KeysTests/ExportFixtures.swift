import Foundation
@testable import Keys

@MainActor
extension FakeMac {
    /// Exports a backup of `vault`, over a file holding `existing` if given: "saved" or the error,
    /// the keys left out, what the file holds then, and whether the date of the last backup changed.
    func export(_ vault: Vault, over existing: String? = nil) async -> (result: String, leftOut: [String], file: String?, recorded: Bool) {
        let file = url(.standard).deletingLastPathComponent().appendingPathComponent("\(UUID().uuidString).keys-backup")
        if let existing { try? Data(existing.utf8).write(to: file) }
        let suite = "keys.tests.export.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        defer { defaults.removePersistentDomain(forName: suite) }
        var result = "saved"
        var leftOut: [String] = []
        do {
            leftOut = try await vault.exportBackup(password: "correct horse battery", to: file, defaults: defaults)
        } catch {
            result = "\(error)"
        }
        return (result, leftOut, try? String(contentsOf: file, encoding: .utf8), Preferences.lastBackup(in: defaults) != nil)
    }

    /// Exports the environment as a .env: what the file holds, "no file", or the error with it.
    func exportEnvironment(_ environment: EnvironmentSet.ID, of project: Project.ID, from vault: Vault) -> String {
        let file = url(.standard).deletingLastPathComponent().appendingPathComponent("\(UUID().uuidString).env")
        var failure = ""
        do { try vault.exportEnvironment(environment, of: project, to: file) } catch { failure = "\(error): " }
        return failure + ((try? String(contentsOf: file, encoding: .utf8)) ?? "no file")
    }
}
