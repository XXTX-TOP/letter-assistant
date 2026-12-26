import Foundation

// Optimized Swift traps can discard buffered stdout. All log writes stay outside
// the measured interval. Include only fixed stage names, ordinals and numbers.
enum NativeParagraphReport {
    @inline(never) static func mark(_ value: String) {
        FileHandle.standardError.write(Data((value + "\n").utf8))
    }

    @inline(never) static func fail(_ stage: StaticString, sample: Int? = nil) -> Never {
        let position = sample.map { " sample=\($0)" } ?? ""
        mark("FAIL native/worker stage=\(stage)\(position)")
        exit(1)
    }

    static func finish(_ ns: [UInt64], seen: Int, admitted: Int, checks: () throws -> Void) throws {
        guard !ns.isEmpty, ns.count == seen, admitted >= 0, admitted <= seen else { fail("measurement-count") }
        let sorted = ns.sorted()
        let p50 = Double(sorted[(sorted.count - 1) / 2]) / 1e6
        let p95 = Double(sorted[Int(Double(sorted.count - 1) * 0.95)]) / 1e6
        mark("METRICS native/worker seen=\(seen) admitted=\(admitted) P50_ms=\(p50) P95_ms=\(p95) required_P95_ms<10")
        guard p95 < 10 else { fail("p95") }
        try checks()
        mark("PASS native/worker exact projection and ranked candidate parity: \(seen) cases, \(admitted) bridge-admitted; pure native P50 \(p50) ms P95 \(p95) ms; no inference")
    }
}
