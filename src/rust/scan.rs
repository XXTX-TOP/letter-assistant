// Compare UTF-16 units in groups of eight. Vectors never cross the end;
// the one-unit look-ahead keeps surrogate pairs intact across vectors.
use core::arch::wasm32::*;
use super::{paired,with_units};

#[inline(always)]
fn in_range(v: v128, lo: u16, hi: u16) -> v128 {
    u16x8_le(u16x8_sub(v,u16x8_splat(lo)),u16x8_splat(hi-lo))
}
#[inline(always)]
fn eq(v: v128, c: u16) -> v128 { u16x8_eq(v,u16x8_splat(c)) }
#[inline(always)]
fn read(s: &[u16]) -> v128 {
    assert!(s.len() >= 8);
    // SAFETY: eight initialized UTF-16 units, unaligned loads are valid.
    unsafe { v128_load(s.as_ptr().cast()) }
}
#[inline(always)]
fn high_pairs(s: &[u16], v: v128) -> v128 {
    let high = in_range(v,0xd800,0xdbff);
    if !v128_any_true(high) {return high;}
    v128_and(high, in_range(read(&s[1..]),0xdc00,0xdfff))
}
#[no_mangle]
pub extern "C" fn characters(n: usize) -> usize {
    with_units(n, |s| {
        let mut kept = n;
        let mut i = 0;
        while i+8 < n {
            let v=read(&s[i..]);
            if !i16x8_all_true(in_range(v,0x3001,0xd7ff)) {
                let ascii=v128_or(in_range(v,9,13),eq(v,32));
                let wide=v128_or(eq(v,160),v128_or(eq(v,0x3000),eq(v,0xfeff)));
                let mut skip=v128_or(v128_or(ascii,wide),high_pairs(&s[i..],v));
                if v128_any_true(in_range(v,0x1680,0x205f)) {
                    let space=v128_or(eq(v,0x1680),in_range(v,0x2000,0x200a));
                    let sep=v128_or(in_range(v,0x2028,0x2029),v128_or(eq(v,0x202f),eq(v,0x205f)));
                    skip=v128_or(skip,v128_or(space,sep));
                }
                kept-=i16x8_bitmask(skip).count_ones() as usize;
            }
            i+=8;
        }
        for j in i..n {
            if matches!(s[j], 9..=13 | 32 | 160 | 0x1680 | 0x2000..=0x200a |
                0x2028 | 0x2029 | 0x202f | 0x205f | 0x3000 | 0xfeff) || paired(s,j) {
                kept-=1;
            }
        }
        kept
    })
}
// Enumerate selected 1-based lane indices with a small constant table.
const fn indices() -> [[u16;8];256] {
    let mut rows=[[0;8];256];
    let mut m=0;
    while m<256 {
        let (mut bit,mut pos)=(0,0);
        while bit<8 {
            if (m & (1<<bit))!=0 {rows[m][pos]=bit+1;pos+=1}
            bit+=1;
        }
        m+=1;
    }
    rows
}
static INDICES:[[u16;8];256]=indices();

#[inline(always)]
fn group<const LINES:bool>(s:&mut [u16])->usize {
    let (mut i,mut count,mut prev_cr)=(0usize,0usize,0u8);
    while i+8 < s.len(){
        let v=read(&s[i..]);
        let mask=if LINES{
            let cr=i16x8_bitmask(eq(v,13));
            let lf=i16x8_bitmask(eq(v,10));
            let breaks=cr | (lf&!((cr<<1)|prev_cr)) | i16x8_bitmask(in_range(v,0x2028,0x2029));
            prev_cr=cr>>7;
            breaks
        }else{!i16x8_bitmask(high_pairs(&s[i..],v))};
        if !LINES || mask!=0 {
            let base=(i as u16).wrapping_sub(LINES as u16);
            let pos=u16x8_add(u16x8_splat(base),read(&INDICES[mask as usize]));
            // SAFETY: count <= i. The eight output slots fit in the part
            // just consumed. Extra lanes never escape the returned count.
            unsafe { v128_store(s.as_mut_ptr().add(count).cast(),pos); }
            count+=mask.count_ones() as usize;
        }
        i+=8;
    }
    while i<s.len() {
        let unit=s[i];
        let keep=if LINES {matches!(unit,13|0x2028|0x2029) || (unit==10 && prev_cr==0)} else {!paired(s,i)};
        prev_cr=(unit==13) as u8;
        if keep {s[count]=(i+(!LINES as usize)) as u16;count+=1}
        i+=1;
    }
    count
}
#[no_mangle]
pub extern "C" fn edges(n:usize,lines:bool)->usize {
    assert!(n<=65535);
    with_units(n,|s| if lines{group::<true>(s)}else{group::<false>(s)})
}
