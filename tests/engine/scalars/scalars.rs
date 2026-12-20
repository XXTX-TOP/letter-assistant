// The caller supplies exactly n readable, aligned UTF-16 units.
#[no_mangle]
pub unsafe extern "C" fn count_units(ptr: *const u16, n: u32) -> u32 {
    let units = std::slice::from_raw_parts(ptr, n as usize);
    let mut count = 0u32;
    for (i,&x) in units.iter().enumerate() {
        match x {
            9..=13|32|160|0x1680|0x2000..=0x200a|0x2028|0x2029|0x202f|0x205f|0x3000|0xfeff => (),
            0xd800..=0xdbff if matches!(units.get(i+1),Some(0xdc00..=0xdfff)) => (),
            _ => count+=1,
        }
    }
    count
}
