import SwiftUI

/// A project's accesses, variables (in titled sets) and links in a single list: chips to show
/// one kind, a search over names, usernames and addresses (never values), and a button to add
/// any of them.
struct ProjectItemsView: View {
    @Binding var project: Project
    @EnvironmentObject private var vault: Vault
    /// The access open in the project's side panel.
    @Binding var editing: Credential.ID?
    @Binding var deletingCredential: Credential.ID?
    /// The folder being named, asked for here or in the access's panel.
    @Binding var folderPrompt: FolderPrompt?
    let moveCredential: (Credential.ID, Project.ID) -> Void
    @State private var query = ""
    /// The key open in a sheet, and the sheets that add one.
    @State private var openKey: KeyItem.ID?
    @State private var addingKey: KeySheet?
    /// The set of variables whose title is being typed.
    @State private var naming: SetNaming?
    /// The variable whose name or comment is being typed: a search keeps it in sight.
    @State private var typing: Variable.ID?
    /// The set to bring into view, where something was just added.
    @State private var shownSet: EnvironmentSet.ID?
    /// An access over the ones in no folder.
    @State private var targetsLoose = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            controls
                .padding(.horizontal, 20)
                .padding(.top, 14)
                .padding(.bottom, 10)
            ScrollViewReader { scroll in
                ScrollView {
                    VStack(alignment: .leading, spacing: 22) {
                        content
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 20)
                    .padding(.top, 4)
                    .padding(.bottom, 20)
                }
                .scrollBounceBehavior(.basedOnSize)
                .onChange(of: shownSet) { _, set in
                    guard let set else { return }
                    shownSet = nil
                    // Once what was added has its place in the list. The end of the set is what
                    // matters: a new variable goes there.
                    Task { withAnimation(.easeInOut(duration: 0.2)) { scroll.scrollTo(set, anchor: .bottom) } }
                }
            }
        }
        .folderPrompt($folderPrompt, in: $project) { reveal(.credentials) }
        .sheet(item: $addingKey) { sheet in
            switch sheet {
            case .generate:
                NewKeySheet(projectID: project.id) { added in
                    reveal(.keys)
                    openKey = added
                }
            case .import:
                ImportKeySheet(projectID: project.id) { added in
                    reveal(.keys)
                    openKey = added
                }
            }
        }
        .sheet(item: Binding(get: { openKey.map(IdentifiedKey.init) }, set: { openKey = $0?.id })) { opened in
            KeyDetailSheet(projectID: project.id, keyID: opened.id)
        }
    }

    // MARK: Controls

    private var filter: ProjectSection { vault.section }

    /// The chips, the search and Adicionar on one line. With six chips the line doesn't fit a
    /// narrow window: the counts go first, then the search and the button shrink, and last the
    /// chips scroll sideways.
    private var controls: some View {
        ViewThatFits(in: .horizontal) {
            controlsRow(counts: true, searchWidth: 200, compactAdd: false)
            controlsRow(counts: true, searchWidth: 150, compactAdd: true)
            controlsRow(counts: false, searchWidth: 130, compactAdd: true)
            HStack(spacing: 10) {
                ScrollView(.horizontal, showsIndicators: false) { chips(counts: false) }
                search(width: 120)
                addMenu(compact: true)
            }
        }
    }

    private func controlsRow(counts: Bool, searchWidth: CGFloat, compactAdd: Bool) -> some View {
        HStack(spacing: 10) {
            chips(counts: counts)
            Spacer(minLength: 8)
            search(width: searchWidth)
            addMenu(compact: compactAdd)
        }
    }

    private func chips(counts: Bool) -> some View {
        HStack(spacing: 2) {
            ForEach(ProjectSection.allCases) { section in
                chip(section, showsCount: counts)
            }
        }
        .padding(3)
        .background(Theme.paper.opacity(0.07), in: Capsule())
        .fixedSize()
    }

    /// The search looks through the list; the context has nothing for it to find.
    @ViewBuilder
    private func search(width: CGFloat) -> some View {
        if filter != .context {
            HStack(spacing: 6) {
                Image(systemName: "magnifyingglass")
                    .font(.system(size: 11))
                    .foregroundStyle(Theme.muted)
                TextField(localized("Buscar no projeto"), text: $query)
                    .textFieldStyle(.plain)
                    .font(.system(size: 12.5))
                if !query.isEmpty {
                    IconButton(symbol: "xmark.circle.fill", help: localized("Limpar a busca")) { query = "" }
                        .frame(width: 18, height: 18)
                }
            }
            .padding(.horizontal, 9)
            .frame(width: width, height: 28)
            .background(Theme.paper.opacity(0.06), in: Capsule())
        }
    }

    private func addMenu(compact: Bool) -> some View {
        Menu {
            Button(localized("Novo acesso"), systemImage: "key") { newCredential() }
            Button(localized("Nova pasta…"), systemImage: "folder.badge.plus") { folderPrompt = .new(nil) }
            if project.environments.count > 1 {
                Menu(localized("Nova variável em"), systemImage: "curlybraces") {
                    ForEach(project.environments) { set in
                        Button(set.displayName) { newVariable(in: set.id) }
                    }
                }
            } else {
                Button(localized("Nova variável"), systemImage: "curlybraces") { newVariable() }
            }
            Button(localized("Novo conjunto de variáveis"), systemImage: "square.stack.3d.up", action: newSet)
            Button(localized("Novo link"), systemImage: "link", action: newLink)
            Divider()
            Button(localized("Gerar chave…"), systemImage: "key.horizontal") { addingKey = .generate }
            Button(localized("Importar chave…"), systemImage: "square.and.arrow.down") { addingKey = .import }
        } label: {
            if compact {
                Image(systemName: "plus")
                    .accessibilityLabel(localized("Adicionar"))
            } else {
                Label(localized("Adicionar"), systemImage: "plus")
            }
        }
        .menuStyle(.button)
        .buttonStyle(PillButtonStyle())
        .menuIndicator(.hidden)
        .fixedSize()
        .help(localized("Adicionar"))
    }

    private func chip(_ section: ProjectSection, showsCount: Bool) -> some View {
        let active = filter == section
        let count = showsCount ? count(section) : 0
        return Button {
            vault.section = section
        } label: {
            HStack(spacing: 5) {
                Text(section.title)
                    .font(.system(size: 12, weight: active ? .semibold : .medium))
                if count > 0 {
                    Text("\(count)")
                        .font(.system(size: 11).monospacedDigit())
                        .opacity(0.65)
                } else if showsCount && section == .context && !(project.context.isEmpty && project.localPath.isEmpty) {
                    // Something is written there.
                    Circle()
                        .frame(width: 5, height: 5)
                        .opacity(0.65)
                        .accessibilityLabel(localized("Com conteúdo"))
                }
            }
            .foregroundStyle(active ? Theme.ink : Theme.paper.opacity(0.75))
            .padding(.horizontal, 11)
            .padding(.vertical, 5)
            .background(active ? Theme.accent : .clear, in: Capsule())
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(active ? .isSelected : [])
    }

    private var variableCount: Int {
        project.environments.reduce(0) { $0 + $1.variables.count }
    }

    private func count(_ section: ProjectSection) -> Int {
        switch section {
        case .all: project.credentials.count + variableCount + project.keys.count + project.links.count
        case .credentials: project.credentials.count
        case .variables: variableCount
        case .keys: project.keys.count
        case .links: project.links.count
        case .context: 0
        }
    }

    // MARK: Content

    @ViewBuilder
    private var content: some View {
        if filter == .context {
            ContextEditor(project: $project)
        } else {
            items
        }
    }

    @ViewBuilder
    private var items: some View {
        let searching = !Search.words(query).isEmpty
        let credentials = project.credentials.filter { project.matches($0, query) }
        let environments = project.environments.filter { $0.matches(query) || !$0.variables(matching: query, or: typing).isEmpty }
        let links = project.links.filter { $0.matches(query) }
        let keys = project.keys.filter { $0.matches(query) }
        let showsCredentials = filter == .all || filter == .credentials
        let showsVariables = filter == .all || filter == .variables
        let showsKeys = filter == .all || filter == .keys
        let showsLinks = filter == .all || filter == .links

        if filter == .all && !searching && count(.all) == 0 && project.folders.isEmpty {
            EmptyTab(symbol: "tray", title: localized("Nada por aqui ainda"), text: localized("Os acessos, as variáveis de ambiente, as chaves e os links do projeto aparecem aqui. Use Adicionar para começar."))
        } else {
            if showsCredentials && (!credentials.isEmpty || (!searching && (filter == .credentials || !project.folders.isEmpty))) {
                section(localized("Acessos"), count: credentials.count) {
                    if credentials.isEmpty && project.folders.isEmpty {
                        EmptyTab(symbol: "key", title: localized("Nenhum acesso"), text: localized("Painéis, bancos de dados, servidores e chaves de API do projeto."))
                    } else {
                        folders(credentials, searching: searching)
                    }
                }
            }
            if showsVariables && (!environments.isEmpty && (searching || filter == .variables || variableCount > 0) || (filter == .variables && !searching)) {
                section(localized("Variáveis"), count: searching ? environments.reduce(0) { $0 + $1.variables(matching: query, or: typing).count } : variableCount) {
                    VStack(alignment: .leading, spacing: 18) {
                        if project.environments.isEmpty {
                            EmptyTab(symbol: "curlybraces", title: localized("Nenhum conjunto de variáveis"), text: localized("Crie um conjunto para cada assunto: um ambiente, como production, ou um serviço, como Pagamentos."))
                        }
                        ForEach(environments) { environment in
                            EnvironmentSection(project: $project, environmentID: environment.id, query: query, naming: $naming, typing: $typing) {
                                newVariable(in: environment.id)
                            }
                        }
                        if !searching {
                            Button(action: newSet) {
                                Label(localized("Novo conjunto"), systemImage: "plus")
                            }
                            .buttonStyle(PillButtonStyle(prominent: false))
                            .help(localized("Um bloco de variáveis com título próprio"))
                        }
                    }
                }
            }
            if showsKeys && (!keys.isEmpty || (filter == .keys && !searching)) {
                section(localized("Chaves"), count: keys.count) {
                    if keys.isEmpty {
                        EmptyTab(symbol: "key.horizontal", title: localized("Nenhuma chave"), text: localized("Chaves SSH, de age e PGP e certificados. A parte privada fica selada fora do cofre, e as chaves do Secure Enclave nunca saem deste Mac."))
                    } else {
                        KeysList(keys: keys) { openKey = $0 }
                    }
                }
            }
            if showsLinks && (!links.isEmpty || (filter == .links && !searching)) {
                section(localized("Links"), count: links.count) {
                    if links.isEmpty {
                        EmptyTab(symbol: "link", title: localized("Nenhum link"), text: localized("Repositório, produção, painéis, documentação."))
                    } else {
                        Card {
                            VStack(spacing: 0) {
                                ForEach(links) { link in
                                    if link.id != links.first?.id { RowDivider() }
                                    if let binding = linkBinding(link.id) {
                                        LinkRow(link: binding) { removeLink(link.id) }
                                    }
                                }
                            }
                        }
                    }
                }
            }
            if searching && (showsCredentials ? credentials.isEmpty : true) && (showsVariables ? environments.isEmpty : true) && (showsKeys ? keys.isEmpty : true) && (showsLinks ? links.isEmpty : true) {
                Text(localized("Nada encontrado."))
                    .font(.system(size: 12.5))
                    .foregroundStyle(Theme.muted)
            }
        }
    }

    /// The accesses found, those in no folder first, then each folder by name. A search shows only
    /// the folders it finds something in.
    private func folders(_ found: [Credential], searching: Bool) -> some View {
        let loose = found.filter { project.folder(of: $0) == nil }
        return VStack(alignment: .leading, spacing: 16) {
            if !loose.isEmpty {
                rows(loose)
                    .accessDrop(targeted: $targetsLoose) { project.putCredential($0, in: nil) }
                    .overlay(
                        RoundedRectangle(cornerRadius: 14, style: .continuous)
                            .strokeBorder(Theme.accent.opacity(targetsLoose && !project.folders.isEmpty ? 0.5 : 0), lineWidth: 1.5)
                    )
            }
            ForEach(project.sortedFolders) { folder in
                let members = found.filter { $0.folderID == folder.id }
                if !searching || !members.isEmpty {
                    FolderSection(
                        folder: folder,
                        count: members.count,
                        searching: searching,
                        folded: Binding(
                            get: { vault.foldedFolders.contains(folder.id) },
                            set: { if $0 { vault.foldedFolders.insert(folder.id) } else { vault.foldedFolders.remove(folder.id) } }
                        ),
                        add: { newCredential(in: folder.id) },
                        rename: { folderPrompt = .rename(folder.id) },
                        delete: { vault.deleteFolder(folder.id, from: project.id) },
                        drop: { project.putCredential($0, in: folder.id) }
                    ) {
                        rows(members)
                    }
                }
            }
        }
    }

    private func rows(_ credentials: [Credential]) -> some View {
        CredentialsSection(
            credentials: credentials,
            selected: editing,
            open: { editing = $0 },
            destinations: { vault.projects.credentialDestinations(from: project.id) },
            move: moveCredential,
            duplicate: { vault.duplicateCredential($0, from: project.id, to: $1) },
            folders: project.sortedFolders,
            put: { id, folder in withAnimation(.easeInOut(duration: 0.2)) { _ = project.putCredential(id, in: folder) } },
            putInNewFolder: { folderPrompt = .new($0) },
            delete: { deletingCredential = $0 }
        )
    }

    /// A kind of item under its name. The name only shows with everything listed: with one kind
    /// picked, the chip above already says it.
    private func section<Content: View>(_ title: String, count: Int, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            if filter == .all {
                HStack(spacing: 6) {
                    Text(title)
                        .font(.system(size: 13, weight: .semibold))
                    if count > 0 {
                        Text("\(count)")
                            .font(.system(size: 11.5).monospacedDigit())
                            .foregroundStyle(Theme.muted)
                    }
                }
            }
            content()
        }
    }

    // MARK: Adding

    /// After adding something the list may be filtered away from it: it then shows that kind.
    private func reveal(_ section: ProjectSection) {
        query = ""
        if filter != .all && filter != section { vault.section = section }
    }

    private func newCredential(in folder: CredentialFolder.ID? = nil) {
        let credential = Credential(folderID: folder)
        if let folder { vault.foldedFolders.remove(folder) }
        project.credentials.append(credential)
        reveal(.credentials)
        editing = credential.id
    }

    /// Adds a variable to fill in to the set `id` or, with nil, to the only one there is.
    private func newVariable(in id: EnvironmentSet.ID? = nil) {
        guard let set = project.addBlankVariable(to: id) else { return }
        vault.foldedSets.remove(set)
        reveal(.variables)
        shownSet = set
    }

    /// Adds a set, with its title ready to be typed.
    private func newSet() {
        let set = project.addSet()
        reveal(.variables)
        // With everything listed, variables only show once there is one.
        if variableCount == 0 { vault.section = .variables }
        naming = SetNaming(id: set, isNew: true)
        shownSet = set
    }

    private func newLink() {
        project.links.append(ProjectLink())
        reveal(.links)
    }

    /// Takes a link out, with a way to put it back for a few seconds.
    private func removeLink(_ id: ProjectLink.ID) {
        guard let index = project.links.firstIndex(where: { $0.id == id }) else { return }
        let gone = project.links.remove(at: index)
        let projectID = project.id
        Toaster.shared.deleted(localized("Link apagado")) {
            vault.restoreLink(gone, at: index, in: projectID)
        }
    }

    // MARK: Bindings

    private func linkBinding(_ id: ProjectLink.ID) -> Binding<ProjectLink>? {
        guard let current = project.links.first(where: { $0.id == id }) else { return nil }
        return Binding(
            get: { project.links.first { $0.id == id } ?? current },
            set: { new in
                if let index = project.links.firstIndex(where: { $0.id == id }) { project.links[index] = new }
            }
        )
    }
}
