import AppKit
import Foundation
@testable import Keys

@MainActor
private final class LockCount {
    var count = 0
}

/// Whether the auto-lock still looks at the time while a file panel is open, which runs the main
/// run loop in a mode of its own.
@MainActor
func locksBehindAFilePanel() async -> Bool {
    // AppKit does this when the app starts.
    CFRunLoopAddCommonMode(CFRunLoopGetMain(), CFRunLoopMode(rawValue: RunLoop.Mode.modalPanel.rawValue as CFString))
    let autoLock = AutoLock()
    let locks = LockCount()
    autoLock.start(every: 0.01, locksAt: { Date.distantPast }, lock: { locks.count += 1 })
    runPanelLoop(seconds: 0.2)
    // Stopped before the usual mode comes back, where any timer runs.
    autoLock.stop()
    for _ in 0..<50 { await Task.yield() }
    return locks.count > 0
}

@MainActor
private func runPanelLoop(seconds: Double) {
    let end = Date().addingTimeInterval(seconds)
    while Date() < end { _ = RunLoop.main.run(mode: .modalPanel, before: end) }
}

/// Answers like the service, but only when let, and doesn't notice it was cancelled.
@MainActor
private final class HeldRangeFetcher: BreachCheck.Fetcher {
    private(set) var asked = 0
    private var held: [CheckedContinuation<Void, Never>] = []

    nonisolated func range(_ prefix: String) async throws -> String {
        await wait()
        return "0018A45C4D1DEF81644B54AB7F969B88D65:0"
    }

    private func wait() async {
        asked += 1
        await withCheckedContinuation { held.append($0) }
    }

    func answer() {
        let waiting = held
        held = []
        waiting.forEach { $0.resume() }
    }
}

/// How many requests a check of five passwords makes in all when `stop` comes during the first.
@MainActor
func breachRequests(stoppedBy stop: @MainActor (Vault) -> Void) async throws -> Int {
    let mac = FakeMac()
    defer { mac.dispose() }
    let (vault, _) = mac.vaultWithProject()
    let fetcher = HeldRangeFetcher()
    vault.breachFetcher = fetcher
    vault.projects[0].credentials = (1...5).map { Credential(title: "\($0)", password: "password \($0)") }
    vault.scheduleBreachCheck(after: 0)
    for _ in 0..<1_000 where fetcher.asked == 0 { try await Task.sleep(for: .milliseconds(5)) }
    stop(vault)
    for _ in 0..<20 {
        fetcher.answer()
        try await Task.sleep(for: .milliseconds(5))
    }
    vault.lock()
    return fetcher.asked
}

/// What a locked screen says when the Keychain refuses the vault's key for `failure`.
func keychainNotice(_ failure: KeychainFailure) -> String {
    KeychainAccessError(status: failure.status).localizedDescription
}
