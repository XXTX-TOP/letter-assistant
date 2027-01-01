//! Each group has an ordered directory of offsets followed by variable
//! length UTF-16 records. Ties within a three-unit bucket retain the
//! prevalidated role / priority / id order. Only public phrases persist.
use super::{table, with_units, PHRASE, OFFICE, SENTENCES, TOTAL};

#[no_mangle]
pub extern "C" fn phrase(lo: usize, hi: usize, len: usize) -> usize {
    assert!(len <= 31 && lo <= hi && hi <= OFFICE - PHRASE);
    let data = table(PHRASE, OFFICE-PHRASE);
    with_units(len, |line| {
        for first in 0..len.saturating_sub(2) {
            let key = &line[first..];
            let bucket = &data[lo..hi];
            let start = bucket.partition_point(|&p| {
                let at = usize::from(p) + 1;
                data[at..at+3] < key[..3]
            });
            for &p in &bucket[start..] {
                let at = usize::from(p) + 1;
                if data[at..at+3] != key[..3] { break; }
                let meta = data[at-1];
                let size = usize::from(meta & 63);
                if size <= key.len() || data[at..at+key.len()] != *key { continue; }
                if meta & 64 == 0 && key.iter().filter(|&&u| (0x3400..=0x9fff).contains(&u)).take(3).count() < 3 {
                    continue;
                }
                // Pack the start of the unused part, its length and match length.
                return ((at + key.len()) << 12) | ((size - key.len()) << 6) | key.len();
            }
        }
        0
    })
}

// Packed original phrases include the document group in their first unit.
// At most 32 units of text and one left boundary are copied per request.
// A complete match must stop the search, including shorter overlaps.
#[no_mangle]
pub extern "C" fn sentence(rows: usize, group: u16, len: usize) -> usize {
    assert!(rows <= 2047 && len <= 33 && (48..=52).contains(&group));
    let data = table(SENTENCES, TOTAL-SENTENCES);
    let record = |i: usize| &data[data[i] as usize..data[i+1] as usize];
    with_units(len, |line| {
        let mut key = [0u16; 33];
        key[0] = group;
        for n in (5..=len.min(32)).rev() {
            let start = len-n;
            if start > 0 && !matches!(line[start-1], 0xff0c|0x3002|0xff1b|0xff1a|
                0xff01|0xff1f|0x3001|0xff08|0xff09|0x300a|0x300b|0x201c|0x201d|
                0x2018|0x2019|0x2026|0x2014|0x20|0x3000) { continue; }
            if line[start..].iter().filter(|&&u| (0x3400..=0x9fff).contains(&u)).take(5).count()<5 {
                continue;
            }
            key[1..=n].copy_from_slice(&line[start..]);
            let prefix = &key[..=n];
            let (mut lo,mut hi)=(0,rows);
            while lo<hi {
                let mid=(lo+hi)/2;
                if record(mid)<prefix {lo=mid+1;} else {hi=mid;}
            }
            if lo==rows || !record(lo).starts_with(prefix) {continue;}
            let first=lo;
            hi=rows;
            while lo<hi {
                let mid=(lo+hi)/2;
                if record(mid).starts_with(prefix) {lo=mid+1;} else {hi=mid;}
            }
            return (n<<22) | (lo<<11) | first;
        }
        0
    })
}
