import Testing
@testable import Keys

/// What copying part of a set's `.env` takes.
@Suite("Selecting variables")
struct SelectionTests {
    private let variables = [
        Variable(key: "PORT", value: "3000", isSecret: false),
        Variable(key: "API_TOKEN", value: "abc def", isSecret: true),
        Variable(key: "", value: "no name, no line"),
        Variable(key: "EMPTY_KEY", value: "", isSecret: true),
    ]

    @Test func theScreenShowsMasksAndACopyOfEverythingIsTheFile() {
        let text = DotEnvText(variables, revealing: false)
        #expect(text.string == "PORT=3000\nAPI_TOKEN=\(DotEnv.mask)\nEMPTY_KEY=")
        #expect(copied("PORT…EMPTY_KEY=", in: text) == "PORT=3000\nAPI_TOKEN='abc def'\nEMPTY_KEY= secret")
    }

    @Test func aPartIsCopiedAsItIsAndIsASecretOnlyWithOneInIt() {
        let text = DotEnvText(variables, revealing: false)
        #expect(copied("300", in: text) == "300")
        #expect(copied("PORT…API_TOKEN=", in: text) == "PORT=3000\nAPI_TOKEN=")
        #expect(copied("TOKEN", in: text) == "TOKEN")
        #expect(copied("", in: text) == nil)
    }

    @Test func partOfAMaskTakesTheWholeValue() {
        #expect(copied("•", in: DotEnvText(variables, revealing: false)) == "'abc def' secret")
    }

    @Test func partOfASecretOnScreenIsOnlyThatPartAndStillASecret() {
        #expect(copied("c d", in: DotEnvText(variables, revealing: true)) == "c d secret")
    }

    @Test func aLineHasItsValueAloneAndWhole() {
        let text = DotEnvText(variables, revealing: false)
        #expect(text.value(ofLine: 1) == DotEnvText.Copy(text: "abc def", secret: true))
        #expect(text.wholeLine(1) == DotEnvText.Copy(text: "API_TOKEN='abc def'", secret: true))
        #expect(text.wholeLine(0) == DotEnvText.Copy(text: "PORT=3000", secret: false))
        // Nothing to hide in an empty one, and no value to copy; and there is no line after the last.
        #expect(text.wholeLine(2) == DotEnvText.Copy(text: "EMPTY_KEY=", secret: false))
        #expect(text.value(ofLine: 2) == nil)
        #expect(text.wholeLine(3) == nil && text.wholeLine(-1) == nil)
    }

    @Test func charactersOfMoreThanOneUnitKeepTheirPlace() {
        let text = DotEnvText([Variable(key: "A", value: "🚀🚀"), Variable(key: "B_TOKEN", value: "x", isSecret: true)], revealing: false)
        #expect(copied("B_TOKEN…•", in: text) == "B_TOKEN=x secret")
    }

    // MARK: On screen

    @Test @MainActor func aDoubleClickTakesAWholeNameOrValue() {
        let variables = [Variable(key: "NEXT_PUBLIC.URL", value: "https://a.example.com/x-y", isSecret: false), Variable(key: "DB_TOKEN", value: "s", isSecret: true)]
        #expect(doubleClicked(on: "PUBLIC", in: variables) == "NEXT_PUBLIC.URL")
        #expect(doubleClicked(on: "example", in: variables) == "https://a.example.com/x-y")
        #expect(doubleClicked(on: "•", in: variables) == DotEnv.mask)
        // Right of the end of a line.
        #expect(doubleClicked(on: "\n", in: variables) == "https://a.example.com/x-y")
    }

    @Test @MainActor func aTripleClickTakesTheLineWithoutItsLineBreak() {
        #expect(tripleClicked(on: "PORT", in: variables) == "PORT=3000")
    }

    @Test @MainActor func copyingGoesThroughKeysAndNothingElseGetsTheText() {
        let ways = waysOut(of: variables)
        #expect(ways.copied == "PORT=3000\nAPI_TOKEN='abc def'\nEMPTY_KEY= secret")
        #expect(ways.others == [])
    }

    @Test @MainActor func theMenuCopiesTheLineItWasOpenedOn() {
        let menu = lineMenu(of: variables, line: 1)
        #expect(menu.titles == [localized("Copiar a seleção"), localized("Copiar só o valor"), localized("Copiar a linha"), localized("Selecionar tudo")])
        #expect(menu.enabled == [false, true, true, true])
        #expect(menu.copied == ["abc def secret", "API_TOKEN='abc def' secret"])
        #expect(lineMenu(of: variables, line: 9).enabled == [false, false, false, true])
    }

    @Test @MainActor func theLineUnderThePointerIsTheOneItsButtonsCopy() {
        // Two of the three lines, below them all, and out of the text.
        #expect(pointedLines(in: variables, heights: [0, 20, 60]) == [0, 1, nil, nil])
    }

    @Test @MainActor func aSecretsFieldCopiesAndCutsThroughKeys() {
        let field = guardedField("made-up value")
        #expect(field.copied == ["made-up value secret", "made-up value secret"])
        #expect(field.others == [])
        #expect(field.left == "")
    }
}
