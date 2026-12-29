import Foundation
import KeysCore

/// The log's codes (see AgentLog) in the interface's words. A code this version doesn't know,
/// written by a newer one, is shown as it is.
extension AgentLog.Record {
    /// What was asked for: "entrar em github.com". `names` are the hosts' names by host key
    /// fingerprint; one without a name shows its fingerprint.
    func purposeText(naming names: [String: String] = [:]) -> String? {
        guard let purpose else { return nil }
        if purpose.hasPrefix("file:") { return localized("assinar para \(String(purpose.dropFirst(5)))") }
        let places = hosts.map { PromptText.clean(names[$0] ?? $0) }
        switch purpose {
        case "login-unconfirmed":
            return localized("entrar num host não confirmado")
        case "login":
            guard let place = places.last else { return purpose }
            return localized("entrar em \(place)")
        case "forwarded":
            guard places.count > 1, let place = places.last else { return purpose }
            return localized("agente encaminhado através de \(places.dropLast().joined(separator: ", ")): entrar em \(place)")
        default:
            return purpose
        }
    }

    /// What was decided, and why when it was refused.
    var decisionText: String {
        switch decision {
        case "signed": return localized("aprovado")
        case "signed-remembered": return localized("sem perguntar (aprovação lembrada)")
        case "signed-burst": return localized("com a aprovação do pedido anterior")
        case "refused":
            guard let refusal else { return localized("recusado") }
            let reason = AgentRefusal.allCases.first { "\($0)" == refusal }?.text ?? refusal
            return localized("recusado: \(reason)")
        default: return decision
        }
    }

    /// The records Settings lists, newest first: the log at `url` or, for the sample vault, made
    /// up. The sample's screens end up in pull requests, and the log has key and host names.
    static func recent(_ count: Int, isSample: Bool, from url: URL) -> [AgentLog.Record] {
        isSample ? Array(samples.prefix(count)) : AgentLog(url: url).recent(count)
    }

    private static var samples: [AgentLog.Record] {
        func record(_ program: String, key: String, purpose: String, hosts: [String] = [], decision: String, minutesAgo: Double) -> AgentLog.Record {
            var record = AgentLog.Record(client: AgentClient(
                pid: 1, path: "/usr/bin/\(program)", name: program, isApple: true, responsible: "Terminal", parent: "-"
            ))
            record.time = Date(timeIntervalSinceNow: -minutesAgo * 60)
            record.key = key
            record.purpose = purpose
            record.hosts = hosts
            record.decision = decision
            return record
        }
        return [
            record("ssh", key: "Deploy", purpose: "login", hosts: ["staging.example.com"], decision: "signed", minutesAgo: 4),
            record("ssh-keygen", key: "GitHub", purpose: "file:git", decision: "signed-burst", minutesAgo: 32),
        ]
    }
}

extension AgentRefusal {
    /// Why, as Settings says it after "recusado:".
    var text: String {
        switch self {
        case .unrecognizedData: localized("o pedido não é uma entrada em servidor nem uma assinatura de arquivo")
        case .otherKey: localized("a entrada é com outra chave")
        case .notOffered: localized("a chave não está no agente ou não é para esse uso")
        case .otherSession: localized("a entrada é de outra sessão do ssh")
        case .hostNotAllowed: localized("o host não está na lista da chave ou não foi confirmado")
        case .forwardingNotAllowed: localized("a chave não permite o agente encaminhado")
        case .bindFailed: localized("o ssh não conseguiu confirmar o host da conexão")
        case .sha1: localized("o programa pediu RSA com SHA-1, que não é seguro")
        case .declined: localized("você não aprovou ou a confirmação falhou")
        case .recentlyDeclined: localized("o pedido se repetiu logo depois de não ser aprovado")
        case .unknownClient: localized("o programa não pôde ser identificado ou mudou")
        case .otherSessionClient: localized("o programa é de outra sessão deste Mac")
        case .keyringUnavailable: localized("o chaveiro não pôde ser aberto ou foi alterado")
        case .olderKeyring: localized("o chaveiro no disco é uma cópia antiga")
        }
    }
}
