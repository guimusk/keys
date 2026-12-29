import Testing
@testable import Keys

/// Private keys in the keyring: never in the vault, there after locking, in backups, and refused
/// when changed. All on a `FakeMac`.
@Suite("Keyring")
@MainActor
struct KeyringTests {
    @Test func aPrivateKeyStaysOutOfTheVaultAndComesBackAfterLocking() async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, project) = mac.vaultWithProject()
        let file = try sshKeyFile()
        let key = try importKey(file.text, into: vault, project: project)
        #expect(key.storage == .keyring)
        #expect(vault.privateKeyAvailable(key))
        #expect(mac.secretsKeyItems.count == 1)
        #expect(vault.saveNow())

        // The vault knows the public half only, and moved to version 2 so older apps refuse it.
        let disk = try await mac.vaultOnDisk()
        #expect(disk.version == 2)
        #expect(disk.json.contains(file.fingerprint))
        #expect(!disk.json.contains("PRIVATE"))
        let body = file.text.split(separator: "\n").dropFirst().prefix(3).joined()
        #expect(!disk.json.contains(body.prefix(40)))

        vault.lock()
        let asked = mac.enclave.confirmations.count
        await vault.unlock()
        // One confirmation opened both the vault and the keyring.
        #expect(mac.enclave.confirmations.count == asked + 1)
        #expect(vault.keyringProblem == nil)
        #expect(await revealedFingerprint(vault.projects[0].keys[0], in: vault) == file.fingerprint)
        vault.lock()
    }

    @Test func aVaultWithoutKeysStaysAtVersion1() async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, _) = mac.vaultWithProject()
        #expect(vault.saveNow())
        #expect(try await mac.vaultOnDisk().version == 1)
        #expect(mac.secretsKeyItems.isEmpty)
        vault.lock()
    }

    @Test func showingAPrivateKeyAsksFirst() async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, project) = mac.vaultWithProject()
        let key = try importKey(try sshKeyFile().text, into: vault, project: project)
        mac.enclave.failure = .cancelled
        #expect(!(await revealed(key, in: vault)).contains("OPENSSH PRIVATE KEY"))
        mac.enclave.failure = nil
        #expect(await revealed(key, in: vault).contains("OPENSSH PRIVATE KEY"))
        vault.lock()
    }

    @Test func aChangedKeyringIsRefused() {
        #expect(keyringAfter { _ in } == "opened")
        #expect(keyringAfter { $0 = swappingSeals($0) } == "damaged")
        #expect(keyringAfter { $0.entries[0].name = "GitHub pessoal" } == "damaged")
        #expect(keyringAfter { $0.entries[0].publicText += " " } == "damaged")
        #expect(keyringAfter { $0.entries.reverse() } == "damaged")
        #expect(keyringAfter { $0.entries.removeLast() } == "damaged")
        #expect(keyringAfter { $0.epoch += 1 } == "damaged")
        #expect(keyringAfter { $0.version += 1 } == "newerVersion")
    }

    @Test func aKeyringThatDoesNotOpenNeverStopsTheVaultNorGetsReplaced() async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, project) = mac.vaultWithProject()
        _ = try importKey(try sshKeyFile().text, into: vault, project: project)
        let original = try mac.keyringFile()
        vault.lock()

        mac.loseSecretsKey()
        await vault.unlock()
        #expect(vault.state == .unlocked)
        #expect(vault.keyringProblem != nil)
        #expect(!vault.privateKeyAvailable(vault.projects[0].keys[0]))
        // A new private key can't go in: it would mean a second keyring over the first.
        #expect(throws: KeyringError.unavailable) { try importKey(try sshKeyFile().text, into: vault, project: project) }
        #expect(try mac.keyringFile() == original)
        vault.lock()
    }

    @Test func aKeyringFromAnotherVaultIsNotUsed() async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, project) = mac.vaultWithProject()
        _ = try importKey(try sshKeyFile().text, into: vault, project: project)
        vault.lock()
        try mac.writeKeyring(try keyringOfAnotherMac(like: try mac.keyringFile()))
        await vault.unlock()
        #expect(vault.state == .unlocked)
        #expect(vault.keyringProblem != nil)
        vault.lock()
    }

    @Test func aMissingKeyringIsReported() async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, project) = mac.vaultWithProject()
        _ = try importKey(try sshKeyFile().text, into: vault, project: project)
        vault.lock()
        try mac.removeKeyring()
        await vault.unlock()
        #expect(vault.keyringProblem == KeyringError.missingFile.localizedDescription)
        vault.lock()
    }

    @Test func removedKeysLeaveTheKeyringWhenTheVaultLocksUnlessBroughtBack() async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, project) = mac.vaultWithProject()
        let kept = try importKey(try sshKeyFile().text, into: vault, project: project, name: "kept")
        let gone = try importKey(try sshKeyFile().text, into: vault, project: project, name: "gone")
        let undone = try importKey(try sshKeyFile().text, into: vault, project: project, name: "undone")
        let index = vault.projects.firstIndex { $0.id == project }!
        vault.projects[index].keys.removeAll { $0.id != kept.id }
        // Undo puts one back before the lock.
        vault.projects[index].keys.append(undone)
        vault.lock()
        let ids = Set(try mac.keyringFile().entries.map(\.id))
        #expect(ids == [kept.id, undone.id])
        #expect(!ids.contains(gone.id))
    }

    @Test func anOlderCopyOfTheKeyringPutBackBringsNothingBack() async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, project) = mac.vaultWithProject()
        let kept = try importKey(try sshKeyFile().text, into: vault, project: project, name: "kept")
        let gone = try importKey(try sshKeyFile().text, into: vault, project: project, name: "gone")
        let older = try mac.keyringFile()
        vault.projects[vault.projects.firstIndex { $0.id == project }!].keys.removeAll { $0.id == gone.id }
        vault.lock()
        let current = try mac.keyringFile()
        #expect((current.generation ?? 0) > (older.generation ?? 0))
        // The Keychain keeps the newest generation, which the SSH agent checks too.
        #expect(vault.secretsDeviceKey.keyringGeneration(of: current.id) == current.generation)

        // The older copy, from Backups say, is put back in place: its MAC still checks out.
        try mac.writeKeyring(older)
        await vault.unlock()
        #expect(vault.keyringProblem == KeyringError.olderCopy.localizedDescription)
        var ids = Set(try mac.keyringFile().entries.map(\.id))
        #expect(ids.contains(kept.id) && !ids.contains(gone.id))
        _ = try importKey(try sshKeyFile().text, into: vault, project: project, name: "new")
        ids = Set(try mac.keyringFile().entries.map(\.id))
        #expect(ids.contains(kept.id) && !ids.contains(gone.id))
        #expect((try mac.keyringFile().generation ?? 0) > (current.generation ?? 0))
        vault.lock()
    }

    @Test func renamingAKeyRenamesItInTheKeyring() async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, project) = mac.vaultWithProject()
        _ = try importKey(try sshKeyFile().text, into: vault, project: project, name: "old")
        vault.projects[vault.projects.firstIndex { $0.id == project }!].keys[0].name = "GitHub"
        #expect(vault.saveNow())
        #expect(try mac.keyringFile().entries[0].name == "GitHub")
        vault.lock()
    }

    @Test func aBackupCarriesThePrivateKeysToAnotherMac() async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, project) = mac.vaultWithProject()
        let file = try sshKeyFile()
        _ = try importKey(file.text, into: vault, project: project)
        let backup = try await mac.backUp(vault)
        #expect(backup.version == 2)
        vault.lock()

        // A new Mac: its own Keychain and Secure Enclave, the backup brought over.
        let other = FakeMac()
        defer { other.dispose() }
        let restored = other.launch()
        _ = try await restored.importBackup(from: backup.url, password: "correct horse battery")
        #expect(restored.state == .unlocked)
        let key = restored.projects[0].keys[0]
        #expect(await revealedFingerprint(key, in: restored) == file.fingerprint)
        #expect(try other.keyringFile().id != (try mac.keyringFile().id))
        restored.lock()
    }

    @Test func mergingABackupSealsItsKeysUnderThisKeyring() async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, project) = mac.vaultWithProject()
        let file = try sshKeyFile()
        _ = try importKey(file.text, into: vault, project: project)
        let backup = try await mac.backUp(vault)
        vault.lock()

        let other = FakeMac()
        defer { other.dispose() }
        let (theirs, theirProject) = other.vaultWithProject()
        _ = try importKey(try sshKeyFile().text, into: theirs, project: theirProject, name: "theirs")
        _ = try await theirs.importBackup(from: backup.url, password: "correct horse battery")
        let merged = theirs.allKeys.first { $0.key.fingerprint == file.fingerprint }!.key
        #expect(await revealedFingerprint(merged, in: theirs) == file.fingerprint)
        #expect(try other.keyringFile().entries.count == 2)
        theirs.lock()
    }

    @Test func aBackupWithoutKeysStaysAtVersion1() async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, _) = mac.vaultWithProject()
        #expect(try await mac.backUp(vault).version == 1)
        vault.lock()
    }

    @Test func aSecureEnclaveKeyKeepsOnlyItsHandle() async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, project) = mac.vaultWithProject()
        let key = try await vault.generateKey(.secureEnclave, name: "SE", comment: "se@keys", to: project)
        #expect(key.storage == .secureEnclave)
        #expect(key.algorithm == "ECDSA P-256")
        #expect(key.publicText.hasPrefix("ecdsa-sha2-nistp256 "))
        #expect(vault.privateKeyAvailable(key))
        // Never shown or exported.
        #expect(await revealed(key, in: vault) == "missingKey")
        vault.lock()
    }

    @Test(arguments: [Vault.NewKey.ed25519, .ecdsa, .age])
    func newKeysAreMadeAndKept(kind: Vault.NewKey) async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, project) = mac.vaultWithProject()
        let key = try await vault.generateKey(kind, name: "new", comment: "c", to: project)
        #expect(vault.privateKeyAvailable(key))
        #expect(await revealedFingerprint(key, in: vault) == key.fingerprint)
        vault.lock()
    }

    @Test func aKeyringSomeoneElseSealedIsRefused() async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, project) = mac.vaultWithProject()
        _ = try importKey(try sshKeyFile().text, into: vault, project: project)
        vault.lock()
        // Same id, same Secure Enclave key, a secrets key someone else knows.
        let forged = try forgedKeyring(like: try mac.keyringFile())
        try mac.writeKeyring(forged)
        await vault.unlock()
        #expect(vault.keyringProblem == KeyringError.otherVault.localizedDescription)
        // Nothing new is sealed under it.
        #expect(throws: KeyringError.unavailable) { try importKey(try sshKeyFile().text, into: vault, project: project) }
        #expect(try mac.keyringFile() == forged)
        vault.lock()
    }

    @Test func aKeyringNoVaultNamesIsSetAsideNotUsed() async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, project) = mac.vaultWithProject()
        vault.lock()
        try mac.plantKeyring(for: vault)
        let planted = try mac.keyringFile()
        await vault.unlock()
        #expect(vault.keyringProblem == nil)
        let file = try sshKeyFile()
        let key = try importKey(file.text, into: vault, project: project)
        #expect(try mac.keyringFile().id != planted.id)
        #expect(mac.unclaimedKeyrings.count == 1)
        #expect(await revealedFingerprint(key, in: vault) == file.fingerprint)
        vault.lock()
    }

    @Test func aKeyChangedUnderTheSameIDDoesNotGetTheOldPrivateKey() async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, project) = mac.vaultWithProject()
        let key = try importKey(try sshKeyFile().text, into: vault, project: project)
        let changed = try anotherKey(withTheIDOf: key)
        vault.projects[0].keys = vault.projects[0].keys.map { $0.id == key.id ? changed : $0 }
        let current = vault.projects.flatMap(\.keys).first { $0.id == key.id }!
        #expect(!vault.privateKeyAvailable(current))
        #expect(await revealed(current, in: vault) == "mismatchedKey")
        vault.lock()
    }

    @Test func aBackupOnlyBringsPrivateKeysThatMatchTheirItems() throws {
        #expect(try keysTakenIn(pairing: ["a": "a", "b": "b"]) == ["a", "b"])
        #expect(try keysTakenIn(pairing: ["a": "a", "b": "c"]) == ["a"])
    }

    @Test func aKeyringKeyThatNoLongerOpensLeavesTheVaultOpening() async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, project) = mac.vaultWithProject()
        _ = try importKey(try sshKeyFile().text, into: vault, project: project)
        vault.lock()
        mac.loseSecretsKeyInEnclave()
        await vault.unlock()
        #expect(vault.state == .unlocked)
        #expect(vault.keyringProblem != nil)
        vault.lock()
    }

    @Test func aRemovedKeyStaysInTheKeyringWhenItsVaultWasNotSaved() async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, project) = mac.vaultWithProject()
        let key = try importKey(try sshKeyFile().text, into: vault, project: project)
        #expect(vault.saveNow())
        // Another copy of the app saves the vault meanwhile: this one's edits are kept aside.
        let other = mac.launch()
        await other.unlock()
        other.addProject()
        other.lock()
        vault.projects[vault.projects.firstIndex { $0.id == project }!].keys.removeAll()
        vault.lock()
        #expect(try mac.keyringFile().entries.map(\.id) == [key.id])

        // Nor does opening the edits kept aside take it out: the vault beside them still has it.
        try mac.useAsVault(try #require(mac.files().first { $0.hasPrefix("vault-unsaved-") }))
        let aside = mac.launch()
        await aside.unlock()
        #expect(aside.allKeys.isEmpty)
        aside.lock()
        #expect(try mac.keyringFile().entries.map(\.id) == [key.id])
    }

    @Test func aRemovedKeyLeavesTheKeyringEvenIfTheLockNeverCame() async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, project) = mac.vaultWithProject()
        let kept = try importKey(try sshKeyFile().text, into: vault, project: project, name: "kept")
        let gone = try importKey(try sshKeyFile().text, into: vault, project: project, name: "gone")
        vault.deleteKey(gone.id, from: project)
        #expect(vault.saveNow())
        // Still there for undo; then the app ends without locking.
        #expect(try mac.keyringFile().entries.count == 2)
        let again = mac.launch()
        await again.unlock()
        #expect(try mac.keyringFile().entries.map(\.id) == [kept.id])
        again.lock()
    }

    @Test func aRemovedKeyLeavesTheKeyringWhenTheSaveOnlyWorkedLater() async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, project) = mac.vaultWithProject()
        let key = try importKey(try sshKeyFile().text, into: vault, project: project)
        #expect(vault.saveNow())
        vault.deleteKey(key.id, from: project)
        try mac.setWritable(false)
        vault.lock()
        try mac.setWritable(true)
        #expect(vault.saveUnsaved())
        #expect(try mac.keyringFile().entries.count == 1)
        await vault.unlock()
        #expect(try mac.keyringFile().entries.isEmpty)
        vault.lock()
    }

    @Test func aKeyWhoseVaultWasNeverSavedStaysInTheKeyring() async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, project) = mac.vaultWithProject()
        _ = try importKey(try sshKeyFile().text, into: vault, project: project)
        #expect(vault.saveNow())
        let unsaved = try importKey(try sshKeyFile().text, into: vault, project: project)
        // The app ends before the vault is saved: the keyring has the only copy of this one.
        let again = mac.launch()
        await again.unlock()
        #expect(again.allKeys.count == 1)
        again.lock()
        #expect(try mac.keyringFile().entries.contains { $0.id == unsaved.id })
    }

    @Test func startingOverSetsTheOldKeyringAside() async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, project) = mac.vaultWithProject()
        _ = try importKey(try sshKeyFile().text, into: vault, project: project)
        vault.lock()
        try mac.damageVault()
        let fresh = mac.launch()
        await fresh.unlock()
        fresh.setAsideUnreadable()
        fresh.create()
        #expect(fresh.state == .unlocked)
        #expect(!mac.files().contains("keyring.keys"))
        #expect(mac.unclaimedKeyrings.count == 1)
        fresh.lock()
    }

    @Test func aSecondCopysFirstKeyDoesNotReplaceTheFirstCopysKeyring() async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (first, project) = mac.vaultWithProject()
        first.lock()
        let a = mac.launch(), b = mac.launch()
        await a.unlock()
        await b.unlock()
        _ = try importKey(try sshKeyFile().text, into: a, project: project)
        #expect(a.saveNow())
        let keyring = try mac.keyringFile()
        #expect(throws: VaultError.changedMeanwhile) { try importKey(try sshKeyFile().text, into: b, project: project) }
        #expect(try mac.keyringFile() == keyring)
        #expect(mac.unclaimedKeyrings.isEmpty)
        a.lock()
        b.lock()
    }

    @Test func importingANewerCopyKeepsAKeyOnlyThisMacHas() async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, project) = mac.vaultWithProject()
        let file = try sshKeyFile()
        let key = try importKey(file.text, into: vault, project: project)
        try await mac.importNewerCopyWithoutKeys(into: vault)
        #expect(vault.projects[0].name == "Changed there")
        vault.lock()
        #expect(try mac.keyringFile().entries.map(\.id) == [key.id])
        await vault.unlock()
        #expect(await revealedFingerprint(vault.projects[0].keys[0], in: vault) == file.fingerprint)
        vault.lock()
    }

    @Test func aValueAnImportReplacesStaysInBackups() async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, _) = mac.vaultWithProject()
        vault.projects[0].name = "Typed here"
        try await mac.importNewerCopyWithoutKeys(into: vault)
        #expect(vault.projects[0].name == "Changed there")
        vault.lock()
        var names: [String] = []
        for copy in mac.copies() where copy.hasPrefix("vault-") {
            try mac.useCopyAsVault(copy)
            let restored = mac.launch()
            await restored.unlock()
            names += restored.projects.map(\.name)
            restored.lock()
        }
        #expect(names.contains("Typed here"))
    }

    @Test func aKeyAnotherCopyBringsBackStaysInTheKeyring() async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, project) = mac.vaultWithProject()
        let key = try importKey(try sshKeyFile().text, into: vault, project: project)
        let backup = try await mac.backUp(vault).url
        vault.projects[0].keys.removeAll()
        vault.lock()
        #expect(try mac.keyringFile().entries.isEmpty)

        let a = mac.launch(), b = mac.launch()
        await a.unlock()
        await b.unlock()
        _ = try await b.importBackup(from: backup, password: "correct horse battery")
        #expect(b.saveNow())
        #expect(try mac.keyringFile().entries.map(\.id) == [key.id])
        _ = try importKey(try sshKeyFile().text, into: a, project: project, name: "other")
        #expect(try mac.keyringFile().entries.map(\.id).contains(key.id))
        b.lock()
        a.lock()
    }

    @Test func aNewKeyGivenUpOnIsNotAdded() async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, project) = mac.vaultWithProject()
        let making = Task { try await vault.generateKey(.ed25519, name: "new", comment: "", to: project) }
        making.cancel()
        await #expect(throws: CancellationError.self) { try await making.value }
        #expect(vault.allKeys.isEmpty)
        #expect(!mac.files().contains("keyring.keys"))
        vault.lock()
    }

    @Test func undoEndsWhenTheVaultLocks() async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, project) = mac.vaultWithProject()
        let key = try importKey(try sshKeyFile().text, into: vault, project: project)
        vault.deleteKey(key.id, from: project)
        #expect(Toaster.shared.current != nil)
        vault.lock()
        #expect(Toaster.shared.current == nil)
    }

    @Test func importingOverADamagedVaultKeepsItsKeyring() async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, project) = mac.vaultWithProject()
        _ = try importKey(try sshKeyFile().text, into: vault, project: project)
        let backup = try await mac.backUp(vault)
        _ = try importKey(try sshKeyFile().text, into: vault, project: project, name: "after the backup")
        let old = try mac.keyringFile()
        vault.lock()
        try mac.damageVault()
        let restored = mac.launch()
        await restored.unlock()
        _ = try await restored.importBackup(from: backup.url, password: "correct horse battery")
        #expect(restored.state == .unlocked)
        #expect(try mac.keyringFile().id != old.id)
        #expect(mac.unclaimedKeyrings.count == 1)
        restored.lock()
    }

    @Test func aDeletedKeyComesBackWithUndoAndKeepsItsPrivateHalf() async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, project) = mac.vaultWithProject()
        let key = try importKey(try sshKeyFile().text, into: vault, project: project)
        vault.deleteKey(key.id, from: project)
        #expect(vault.allKeys.isEmpty)
        vault.restoreKey(key, at: 0, in: project)
        #expect(vault.allKeys.map(\.key.id) == [key.id])
        vault.lock()
        #expect(try mac.keyringFile().entries.map(\.id) == [key.id])
    }
}
