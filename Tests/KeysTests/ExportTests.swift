import Testing
@testable import Keys

/// Files taken out of the vault, which may have locked while the person was choosing where to put
/// them. On a `FakeMac`.
@Suite("Exporting")
@MainActor
struct ExportTests {
    @Test func aLockedVaultExportsNoBackup() async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, _) = mac.vaultWithProject()
        vault.lock()
        let new = await mac.export(vault)
        #expect(new.result == "locked")
        #expect(new.file == nil)
        #expect(!new.recorded)
        #expect(await mac.export(vault, over: "last month's").file == "last month's")
    }

    @Test func theBackupSaysWhichPrivateKeysItCouldNotTake() async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, project) = mac.vaultWithProject()
        _ = try importKey(try sshKeyFile().text, into: vault, project: project, name: "Deploy")
        // It never leaves this Mac, so it isn't missing.
        try await vault.generateKey(.secureEnclave, name: "SE", comment: "", to: project)
        let whole = await mac.export(vault)
        #expect(whole.result == "saved")
        #expect(whole.leftOut.isEmpty)
        vault.lock()

        try mac.removeKeyring()
        await vault.unlock()
        let without = await mac.export(vault)
        #expect(without.result == "saved")
        #expect(without.leftOut == ["Deploy"])
        vault.lock()
    }

    @Test func onlyTheRealVaultsBackupCountsForTheReminder() async {
        let mac = FakeMac()
        defer { mac.dispose() }
        for folder in [FakeMac.Folder.standard, .custom] {
            let vault = mac.launch(folder)
            vault.create()
            #expect(vault.isRealVault == (folder == .standard))
            let exported = await mac.export(vault)
            #expect(exported.result == "saved")
            #expect(exported.recorded == (folder == .standard))
            vault.lock()
        }
        #expect(!Vault(previewing: .unlocked).isRealVault)
    }

    @Test func anEnvironmentIsExportedAsItIsNowAndNotFromALockedVault() {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, project) = mac.vaultWithProject()
        let environment = vault.projects[0].environments[0].id
        vault.projects[0].environments[0].variables = [Variable(key: "A", value: "1")]
        #expect(mac.exportEnvironment(environment, of: project, from: vault) == "A=1\n")
        vault.lock()
        #expect(mac.exportEnvironment(environment, of: project, from: vault) == "locked: no file")
    }
}
