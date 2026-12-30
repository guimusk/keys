import AppKit
import SwiftUI

/// A set's `.env` to edit, in the colors it is read in. Copying and cutting go through `Clipboard`
/// (see `GuardedTextView`): the secrets are all on screen here.
struct DotEnvEditor: NSViewRepresentable {
    @Binding var text: String
    /// Whether a variable of this name is hidden in the set being edited, and whether a comment that
    /// gives it a value has a secret.
    let hidesValue: (String) -> Bool
    let isSecret: (String) -> Bool
    /// Ready to type as soon as it shows.
    let takesFocus: Bool
    @Environment(\.colorScheme) private var colorScheme

    func makeNSView(context: Context) -> NSScrollView {
        let view = DotEnvEditorView()
        view.takesFocus = takesFocus
        view.delegate = context.coordinator
        let scroll = NSScrollView()
        scroll.drawsBackground = false
        scroll.hasVerticalScroller = true
        scroll.autohidesScrollers = true
        scroll.documentView = view
        return scroll
    }

    func updateNSView(_ scroll: NSScrollView, context: Context) {
        context.coordinator.text = $text
        guard let view = scroll.documentView as? DotEnvEditorView else { return }
        view.hidesValue = hidesValue
        view.isSecret = isSecret
        view.show(text, in: colorScheme)
    }

    func makeCoordinator() -> Coordinator { Coordinator(text: $text) }

    @MainActor
    final class Coordinator: NSObject, NSTextViewDelegate {
        var text: Binding<String>

        init(text: Binding<String>) { self.text = text }

        func textDidChange(_ notification: Notification) {
            guard let view = notification.object as? DotEnvEditorView else { return }
            view.color()
            text.wrappedValue = view.string
        }
    }
}

final class DotEnvEditorView: GuardedEditorView {
    var hidesValue: (String) -> Bool = { _ in true }
    var isSecret: (String) -> Bool = Variable.looksSecret
    private var scheme: ColorScheme?
    /// Where the secrets are.
    private var secrets: [NSRange] = []

    override init() {
        super.init()
        typingAttributes = DotEnvStyle.base
        setAccessibilityLabel(localized("Variáveis como .env"))
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

    func show(_ text: String, in scheme: ColorScheme) {
        guard text != string || scheme != self.scheme else { return }
        self.scheme = scheme
        if text != string {
            string = text
            undoManager?.removeAllActions()
        }
        color()
    }

    /// Colors the text and notes where its secrets are.
    func color() {
        // While an accent is being composed, its letters are the input method's.
        guard !hasMarkedText() else { return }
        var ends: [Int] = [0]
        for character in string { ends.append(ends[ends.count - 1] + character.utf16.count) }
        func range(_ part: Range<Int>) -> NSRange {
            NSRange(location: ends[part.lowerBound], length: ends[part.upperBound] - ends[part.lowerBound])
        }
        secrets = []
        storage.beginEditing()
        storage.setAttributes(DotEnvStyle.base, range: NSRange(location: 0, length: storage.length))
        for token in DotEnv.tokens(string) {
            let place = range(token.range)
            let text = (string as NSString).substring(with: place)
            let kind: DotEnvText.Piece.Kind = switch token.kind {
            case .key: .key
            case .equals: .equals
            case .value: .value
            case .comment: .comment
            }
            storage.addAttribute(.foregroundColor, value: DotEnvStyle.color(of: kind, text), range: place)
            if token.kind == .value, hidesValue(token.key) { secrets.append(place) }
            if token.kind == .comment, let part = DotEnv.secretPart(ofComment: text, isSecret: isSecret) {
                let inside = NSRange(part, in: text)
                secrets.append(NSRange(location: place.location + inside.location, length: inside.length))
            }
        }
        storage.endEditing()
        typingAttributes = DotEnvStyle.base
    }

    /// A secret only with part of one in it, so a line moved by cut and paste isn't cleared.
    override var selectionToCopy: DotEnvText.Copy? {
        let ranges = selectedRanges.map(\.rangeValue).filter { $0.length > 0 }
        guard !ranges.isEmpty else { return nil }
        let text = ranges.map((string as NSString).substring(with:)).joined()
        let secret = hasMarkedText() || ranges.contains { range in secrets.contains { NSIntersectionRange($0, range).length > 0 } }
        return DotEnvText.Copy(text: text, secret: secret)
    }

    // MARK: ⌘/

    /// Makes comments of the selected lines, or lines again.
    @objc func toggleComments(_ sender: Any?) {
        guard !hasMarkedText(), let edit = DotEnv.togglingComments(in: string, at: selectedRange()) else { return }
        // On its own in Undo, apart from what was being typed.
        breakUndoCoalescing()
        insertText(edit.text, replacementRange: edit.range)
        breakUndoCoalescing()
        setSelectedRange(edit.selection)
        scrollRangeToVisible(edit.selection)
    }

    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        // The character and not the key: "/" is with Shift on some keyboards.
        let modifiers = event.modifierFlags.intersection([.command, .option, .control])
        guard window?.firstResponder === self, modifiers == .command, event.charactersIgnoringModifiers == "/" else {
            return super.performKeyEquivalent(with: event)
        }
        toggleComments(nil)
        return true
    }

    override func menu(for event: NSEvent) -> NSMenu? {
        let menu = super.menu(for: event)
        let item = NSMenuItem(title: localized("Comentar ou descomentar as linhas"), action: #selector(toggleComments(_:)), keyEquivalent: "/")
        item.target = self
        menu?.addItem(.separator())
        menu?.addItem(item)
        return menu
    }
}
