import AppKit
import SwiftUI

/// A set's `.env` to edit, in the colors it is read in. Copying and cutting go through `Clipboard`
/// (see `GuardedTextView`): the secrets are all on screen here.
struct DotEnvEditor: NSViewRepresentable {
    @Binding var text: String
    /// Whether a variable of this name is a secret in the set being edited.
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

final class DotEnvEditorView: GuardedTextView {
    var isSecret: (String) -> Bool = Variable.looksSecret
    var takesFocus = false
    private var scheme: ColorScheme?
    /// Where the secrets are.
    private var secrets: [NSRange] = []
    /// A text view made this way doesn't keep its storage alive.
    private let storage: NSTextStorage
    /// Its own: what was typed here can't be undone once the text is closed.
    private let undoing = UndoManager()

    init() {
        let container = NSTextContainer(size: NSSize(width: 0, height: CGFloat.greatestFiniteMagnitude))
        container.widthTracksTextView = true
        let layout = NSLayoutManager()
        layout.addTextContainer(container)
        let storage = NSTextStorage()
        storage.addLayoutManager(layout)
        self.storage = storage
        super.init(frame: .zero, textContainer: container)
        isRichText = false
        allowsUndo = true
        drawsBackground = false
        isVerticallyResizable = true
        maxSize = NSSize(width: CGFloat.greatestFiniteMagnitude, height: .greatestFiniteMagnitude)
        autoresizingMask = .width
        typingAttributes = DotEnvStyle.base
        insertionPointColor = NSColor(Theme.paper)
        selectedTextAttributes = [.backgroundColor: NSColor(Theme.paper.opacity(0.24))]
        turnOffAssistance()
        setAccessibilityLabel(localized("Variáveis como .env"))
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

    override init(frame: NSRect, textContainer: NSTextContainer?) { fatalError("use init()") }

    override var undoManager: UndoManager? { undoing }

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        guard takesFocus, let window else { return }
        takesFocus = false
        window.makeFirstResponder(self)
    }

    func show(_ text: String, in scheme: ColorScheme) {
        guard text != string || scheme != self.scheme else { return }
        self.scheme = scheme
        if text != string {
            string = text
            undoing.removeAllActions()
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
            if token.kind == .value, isSecret(token.key) { secrets.append(place) }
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
}
