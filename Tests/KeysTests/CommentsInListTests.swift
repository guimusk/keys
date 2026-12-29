import Testing
@testable import Keys

/// Comments written without going to the text: in the list, with ⌘/, and what a search finds.
@Suite("Comments day to day")
struct CommentsInListTests {
    private func set(_ text: String) -> EnvironmentSet {
        var set = EnvironmentSet(name: "production")
        set.merge(DotEnv.parse(text), below: DotEnv.linesBelow(text))
        return set
    }

    // MARK: In the list

    @Test(arguments: [
        ("why", "# Part\n\n# why\nA=1 # end\n"),
        ("  why  \n\n  and how\n", "# Part\n\n# why\n#\n# and how\nA=1 # end\n"),
        ("# why", "# Part\n\n# why\nA=1 # end\n"),
        ("OLD=2", "# Part\n\n# OLD=2\nA=1 # end\n"),
        ("", "# Part\n\nA=1 # end\n"),
        (" \n ", "# Part\n\nA=1 # end\n"),
    ])
    func writingAboveAVariableLeavesTheRestAlone(typed: String, text: String) {
        var set = set("# Part\n\n# before\nA=1 # end\n")
        set.variables[0].setNote(typed, keeping: set.variables[0].ownComments)
        #expect(set.dotEnv == text)
        #expect(self.set(set.dotEnv).dotEnv == text)
    }

    @Test func aLineNotTouchedStaysAsItWasWritten() {
        var set = set("#tight\n## title\nA=1\n")
        let original = set.variables[0].ownComments
        #expect(set.variables[0].note == "tight\n# title")
        // Letter by letter, as the field writes it.
        for typed in ["tight\n# title\nn", "tight\n# title\nne", "tight\n# title\nnew"] { set.variables[0].setNote(typed, keeping: original) }
        #expect(set.dotEnv == "#tight\n## title\n# new\nA=1\n")
    }

    @Test(arguments: [("why", "A=1 # why\n"), (" # why\nnot ", "A=1 # why not\n"), ("  ", "A=1\n"), ("#", "A=1\n")])
    func writingAtTheEndOfTheLine(typed: String, text: String) {
        var set = set("A=1 # before\n")
        set.variables[0].setComment(typed)
        #expect(set.dotEnv == text)
        #expect(self.set(text) .dotEnv == text)
    }

    @Test func aSecretInACommentIsMaskedInTheList() {
        let shown = ["# TOKEN=abc", "# PORT=80", "# note"].map { DotEnv.shown(comment: $0, revealing: false, isSecret: Variable.looksSecret) }
        #expect(shown == ["# TOKEN=\(DotEnv.mask)", "# PORT=80", "# note"])
        #expect(DotEnv.shown(comment: "# TOKEN=abc", revealing: true, isSecret: Variable.looksSecret) == "# TOKEN=abc")
    }

    @Test @MainActor func theFieldCopiesASecretAsOne() {
        #expect(copiedInComment("abc", of: "TOKEN=abc") == "abc secret")
        #expect(copiedInComment("ask", of: "ask Ana") == "ask")
        #expect(waysOutOfComment("TOKEN=abc") == [])
    }

    @Test @MainActor func theKeysOfTheField() {
        #expect(pressedInComment(.enter) == "one closed")
        #expect(pressedInComment(.optionEnter) == "one\n")
        #expect(pressedInComment(.optionEnter, severalLines: false) == "one closed")
        #expect(pressedInComment(.escape) == "one cancelled")
        #expect(pressedInComment(.paste("two\nthree"), severalLines: false) == "onetwo three")
        #expect(pressedInComment(.paste("\ntwo")) == "one\ntwo")
    }

    // MARK: ⌘/

    @Test(arguments: [
        // The caret's line; the selection, marked by [ ]; both ways.
        ("A=1\nB[]=2\nC=3", "A=1\n# B[]=2\nC=3"),
        ("A=[1\nB]=2\nC=3", "[# A=1\n# B=2]\nC=3"),
        ("[A=1\n]B=2", "[# A=1]\nB=2"),
        ("[# A=1\n# B=2]", "[A=1\nB=2]"),
        ("[# note\nA=1]", "[# # note\n# A=1]"),
        ("[A=1\n\n  B=2]", "[# A=1\n\n#   B=2]"),
        ("#A=[]1", "A=[]1"),
        ("  # A=1[]", "  A=1[]"),
        ("# é🚀[]\nA=1", "é🚀[]\nA=1"),
        ("[A=1\r\nB=2]\r\n", "[# A=1\r\n# B=2]\r\n"),
    ])
    func slashMakesCommentsAndLinesAgain(before: String, after: String) {
        #expect(toggled(before) == after)
    }

    @Test(arguments: ["[]", "A=1\n[]\nB=2", "[\n\n]A=1", "A=1\n[]"])
    func blankLinesAreLeftAlone(text: String) {
        #expect(toggled(text) == nil)
    }

    /// Line by line, only the first would have the name that tells it is a secret.
    @Test func aValueOverSeveralLinesGoesAsOne() throws {
        let text = "A=1\nMY_KEY=\"first\nsec[]ond\nthird\" # note\nB=2"
        let result = try #require(toggled(text)).replacing("[]", with: "")
        #expect(result == "A=1\n# MY_KEY=\"first\\nsecond\\nthird\" # note\nB=2")
        let hidden = DotEnvText(set(result), revealing: false).string
        #expect(!hidden.contains("first") && !hidden.contains("second") && !hidden.contains("third"))
        let back = try #require(toggled(result.replacing("# MY_KEY", with: "# []MY_KEY"))).replacing("[]", with: "")
        #expect(DotEnv.parse(back) == DotEnv.parse(text.replacing("[]", with: "")))
    }

    @Test func twiceIsAsBefore() {
        #expect(textsThatSlashTwiceChanges(400) == [])
    }

    @Test @MainActor func theShortcutInTheEditor() {
        let pressed = slashInEditor("A=1\nB=2", caretIn: "B")
        #expect(pressed.text == "A=1\n# B=2")
        #expect(pressed.told == ["A=1\n# B=2"])
        #expect(pressed.afterUndo == "A=1\nB=2")
        #expect(pressed.inMenu)
    }

    // MARK: Secrets commented out

    @Test func whatThePersonHidStaysHiddenAsAComment() throws {
        var set = set("CITY=Lisbon\nA=1\n")
        set.variables[0].isSecret = true
        try set.save(EnvironmentDraft(base: set.dotEnv, text: "# CITY=Lisbon\nA=1\n"))
        #expect(set.variables.map(\.key) == ["A"])
        #expect(DotEnvText(set, revealing: false).string == "# CITY=\(DotEnv.mask)\nA=1")
        #expect(set.variables(matching: "lisbon").isEmpty)
        // And back.
        try set.save(EnvironmentDraft(base: set.dotEnv, text: "CITY=Lisbon\nA=1\n"))
        #expect(set.variables[0].isSecret)
        #expect(set.secretNames == [])
    }

    @Test func deletingTheVariableDoesNotShowItsOldValue() {
        var set = set("# CITY=Porto\nA=1\nCITY=Lisbon\n")
        set.variables[1].isSecret = true
        _ = set.removeVariable(set.variables[1].id)
        #expect(set.isSecret("CITY"))
        #expect(set.secretNames == ["CITY"])
    }

    // MARK: Copying

    @Test func aCopyWithoutComments() {
        let set = set("# Part\n\nA=1 # note\n# why\nB='x # y'\n# end\n")
        #expect(set.dotEnvWithoutComments == "A=1\nB='x # y'\n")
        #expect(DotEnv.parse(set.dotEnvWithoutComments).map(\.value) == ["1", "x # y"])
    }

    // MARK: Search

    @Test func aVariableIsFoundByItsComments() {
        let set = set("# Payments part\n\n# ask Ana\nA=1 # sandbox\n# OLD_TOKEN=hunter\nB=2\n")
        #expect(set.variables(matching: "ana").map(\.key) == ["A"])
        #expect(set.variables(matching: "a sandbox").map(\.key) == ["A"])
        #expect(set.variables(matching: "old_token").map(\.key) == ["B"])
        #expect(set.variables(matching: "hunter").isEmpty)
        // The title of a part isn't the comment of the variable that happens to come first in it.
        #expect(set.variables(matching: "payments").isEmpty)
    }

    @Test func theSidebarSaysItWasInAComment() {
        let project = Project(name: "Shop", environments: [set("# ask Ana\nA=1\n# OLD_TOKEN=hunter\nB=2\n")])
        #expect(ProjectSearch.rank([project], query: "ana").map(\.reason) == [.comment("A")])
        #expect(ProjectSearch.rank([project], query: "hunter").isEmpty)
    }

    @Test func theMenuBarFindsNamesBeforeComments() {
        let project = Project(name: "Shop", environments: [set("# the port of Ana\nA=1\nPORT=2\n# TOKEN=port\nB=3\n")])
        #expect(variableNames(Search.quickMatches(in: [project], query: "port")) == ["PORT", "A"])
        #expect(variableNames(Search.quickMatches(in: [project], query: "port", limit: 1)) == ["PORT"])
        #expect(variableNames(Search.items(in: project, among: [project], query: "port")) == ["PORT", "A"])
        #expect(variableNames(Search.items(in: project, among: [project], query: "")) == ["A", "PORT", "B"])
    }
}
