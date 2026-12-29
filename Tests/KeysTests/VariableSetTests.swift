import Testing
@testable import Keys

@Suite("Sets of variables")
struct VariableSetTests {
    @Test("A set gets the title it is given, trimmed, or none yet")
    func adding() {
        var shop = shopWithSets("development")
        shop.addSet(named: "  Pagamentos ")
        shop.addSet()
        #expect(shop.environments.map(\.name) == ["development", "Pagamentos", ""])
        #expect(shop.environments[2].displayName == localized("Sem título"))
    }

    @Test("A title is changed, and a blank one changes nothing")
    func renaming() {
        var shop = shopWithSets("a", "b")
        shop.renameSet(shop.environments[1].id, to: " Pagamentos, produção ")
        shop.renameSet(shop.environments[0].id, to: "  \n")
        #expect(shop.environments.map(\.name) == ["a", "Pagamentos, produção"])
    }

    @Test("Sets move one place at a time and stop at the ends")
    func moving() {
        var shop = shopWithSets("a", "b", "c")
        let a = shop.environments[0].id
        #expect(!shop.canMoveSet(a, by: -1) && shop.canMoveSet(a, by: 1))
        shop.moveSet(a, by: -1)
        #expect(shop.environments.map(\.name) == ["a", "b", "c"])
        shop.moveSet(a, by: 1)
        shop.moveSet(a, by: 1)
        #expect(shop.environments.map(\.name) == ["b", "c", "a"])
        #expect(!shop.canMoveSet(a, by: 1))
        shop.moveSet(a, by: 1)
        #expect(shop.environments.map(\.name) == ["b", "c", "a"])
        #expect(!shop.canMoveSet(shopWithSets("x").environments[0].id, by: 1))
    }

    @Test("A copy goes right after the set, with variables of its own")
    func duplicating() {
        var shop = shopWithSets("a", "b")
        shop.environments[0].variables = [Variable(key: "TOKEN", value: "1", isSecret: true)]
        let copy = shop.duplicateSet(shop.environments[0].id)
        #expect(shop.environments.map(\.name) == ["a", localized("\("a") (cópia)"), "b"])
        #expect(shop.environments[1].id == copy)
        #expect(shop.environments[1].dotEnv == shop.environments[0].dotEnv)
        #expect(shop.environments[1].variables[0].isSecret)
        #expect(shop.environments[1].variables[0].id != shop.environments[0].variables[0].id)
    }

    @Test("A new variable goes in the set it was asked for")
    func addingAVariable() {
        let result = blankVariablesAdded()
        #expect(result.counts == [0, 1, 0])
        #expect(result.toOneThatIsGone == nil)
        #expect(result.inAProjectWithNone == ["development"])
    }

    @Test("A deleted set comes back where it was, with its variables and what was being typed") @MainActor
    func deleting() {
        let result = setDeletedAndPutBack()
        #expect(result.deleted == "a: | c:")
        #expect(result.back == "a: | b: X=1 | c:")
        #expect(result.draftIsBack)
    }

    @Test("A set's title finds all of its variables, and a name only that one")
    func searching() {
        let set = EnvironmentSet(name: "Pagamentos, produção", variables: [Variable(key: "PIX_TOKEN", value: "abc"), Variable(key: "TIMEOUT")])
        #expect(set.variables(matching: "").count == 2)
        #expect(set.variables(matching: "producao").count == 2)
        #expect(set.variables(matching: "pagamentos pix").map(\.key) == ["PIX_TOKEN"])
        #expect(set.variables(matching: "timeout").map(\.key) == ["TIMEOUT"])
        // Never by value.
        #expect(!set.matches("abc"))
        #expect(EnvironmentSet(name: "Vazio").matches("vaz") && !EnvironmentSet(name: "Vazio").matches("cheio"))
    }

    @Test("The sidebar's search finds a project by the title of a set with something in it")
    func sidebar() {
        var shop = shopWithSets("Pagamentos")
        shop.name = "Loja"
        #expect(ProjectSearch.rank([shop], query: "pagam").isEmpty)
        shop.environments[0].variables = [Variable(key: "A", value: "1")]
        #expect(ProjectSearch.rank([shop], query: "pagam").map(\.reason) == [.variableSet("Pagamentos")])
    }

    @Test("The file's name comes from the title", arguments: [
        ("development", ".env"), ("", ".env"), ("🚀", ".env"), ("production", ".env.production"), ("Staging", ".env.staging"),
        ("Pagamentos, produção", ".env.pagamentos-producao"), ("production.local", ".env.production.local"),
        ("../../etc/passwd", ".env.etc-passwd"), (" - a / b - ", ".env.a-b"),
    ])
    func fileNames(title: String, file: String) {
        #expect(EnvironmentSet(name: title).fileName == file)
    }

    @Test("A long title still makes a file name the disk takes")
    func longFileName() {
        #expect(EnvironmentSet(name: String(repeating: "palavra ", count: 80)).fileName.utf8.count <= 70)
    }

    @Test("Sets with titles, in their order, are read by the Keys from before them")
    func version() {
        var shop = shopWithSets("Pagamentos", "development")
        shop.addSet()
        #expect(setsAfterSaving(shop))
        #expect(VaultContents(projects: [shop]).requiredVersion == VaultContents(projects: [shopWithSets("development")]).requiredVersion)
    }
}
