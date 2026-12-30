import Foundation
import Testing
@testable import Keys

/// Every variable is hidden, whatever its name, until the person says it can be seen.
@Suite("Hidden values")
struct HiddenValuesTests {
    private let text = "PORT=3000\nNEXT_PUBLIC_URL=https://example.com\nAPI_TOKEN=abc\n"
    private let masked = "PORT=\(DotEnv.mask)\nNEXT_PUBLIC_URL=\(DotEnv.mask)\nAPI_TOKEN=\(DotEnv.mask)"

    private func shown(_ set: EnvironmentSet) -> String { DotEnvText(set, revealing: false).string }

    @Test func aVariableIsHiddenHoweverItArrives() throws {
        var imported = EnvironmentSet(name: "")
        imported.merge(DotEnv.parse(text))
        #expect(shown(imported) == masked)

        var written = EnvironmentSet(name: "")
        try written.save(EnvironmentDraft(base: "", text: text))
        #expect(shown(written) == masked)

        var joined = EnvironmentSet(name: "")
        joined.join(EnvironmentDraft(base: "", text: text))
        #expect(shown(joined) == masked)

        var added = EnvironmentSet(name: "")
        added.addBlankVariable()
        #expect(added.variables.map(\.isSecret) == [true])
    }

    @Test func oneThePersonOpenedStaysOpen() throws {
        var set = EnvironmentSet(name: "")
        set.merge(DotEnv.parse(text))
        set.variables[0].isSecret = false
        set.merge(DotEnv.parse("PORT=4000\n"))
        try set.save(EnvironmentDraft(base: set.dotEnv, text: set.dotEnv + "HOST=x\n"))
        let read = try JSONDecoder().decode(EnvironmentSet.self, from: JSONEncoder().encode(set))
        #expect(read == set)
        #expect(read.variables.map(\.isSecret) == [false, true, true, true])
        #expect(shown(read).hasPrefix("PORT=4000\n"))
        // Copying it isn't copying a secret; one just typed is.
        #expect(!read.hidesValue(of: "PORT"))
        #expect(read.hidesValue(of: "API_TOKEN") && read.hidesValue(of: "NEW"))
    }

    /// A name that didn't look secret used to be saved as not being one, with nobody saying so.
    @Test func oneAnEarlierVersionShowedIsHidden() throws {
        let saved = #"{"name":"","variables":[{"key":"PORT","value":"3000","isSecret":false},{"key":"API_TOKEN","value":"abc","isSecret":true}]}"#
        let set = try JSONDecoder().decode(EnvironmentSet.self, from: Data(saved.utf8))
        #expect(set.variables.map(\.isSecret) == [true, true])
    }

    /// An app from before still goes by `isSecret`.
    @Test func earlierAppsHideWhatThisOneHides() throws {
        let saved = try JSONEncoder().encode([Variable(key: "PORT"), Variable(key: "HOST", isSecret: false)])
        let fields = try #require(try JSONSerialization.jsonObject(with: saved) as? [[String: Any]])
        #expect(fields.map { $0["isSecret"] as? Bool } == [true, false])
    }

    @Test func aVariableCommentedOutStaysHidden() throws {
        var set = EnvironmentSet(name: "")
        set.merge(DotEnv.parse("PORT=3000\nA=1\n"))
        try set.save(EnvironmentDraft(base: set.dotEnv, text: "# PORT=3000\nA=1\n"))
        #expect(shown(set) == "# PORT=\(DotEnv.mask)\nA=\(DotEnv.mask)")
    }
}
