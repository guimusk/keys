import Testing
@testable import Keys

/// The version in the file is what keeps an earlier app from opening a vault, and saving it again
/// without what it doesn't know.
@Suite("Vault versions")
@MainActor
struct VaultVersionTests {
    @Test(arguments: LaterContent.allCases)
    func whatEarlierAppsWouldLoseMakesThemRefuseTheFile(content: LaterContent) async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, _) = mac.vaultWithProject()
        content.add(to: &vault.projects[0])
        #expect(vault.saveNow())
        #expect(try await mac.vaultOnDisk().version == 3)
        #expect(try await mac.backUp(vault).version == 3)
        let saved = vault.projects

        // Never back to an earlier version, even without it.
        vault.projects[0] = Project(name: "Plain")
        #expect(vault.saveNow())
        #expect(try await mac.vaultOnDisk().version == 3)
        vault.projects = saved
        vault.lock()
        await vault.unlock()
        #expect(vault.projects == saved)
        vault.lock()
    }

    @Test func aVersion3BackupKeepsItsPrivateKeys() async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, project) = mac.vaultWithProject()
        LaterContent.folder.add(to: &vault.projects[0])
        let file = try sshKeyFile()
        _ = try importKey(file.text, into: vault, project: project)
        let backup = try await mac.backUp(vault)
        #expect(backup.version == 3)
        vault.lock()

        let other = FakeMac()
        defer { other.dispose() }
        let restored = other.launch()
        _ = try await restored.importBackup(from: backup.url, password: "correct horse battery")
        #expect(await revealedFingerprint(restored.projects[0].keys[0], in: restored) == file.fingerprint)
        restored.lock()
    }

    /// A field that isn't in these lists is new: earlier apps drop it when they save. If it holds
    /// something of the person's, `VaultContents.requiredVersion` has to ask for one more version
    /// before it goes in here.
    @Test func everyFieldHasBeenConsideredForTheVersion() throws {
        #expect(fields(of: VaultContents()) == ["projects", "keyring", "removedKeys", "drafts"])
        #expect(fields(of: Project(name: "")) == [
            "id", "name", "symbol", "image", "summary", "tags", "context", "localPath", "links", "environments", "credentials",
            "folders", "keys", "createdAt", "updatedAt", "parentID", "archivedAt", "tint", "iconStyle", "position",
        ])
        #expect(fields(of: Credential()) == [
            "id", "kind", "title", "url", "username", "password", "notes", "symbol", "image", "updatedAt", "movedAt", "recoveryCodes",
            "passwordChangedAt", "breachCount", "breachCheckedAt", "folderID",
        ])
        #expect(fields(of: EnvironmentSet(name: "")) == ["id", "name", "variables"])
        #expect(fields(of: Variable()) == ["id", "key", "value", "isSecret"])
        #expect(fields(of: ProjectLink()) == ["id", "title", "url"])
        #expect(fields(of: RecoveryCode(code: "")) == ["id", "code", "usedAt"])
        #expect(fields(of: CredentialFolder()) == ["id", "name"])
        #expect(fieldsOfAPicture() == ["png", "site"])
        #expect(try fieldsOfAKey() == [
            "id", "name", "notes", "kind", "algorithm", "fingerprint", "publicText", "comment", "storage", "format", "createdAt", "updatedAt",
        ])
    }
}
