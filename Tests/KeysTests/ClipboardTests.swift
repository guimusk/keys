import Testing
@testable import Keys

/// One at a time: the app has a single copy waiting to be cleared.
@Suite("Clipboard", .serialized)
@MainActor
struct ClipboardTests {
    @Test func quittingClearsASecretStillWaiting() {
        let clipboard = FakeClipboard()
        defer { clipboard.dispose() }
        #expect(clipboard.copy("made-up password") == 30)
        #expect(clipboard.text == "made-up password")
        Clipboard.clearPendingSecret()
        #expect(clipboard.text == nil)
    }

    @Test func quittingLeavesWhatWasCopiedSince() {
        let clipboard = FakeClipboard()
        defer { clipboard.dispose() }
        _ = clipboard.copy("made-up password")
        clipboard.copyElsewhere("a shopping list")
        Clipboard.clearPendingSecret()
        #expect(clipboard.text == "a shopping list")
    }

    @Test func quittingLeavesACopyThatIsNotSecret() {
        let clipboard = FakeClipboard()
        defer { clipboard.dispose() }
        _ = clipboard.copy("made-up password")
        #expect(clipboard.copy("person@example.com", secret: false) == nil)
        Clipboard.clearPendingSecret()
        #expect(clipboard.text == "person@example.com")
    }

    @Test func withTheSettingAtNeverQuittingClearsNothing() {
        let clipboard = FakeClipboard()
        defer { clipboard.dispose() }
        #expect(clipboard.copy("made-up password", setting: 0) == nil)
        Clipboard.clearPendingSecret()
        #expect(clipboard.text == "made-up password")
    }

    @Test func aPrivateKeyLeavesWhateverTheSetting() {
        let clipboard = FakeClipboard()
        defer { clipboard.dispose() }
        #expect(clipboard.copy("made-up key", localOnly: true, setting: 120) == 30)
        #expect(clipboard.copy("made-up key", localOnly: true, setting: 15) == 15)
        #expect(clipboard.copy("made-up key", localOnly: true, setting: 0) == 30)
        Clipboard.clearPendingSecret()
        #expect(clipboard.text == nil)
    }

    @Test func aSecretIsClearedWhenItsTimeIsUp() async {
        let clipboard = FakeClipboard()
        defer { clipboard.dispose() }
        _ = clipboard.copy("made-up password", setting: 1)
        await clipboard.waitUntilEmpty()
        #expect(clipboard.text == nil)
    }

    /// Off Universal Clipboard, which the concealed and transient marks don't do.
    @Test func everySecretStaysOnThisMac() {
        #expect(staysOnThisMac(secret: true))
        #expect(!staysOnThisMac(secret: false))
    }
}
