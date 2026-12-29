import Foundation

/// A project's variables come in sets, each under a title of the person's own: an environment
/// (production), a service (Payments), or whatever tells them apart. `EnvironmentSet` is the name
/// the vault has stored them under since they were one per environment.
extension EnvironmentSet {
    /// The titles offered for a new set, besides whatever is typed.
    static let suggestedNames = ["development", "staging", "production"]

    var displayName: String { name.isEmpty ? localized("Sem título") : name }

    /// The variables `query` finds, by their own name or the set's title; all of them without one.
    func variables(matching query: String) -> [Variable] {
        variables.filter { Search.contains(query, in: [$0.key, name]) }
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
