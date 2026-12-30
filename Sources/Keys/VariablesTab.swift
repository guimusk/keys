import SwiftUI

/// The title being typed, and whether its set was just made for it.
struct SetNaming: Equatable {
    let id: EnvironmentSet.ID
    var isNew = false
}

/// One set of variables in the project's list: its title, which a click changes, its menu
/// (import, export, order, duplicate, delete), then its variables, those matching `query` while
/// there's a search.
struct EnvironmentSection: View {
    @Binding var project: Project
    @EnvironmentObject private var vault: Vault
    let environmentID: EnvironmentSet.ID
    var query = ""
    /// The set whose title is being typed, in any of the project's sections.
    @Binding var naming: SetNaming?
    /// The variable whose name or comment is being typed, in any of the project's sections.
    @Binding var typing: Variable.ID?
    let addVariable: () -> Void
    @State private var confirmingDelete = false
    @State private var notice: String?
    /// Shown as a `.env` file instead of as rows to edit; the choice is kept for every set.
    @AppStorage(EnvironmentSection.asDotEnvKey) private var asDotEnv = false
    nonisolated static let asDotEnvKey = "variablesAsDotEnv"

    private var searching: Bool { !Search.words(query).isEmpty }
    /// Searching opens every set it finds something in.
    private var open: Bool { searching || !vault.foldedSets.contains(environmentID) }
    private var isNaming: Bool { naming?.id == environmentID }

    var body: some View {
        if let environment {
            let visible = environment.variables(matching: query, or: typing)
            // One with no variables that is being written as text, or has comments, shows it whichever way the others are seen.
            let asText = asDotEnv || (environment.variables.isEmpty && !(environment.isBlank && draft.wrappedValue == nil))
            let writing = open && asText && !searching && draft.wrappedValue?.isChanged == true
            VStack(alignment: .leading, spacing: 8) {
                header(environment, typing: writing)
                if environment.name.isEmpty && !searching { suggestions }
                if open { content(environment, visible: visible, asText: asText) }
            }
            // The time limit waits a little rather than lock over what is being typed.
            .onChange(of: writing || isNaming, initial: true) { _, busy in vault.setUnsavedText(busy, for: environmentID) }
            .onDisappear { vault.setUnsavedText(false, for: environmentID) }
            .confirmationDialog(localized("Apagar o conjunto \(environment.displayName)?"), isPresented: $confirmingDelete) {
                Button(localized("Apagar conjunto"), role: .destructive, action: delete)
            } message: {
                Text(localized("As variáveis dele saem do cofre."))
            }
        }
    }

    @ViewBuilder
    private func content(_ environment: EnvironmentSet, visible: [Variable], asText: Bool) -> some View {
        if environment.isBlank && draft.wrappedValue == nil {
            if !searching { start }
        } else if asText && (!visible.isEmpty || !searching) {
            DotEnvView(set: searching ? environment.found(by: query) : environment, dotEnv: environment.dotEnv, draft: draft, canEdit: !searching) { draft in
                var result = (added: 0, updated: 0, removed: 0)
                let comments = environment.comments
                update { result = (try? $0.save(draft)) ?? result }
                if result != (0, 0, 0) {
                    show(localized("\(result.added) novas, \(result.updated) atualizadas, \(result.removed) removidas"))
                } else if self.environment?.comments != comments {
                    show(localized("Comentários atualizados"))
                }
            } bringIn: { draft in
                var result = (added: 0, updated: 0)
                update { result = $0.join(draft) }
                show(localized("\(result.added) novas, \(result.updated) atualizadas"))
            }
        } else if !visible.isEmpty {
            Card {
                VStack(spacing: 0) {
                    ForEach(visible) { variable in
                        if variable.id != visible.first?.id { RowDivider() }
                        if let binding = binding(for: variable.id) {
                            VariableRow(variable: binding, isSecret: environment.isSecret, showsPart: !searching) { isTyping in
                                if isTyping { typing = variable.id } else if typing == variable.id { typing = nil }
                            } remove: {
                                remove(variable.id)
                            }
                        }
                    }
                    if !searching, !environment.below.isEmpty {
                        RowDivider()
                        CommentLines(lines: environment.below.filter { !$0.isEmpty }, isSecret: environment.isSecret)
                            .padding(.vertical, 8)
                            .help(localized("Comentário do fim do conjunto. Para mudar, edite como texto."))
                    }
                }
            }
        }
        // Not under the text being edited: a variable added there would leave it out of date.
        if !searching && !environment.isBlank && !(asText && draft.wrappedValue != nil) {
            Button(action: addVariable) {
                Label(localized("Adicionar variável"), systemImage: "plus")
                    .font(.system(size: 11.5, weight: .medium))
                    .foregroundStyle(Theme.muted)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
    }

    /// The ways to fill an empty set.
    private var start: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(localized("Conjunto vazio. Comece de um destes jeitos:"))
                .font(.system(size: 12))
                .foregroundStyle(Theme.muted)
            HStack(spacing: 8) {
                Button(localized("Adicionar variável"), action: addVariable)
                Button(localized("Escrever como texto")) { draft.wrappedValue = EnvironmentDraft(base: "", text: "") }
                Button(localized("Colar um .env"), action: importClipboard)
                Button(localized("Importar um arquivo…"), action: importFile)
            }
            .buttonStyle(PillButtonStyle(prominent: false))
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.paper.opacity(0.035), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(Theme.hairline))
    }

    /// Usual titles for a set that has none, those the project doesn't have yet.
    private var suggestions: some View {
        HStack(spacing: 6) {
            ForEach(EnvironmentSet.suggestedNames.filter { name in !project.environments.contains { $0.name == name } }, id: \.self) { name in
                Button(name) {
                    project.renameSet(environmentID, to: name)
                    if isNaming { naming = nil }
                }
                .buttonStyle(PillButtonStyle(prominent: false))
            }
        }
    }

    private var environment: EnvironmentSet? {
        project.environments.first { $0.id == environmentID }
    }

    /// The text being typed in the `.env` editor, kept by the vault: it outlives this view.
    private var draft: Binding<EnvironmentDraft?> {
        Binding(get: { vault.drafts[environmentID] }, set: { vault.drafts[environmentID] = $0 })
    }

    private func header(_ environment: EnvironmentSet, typing: Bool) -> some View {
        HStack(spacing: 6) {
            Button {
                withAnimation(.easeInOut(duration: 0.18)) {
                    if open { vault.foldedSets.insert(environmentID) } else { vault.foldedSets.remove(environmentID) }
                }
            } label: {
                Image(systemName: "chevron.right")
                    .font(.system(size: 9, weight: .bold))
                    .foregroundStyle(Theme.muted)
                    .rotationEffect(.degrees(open ? 90 : 0))
                    .frame(width: 16, height: 24)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .disabled(searching)
            .help(open ? localized("Recolher") : localized("Expandir"))
            .accessibilityLabel(localized("Conjunto \(environment.displayName)"))
            .accessibilityValue(open ? localized("aberto") : localized("fechado"))
            if isNaming {
                SetTitleField(original: environment.name) { title in
                    // Unless it got another title meanwhile, such as one of the suggestions.
                    if self.environment?.name == environment.name { project.renameSet(environmentID, to: title) }
                    if isNaming { naming = nil }
                } cancel: {
                    let isNew = naming?.isNew == true
                    naming = nil
                    // Given up on before anything went in it: as if it had never been made.
                    if isNew, let set = self.environment, set.name.isEmpty, set.isBlank, draft.wrappedValue == nil {
                        _ = project.removeSet(environmentID)
                    }
                }
            } else {
                Button { naming = SetNaming(id: environmentID) } label: {
                    Text(environment.displayName)
                        .font(.system(size: 12.5, weight: .semibold))
                        .foregroundStyle(environment.name.isEmpty ? Theme.muted : Theme.paper)
                        .lineLimit(1)
                        .frame(minHeight: 24)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .help(localized("Mudar o título"))
            }
            Text("\(environment.variables.count)")
                .font(.system(size: 11).monospacedDigit())
                .foregroundStyle(Theme.muted)
            Spacer(minLength: 8)
            if let notice {
                Text(notice)
                    .font(.system(size: 11.5))
                    .foregroundStyle(Theme.muted)
                    .transition(.opacity)
            }
            if open && !environment.variables.isEmpty { ViewModePicker(asDotEnv: $asDotEnv) }
            Menu {
                actions(environment, typing: typing)
            } label: {
                Image(systemName: "ellipsis")
                    .font(.system(size: 11, weight: .medium))
                    .frame(width: 24, height: 24)
                    .contentShape(Circle())
            }
            .menuStyle(.button)
            .buttonStyle(.plain)
            .menuIndicator(.hidden)
            .fixedSize()
            .help(localized("Importar, exportar e organizar o conjunto"))
        }
        .contentShape(Rectangle())
        .contextMenu { actions(environment, typing: typing) }
    }

    @ViewBuilder
    private func actions(_ environment: EnvironmentSet, typing: Bool) -> some View {
        Group {
            Button(localized("Importar de um arquivo .env…"), action: importFile)
            Button(localized("Colar da área de transferência"), action: importClipboard)
        }
        // They would change the variables under the text being typed.
        .disabled(typing)
        Divider()
        Button(localized("Copiar como .env")) {
            Clipboard.copy(environment.dotEnv, secret: true)
            show(localized("Copiado como .env"))
        }
        .disabled(environment.isBlank)
        // For tools that don't take a "#" at the end of a line.
        Button(localized("Copiar sem comentários")) {
            Clipboard.copy(environment.dotEnvWithoutComments, secret: true)
            show(localized("Copiado sem comentários"))
        }
        .disabled(!environment.hasComments || environment.variables.isEmpty)
        Button(localized("Salvar arquivo .env…"), action: exportFile)
            .disabled(environment.isBlank)
        Divider()
        Button(localized("Renomear…")) { naming = SetNaming(id: environmentID) }
        Button(localized("Duplicar")) {
            withAnimation(.easeInOut(duration: 0.2)) { _ = project.duplicateSet(environmentID) }
        }
        // A search hides some of the sets: the places changed wouldn't be the ones seen.
        Button(localized("Mover para cima")) { move(by: -1) }
            .disabled(searching || !project.canMoveSet(environmentID, by: -1))
        Button(localized("Mover para baixo")) { move(by: 1) }
            .disabled(searching || !project.canMoveSet(environmentID, by: 1))
        Divider()
        Button(localized("Apagar…"), role: .destructive) {
            // An empty set takes nothing with it, and can be put back.
            if environment.isBlank && draft.wrappedValue?.isChanged != true { delete() } else { confirmingDelete = true }
        }
    }

    private func move(by step: Int) {
        withAnimation(.easeInOut(duration: 0.2)) { project.moveSet(environmentID, by: step) }
    }

    private func delete() {
        withAnimation(.easeInOut(duration: 0.2)) { vault.deleteSet(environmentID, from: project.id) }
    }

    /// Takes a variable out, with a way to put it back for a few seconds.
    private func remove(_ id: Variable.ID) {
        var removed: RemovedVariable?
        update { removed = $0.removeVariable(id) }
        guard let removed else { return }
        let projectID = project.id
        let environmentID = self.environmentID
        Toaster.shared.deleted(localized("Variável apagada")) {
            vault.restoreVariable(removed, in: environmentID, of: projectID)
        }
    }

    /// Changes this set in place, found by id rather than by position.
    private func update(_ change: (inout EnvironmentSet) -> Void) {
        guard let index = project.environments.firstIndex(where: { $0.id == environmentID }) else { return }
        change(&project.environments[index])
    }

    /// The variable with `id`, looked up on every read and write, so removing one while it's on
    /// screen can't reach past the end of the list.
    private func binding(for id: Variable.ID) -> Binding<Variable>? {
        guard let current = environment?.variables.first(where: { $0.id == id }) else { return nil }
        return Binding(
            get: { environment?.variables.first { $0.id == id } ?? current },
            set: { new in update { $0.change(to: new) } }
        )
    }

    private func merge(_ text: String) {
        let entries = DotEnv.parse(text)
        guard !entries.isEmpty else {
            show(localized("Nenhuma variável encontrada"))
            return
        }
        var result = (added: 0, updated: 0)
        update { result = $0.merge(entries, below: DotEnv.linesBelow(text)) }
        vault.foldedSets.remove(environmentID)
        let counts = localized("\(result.added) novas, \(result.updated) atualizadas")
        let invalid = DotEnv.invalidLines(text)
        if invalid.isEmpty {
            show(counts)
        } else {
            show(counts + ". " + invalidLinesMessage(invalid), seconds: 12)
        }
    }

    private func importFile() {
        let panel = NSOpenPanel()
        panel.canChooseFiles = true
        panel.showsHiddenFiles = true
        panel.message = localized("Escolha um arquivo .env")
        if let folder = projectFolder { panel.directoryURL = folder }
        guard panel.runModal() == .OK, let url = panel.url else { return }
        do {
            merge(try String(contentsOf: url, encoding: .utf8))
        } catch {
            show(error.localizedDescription)
        }
    }

    private func importClipboard() {
        merge(NSPasteboard.general.string(forType: .string) ?? "")
    }

    /// Writes the set to a file the person picks. The file is plain text, as tools expect it to be.
    private func exportFile() {
        guard let environment else { return }
        let projectID = project.id
        let panel = NSSavePanel()
        panel.nameFieldStringValue = environment.fileName
        panel.showsHiddenFiles = true
        panel.message = localized("O arquivo fica sem criptografia, como as ferramentas esperam. Não o coloque no Git.")
        if let folder = projectFolder { panel.directoryURL = folder }
        guard panel.runModal() == .OK, let url = panel.url else { return }
        do {
            // The vault may have locked, or the variables changed, while the panel was open.
            try vault.exportEnvironment(environmentID, of: projectID, to: url)
            show(localized("Salvo em \(url.lastPathComponent)"))
        } catch {
            show(error.localizedDescription)
        }
    }

    private var projectFolder: URL? {
        let path = (project.localPath as NSString).expandingTildeInPath
        return path.isEmpty ? nil : URL(fileURLWithPath: path)
    }

    private func show(_ text: String, seconds: Double = 3) {
        withAnimation { notice = text }
        Task {
            try? await Task.sleep(for: .seconds(seconds))
            withAnimation { if notice == text { notice = nil } }
        }
    }
}

/// A set's title being typed where it stands. Return or a click elsewhere keeps it, Escape gives
/// up, and leaving the page keeps it too.
private struct SetTitleField: View {
    let original: String
    let commit: (String) -> Void
    let cancel: () -> Void
    @State private var text: String
    @State private var finished = false
    @FocusState private var focused: Bool

    init(original: String, commit: @escaping (String) -> Void, cancel: @escaping () -> Void) {
        self.original = original
        self.commit = commit
        self.cancel = cancel
        _text = State(initialValue: original)
    }

    var body: some View {
        TextField(localized("Título do conjunto"), text: $text)
            .textFieldStyle(.plain)
            .font(.system(size: 12.5, weight: .semibold))
            .padding(.horizontal, 8)
            .frame(width: 220, height: 24)
            .background(Theme.paper.opacity(0.06), in: RoundedRectangle(cornerRadius: 7, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 7, style: .continuous).strokeBorder(Theme.paper.opacity(0.22)))
            .focused($focused)
            .onAppear { focused = true }
            .onSubmit(finish)
            .onExitCommand {
                guard !finished else { return }
                finished = true
                cancel()
            }
            .onChange(of: focused) { was, isFocused in
                if was && !isFocused { finish() }
            }
            .onDisappear(perform: finish)
    }

    private func finish() {
        guard !finished else { return }
        finished = true
        commit(text)
    }
}

/// Rows or `.env`: two small icon buttons side by side, the chosen one lit.
struct ViewModePicker: View {
    @Binding var asDotEnv: Bool

    var body: some View {
        HStack(spacing: 2) {
            option(symbol: "list.bullet", title: localized("Ver como lista"), selected: !asDotEnv) { asDotEnv = false }
            option(symbol: "doc.plaintext", title: localized("Ver como .env"), selected: asDotEnv) { asDotEnv = true }
        }
        .padding(2)
        .background(Theme.paper.opacity(0.06), in: Capsule())
    }

    private func option(symbol: String, title: String, selected: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol)
                .font(.system(size: 10.5, weight: .medium))
                .foregroundStyle(Theme.paper.opacity(selected ? 0.95 : 0.55))
                .frame(width: 26, height: 20)
                .background(Theme.paper.opacity(selected ? 0.14 : 0), in: Capsule())
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .help(title)
        .accessibilityLabel(title)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

/// A set as its `.env` file reads: numbered lines, with keys, values and comments in colors of
/// their own, as a code editor shows it. Secret values stay masked until asked. Any
/// part of it can be selected and copied, the line under the pointer has buttons to copy its value
/// or all of it, and every copy takes the real values. The pencil turns it into the file's text to
/// edit, real values and all; saving makes the set what the text says. The text being typed is a draft kept
/// outside this view, so it opens again as it was left.
struct DotEnvView: View {
    /// What to show: the set, or what a search finds in it.
    let set: EnvironmentSet
    /// The whole set as a file, for copying and as the text to edit.
    let dotEnv: String
    /// The text being typed; nil while only reading.
    var draft: Binding<EnvironmentDraft?> = .constant(nil)
    /// Off while searching: the lines shown are then only some of the set.
    var canEdit = true
    /// Opens on the text, for the screenshots `--snapshot` takes.
    var startsEditing = false
    let save: (EnvironmentDraft) -> Void
    /// Adds what the draft changed to a set that isn't the one it started from.
    var bringIn: (EnvironmentDraft) -> Void = { _ in }
    @State private var revealed = false
    @State private var copied = false
    /// The line under the pointer.
    @State private var pointedLine: Int?
    /// The width there is for the text.
    @State private var textWidth: CGFloat = 0
    @State private var problem: EnvironmentDraft.Problem?

    private var editing: Bool { canEdit && (startsEditing || draft.wrappedValue != nil) }

    /// The draft's text. Writing to it does nothing once the draft is gone.
    private var text: Binding<String> {
        Binding(get: { draft.wrappedValue?.text ?? dotEnv }, set: { draft.wrappedValue?.text = $0 })
    }

    var body: some View {
        Group {
            if editing {
                editor
            } else {
                reader
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.paper.opacity(0.035), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(editing ? Theme.paper.opacity(0.22) : Theme.hairline))
        .onChange(of: dotEnv) {
            problem = nil
            // Nothing typed yet: the text follows the variables.
            if let current = draft.wrappedValue, !current.isChanged {
                draft.wrappedValue = EnvironmentDraft(base: dotEnv, text: dotEnv)
            }
        }
        // Left without typing anything, it opens on reading again, with the secrets masked.
        .onDisappear {
            if draft.wrappedValue?.isChanged == false { draft.wrappedValue = nil }
        }
    }

    private var reader: some View {
        let text = DotEnvText(set, revealing: revealed)
        let lines = text.lines.count
        // A blank line has nothing to copy.
        let pointed = pointedLine.flatMap { text.wholeLine($0) == nil ? nil : $0 }
        return HStack(alignment: .top, spacing: 0) {
            if lines == 0 {
                Text(localized("# Vazio. Use o lápis para escrever as variáveis."))
                    .foregroundStyle(Theme.paper.opacity(0.35))
                Spacer(minLength: 0)
            } else {
                VStack(alignment: .trailing, spacing: 0) {
                    ForEach(0..<lines, id: \.self) { index in
                        Text("\(index + 1)")
                            .foregroundStyle(Theme.paper.opacity(0.28))
                            .frame(height: DotEnvReader.lineHeight)
                    }
                }
                .padding(.trailing, 14)
                .accessibilityHidden(true)
                ScrollView(.horizontal, showsIndicators: false) {
                    DotEnvReader(text: text, minWidth: textWidth, pointedLine: $pointedLine)
                }
                .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { textWidth = $0 }
            }
        }
        .font(.system(size: 12.5, design: .monospaced))
        .padding(.vertical, Self.verticalPadding)
        .padding(.leading, 14)
        .padding(.trailing, 100)
        .background(alignment: .top) {
            if let pointed {
                Theme.paper.opacity(0.05)
                    .frame(height: DotEnvReader.lineHeight)
                    .offset(y: Self.verticalPadding + CGFloat(pointed) * DotEnvReader.lineHeight)
            }
        }
        .overlay(alignment: .topTrailing) {
            if let pointed {
                LineCopyButtons(text: text, line: pointed)
                    .offset(y: Self.verticalPadding + CGFloat(pointed) * DotEnvReader.lineHeight)
                    .padding(.trailing, 100)
            }
        }
        .overlay(alignment: .topTrailing) {
            HStack(spacing: 2) {
                if text.hasSecrets {
                    IconButton(symbol: revealed ? "eye.slash" : "eye", help: revealed ? localized("Ocultar os valores secretos") : localized("Mostrar os valores secretos")) {
                        withAnimation(.easeOut(duration: 0.15)) { revealed.toggle() }
                    }
                }
                if lines > 0 {
                    IconButton(symbol: copied ? "checkmark" : "doc.on.doc", help: localized("Copiar como .env"), color: copied ? Theme.accent : Theme.paper.opacity(0.7)) {
                        Clipboard.copy(dotEnv, secret: true)
                        copied = true
                        Task {
                            try? await Task.sleep(for: .seconds(1.2))
                            copied = false
                        }
                    }
                }
                if canEdit {
                    IconButton(symbol: "pencil", help: localized("Editar como texto (mostra os valores secretos)")) {
                        draft.wrappedValue = EnvironmentDraft(base: dotEnv, text: dotEnv)
                        problem = nil
                    }
                }
            }
            .padding(8)
        }
    }

    private static let verticalPadding: CGFloat = 12

    private var editor: some View {
        VStack(alignment: .leading, spacing: 10) {
            // Just opened, and not a draft from before: ready to type.
            DotEnvEditor(text: text, hidesValue: set.hidesValue, isSecret: set.isSecret, takesFocus: draft.wrappedValue?.isChanged == false)
                // About as tall as the lines, with room to add a few, up to a screenful.
                .frame(height: min(max(CGFloat(text.wrappedValue.split(separator: "\n", omittingEmptySubsequences: false).count + 2) * 19, 120), 420))
                .onChange(of: text.wrappedValue) { problem = nil }
            HStack(spacing: 8) {
                if let problem {
                    Label(message(for: problem), systemImage: "exclamationmark.triangle")
                        .font(.system(size: 11.5))
                        .foregroundStyle(Theme.color(.amber))
                } else if draft.wrappedValue?.isChanged == true {
                    Text(localized("Rascunho ainda não salvo. Só entra no conjunto com Salvar."))
                        .font(.system(size: 11.5))
                        .foregroundStyle(Theme.muted)
                } else {
                    Text(localized("Uma variável por linha, como CHAVE=valor. Comentários começam com # (⌘/)."))
                        .font(.system(size: 11.5))
                        .foregroundStyle(Theme.muted)
                }
                Spacer(minLength: 8)
                if problem == .outdated {
                    Button(localized("Descartar rascunho"), action: close)
                        .buttonStyle(PillButtonStyle(prominent: false))
                    Button(localized("Juntar"), action: join)
                        .buttonStyle(PillButtonStyle())
                } else {
                    Button(localized("Cancelar"), action: close)
                        .buttonStyle(PillButtonStyle(prominent: false))
                        .keyboardShortcut(.cancelAction)
                    Button(localized("Salvar"), action: commit)
                        .buttonStyle(PillButtonStyle())
                        .keyboardShortcut("s", modifiers: .command)
                }
            }
        }
        .padding(10)
    }

    /// Saves the text unless something would be lost by it, which is pointed out instead.
    private func commit() {
        guard let current = draft.wrappedValue else { return }
        problem = current.problem(in: set)
        guard problem == nil else { return }
        if current.isChanged { save(current) }
        close()
    }

    /// Adds what was typed to the variables as they are now, removing none.
    private func join() {
        guard let current = draft.wrappedValue else { return }
        bringIn(current)
        close()
    }

    private func close() {
        problem = nil
        draft.wrappedValue = nil
    }

    private func message(for problem: EnvironmentDraft.Problem) -> String {
        switch problem {
        case .lines(let lines): invalidLinesMessage(lines)
        case .outdated:
            localized("As variáveis mudaram desde que você abriu este texto. Juntar traz o que você escreveu, sem remover nada.")
        case .names(let names):
            localized("O texto não guarda nomes repetidos ou inválidos: \(names.joined(separator: ", ")). Corrija na lista antes de salvar.")
        }
    }
}

struct VariableRow: View {
    @Binding var variable: Variable
    /// Whether a variable of this name is a secret in the set, for those its comments give.
    var isSecret: (String) -> Bool = Variable.looksSecret
    /// Shows the comments of the part of the set that starts here; not while a search hides some of it.
    var showsPart = true
    /// Told when its name or a comment begins to be typed and when that ends.
    var typing: (Bool) -> Void = { _ in }
    let remove: () -> Void
    @State private var revealed = false
    @State private var writing: Writing?
    @FocusState private var isNaming: Bool

    /// A comment being typed: which one, and the variable as it was, to put its comments back.
    private struct Writing {
        enum Place { case above, atTheEnd }
        let place: Place
        let before: Variable
    }

    private var part: [String] { showsPart ? variable.linesOfPart.filter { !$0.isEmpty } : [] }
    private var hasComment: Bool { !variable.ownComments.isEmpty || !variable.comment.isEmpty }
    /// Something the eye shows: its value, or one in a comment.
    private var hidesSomething: Bool {
        variable.isSecret || (part + variable.ownComments + [variable.comment]).contains { DotEnv.secretPart(ofComment: $0, isSecret: isSecret) != nil }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            if !part.isEmpty {
                CommentLines(lines: part, revealing: revealed, isSecret: isSecret)
                    .padding(.bottom, 5)
                    .help(localized("Comentário desta parte do conjunto. Para mudar, edite como texto."))
            }
            comment(.above, lines: variable.ownComments)
            fields
            comment(.atTheEnd, lines: variable.comment.isEmpty ? [] : ["# \(variable.comment)"])
        }
        .padding(.vertical, 6)
        .onChange(of: isNaming || writing != nil) { _, now in typing(now) }
        .onDisappear { typing(false) }
    }

    /// A comment to read, which a click opens to type in.
    @ViewBuilder
    private func comment(_ place: Writing.Place, lines: [String]) -> some View {
        if let writing, writing.place == place {
            let above = place == .above
            CommentEditor(above ? variable.note : variable.comment, severalLines: above, isSecret: isSecret) { text in
                if above { variable.setNote(text, keeping: writing.before.ownComments) } else { variable.setComment(text) }
            } close: {
                close(place)
            } cancel: {
                variable.above = writing.before.above
                variable.comment = writing.before.comment
                close(place)
            }
        } else if !lines.isEmpty {
            Button { writing = Writing(place: place, before: variable) } label: {
                CommentLines(lines: lines, revealing: revealed, isSecret: isSecret)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .help(localized("Editar o comentário"))
        }
    }

    /// Unless another one is open by now.
    private func close(_ place: Writing.Place) {
        if writing?.place == place { writing = nil }
    }

    private var fields: some View {
        HStack(spacing: 8) {
            TextField("NAME", text: $variable.key)
                .textFieldStyle(.code)
                .focused($isNaming)
                .frame(width: 230)
            Group {
                if variable.isSecret && !revealed {
                    SecureField(localized("valor"), text: $variable.value)
                } else if variable.isSecret {
                    SecretField(localized("valor"), text: $variable.value)
                        .modifier(FieldSurface())
                } else {
                    TextField(localized("valor"), text: $variable.value)
                }
            }
            .textFieldStyle(.code)
            IconButton(symbol: revealed ? "eye.slash" : "eye", help: revealed ? localized("Ocultar") : localized("Mostrar")) {
                withAnimation(.easeOut(duration: 0.15)) { revealed.toggle() }
            }
            .opacity(hidesSomething ? 1 : 0)
            .disabled(!hidesSomething)
            CopyButton(value: variable.value, secret: variable.isSecret, help: localized("Copiar o valor"))
            IconButton(
                symbol: "number",
                help: hasComment ? localized("Editar o comentário") : localized("Adicionar comentário"),
                color: hasComment || writing != nil ? Theme.accent : Theme.paper.opacity(0.7)
            ) {
                if writing != nil {
                    writing = nil
                } else {
                    writing = Writing(place: variable.ownComments.isEmpty && !variable.comment.isEmpty ? .atTheEnd : .above, before: variable)
                }
            }
            IconButton(
                symbol: variable.isSecret ? "lock.fill" : "lock.open",
                help: variable.isSecret ? localized("Oculta. Clique para deixar sempre à mostra") : localized("Sempre à mostra. Clique para ocultar"),
                color: variable.isSecret ? Theme.accent : Theme.paper.opacity(0.7)
            ) {
                variable.isSecret.toggle()
            }
            IconButton(symbol: "trash", help: localized("Remover"), action: remove)
        }
    }
}

/// Which lines of a .env can't be read, for its text editor and for an import.
private func invalidLinesMessage(_ lines: [Int]) -> String {
    lines.count == 1
        ? localized("A linha \(lines[0]) não é CHAVE=valor ou tem uma aspa sem par.")
        : localized("As linhas \(lines.map(String.init).joined(separator: ", ")) não são CHAVE=valor ou têm uma aspa sem par.")
}
