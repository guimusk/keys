import Foundation
@testable import Keys
import KeysCore

private func minute(_ value: Int) -> Date { Date(timeIntervalSinceReferenceDate: Double(value) * 60) }

/// Merges two copies of a project that each gained things the other doesn't have. Here changed at
/// minute 10, with a new password for the shared access; there at minute 20, with a new name and
/// another value for the shared variable. `reversed` brings this one's into the other's.
func mergingTwoCopies(reversed: Bool) throws -> (name: String, accesses: [String], variables: [String], others: [String], repeatUpdates: Int) {
    var base = Project(name: "Loja")
    base.updatedAt = minute(0)
    base.environments = [EnvironmentSet(name: "development", variables: [Variable(key: "BOTH", value: "base")])]
    base.credentials = [Credential(title: "Painel", password: "old", updatedAt: minute(0))]

    var here = base
    here.updatedAt = minute(10)
    here.environments[0].variables[0].value = "here"
    here.environments[0].variables.append(Variable(key: "HERE", value: "1"))
    here.environments.append(EnvironmentSet(name: "staging"))
    here.credentials[0].password = "newest"
    here.credentials[0].updatedAt = minute(10)
    here.credentials.append(Credential(title: "Here", password: "h", updatedAt: minute(10)))
    here.links = [ProjectLink(title: "Docs", url: "https://example.com")]
    here.addFolder(named: "Prod")
    here.keys = [KeyItem(try ImportedKey.generateSSH(.ed25519, comment: ""), name: "Deploy")]

    var there = base
    there.name = "Loja nova"
    there.updatedAt = minute(20)
    there.environments[0].variables[0].value = "there"
    there.environments[0].variables.append(Variable(key: "THERE", value: "1"))
    there.credentials.append(Credential(title: "There", password: "t", updatedAt: minute(20)))

    let (mine, theirs) = reversed ? (there, here) : (here, there)
    let merged = VaultContents(projects: [mine]).merging(VaultContents(projects: [theirs])).contents
    let project = merged.projects[0]
    var others = project.environments.map { "env \($0.name)" }
    others += project.folders.map { "folder \($0.name)" }
    others += project.keys.map { "key \($0.name)" }
    others += project.links.map { "link \($0.title)" }
    return (
        project.name,
        project.credentials.map { "\($0.title)=\($0.password)" }.sorted(),
        project.environments[0].variables.map { "\($0.key)=\($0.value)" }.sorted(),
        others.sorted(),
        merged.merging(VaultContents(projects: [theirs])).updated
    )
}

/// The values of a variable that each Mac added on its own, the older with `older` and the newer
/// with `newer`, in the order the merged .env file has them.
func mergingAVariableMadeTwice(_ older: String, _ newer: String, reversed: Bool) -> [String] {
    var a = Project(name: "Loja")
    a.updatedAt = minute(10)
    var b = a
    b.updatedAt = minute(20)
    a.environments[0].variables = [Variable(key: "TOKEN", value: older)]
    b.environments[0].variables = [Variable(key: "TOKEN", value: newer)]
    let (mine, theirs) = reversed ? (b, a) : (a, b)
    let merged = VaultContents(projects: [mine]).merging(VaultContents(projects: [theirs])).contents
    return DotEnv.parse(merged.projects[0].environments[0].dotEnv).map(\.value)
}

/// Reads as a backup a file that isn't there or, with `missing` false, one that isn't a backup:
/// "not read" when the file is what failed, or the error.
func readingBackup(missing: Bool) -> String {
    let url = FileManager.default.temporaryDirectory.appendingPathComponent("keys-no-backup-\(UUID().uuidString).keys-backup")
    defer { try? FileManager.default.removeItem(at: url) }
    if !missing { try? Data("not a backup".utf8).write(to: url) }
    do {
        _ = try VaultBackup.read(from: url)
        return "read"
    } catch is CocoaError {
        return "not read"
    } catch {
        return "\(error)"
    }
}
