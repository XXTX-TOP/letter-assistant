//! Pure UTF-16 layout decisions. Actual glyph metrics, line heights and
//! grapheme boundaries always come from the host.
use super::with_units;

#[inline]
fn han(u: u16) -> bool {
    matches!(u, 0x3400..=0x4dbf | 0x4e00..=0x9fff)
}
#[inline]
fn ch(u: u16) -> char { char::from_u32(u as u32).unwrap_or('\0') }

#[no_mangle]
pub extern "C" fn edit_window(old: usize, new: usize) -> i32 {
    assert!((96..=2000).contains(&old) && new <= 2000);
    with_units(old+new, |both| {
        let (a,b) = both.split_at(old);
        // Check the common part only once. Include the unit on either
        // side of the edit, so punctuation near a wrap forces remeasurement.
        let ok = |&u:&u16| han(u) || matches!(ch(u),'，'|'。'|'；'|'：'|'！'|'？'|'、'|'（'|'）'|'《'|'》'|'“'|'”');
        let mut i = 0;
        while i < old.min(new) && a[i] == b[i] { i += 1; }
        if i == old && old == new { return -1; }
        let (mut x,mut y) = (old,new);
        while x > i && y > i && a[x-1] == b[y-1] { x -= 1; y -= 1; }
        if x.max(y)-i > 24 { return -1; }
        let left = i.saturating_sub(1);
        let last = x.min(old-1);
        if !a[left..=last].iter().chain(&b[i..y]).all(|&c| han(c))
            || !a[..left].iter().chain(&a[last+1..]).all(ok) { return -1; }
        ((left << 16) | last) as i32
    })
}

fn boundary(s: &[u16]) -> bool {
    let end = s.len();
    let pair = (ch(s[end-2]),ch(s[end-1]));
    matches!(pair.1, '及'|'，'|'、') ||
    matches!(pair, ('关','于')|('项','目')|('园','区')|('情','况')|('工','作')|('完','成')|
        ('开','展')|('协','调')|('加','强')|('做','好')|('落','实')|('整','改')|
        ('检','查')|('管','理')|('交','付')|('有','关')|('方','案')|('要','求')|
        ('申','请')|('建','议')) ||
    (pair == ('一','步') && ch(s[end-3]) == '进')
}

fn lead(s: &[u16]) -> bool {
    matches!((ch(s[0]),ch(s[1])),('关','于')|('项','目')|('园','区')|('加','强')|
        ('协','助')|('开','展')|('设','备')|('维','护')|('施','工')|('整','改')|
        ('管','理')|('有','关'))
}

// Write break offsets immediately after the source. A zero result keeps
// the title intact. Same f64 scoring and first minimum as the JS fallback.
#[no_mangle]
pub extern "C" fn title_lines(len: usize, limit: usize) -> usize {
    assert!(len <= 4096 && limit > 0);
    with_units(2*len, |all| {
        let (src,out) = all.split_at_mut(len);
        let mut pos = 0;
        let mut rows = 0;
        while len-pos > limit {
            let left = len-pos;
            let ideal = left as f64 / left.div_ceil(limit) as f64;
            let mut best = f64::INFINITY;
            let mut cut = 0;
            let lower = (ideal as usize).saturating_sub(5).max(4);
            for n in lower..=limit.min(left.saturating_sub(3)) {
                let mid = pos+n;
                if matches!(ch(src[mid]),'，'|'。'|'、'|'）'|'》'|'”') ||
                    matches!(ch(src[mid-1]),'（'|'《'|'“') { continue; }
                let mut score = (n as f64-ideal).abs();
                if boundary(&src[pos..mid]) { score -= 4.0; }
                if lead(&src[mid..len]) { score -= 3.0; }
                if score < best { best = score; cut = n; }
            }
            if cut == 0 { return 0; }
            pos += cut;
            out[rows] = pos as u16;
            rows += 1;
        }
        rows
    })
}

// A position table used to cost one u16 per UTF-16 unit, even if the
// paragraph contained only one astral character. Store a pair bitmap and
// an absolute starting offset per 16 scalars. Final rows can be short.
#[no_mangle]
pub extern "C" fn scalar_blocks(len: usize, base: usize, last: bool) -> u32 {
    const OUT: usize = 28672;
    assert!(len <= OUT && base <= 65535-len);
    let slots = len.div_ceil(16);
    with_units(OUT + 2*slots, |data| {
        let (input, out) = data.split_at_mut(OUT);
        let src = &input[..len];
        let (mut read,mut count) = (0,0);
        for pair in out.chunks_exact_mut(2) {
            if read == len || (!last && len-read < 32) { break; }
            pair[0] = (base+read) as u16;
            let mut mask = 0;
            for lane in 0..16 {
                if read == len { break; }
                if super::paired(src,read) {
                    mask |= 1 << lane;
                    read += 1;
                }
                read += 1;
                count += 1;
            }
            pair[1] = mask;
        }
        ((count as u32)<<16) | read as u32
    })
}
