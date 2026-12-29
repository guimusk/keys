// Helpers for the clipboard and text editor tests, apart from Testing for the reason given in
// Fixtures.swift.
import AppKit
@testable import Keys

/// A clipboard of its own, never the Mac's.
@MainActor
final class FakeClipboard {
    private let board = NSPasteboard.withUniqueName()

    var text: String? { board.string(forType: .string) }

    /// Copies as Keys does, with `setting` seconds in Settings, and returns the seconds until it is
    /// cleared (nil when it stays).
    func copy(_ text: String, secret: Bool = true, localOnly: Bool = false, setting: Int = 30) -> Int? {
        Clipboard.write(text, secret: secret, localOnly: localOnly, setting: setting, to: board)
    }

    /// Something copied in another app.
    func copyElsewhere(_ text: String) {
        board.clearContents()
        board.setString(text, forType: .string)
    }

    /// Waits until the clipboard is empty, for 10 seconds at most.
    func waitUntilEmpty() async {
        for _ in 0..<200 where text != nil {
            try? await Task.sleep(for: .milliseconds(50))
        }
    }

    func dispose() {
        Clipboard.clearPendingSecret()
        board.releaseGlobally()
    }
}

/// Whether a copy is kept from the person's other devices.
@MainActor
func staysOnThisMac(secret: Bool) -> Bool {
    Clipboard.options(secret: secret).contains(.currentHostOnly)
}

/// What a new text editor changes in what is typed, on a Mac that has the substitutions on and
/// after the app's launch turned them off.
@MainActor
func editorSubstitutions(afterLaunch: Bool) -> [String] {
    let keys = ["NSAutomaticQuoteSubstitutionEnabled", "NSAutomaticDashSubstitutionEnabled", "NSAutomaticPeriodSubstitutionEnabled"]
    let defaults = UserDefaults.standard
    defer { keys.forEach { defaults.removeObject(forKey: $0) } }
    keys.forEach { defaults.set(true, forKey: $0) }
    if afterLaunch { Preferences.keepTextAsTyped() }
    let editor = NSTextView()
    var on: [String] = []
    if editor.isAutomaticQuoteSubstitutionEnabled { on.append("quotes") }
    if editor.isAutomaticDashSubstitutionEnabled { on.append("dashes") }
    // A text view has no property for this one.
    if defaults.bool(forKey: keys[2]) { on.append("full stops") }
    return on
}
