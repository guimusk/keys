import AppKit
import SwiftUI

/// Text with secrets in it, to select from. What is selected leaves only by a copy through
/// `Clipboard`, which marks a secret, keeps it on this Mac and clears it later. AppKit's other ways
/// out put it where nothing would clear it, so they are shut: dragging it to another app, the
/// Services and Share menus, looking it up, and the clipboard the Find panels share.
class GuardedTextView: NSTextView {
    /// Where a copy goes; tests put something else here.
    var copyOut: (DotEnvText.Copy) -> Void = { Clipboard.copy($0.text, secret: $0.secret) }

    /// What a copy of the selection takes; nil with nothing selected.
    var selectionToCopy: DotEnvText.Copy? {
        let text = selectedRanges.map { (string as NSString).substring(with: $0.rangeValue) }.joined()
        return text.isEmpty ? nil : DotEnvText.Copy(text: text, secret: true)
    }

    override func copy(_ sender: Any?) {
        if let selectionToCopy { copyOut(selectionToCopy) }
    }

    override func cut(_ sender: Any?) {
        guard isEditable, let selectionToCopy else { return }
        copyOut(selectionToCopy)
        insertText("", replacementRange: selectedRange())
    }

    // MARK: Ways out

    override var writablePasteboardTypes: [NSPasteboard.PasteboardType] { [] }
    override func writeSelection(to pboard: NSPasteboard, type: NSPasteboard.PasteboardType) -> Bool { false }
    override func writeSelection(to pboard: NSPasteboard, types: [NSPasteboard.PasteboardType]) -> Bool { false }
    override func validRequestor(forSendType sendType: NSPasteboard.PasteboardType?, returnType: NSPasteboard.PasteboardType?) -> Any? { nil }
    override func dragSelection(with event: NSEvent, offset mouseOffset: NSSize, slideBack: Bool) -> Bool { false }
    override func quickLook(with event: NSEvent) {}
    override func performFindPanelAction(_ sender: Any?) {}
    override func performTextFinderAction(_ sender: Any?) {}
    override func startSpeaking(_ sender: Any?) {}

    override func validateUserInterfaceItem(_ item: any NSValidatedUserInterfaceItem) -> Bool {
        switch item.action {
        case #selector(performFindPanelAction(_:)), #selector(performTextFinderAction(_:)), #selector(startSpeaking(_:)): false
        case #selector(copy(_:)): selectionToCopy != nil
        case #selector(cut(_:)): isEditable && selectionToCopy != nil
        default: super.validateUserInterfaceItem(item)
        }
    }

    /// Only what this text can do, in place of the system's menu and its Share and Look Up.
    override func menu(for event: NSEvent) -> NSMenu? {
        let menu = NSMenu()
        if isEditable { menu.addItem(withTitle: localized("Recortar"), action: #selector(cut(_:)), keyEquivalent: "") }
        menu.addItem(withTitle: localized("Copiar"), action: #selector(copy(_:)), keyEquivalent: "")
        if isEditable { menu.addItem(withTitle: localized("Colar"), action: #selector(paste(_:)), keyEquivalent: "") }
        menu.addItem(.separator())
        menu.addItem(withTitle: localized("Selecionar tudo"), action: #selector(selectAll(_:)), keyEquivalent: "")
        for item in menu.items { item.target = self }
        return menu
    }

    /// No checking, completing or rewriting: each reads the text, or changes it.
    func turnOffAssistance() {
        isAutomaticQuoteSubstitutionEnabled = false
        isAutomaticDashSubstitutionEnabled = false
        isAutomaticTextReplacementEnabled = false
        isAutomaticSpellingCorrectionEnabled = false
        isAutomaticTextCompletionEnabled = false
        isAutomaticDataDetectionEnabled = false
        isAutomaticLinkDetectionEnabled = false
        isContinuousSpellCheckingEnabled = false
        isGrammarCheckingEnabled = false
        writingToolsBehavior = .none
    }
}

/// A `GuardedTextView` to type in, outside a field: plain text as wide as its place, ready to type
/// when it is asked to be.
class GuardedEditorView: GuardedTextView {
    var takesFocus = false
    /// A text view made this way doesn't keep its storage alive.
    let storage: NSTextStorage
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
        insertionPointColor = NSColor(Theme.paper)
        selectedTextAttributes = [.backgroundColor: NSColor(Theme.paper.opacity(0.24))]
        turnOffAssistance()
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
}

// MARK: A field

/// A field for a secret shown on screen. It is AppKit's own because SwiftUI's gives no say in what
/// copying from it does. Plain, for the rows that draw their own surface; the others add
/// `FieldSurface`.
struct SecretField: NSViewRepresentable {
    let placeholder: String
    @Binding var text: String

    init(_ placeholder: String, text: Binding<String>) {
        self.placeholder = placeholder
        _text = text
    }

    func makeNSView(context: Context) -> GuardedTextField {
        let field = GuardedTextField(string: text)
        field.placeholderString = placeholder
        field.font = .monospacedSystemFont(ofSize: 12.5, weight: .regular)
        field.textColor = NSColor(Theme.paper)
        field.isBordered = false
        field.drawsBackground = false
        field.focusRingType = .none
        field.usesSingleLineMode = true
        field.lineBreakMode = .byClipping
        field.cell?.isScrollable = true
        field.setContentHuggingPriority(.defaultLow, for: .horizontal)
        field.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        field.setAccessibilityLabel(placeholder)
        field.delegate = context.coordinator
        return field
    }

    func updateNSView(_ field: GuardedTextField, context: Context) {
        context.coordinator.text = $text
        if field.stringValue != text { field.stringValue = text }
    }

    func makeCoordinator() -> Coordinator { Coordinator(text: $text) }

    @MainActor
    final class Coordinator: NSObject, NSTextFieldDelegate {
        var text: Binding<String>

        init(text: Binding<String>) { self.text = text }

        func controlTextDidChange(_ notification: Notification) {
            if let field = notification.object as? NSTextField { text.wrappedValue = field.stringValue }
        }
    }
}

/// A text field whose text is typed in a `GuardedTextView`.
final class GuardedTextField: NSTextField {
    override class var cellClass: AnyClass? {
        get { Cell.self }
        set {}
    }

    final class Cell: NSTextFieldCell {
        private lazy var editor: GuardedTextView = {
            let editor = GuardedTextView(frame: .zero)
            editor.isFieldEditor = true
            editor.isRichText = false
            editor.allowsUndo = true
            editor.insertionPointColor = NSColor(Theme.paper)
            editor.turnOffAssistance()
            return editor
        }()

        override func fieldEditor(for controlView: NSView) -> NSTextView? { editor }
    }
}
