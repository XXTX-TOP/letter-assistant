// Fixed C ABI for the experiments only.
@_cdecl("count_units")
public func countUnits(_ p: UnsafePointer<UInt16>, _ length: UInt32) -> UInt32 {
    let n = Int(length)
    var i = 0, count: UInt32 = 0
    while i < n {
        let x = p[i]
        i += 1
        switch x {
        case 9...13,32,160,0x1680,0x2000...0x200a,0x2028,0x2029,0x202f,0x205f,0x3000,0xfeff: break
        case 0xd800...0xdbff where i<n && (0xdc00...0xdfff).contains(p[i]): break
        default: count += 1
        }
    }
    return count
}
