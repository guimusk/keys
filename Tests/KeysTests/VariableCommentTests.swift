import Testing
@testable import Keys

/// Comments and blank lines in a set of variables: kept where they were written.
@Suite("Variable comments")
struct VariableCommentTests {
    private static let file = """
    # Shop, example settings

    # Where it runs
    PORT=3000
    HOST=localhost # only here

    # Payments
    # ask Ana for a new one
    PIX_TOKEN='a # b' # sandbox

    # The end

    """

    private func set(_ text: String) -> EnvironmentSet {
        var set = EnvironmentSet(name: "production")
        set.merge(DotEnv.parse(text), below: DotEnv.linesBelow(text))
        return set
    }

    // MARK: Text

    @Test func aFileComesBackAsItWasWritten() {
        #expect(set(Self.file).dotEnv == Self.file)
    }

    @Test func eachCommentGoesWithItsVariable() {
        let set = set(Self.file)
        #expect(set.variables.map(\.above) == [
            ["# Shop, example settings", "", "# Where it runs"], [], ["", "# Payments", "# ask Ana for a new one"],
        ])
        #expect(set.variables.map(\.comment) == ["", "only here", "sandbox"])
        #expect(set.variables.map(\.value) == ["3000", "localhost", "a # b"])
        #expect(set.below == ["", "# The end"])
    }

    @Test(arguments: [
        ("A=1 # x", "1", "x"), ("A=1\t# x", "1", "x"), ("A= # x", "", "x"), ("A=1#x", "1#x", ""), ("A='1' # x", "1", "x"),
        ("A=\"1\"; # x", "1", "x"), ("A='it's' # x", "it's", "x"), ("A='a # b'", "a # b", ""), ("A=1 ## x # y", "1", "x # y"),
        ("export A=1 # it's \"x", "1", "it's \"x"),
    ])
    func theCommentAtTheEndOfALine(line: String, value: String, comment: String) {
        #expect(DotEnv.parse(line) == [DotEnv.Entry(key: "A", value: value, comment: comment)])
    }

    @Test func windowsLinesAndLinesThatAreNotVariables() {
        #expect(set("# a\r\n\r\nA=1 # b\r\n").dotEnv == "# a\n\nA=1 # b\n")
        #expect(DotEnv.invalidLines("# a\n\nwords\n# b\nA=1") == [3])
        #expect(DotEnv.parse("words\n=x\nA=1").first?.above == [])
    }

    @Test func nothingIsLostWhateverTheText() {
        #expect(textsThatChangeWhenSavedAgain(500) == [])
    }

    @Test func commentsAboveAVariableWithoutANameStayInTheText() {
        let set = EnvironmentSet(name: "", variables: [Variable(above: ["# a"]), Variable(key: "B", above: ["# b"]), Variable(above: ["# c"])])
        #expect(set.dotEnv == "# a\n# b\nB=\n# c\n")
    }

    // MARK: Editing

    @Test func savingTheTextChangesOnlyTheComments() throws {
        var set = set("A=1\nB_TOKEN=2 # old\n")
        set.variables[1].isSecret = false
        let before = set.variables
        let result = try set.save(EnvironmentDraft(base: set.dotEnv, text: "# new\nA=1\n\nB_TOKEN=2\n# end\n"))
        #expect(result == (0, 0, 0))
        #expect(set.dotEnv == "# new\nA=1\n\nB_TOKEN=2\n# end\n")
        #expect(set.variables.map(\.id) == before.map(\.id))
        #expect(!set.variables[1].isSecret)
    }

    @Test func aRepeatedKeyKeepsTheCommentsOfBothLines() {
        var set = EnvironmentSet(name: "")
        set.replaceVariables(with: DotEnv.parse("# a\nX=1 # one\n# b\nX=2"))
        #expect(set.dotEnv == "# a\n# b\nX=2 # one\n")
    }

    @Test func joiningBringsTheCommentsWrittenAndNotOldValues() {
        var set = set("A=1\nB=2\n")
        let draft = EnvironmentDraft(base: set.dotEnv, text: "# why\nA=1\nB=3 # new\n# end\n")
        set.variables[0].value = "changed"
        set.join(draft)
        #expect(set.dotEnv == "# why\nA=changed\nB=3 # new\n# end\n")
    }

    // MARK: Importing

    @Test func aFilesCommentsWinAndWhereItHasNoneMineStay() {
        var mine = set("# mine\nA=1 # mine\n\n# part\nB=2\n# end\n")
        let file = "# theirs\nA=9\n\nB=2\nC=3 # new\n# end\n# more\n"
        mine.merge(DotEnv.parse(file), below: DotEnv.linesBelow(file))
        #expect(mine.dotEnv == "# theirs\nA=9 # mine\n\n# part\nB=2\nC=3 # new\n# end\n# more\n")
        // Again, and nothing is there twice.
        let once = mine
        mine.merge(DotEnv.parse(file), below: DotEnv.linesBelow(file))
        #expect(mine == once)
    }

    // MARK: Deleting and copying in the list

    @Test(arguments: [
        ("PORT", "# Shop, example settings\n\nHOST=localhost # only here\n\n# Payments\n# ask Ana for a new one\nPIX_TOKEN='a # b' # sandbox\n\n# The end\n"),
        ("HOST", "# Shop, example settings\n\n# Where it runs\nPORT=3000\n\n# Payments\n# ask Ana for a new one\nPIX_TOKEN='a # b' # sandbox\n\n# The end\n"),
        ("PIX_TOKEN", "# Shop, example settings\n\n# Where it runs\nPORT=3000\nHOST=localhost # only here\n\n# The end\n"),
    ])
    func aDeletedVariableTakesItsCommentsAndUndoBringsThemBack(key: String, left: String) throws {
        var set = set(Self.file)
        let before = set
        let id = try #require(set.variables.first { $0.key == key }?.id)
        let taken = set.removeVariable(id)
        let removed = try #require(taken)
        #expect(set.dotEnv == left)
        set.restoreVariable(removed)
        set.restoreVariable(removed)
        #expect(set == before)
    }

    @Test func undoAfterAnotherEditLeavesTheOtherCommentsAlone() throws {
        var set = set("# part\n\n# a\nA=1\nB=2\n")
        let taken = set.removeVariable(set.variables[0].id)
        let removed = try #require(taken)
        set.variables[0].above = ["# written since"]
        set.restoreVariable(removed)
        #expect(set.dotEnv == "# a\nA=1\n# written since\nB=2\n")
    }

    @Test func aCopyOfTheSetHasTheComments() throws {
        var project = Project(name: "Shop", environments: [set(Self.file)])
        project.duplicateSet(project.environments[0].id)
        #expect(project.environments[1].dotEnv == Self.file)
    }

    @Test func aSetWithOnlyCommentsIsNotEmpty() {
        #expect(!set("# later\n").isBlank)
        #expect(set("# later\n").dotEnv == "# later\n")
        #expect(EnvironmentSet(name: "").isBlank)
    }

    @Test func aSearchShowsAVariablesOwnComments() {
        let found = set(Self.file).found(by: "pix")
        #expect(found.dotEnv == "# Payments\n# ask Ana for a new one\nPIX_TOKEN='a # b' # sandbox\n")
    }

    // MARK: Backups

    @Test func ofTwoCopiesTheCommentsOfTheOneChangedLastStay() {
        #expect(commentsAfterMerging(newer: "# new\nA=1\n", older: "# old\nA=1 # old\n# end\n") == "# new\nA=1\n")
    }

    // MARK: Secrets in them

    @Test func aSecretCommentedOutIsMaskedAndCopiedAsOne() {
        let set = set("# PIX_TOKEN=old one\nPIX_TOKEN=new # was TOKEN = older\n# PORT=80\n")
        let hidden = DotEnvText(set, revealing: false)
        #expect(hidden.string == "# PIX_TOKEN=\(DotEnv.mask)\nPIX_TOKEN=\(DotEnv.mask) # was TOKEN = \(DotEnv.mask)\n# PORT=80")
        #expect(hidden.wholeLine(0) == DotEnvText.Copy(text: "# PIX_TOKEN=old one", secret: true))
        #expect(hidden.wholeLine(1) == DotEnvText.Copy(text: "PIX_TOKEN=new", secret: true))
        #expect(hidden.wholeLine(2) == DotEnvText.Copy(text: "# PORT=80", secret: false))
        #expect(hidden.value(ofLine: 0) == nil)
        #expect(hidden.hasSecrets)
        let shown = DotEnvText(set, revealing: true)
        #expect(shown.string == "# PIX_TOKEN=old one\nPIX_TOKEN=new # was TOKEN = older\n# PORT=80")
        #expect(copied("older", in: shown) == "older secret")
    }

    @Test func aCommentFollowsWhatThePersonSaysIsSecret() {
        let set = EnvironmentSet(name: "", variables: [
            Variable(key: "PUBLIC_KEY", value: "x", isSecret: false, above: ["# PUBLIC_KEY=y"]),
            Variable(key: "CITY", value: "x", isSecret: true, above: ["# CITY=y"]),
        ])
        #expect(DotEnvText(set, revealing: false).string == "# PUBLIC_KEY=y\nPUBLIC_KEY=x\n# CITY=\(DotEnv.mask)\nCITY=\(DotEnv.mask)")
    }

    // MARK: On screen

    @Test func aBlankLineHasNothingToCopy() {
        let text = DotEnvText(set("# a\n\nA=1\n"), revealing: false)
        #expect(text.lines.map { $0?.key } == [nil, nil, "A"])
        #expect(text.wholeLine(1) == nil)
        #expect(text.wholeLine(2) == DotEnvText.Copy(text: "A=1", secret: true))
    }

    @Test @MainActor func theEditorCopiesASecretAsOneAndTheRestAsText() {
        let text = "# TOKEN=old\nPORT=3000\nPIX_TOKEN=made-up # note\n"
        #expect(copiedInEditor("PORT=3000", of: text) == "PORT=3000 secret")
        #expect(copiedInEditor("PORT=3000", of: text, showing: ["PORT"]) == "PORT=3000")
        #expect(copiedInEditor("PORT=", of: text) == "PORT=")
        #expect(copiedInEditor("# note", of: text) == "# note")
        #expect(copiedInEditor("made", of: text) == "made secret")
        #expect(copiedInEditor("ld", of: text) == "ld secret")
        #expect(copiedInEditor("OKEN=mad", of: text.replacing("\n", with: "\r\n")) == "OKEN=mad secret")
        #expect(waysOutOfEditor(text) == [])
    }

    @Test @MainActor func theEditorTellsWhatIsTypedAndUndoesIt() {
        let typed = typedInEditor("A=1", adding: " # é 🚀 note")
        #expect(typed.told == ["A=1 # é 🚀 note"])
        #expect(typed.colors == 4)
        #expect(typed.afterUndo == "A=1")
    }
}
