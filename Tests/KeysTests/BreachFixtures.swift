// Helpers for the breach check's tests that need Foundation (see Fixtures.swift for why they
// aren't in the test file).
import Foundation
@testable import Keys

/// The address and the headers of the real service's request for `prefix`.
func whatABreachRequestTells(_ prefix: String) -> (address: String, headers: [String: String]) {
    guard let request = try? BreachCheck.Service.request(for: prefix) else { return ("none", [:]) }
    return (request.url?.absoluteString ?? "", request.allHTTPHeaderFields ?? [:])
}
