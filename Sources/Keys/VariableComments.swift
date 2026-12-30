import AppKit
import SwiftUI

/// Comments of a set as its list shows them: small and gray, a secret's value masked as anywhere.
struct CommentLines: View {
    let lines: [String]
    var revealing = false
    let isSecret: (String) -> Bool

    var body: some View {
        Text(lines.map { DotEnv.shown(comment: $0, revealing: revealing, isSecret: isSecret) }.joined(separator: "\n"))
            .font(.system(size: 11.5, design: .monospaced))
            .lineSpacing(3)
            .foregroundStyle(Theme.paper.opacity(0.55))
            .frame(maxWidth: .infinity, alignment: .leading)
            .fixedSize(horizontal: false, vertical: true)
    }
}

/// A comment being typed where it stands. Every letter counts at once, as in the fields beside it;
/// Return or a click elsewhere closes it, and Escape puts back what was there.
struct CommentEditor: View {
    /// Above the variable, with as many lines as wanted, instead of at the end of its line.
    let severalLines: Bool
    let isSecret: (String) -> Bool
    let write: (String) -> Void
    let close: () -> Void
    let cancel: () -> Void
    @State private var text: String

    init(_ text: String, severalLines: Bool, isSecret: @escaping (String) -> Bool, write: @escaping (String) -> Void, close: @escaping () -> Void, cancel: @escaping () -> Void) {
        _text = State(initialValue: text)
        self.severalLines = severalLines
        self.isSecret = isSecret
        self.write = write
        self.close = close
        self.cancel = cancel
    }

    var body: some View {
        HStack(alignment: .top, spacing: 8) {
            Text("#")
                .foregroundStyle(Theme.paper.opacity(0.4))
                .frame(height: DotEnvReader.lineHeight)
                .accessibilityHidden(true)
            CommentField(text: $text, severalLines: severalLines, isSecret: isSecret, close: close, cancel: cancel)
                .overlay(alignment: .topLeading) {
                    if text.isEmpty {
                        Text(localized("Escreva um comentário"))
                            .foregroundStyle(Theme.paper.opacity(0.3))
                            .frame(height: DotEnvReader.lineHeight)
                            .allowsHitTesting(false)
                            .accessibilityHidden(true)
                    }
                }
        }
        .font(.system(size: 12.5, design: .monospaced))
        .modifier(FieldSurface())
        .help(severalLines ? localized("Return conclui, ⌥Return abre outra linha, Esc desfaz") : localized("Return conclui, Esc desfaz"))
        .onChange(of: text) { write(text) }
    }
}

/// The text of a `CommentEditor`. AppKit's own because a comment may have a secret in it, and what
/// is copied from here goes through `Clipboard` like the rest.
struct CommentField: NSViewRepresentable {
    @Binding var text: String
    let severalLines: Bool
    let isSecret: (String) -> Bool
    let close: () -> Void
    let cancel: () -> Void

    func makeNSView(context: Context) -> CommentTextView {
        let view = CommentTextView()
        view.string = text
        view.isSecret = isSecret
        view.takesFocus = true
        view.delegate = context.coordinator
        view.setSelectedRange(NSRange(location: view.string.utf16.count, length: 0))
        return view
    }

    func updateNSView(_ view: CommentTextView, context: Context) {
        context.coordinator.field = self
        view.isSecret = isSecret
        if view.string != text, !view.hasMarkedText() { view.string = text }
    }

    func sizeThatFits(_ proposal: ProposedViewSize, nsView view: CommentTextView, context: Context) -> CGSize? {
        guard let width = proposal.width, width.isFinite, width > 0 else { return nil }
        return CGSize(width: width, height: view.height(forWidth: width))
    }

    func makeCoordinator() -> Coordinator { Coordinator(field: self) }

    @MainActor
    final class Coordinator: NSObject, NSTextViewDelegate {
        var field: CommentField

        init(field: CommentField) { self.field = field }

        func textDidChange(_ notification: Notification) {
            guard let view = notification.object as? CommentTextView else { return }
            field.text = view.string
            view.invalidateIntrinsicContentSize()
        }

        /// Pasted with line breaks where there is only one line, it goes in without them. Before the
        /// change and not after it, or undoing would look for text that is no longer there.
        func textView(_ view: NSTextView, shouldChangeTextIn range: NSRange, replacementString text: String?) -> Bool {
            guard !field.severalLines, let text, text.contains(where: \.isNewline) else { return true }
            let lines = text.components(separatedBy: .newlines).filter { !$0.isEmpty }
            if !lines.isEmpty { view.insertText(lines.joined(separator: " "), replacementRange: range) }
            return false
        }

        func textDidEndEditing(_ notification: Notification) { field.close() }

        func textView(_ view: NSTextView, doCommandBy selector: Selector) -> Bool {
            switch selector {
            case #selector(NSResponder.insertNewline(_:)):
                if field.severalLines, NSApp.currentEvent?.modifierFlags.contains(.shift) == true { return false }
                field.close()
            case #selector(NSResponder.insertNewlineIgnoringFieldEditor(_:)):
                // ⌥Return.
                if field.severalLines { view.insertNewline(nil) } else { field.close() }
            case #selector(NSResponder.insertTab(_:)):
                view.window?.selectNextKeyView(nil)
                field.close()
            case #selector(NSResponder.cancelOperation(_:)):
                field.cancel()
            default:
                return false
            }
            return true
        }
    }
}

final class CommentTextView: GuardedEditorView {
    var isSecret: (String) -> Bool = Variable.looksSecret

    override init() {
        super.init()
        var attributes = DotEnvStyle.base
        attributes[.foregroundColor] = NSColor(Theme.paper.opacity(0.85))
        typingAttributes = attributes
        textContainerInset = .zero
        textContainer?.lineFragmentPadding = 0
        setAccessibilityLabel(localized("Comentário"))
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

    func height(forWidth width: CGFloat) -> CGFloat {
        guard let layoutManager, let textContainer else { return DotEnvReader.lineHeight }
        if frame.width != width { setFrameSize(NSSize(width: width, height: frame.height)) }
        layoutManager.ensureLayout(for: textContainer)
        return max(DotEnvReader.lineHeight, ceil(layoutManager.usedRect(for: textContainer).maxY))
    }

    /// A secret when the comment gives one, whatever part of it is selected.
    override var selectionToCopy: DotEnvText.Copy? {
        guard let text = super.selectionToCopy?.text else { return nil }
        let lines = string.components(separatedBy: .newlines)
        return DotEnvText.Copy(text: text, secret: lines.contains { DotEnv.secretPart(ofComment: $0, isSecret: isSecret) != nil })
    }
}
