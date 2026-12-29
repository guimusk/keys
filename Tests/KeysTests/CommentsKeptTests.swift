import Testing
@testable import Keys

/// What a set must not lose, nor show, when comments meet the rest: a search, a rename, an undo,
/// an import, a draft from before.
@Suite("Comments kept and hidden")
struct CommentsKeptTests {
    private func set(_ text: String, hiding secrets: String...) -> EnvironmentSet {
        var set = EnvironmentSet(name: "production")
        set.replaceVariables(with: DotEnv.parse(text), below: DotEnv.linesBelow(text))
        for index in set.variables.indices where secrets.contains(set.variables[index].key) { set.variables[index].isSecret = true }
        return set
    }

    private func shown(_ set: EnvironmentSet) -> String { DotEnvText(set, revealing: false).string }

    // MARK: Hidden

    @Test func aSearchThatLeavesTheVariableOutStillHidesItsOldValue() {
        let set = set("# PIN=1111\nHOST=x\nPIN=2222\n", hiding: "PIN")
        #expect(shown(set.found(by: "host")) == "# PIN=\(DotEnv.mask)\nHOST=x")
        #expect(DotEnvText(set.found(by: "host"), revealing: false).hasSecrets)
    }

    @Test func aNewVariableNamedLikeAnOldSecretDoesNotShowIt() {
        var set = set("# API_TOKEN=made-up\nA=1\n")
        set.addBlankVariable()
        var new = set.variables[1]
        // Letter by letter, as the field writes it.
        for name in ["A", "API", "API_TOKEN"] {
            new.key = name
            set.change(to: new)
        }
        #expect(shown(set) == "# API_TOKEN=\(DotEnv.mask)\nA=1\nAPI_TOKEN=")
        #expect(set.variables(matching: "made-up").isEmpty)
    }

    @Test func aRenamedSecretDoesNotShowItsOldValue() {
        var set = set("# PIN=1111\nPIN=2222\n", hiding: "PIN")
        var renamed = set.variables[0]
        for name in ["PINC", "PINCODE"] {
            renamed.key = name
            set.change(to: renamed)
        }
        #expect(shown(set) == "# PIN=\(DotEnv.mask)\nPINCODE=\(DotEnv.mask)")
    }

    @Test func sayingItIsNotASecretShowsIt() {
        var set = set("# PIN=1111\nPIN=2222\n", hiding: "PIN")
        var open = set.variables[0]
        open.isSecret = false
        set.change(to: open)
        #expect(shown(set) == "# PIN=1111\nPIN=2222")
        #expect(set.secretNames == [])
    }

    @Test func undoingADeletionBringsTheCommentBackHidden() throws {
        var set = set("PIN=1111\nA=1\n", hiding: "PIN")
        try set.save(EnvironmentDraft(base: set.dotEnv, text: "# PIN=1111\nA=1\n"))
        let before = set
        let taken = set.removeVariable(set.variables[0].id)
        set.restoreVariable(try #require(taken))
        #expect(set == before)
        #expect(shown(set) == "# PIN=\(DotEnv.mask)\nA=1")
    }

    @Test func aBackupBringsWhatToHide() throws {
        #expect(try commentHiddenAfterMerging() == "B=1\n# PIN=\(DotEnv.mask)\nA=1")
    }

    // MARK: Kept

    @Test func aDraftDoesNotUndoACommentWrittenMeanwhile() {
        var set = set("# old\nB=1\n")
        let value = EnvironmentDraft(base: set.dotEnv, text: "# old\nB=2\n")
        let atTheEnd = EnvironmentDraft(base: set.dotEnv, text: "# old\nB=1 # mine\n")
        let above = EnvironmentDraft(base: set.dotEnv, text: "# draft\nB=1\n")
        set.variables[0].above = ["# new"]
        set.join(value)
        #expect(set.dotEnv == "# new\nB=2\n")
        set.join(atTheEnd)
        #expect(set.dotEnv == "# new\nB=2 # mine\n")
        // Both changed the same one: both stay, once.
        set.join(above)
        set.join(above)
        #expect(set.dotEnv == "# new\n# draft\nB=2 # mine\n")
        set.variables[0].comment = "theirs"
        set.join(EnvironmentDraft(base: "# old\nB=1\n", text: "# old\nB=1 # other\n"))
        #expect(set.dotEnv == "# new\n# draft\n# other\nB=2 # theirs\n")
    }

    @Test func whatADraftSaidOfADeletedVariableGoesToTheEnd() {
        var set = set("A=1\n# b\nB=1\n")
        let draft = EnvironmentDraft(base: set.dotEnv, text: "A=1\n# b\n# ask Ana\nB=1 # sandbox\n")
        _ = set.removeVariable(set.variables[1].id)
        set.join(draft)
        #expect(set.dotEnv == "A=1\n# ask Ana\n# sandbox\n")
    }

    @Test(arguments: [
        ("# Part\n\n# mine\nA=1\n", "# theirs\nA=2\n", "# Part\n\n# theirs\nA=2\n"),
        ("# Part\n\n# mine\nA=1\n", "# Theirs\n\nA=2\n", "# Theirs\n\n# mine\nA=2\n"),
        ("# Part\nA=1\n", "# Part\n\nA=1\n", "# Part\n\nA=1\n"),
        ("# Part\n\nA=1\n", "# Part\nA=1\n", "# Part\nA=1\n"),
        ("", "# Payments\n\nX=1\n# b\nX=2\n", "# Payments\n\n# b\nX=2\n"),
        ("X=0\n", "# a\nX=1 # one\n# b\nX=2\n", "# a\n# b\nX=2 # one\n"),
    ])
    func anImportKeepsTheCommentsItDoesNotReplace(mine: String, file: String, after: String) {
        var set = set(mine)
        for _ in 1...2 {
            set.merge(DotEnv.parse(file), below: DotEnv.linesBelow(file))
            #expect(set.dotEnv == after)
        }
    }

    @Test func savingTheTextKeepsTheCommentOfAVariableWithoutAName() throws {
        var set = set("A=1\nB=2 # keep me\n")
        set.variables[1].key = ""
        try set.save(EnvironmentDraft(base: set.dotEnv, text: "A=3\n"))
        #expect(set.variables.map(\.comment) == ["", "keep me"])
    }

    @Test func aSearchKeepsTheVariableBeingTyped() {
        let set = set("# ask Ana\nA=1\nB=2\n")
        #expect(set.variables(matching: "zzz").isEmpty)
        #expect(set.variables(matching: "zzz", or: set.variables[0].id).map(\.key) == ["A"])
    }

    // MARK: Windows line breaks

    @Test func slashKeepsAWholeValueOfAWindowsFile() throws {
        let result = try #require(toggled("[K=\"a\r\nb\r\nc\"\r\nB=1]\r\n"))
        #expect(result == "[# K=\"a\\nb\\nc\"\r\n# B=1]\r\n")
    }

    @Test(arguments: ["a\r\nb", "a\rb", "it's\r\n", "\\\r\n\"", "\r\n"])
    func aValueWithWindowsLineBreaksIsWrittenOnOneLine(value: String) {
        let line = DotEnv.format([DotEnv.Entry(key: "K", value: value)])
        #expect(line.unicodeScalars.filter { $0 == "\n" || $0 == "\r" }.count == 1)
        #expect(DotEnv.parse(line).map(\.value) == [value])
    }

    // MARK: Undo in the field

    @Test(arguments: ["x\n", "x\ny\n", "\n", "\r\nx"])
    @MainActor func aPasteWithLineBreaksCanBeUndone(pasted: String) {
        #expect(undonePasteInComment(pasted) == "ask Ana ")
    }
}
