import Foundation

/// A project's variables come in sets, each under a title of the person's own: an environment
/// (production), a service (Payments), or whatever tells them apart. `EnvironmentSet` is the name
/// the vault has stored them under since they were one per environment.
extension EnvironmentSet {
    /// The titles offered for a new set, besides whatever is typed.
    static let suggestedNames = ["development", "staging", "production"]

    var displayName: String { name.isEmpty ? localized("Sem título") : name }

    /// The variables `query` finds, by their own name, their comments or the set's title; all of
    /// them without one.
    ///
    /// Also `typing`, the one being typed in, if any: a search doesn't take the field away when what
    /// it found is no longer there.
    func variables(matching query: String, or typing: Variable.ID? = nil) -> [Variable] {
        variables.filter { $0.id == typing || Search.contains(query, in: [$0.key, name] + searchableComments(of: $0)) }
    }

    /// A variable's own comments, for a search: without the secrets they give (see `secretPart`).
    func searchableComments(of variable: Variable) -> [String] {
        (variable.ownComments + [variable.comment]).filter { !$0.isEmpty }.map { comment in
            DotEnv.secretPart(ofComment: comment, isSecret: isSecret).map { String(comment[..<$0.lowerBound]) } ?? comment
        }
    }

    /// Whether the set is worth listing for `query`: its title is found, or one of its variables is.
    func matches(_ query: String) -> Bool {
        Search.contains(query, in: [name]) || !variables(matching: query).isEmpty
    }

    /// The name offered for the set's file: `.env` for development or no title, and otherwise
    /// `.env.` and the title as file names go, "Pagamentos, produção" being `.env.pagamentos-producao`.
    var fileName: String {
        let folded = name.folding(options: [.caseInsensitive, .diacriticInsensitive, .widthInsensitive], locale: Locale(identifier: "en_US_POSIX"))
        let kept = folded.map { $0.isLetter || $0.isNumber || $0 == "." || $0 == "_" ? $0 : "-" }
        // Cut at the dashes, so several in a row, or at an end, leave no trace.
        let words = String(kept).split(separator: "-").joined(separator: "-")
        let slug = String(words.prefix(60)).trimmingCharacters(in: CharacterSet(charactersIn: "-."))
        return slug.isEmpty || slug == "development" ? ".env" : ".env.\(slug)"
    }
}

// MARK: Comments

/// A set keeps the comments and the blank lines of its text: each variable has those above it and
/// the one at the end of its line, and the set those after the last variable.
extension EnvironmentSet {
    /// Whether there is nothing in it, not even a comment.
    var isBlank: Bool { variables.isEmpty && below.isEmpty }

    var hasComments: Bool {
        variables.contains(where: \.hasComments) || below.contains { !$0.isEmpty }
    }

    /// Every comment, to tell whether an edit changed any.
    var comments: [[String]] { variables.map { $0.above + [$0.comment] } + [below] }

    /// The variables that have a line in the text and the lines below them. One without a name has
    /// no line, but the comments above it do: they go to what comes next.
    var asText: (variables: [Variable], below: [String]) {
        var waiting: [String] = []
        var named: [Variable] = []
        for var variable in variables {
            if variable.key.isEmpty {
                waiting += variable.above
            } else {
                variable.above = waiting + variable.above
                waiting = []
                named.append(variable)
            }
        }
        return (named, DotEnv.trimmedBelow(waiting + below))
    }

    /// Whether the value of a variable called `name` is hidden here: unless the person chose to see it.
    func hidesValue(of name: String) -> Bool {
        let named = variables.filter { $0.key == name }
        return named.isEmpty || named.contains(where: \.isSecret)
    }

    /// Whether what a comment gives `name` is a secret here: as the set has it, or had it before it
    /// was commented out, or else by its name.
    func isSecret(_ name: String) -> Bool {
        if secretNames.contains(name) { return true }
        let named = variables.filter { $0.key == name }
        return named.isEmpty ? Variable.looksSecret(name) : named.contains(where: \.isSecret)
    }

    /// Keeps in `secretNames` those of `before`, the variables until now, and those already there
    /// that a comment gives a value to and nothing else tells are secrets.
    mutating func rememberSecrets(of before: [Variable] = []) {
        let names = secretNames + before.filter { $0.isSecret && !Variable.looksSecret($0.key) }.map(\.key)
        guard !names.isEmpty else { return }
        let given = namesInComments, told = Set(variables.filter(\.isSecret).map(\.key))
        secretNames = Set(names).filter { given.contains($0) && !told.contains($0) }.sorted()
    }

    private var namesInComments: Set<String> { Set(comments.joined().flatMap(DotEnv.names)) }

    /// Changes a variable for `new`, the same one after an edit in the list. A value a comment gives
    /// stays hidden whatever the variable is now called; only saying it isn't a secret shows it.
    mutating func change(to new: Variable) {
        guard let index = variables.firstIndex(where: { $0.id == new.id }) else { return }
        let old = variables[index]
        guard old.key != new.key || old.isSecret != new.isSecret else {
            variables[index] = new
            return
        }
        let hidden = namesInComments.filter(isSecret)
        variables[index] = new
        if old.key != new.key {
            secretNames = Set(secretNames).union(hidden.filter { !isSecret($0) }).sorted()
        } else if !new.isSecret {
            secretNames.removeAll { $0 == new.key }
        }
    }

    /// Only the variables `query` finds, with the comments that are theirs and not of a whole part
    /// of the set.
    func found(by query: String) -> EnvironmentSet {
        var result = self
        result.below = []
        // Those left out still tell which comments have a secret.
        result.secretNames = Set(secretNames + variables.filter(\.isSecret).map(\.key)).sorted()
        result.variables = variables(matching: query).map { variable in
            var variable = variable
            variable.above = variable.ownComments
            return variable
        }
        return result
    }

    /// Adds comments after the last variable, those not there yet.
    mutating func addBelow(_ lines: [String]) {
        below = DotEnv.trimmedBelow(below.isEmpty ? lines : below + lines.filter { !$0.isEmpty && !below.contains($0) })
    }

    /// Brings in what `draft` changed since it began, removing nothing. What it didn't change, a
    /// value or a comment, stays as it is now.
    @discardableResult
    mutating func join(_ draft: EnvironmentDraft) -> (added: Int, updated: Int) {
        let began = draft.began
        let here = Set(variables.map(\.key))
        let changes = draft.changes
        let result = merge(changes.map { here.contains($0.key) ? DotEnv.Entry(key: $0.key, value: $0.value) : $0 }, below: draft.commentsAddedBelow)
        for entry in changes + draft.commentChanges {
            if !here.contains(entry.key) {
                // Deleted meanwhile, and not brought back by a new value: what was written about it
                // goes to the end.
                guard !variables.contains(where: { $0.key == entry.key }) else { continue }
                var written = Variable(key: entry.key)
                written.joinComments(of: entry, since: began[entry.key])
                let before = began[entry.key]?.above ?? []
                addBelow(written.above.filter { !before.contains($0) } + (written.comment.isEmpty ? [] : ["# \(written.comment)"]))
            } else if let index = variables.lastIndex(where: { $0.key == entry.key }) {
                variables[index].joinComments(of: entry, since: began[entry.key])
            }
        }
        return result
    }

    /// Takes a variable out with its own comments. Those a blank line keeps apart from it, such as
    /// the title of a part of the set, stay for what comes next.
    mutating func removeVariable(_ id: Variable.ID) -> RemovedVariable? {
        guard let index = variables.firstIndex(where: { $0.id == id }) else { return nil }
        let names = secretNames
        let variable = variables.remove(at: index)
        defer { rememberSecrets(of: [variable]) }
        let before = linesAbove(index)
        var staying = Array(variable.above.dropLast(variable.ownComments.count))
        if before.first == "", staying.last == "" { staying.removeLast() }
        setLines(staying + before, above: index)
        return RemovedVariable(variable: variable, index: index, before: before, after: linesAbove(index), secretNames: names)
    }

    /// Puts a variable back where it was, once, with its comments.
    mutating func restoreVariable(_ removed: RemovedVariable) {
        guard !variables.contains(where: { $0.id == removed.variable.id }) else { return }
        let index = min(removed.index, variables.count)
        var variable = removed.variable
        if linesAbove(index) == removed.after {
            setLines(removed.before, above: index)
        } else {
            // Something else was changed there since: the comments left behind stay where they are.
            variable.above = variable.ownComments
        }
        variables.insert(variable, at: index)
        secretNames += removed.secretNames
        rememberSecrets()
    }

    /// The lines above the variable at `index`, or below them all.
    private func linesAbove(_ index: Int) -> [String] {
        index < variables.count ? variables[index].above : below
    }

    private mutating func setLines(_ lines: [String], above index: Int) {
        if index < variables.count { variables[index].above = lines } else { below = DotEnv.trimmedBelow(lines) }
    }
}

extension Variable {
    init(_ entry: DotEnv.Entry) {
        self.init(key: entry.key, value: entry.value, above: entry.above, comment: entry.comment)
    }

    var hasComments: Bool { !comment.isEmpty || above.contains { !$0.isEmpty } }

    /// The comments right above it, up to the first blank line.
    var ownComments: [String] { Array(above.suffix(above.count - (above.lastIndex(of: "").map { $0 + 1 } ?? 0))) }

    /// The comments and blank lines above it that are of a part of the set, not its own.
    var linesOfPart: [String] { Array(above.dropLast(ownComments.count)) }

    /// Its own comments as they are typed: a line each, without the "#".
    var note: String { ownComments.map(DotEnv.commentText).joined(separator: "\n") }

    /// Changes its own comments for what was typed, leaving the lines of the part alone. A line
    /// `original` has, the comments when the typing began, stays exactly as it was.
    mutating func setNote(_ text: String, keeping original: [String]) {
        let typed = text.components(separatedBy: .newlines).map { $0.trimmingCharacters(in: .whitespaces) }
        let first = typed.firstIndex { !$0.isEmpty } ?? typed.count
        let last = typed.lastIndex { !$0.isEmpty } ?? -1
        above = linesOfPart + typed.indices.filter { $0 >= first && $0 <= last }.map { index in
            let line = typed[index]
            // A blank line would part it from its variable.
            if line.isEmpty { return "#" }
            return original.first { DotEnv.commentText($0) == line } ?? (line.hasPrefix("#") ? line : "# \(line)")
        }
    }

    /// Changes the comment at the end of its line for what was typed, on one line.
    mutating func setComment(_ text: String) {
        comment = DotEnv.oneLine(String(text.trimmingCharacters(in: .whitespacesAndNewlines).drop { $0 == "#" }))
    }

    /// Changes its comments for those of `entry`, where it has any: the part's, its own and the one
    /// at the end of the line, each by itself.
    mutating func takeComments(from entry: DotEnv.Entry) {
        if entry.above.contains(where: { !$0.isEmpty }) {
            let theirs = Variable(entry)
            // Never twice, when what was of the part is now its own, or the other way around.
            let part = linesOfPart.filter { $0.isEmpty || !theirs.ownComments.contains($0) }
            let own = ownComments.filter { !theirs.above.contains($0) }
            let keepsPart = !theirs.linesOfPart.contains { !$0.isEmpty } && part.contains { !$0.isEmpty }
            above = (keepsPart ? part : theirs.linesOfPart) + (theirs.ownComments.isEmpty ? own : theirs.ownComments)
        }
        if !entry.comment.isEmpty { comment = entry.comment }
    }

    /// Brings in the comments of `entry`, a draft's, that aren't as in `old`, what the draft began
    /// with. Where they were changed here too, both stay.
    mutating func joinComments(of entry: DotEnv.Entry, since old: DotEnv.Entry?) {
        let before = old?.above ?? []
        if above == before {
            if entry.above.contains(where: { !$0.isEmpty }) { above = entry.above }
        } else {
            above += entry.above.filter { !$0.isEmpty && !before.contains($0) && !above.contains($0) }
        }
        guard !entry.comment.isEmpty, entry.comment != old?.comment, entry.comment != comment else { return }
        if comment.isEmpty || comment == old?.comment {
            comment = entry.comment
        } else {
            above.append("# \(entry.comment)")
        }
    }
}

extension EnvironmentDraft {
    var hasComments: Bool {
        DotEnv.parse(text).contains { Variable($0).hasComments } || !DotEnv.linesBelow(text).isEmpty
    }
}

/// A variable taken out of a set, to put it back.
struct RemovedVariable: Equatable {
    let variable: Variable
    let index: Int
    /// The lines above what came after it, before it was taken out and after.
    let before: [String]
    let after: [String]
    /// The set's `secretNames` before it was taken out.
    let secretNames: [String]
}

/// A set taken out of a project, to put it back.
struct RemovedSet: Equatable {
    let set: EnvironmentSet
    let index: Int
}

extension Project {
    /// Adds a set at the end. Without a title yet, it is shown as untitled until it gets one.
    @discardableResult
    mutating func addSet(named name: String = "") -> EnvironmentSet.ID {
        let set = EnvironmentSet(name: name.trimmingCharacters(in: .whitespacesAndNewlines))
        environments.append(set)
        return set.id
    }

    /// Changes a set's title; a blank one changes nothing.
    mutating func renameSet(_ id: EnvironmentSet.ID, to name: String) {
        let name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty, let index = environments.firstIndex(where: { $0.id == id }) else { return }
        environments[index].name = name
    }

    /// Puts a copy of a set right after it, with variables of its own.
    @discardableResult
    mutating func duplicateSet(_ id: EnvironmentSet.ID) -> EnvironmentSet.ID? {
        guard let index = environments.firstIndex(where: { $0.id == id }) else { return nil }
        var copy = environments[index]
        copy.id = UUID()
        copy.name = localized("\(copy.displayName) (cópia)")
        for i in copy.variables.indices { copy.variables[i].id = UUID() }
        environments.insert(copy, at: index + 1)
        return copy.id
    }

    /// Whether a set has another above it (`step` -1) or below it (1) to change places with.
    func canMoveSet(_ id: EnvironmentSet.ID, by step: Int) -> Bool {
        guard let index = environments.firstIndex(where: { $0.id == id }) else { return false }
        return environments.indices.contains(index + step)
    }

    /// Moves a set one place up (`step` -1) or down (1); at an end it stays where it is.
    mutating func moveSet(_ id: EnvironmentSet.ID, by step: Int) {
        guard canMoveSet(id, by: step), let index = environments.firstIndex(where: { $0.id == id }) else { return }
        environments.swapAt(index, index + step)
    }

    mutating func removeSet(_ id: EnvironmentSet.ID) -> RemovedSet? {
        guard let index = environments.firstIndex(where: { $0.id == id }) else { return nil }
        return RemovedSet(set: environments.remove(at: index), index: index)
    }

    /// Puts a set back where it was, once.
    mutating func restoreSet(_ removed: RemovedSet) {
        guard !environments.contains(where: { $0.id == removed.set.id }) else { return }
        environments.insert(removed.set, at: min(removed.index, environments.count))
    }

    /// Adds a variable to fill in to the set `id` or, with nil, to the first one, making one if
    /// there's none. Variables then show as a list: seen as a `.env` file, one without a name has
    /// no line. Gives the set it went to; nil when `id` isn't here.
    @discardableResult
    mutating func addBlankVariable(to id: EnvironmentSet.ID? = nil, showingIn defaults: UserDefaults = .standard) -> EnvironmentSet.ID? {
        if id == nil, environments.isEmpty { environments.append(EnvironmentSet(name: "development")) }
        guard let index = id == nil ? 0 : environments.firstIndex(where: { $0.id == id }) else { return nil }
        defaults.set(false, forKey: EnvironmentSection.asDotEnvKey)
        environments[index].addBlankVariable()
        return environments[index].id
    }
}

extension Vault {
    /// Deletes a set with its variables, with a way to put it back for a few seconds. What was
    /// being typed in its text comes back with it: a draft waits in the vault until it locks.
    func deleteSet(_ id: EnvironmentSet.ID, from projectID: Project.ID) {
        guard let p = projects.firstIndex(where: { $0.id == projectID }) else { return }
        var project = projects[p]
        guard let removed = project.removeSet(id) else { return }
        project.updatedAt = Date()
        projects[p] = project
        Toaster.shared.deleted(localized("Conjunto apagado")) { [weak self] in
            self?.restoreSet(removed, in: projectID)
        }
    }

    func restoreSet(_ removed: RemovedSet, in projectID: Project.ID) {
        guard let p = projects.firstIndex(where: { $0.id == projectID }) else { return }
        var project = projects[p]
        project.restoreSet(removed)
        project.updatedAt = Date()
        projects[p] = project
    }
}
