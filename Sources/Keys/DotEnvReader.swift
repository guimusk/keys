import AppKit
import SwiftUI

/// A set's `.env` to read, in an editor's colors, and to select from: with the mouse across lines,
/// by double click a whole name or value, and with ⌘A. Copying goes through `Clipboard` (see
/// `GuardedTextView`), whether the secrets are on screen or masked.
struct DotEnvReader: NSViewRepresentable {
    let text: DotEnvText
    /// At least this wide, so a selection can start right of a short line.
    var minWidth: CGFloat = 0
    /// The line under the pointer, nil when it leaves.
    @Binding var pointedLine: Int?
    @Environment(\.colorScheme) private var colorScheme

    static let lineHeight: CGFloat = 18

    func makeNSView(context: Context) -> DotEnvTextView { DotEnvTextView() }

    func updateNSView(_ view: DotEnvTextView, context: Context) {
        view.show(text, in: colorScheme)
        view.onPoint = { if pointedLine != $0 { pointedLine = $0 } }
    }

    func sizeThatFits(_ proposal: ProposedViewSize, nsView: DotEnvTextView, context: Context) -> CGSize? {
        nsView.show(text, in: colorScheme)
        return CGSize(width: max(nsView.textWidth, minWidth), height: CGFloat(text.lines.count) * Self.lineHeight)
    }
}

final class DotEnvTextView: GuardedTextView {
    private(set) var shown = DotEnvText([], revealing: false)
    private var scheme: ColorScheme?
    /// How wide the longest line is.
    private(set) var textWidth: CGFloat = 0
    /// Told the line under the pointer as it moves, and nil when it leaves.
    var onPoint: (Int?) -> Void = { _ in }

    init() {
        // One line per variable, however long.
        let container = NSTextContainer(size: NSSize(width: CGFloat.greatestFiniteMagnitude, height: .greatestFiniteMagnitude))
        container.lineFragmentPadding = 0
        let layout = NSLayoutManager()
        layout.addTextContainer(container)
        let storage = NSTextStorage()
        storage.addLayoutManager(layout)
        self.storage = storage
        super.init(frame: .zero, textContainer: container)
        isEditable = false
        isSelectable = true
        drawsBackground = false
        textContainerInset = .zero
        isVerticallyResizable = false
        isHorizontallyResizable = false
        selectedTextAttributes = [.backgroundColor: NSColor(Theme.paper.opacity(0.24))]
        turnOffAssistance()
        setAccessibilityLabel(localized("Variáveis como .env"))
        // The pointer over the buttons laid on the text is still over its line.
        addTrackingArea(NSTrackingArea(rect: .zero, options: [.mouseMoved, .mouseEnteredAndExited, .activeInActiveApp, .inVisibleRect], owner: self))
    }

    /// A text view made this way doesn't keep its storage alive.
    private let storage: NSTextStorage

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

    override init(frame: NSRect, textContainer: NSTextContainer?) { fatalError("use init()") }

    func show(_ text: DotEnvText, in scheme: ColorScheme) {
        guard text != shown || scheme != self.scheme else { return }
        // The same lines in other colors keep the selection; other lines start over.
        let selection = text.string == shown.string ? selectedRanges : [NSValue(range: NSRange(location: 0, length: 0))]
        shown = text
        self.scheme = scheme
        storage.setAttributedString(Self.colored(text))
        selectedRanges = selection
        if let layoutManager, let textContainer {
            layoutManager.ensureLayout(for: textContainer)
            textWidth = ceil(layoutManager.usedRect(for: textContainer).width)
        }
    }

    private static func colored(_ text: DotEnvText) -> NSAttributedString {
        let result = NSMutableAttributedString(string: text.string, attributes: DotEnvStyle.base)
        for piece in text.pieces {
            let color = piece.masked ? DotEnvStyle.quiet : DotEnvStyle.color(of: piece.kind, piece.shown)
            result.addAttribute(.foregroundColor, value: color, range: piece.range)
        }
        return result
    }

    // MARK: Selecting

    override var selectionToCopy: DotEnvText.Copy? { shown.copy(of: selectedRanges.map(\.rangeValue)) }

    override func selectionRange(forProposedRange proposed: NSRange, granularity: NSSelectionGranularity) -> NSRange {
        var range = super.selectionRange(forProposedRange: proposed, granularity: granularity)
        switch granularity {
        case .selectByWord:
            if proposed.length == 0 {
                range = shown.word(at: proposed.location) ?? range
            } else {
                // Dragged on from a double click: whole at both ends.
                range = [proposed.location, NSMaxRange(proposed) - 1].compactMap(shown.word(at:)).reduce(range, NSUnionRange)
            }
        case .selectByParagraph:
            // Without the line break: pasted in a terminal, it would run the line.
            while range.length > 0, (string as NSString).character(at: NSMaxRange(range) - 1) == 10 { range.length -= 1 }
        default: break
        }
        return shown.withWholeMasks(range)
    }

    /// One selection at a time: it goes when something else takes the keyboard.
    override func resignFirstResponder() -> Bool {
        setSelectedRange(NSRange(location: 0, length: 0))
        return super.resignFirstResponder()
    }

    // MARK: The line under the pointer

    /// The line `event` is on, nil above and below them all.
    private func line(at event: NSEvent) -> Int? {
        let line = Int((convert(event.locationInWindow, from: nil).y / DotEnvReader.lineHeight).rounded(.down))
        return shown.lines.indices.contains(line) ? line : nil
    }

    override func mouseMoved(with event: NSEvent) {
        // The text cursor only on the text, not on the buttons over it.
        if let hit = window?.contentView?.superview?.hitTest(event.locationInWindow), hit !== self {
            NSCursor.arrow.set()
        } else {
            super.mouseMoved(with: event)
        }
        onPoint(line(at: event))
    }

    override func mouseEntered(with event: NSEvent) {
        super.mouseEntered(with: event)
        onPoint(line(at: event))
    }

    override func mouseExited(with event: NSEvent) {
        super.mouseExited(with: event)
        onPoint(nil)
    }

    // MARK: Menu

    override func menu(for event: NSEvent) -> NSMenu? { menu(forLine: line(at: event) ?? -1) }

    func menu(forLine line: Int) -> NSMenu {
        let menu = NSMenu()
        menu.autoenablesItems = false
        func add(_ title: String, _ action: Selector, enabled: Bool) {
            let item = menu.addItem(withTitle: title, action: action, keyEquivalent: "")
            item.target = self
            item.tag = line
            item.isEnabled = enabled
        }
        add(localized("Copiar a seleção"), #selector(copy(_:)), enabled: selectionToCopy != nil)
        menu.addItem(.separator())
        add(localized("Copiar só o valor"), #selector(copyValue(_:)), enabled: shown.value(ofLine: line) != nil)
        add(localized("Copiar a linha"), #selector(copyWholeLine(_:)), enabled: shown.wholeLine(line) != nil)
        menu.addItem(.separator())
        add(localized("Selecionar tudo"), #selector(selectAll(_:)), enabled: !shown.string.isEmpty)
        return menu
    }

    @objc func copyValue(_ sender: NSMenuItem) {
        if let copy = shown.value(ofLine: sender.tag) { copyOut(copy) }
    }

    @objc func copyWholeLine(_ sender: NSMenuItem) {
        if let copy = shown.wholeLine(sender.tag) { copyOut(copy) }
    }
}

/// How a `.env` is written on screen, to read and to edit.
@MainActor
enum DotEnvStyle {
    static var base: [NSAttributedString.Key: Any] {
        let font = NSFont.monospacedSystemFont(ofSize: 12.5, weight: .regular)
        let paragraph = NSMutableParagraphStyle()
        paragraph.minimumLineHeight = DotEnvReader.lineHeight
        paragraph.maximumLineHeight = DotEnvReader.lineHeight
        return [
            .font: font, .paragraphStyle: paragraph, .foregroundColor: NSColor(Theme.paper),
            // In the middle of the line: the room left over goes above the text.
            .baselineOffset: (DotEnvReader.lineHeight - ceil(font.ascender - font.descender)) / 2,
        ]
    }

    static var quiet: NSColor { NSColor(Theme.paper.opacity(0.35)) }

    /// The key, a quiet "=", the value (quoted ones in the string color), and comments in gray.
    static func color(of kind: DotEnvText.Piece.Kind, _ text: String) -> NSColor {
        let color: Color = switch kind {
        case .key: Theme.color(.sky)
        case .equals, .lineBreak: Theme.paper.opacity(0.4)
        case .comment: Theme.paper.opacity(0.55)
        case .value: ["'", "\"", "`"].contains(text.first) ? Theme.color(.mint) : Theme.color(.amber)
        }
        return NSColor(color)
    }
}

/// What to copy from the line under the pointer: its value alone, or all of it.
struct LineCopyButtons: View {
    let text: DotEnvText
    let line: Int

    var body: some View {
        HStack(spacing: 2) {
            Image(systemName: "doc.on.doc")
                .font(.system(size: 9.5, weight: .medium))
                .foregroundStyle(Theme.muted)
                .padding(.leading, 8)
                .accessibilityHidden(true)
            // A comment has no value to copy apart.
            if text.lines.indices.contains(line), text.lines[line] != nil {
                button(localized("Valor"), help: localized("Copiar só o valor"), copy: text.value(ofLine: line))
            }
            button(localized("Linha"), help: localized("Copiar a linha"), copy: text.wholeLine(line))
        }
        // No taller than its line: reaching for a button never lands on the next one.
        .frame(height: DotEnvReader.lineHeight)
        .background(Theme.panel, in: Capsule())
        .overlay(Capsule().strokeBorder(Theme.paper.opacity(0.18)))
        .fixedSize()
    }

    private func button(_ title: String, help: String, copy: DotEnvText.Copy?) -> some View {
        Button {
            if let copy { Clipboard.copy(copy.text, secret: copy.secret) }
        } label: {
            Text(title)
                .font(.system(size: 11, weight: .medium))
                .padding(.horizontal, 7)
                .frame(maxHeight: .infinity)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(copy == nil)
        .opacity(copy == nil ? 0.4 : 1)
        .help(help)
        .accessibilityLabel(help)
    }
}
