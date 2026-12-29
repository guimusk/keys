// Helpers that need AppKit, kept apart from the tests (see Fixtures.swift).
import AppKit
import SwiftUI
@testable import Keys

private func said(_ copy: DotEnvText.Copy) -> String { copy.text + (copy.secret ? " secret" : "") }

/// What copying `part` of the text on screen takes, with " secret" when it is one. "a…b" is from
/// the first a to the end of the last b.
func copied(_ part: String, in text: DotEnvText) -> String? {
    let string = text.string as NSString
    let ends = part.components(separatedBy: "…")
    let first = string.range(of: ends[0])
    let last = string.range(of: ends[ends.count - 1], options: .backwards)
    guard !part.isEmpty else { return text.copy(of: [NSRange(location: 3, length: 0)]).map(said) }
    return text.copy(of: [ends.count > 1 ? NSUnionRange(first, last) : first]).map(said)
}

@MainActor
private func reader(_ variables: [Variable]) -> DotEnvTextView {
    let view = DotEnvTextView()
    view.show(DotEnvText(variables, revealing: false), in: .dark)
    return view
}

@MainActor
private func clicked(on part: String, in variables: [Variable], _ granularity: NSSelectionGranularity) -> String {
    let view = reader(variables)
    let at = (view.string as NSString).range(of: part).location
    return (view.string as NSString).substring(with: view.selectionRange(forProposedRange: NSRange(location: at, length: 0), granularity: granularity))
}

@MainActor func doubleClicked(on part: String, in variables: [Variable]) -> String { clicked(on: part, in: variables, .selectByWord) }
@MainActor func tripleClicked(on part: String, in variables: [Variable]) -> String { clicked(on: part, in: variables, .selectByParagraph) }

/// The ways AppKit has to take a text view's selection somewhere other than by `copy`, that work.
@MainActor
private func openWays(out view: NSTextView) -> [String] {
    let board = NSPasteboard.withUniqueName()
    defer { board.releaseGlobally() }
    var open: [String] = []
    if view.writeSelection(to: board, types: [.string]) || view.writeSelection(to: board, type: .string) { open.append("pasteboard") }
    if board.string(forType: .string) != nil { open.append("text on the pasteboard") }
    if !view.writablePasteboardTypes.isEmpty { open.append("types") }
    if view.validRequestor(forSendType: .string, returnType: nil) != nil { open.append("services") }
    for action in ["performFindPanelAction:", "performTextFinderAction:", "startSpeaking:"] {
        let item = NSMenuItem(title: "", action: Selector((action)), keyEquivalent: "")
        if view.validateUserInterfaceItem(item) { open.append(action) }
    }
    return open
}

@MainActor
func waysOut(of variables: [Variable]) -> (copied: String?, others: [String]) {
    let view = reader(variables)
    var copied: String?
    view.copyOut = { copied = said($0) }
    view.selectAll(nil)
    view.copy(nil as Any?)
    return (copied, openWays(out: view))
}

@MainActor
func lineMenu(of variables: [Variable], line: Int) -> (titles: [String], enabled: [Bool], copied: [String]) {
    let view = reader(variables)
    var copied: [String] = []
    view.copyOut = { copied.append(said($0)) }
    let items = view.menu(forLine: line).items.filter { !$0.isSeparatorItem }
    for item in items where item.isEnabled && item.action != #selector(NSText.selectAll(_:)) {
        _ = view.perform(item.action, with: item)
    }
    return (items.map(\.title), items.map(\.isEnabled), copied)
}

/// The line reported with the pointer at each height, and after it leaves.
@MainActor
func pointedLines(in variables: [Variable], heights: [CGFloat]) -> [Int?] {
    let view = reader(variables)
    view.frame = NSRect(x: 0, y: 0, width: 300, height: 54)
    var lines: [Int?] = []
    view.onPoint = { lines.append($0) }
    func event(_ height: CGFloat) -> NSEvent {
        NSEvent.mouseEvent(
            with: .mouseMoved, location: view.convert(NSPoint(x: 10, y: height), to: nil), modifierFlags: [], timestamp: 0,
            windowNumber: 0, context: nil, eventNumber: 0, clickCount: 0, pressure: 0
        )!
    }
    for height in heights { view.mouseMoved(with: event(height)) }
    view.mouseExited(with: NSEvent.enterExitEvent(
        with: .mouseExited, location: .zero, modifierFlags: [], timestamp: 0, windowNumber: 0, context: nil,
        eventNumber: 0, trackingNumber: 0, userData: nil
    )!)
    return lines
}

/// A field with a secret, everything in it selected, copied and then cut.
@MainActor
func guardedField(_ text: String) -> (copied: [String], others: [String], left: String) {
    let field = GuardedTextField(string: text)
    let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 200, height: 40), styleMask: [.borderless], backing: .buffered, defer: true)
    window.isReleasedWhenClosed = false
    window.contentView?.addSubview(field)
    field.selectText(nil)
    guard let editor = field.currentEditor() as? GuardedTextView else { return ([], ["not typed in a guarded view"], field.stringValue) }
    var copied: [String] = []
    editor.copyOut = { copied.append(said($0)) }
    let others = openWays(out: editor)
    editor.copy(nil as Any?)
    editor.cut(nil)
    return (copied, others, editor.string)
}

// MARK: The editor

@MainActor
private func editor(_ text: String) -> DotEnvEditorView {
    let view = DotEnvEditorView()
    view.show(text, in: .dark)
    return view
}

@MainActor
func copiedInEditor(_ part: String, of text: String) -> String? {
    let view = editor(text)
    var copied: String?
    view.copyOut = { copied = said($0) }
    view.setSelectedRange((view.string as NSString).range(of: part))
    view.copy(nil as Any?)
    return copied
}

@MainActor
func waysOutOfEditor(_ text: String) -> [String] {
    let view = editor(text)
    view.selectAll(nil)
    return openWays(out: view)
}

/// `more` typed at the end of `text`: what the editor tells it has, how many colors it shows it in,
/// and what an undo leaves.
@MainActor
func typedInEditor(_ text: String, adding more: String) -> (told: [String], colors: Int, afterUndo: String) {
    let view = editor(text)
    var told: [String] = []
    let coordinator = DotEnvEditor.Coordinator(text: Binding(get: { view.string }, set: { told.append($0) }))
    view.delegate = coordinator
    view.setSelectedRange(NSRange(location: view.string.utf16.count, length: 0))
    view.insertText(more, replacementRange: view.selectedRange())
    var colors: Set<NSColor> = []
    view.textStorage?.enumerateAttribute(.foregroundColor, in: NSRange(location: 0, length: view.string.utf16.count)) { value, _, _ in
        if let color = value as? NSColor { colors.insert(color) }
    }
    view.breakUndoCoalescing()
    let seen = told
    view.undoManager?.undo()
    return (seen, colors.count, view.string)
}
