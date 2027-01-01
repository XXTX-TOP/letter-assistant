// Vectorise the common cases, preserving all JS white space and UTF-16
// semantics. Leave at least one unit for a high surrogate in lane 7.
use core::arch::wasm32::*;
use super::{paired, with_units};

#[inline(always)]
fn range(v: v128, lo: u16, hi: u16) -> v128 {
    u16x8_le(u16x8_sub(v, u16x8_splat(lo)), u16x8_splat(hi - lo))
}

#[inline(always)]
fn eq(v: v128, c: u16) -> v128 {
    u16x8_eq(v, u16x8_splat(c))
}

#[inline(always)]
fn ignored(group: &[u16; 9]) -> v128 {
    // SAFETY: both unaligned loads stay inside the nine-unit window.
    let v = unsafe { v128_load(group.as_ptr().cast()) };
    if i16x8_all_true(range(v, 0x3001, 0xd7ff)) {
        return u16x8_splat(0);
    }
    let ascii = v128_or(range(v, 9, 13), eq(v, 32));
    let wide = v128_or(eq(v, 160), v128_or(eq(v, 0x3000), eq(v, 0xfeff)));
    let mut mask = v128_or(ascii, wide);
    let high = range(v, 0xd800, 0xdbff);
    if v128_any_true(high) {
        let next = unsafe { v128_load(group.as_ptr().add(1).cast()) };
        mask = v128_or(mask, v128_and(high, range(next, 0xdc00, 0xdfff)));
    }
    if v128_any_true(range(v, 0x1680, 0x205f)) {
        let space = v128_or(eq(v, 0x1680), range(v, 0x2000, 0x200a));
        let sep = v128_or(range(v, 0x2028, 0x2029), v128_or(eq(v, 0x202f), eq(v, 0x205f)));
        mask = v128_or(mask, v128_or(space, sep));
    }
    mask
}

#[no_mangle]
pub extern "C" fn characters(n: usize) -> usize {
    with_units(n, |s| {
        // Masks are 0 or -1 per lane. Even a full scratch buffer contributes
        // at most 10,000 units to any lane. Reduce just once per block.
        let mut skipped = u16x8_splat(0);
        let mut i = 0;
        while let Some(group) = s[i..].first_chunk::<9>() {
            skipped = u16x8_sub(skipped, ignored(group));
            i += 8;
        }
        let sum = u32x4_extadd_pairwise_u16x8(skipped);
        let mut kept = n - (u32x4_extract_lane::<0>(sum) + u32x4_extract_lane::<1>(sum)
            + u32x4_extract_lane::<2>(sum) + u32x4_extract_lane::<3>(sum)) as usize;
        for j in i..n {
            if matches!(s[j], 9..=13 | 32 | 160 | 0x1680 | 0x2000..=0x200a |
                0x2028 | 0x2029 | 0x202f | 0x205f | 0x3000 | 0xfeff) || paired(s, j) {
                kept -= 1;
            }
        }
        kept
    })
}
