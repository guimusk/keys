import Testing
@testable import Keys

/// When the vault locks, and what it does with what was still going on.
@Suite("Locking")
@MainActor
struct LockingTests {
    @Test func theUnlockTimeWaitsALittleForSomeoneTyping() {
        #expect(!locks(minutesSinceUnlock: 125, unlockMinutes: 120, typing: true))
        // Not for longer than ten minutes, nor once they stopped using the Mac.
        #expect(locks(minutesSinceUnlock: 130, unlockMinutes: 120, typing: true))
        #expect(locks(minutesSinceUnlock: 125, unlockMinutes: 120, idleMinutes: 1, typing: true))
        // Being idle locks as before.
        #expect(locks(minutesSinceUnlock: 60, unlockMinutes: 120, idleMinutes: 31, idleLock: 30, typing: true))
    }

    @Test func theTimeRunsBehindAnOpenFilePanel() async {
        #expect(await locksBehindAFilePanel())
    }

    @Test func lockingStopsABreachCheckUnderWay() async throws {
        #expect(try await breachRequests { $0.lock() } == 1)
    }

    @Test func turningTheChecksOffStopsOneUnderWay() async throws {
        #expect(try await breachRequests { $0.stopBreachCheck() } == 1)
    }

    @Test func aLockedScreenSaysWhatTheKeychainRefused() async {
        let mac = FakeMac()
        defer { mac.dispose() }
        let vault = mac.launch()
        vault.create()
        vault.lock()
        #expect(vault.lockedNotice == nil)
        mac.keychain.readFailure = .denied
        await vault.unlock()
        #expect(vault.lockedNotice == keychainNotice(.denied))
    }

    // MARK: Text not saved yet

    @Test func typedTextIsThereAfterUnlockingAndNeverAppliedByItself() async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, _) = mac.vaultWithProject()
        #expect(vault.saveNow())
        let environment = vault.projects[0].environments[0].id
        let draft = EnvironmentDraft(base: "", text: "TOKEN=abc")
        vault.drafts[environment] = draft
        #expect(try await mac.backUp(vault).version == 1)
        vault.lock()
        #expect(vault.drafts.isEmpty)
        #expect(try await mac.vaultOnDisk().version == 3)

        let again = mac.launch()
        await again.unlock()
        #expect(again.drafts == [environment: draft])
        #expect(again.projects[0].environments[0].variables.isEmpty)

        // Given up on, it goes from the file too.
        again.drafts = [:]
        again.lock()
        await again.unlock()
        #expect(again.drafts.isEmpty)
        again.lock()
    }

    @Test func typedTextGoesWithEditsThatCouldNotBeSaved() async throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, _) = mac.vaultWithProject()
        #expect(vault.saveNow())
        let environment = vault.projects[0].environments[0].id
        vault.drafts[environment] = EnvironmentDraft(base: "", text: "TOKEN=abc")
        try mac.setWritable(false)
        vault.lock()
        #expect(vault.hasUnsavedEdits)
        await vault.unlock()
        #expect(vault.drafts[environment]?.text == "TOKEN=abc")
        try mac.setWritable(true)
        vault.lock()
    }

    @Test func textWithNothingTypedOrNowhereToGoIsNotKept() throws {
        let mac = FakeMac()
        defer { mac.dispose() }
        let (vault, project) = mac.vaultWithProject()
        #expect(vault.saveNow())
        let bytes = mac.vaultBytes()
        vault.drafts[vault.projects[0].environments[0].id] = EnvironmentDraft(base: "A=1\n", text: "A=1\n")
        // Of an environment that is gone: no environment has this id.
        vault.drafts[project] = EnvironmentDraft(base: "", text: "B=2")
        vault.lock()
        #expect(mac.vaultBytes() == bytes)
    }
}
