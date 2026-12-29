import AppKit

/// Copies values to the clipboard and, for secrets, clears them again after a while.
@MainActor
enum Clipboard {
    /// Marks the copy as concealed and transient, so clipboard managers leave it out (see
    /// nspasteboard.org). Universal Clipboard doesn't go by them: `options` keeps secrets off it.
    private static let concealed = NSPasteboard.PasteboardType("org.nspasteboard.ConcealedType")
    private static let transient = NSPasteboard.PasteboardType("org.nspasteboard.TransientType")
    private static var clearing: Task<Void, Never>?
    /// The copy waiting to be cleared, and the clipboard's count when it was made.
    private static var pending: (board: NSPasteboard, change: Int)?

    /// A private key's longest stay on the clipboard, whatever the setting says.
    static let localOnlySeconds = 30

    /// A secret stays on this Mac: Universal Clipboard doesn't offer it to the person's other devices.
    static func options(secret: Bool) -> NSPasteboard.ContentsOptions {
        secret ? .currentHostOnly : []
    }

    /// `localOnly` clears the copy within `localOnlySeconds` even when the setting says never: for
    /// private keys.
    static func copy(_ text: String, secret: Bool, localOnly: Bool = false) {
        let seconds = write(text, secret: secret, localOnly: localOnly, setting: Preferences.clipboardSeconds, to: .general)
        Toaster.shared.copied(clearsAfter: seconds)
    }

    /// Puts the copy on `board` and returns the seconds until it is cleared, or nil if it stays.
    static func write(_ text: String, secret: Bool, localOnly: Bool, setting: Int, to board: NSPasteboard) -> Int? {
        // Written straight after clearing: `declareTypes` would start the contents over and drop
        // the current-host-only option.
        board.prepareForNewContents(with: options(secret: secret))
        board.setString(text, forType: .string)
        if secret {
            board.setString("", forType: concealed)
            board.setString("", forType: transient)
        }
        clearing?.cancel()
        pending = nil
        let seconds = localOnly ? min(setting > 0 ? setting : localOnlySeconds, localOnlySeconds) : setting
        guard secret, seconds > 0 else { return nil }
        pending = (board, board.changeCount)
        clearing = Task {
            try? await Task.sleep(for: .seconds(seconds))
            guard !Task.isCancelled else { return }
            clearPendingSecret()
        }
        return seconds
    }

    /// Clears now the copy still waiting for its time. Quitting calls it too: the wait ends with
    /// the app, and what was copied would stay on the clipboard.
    static func clearPendingSecret() {
        clearing?.cancel()
        guard let copied = pending else { return }
        pending = nil
        // Something else copied in the meantime: leave it alone.
        if copied.board.changeCount == copied.change { copied.board.clearContents() }
    }
}
