//! Each group has an ordered directory of offsets followed by variable
//! length UTF-16 records. Ties within a three-unit bucket retain the
//! prevalidated role / priority / id order. Only public phrases persist.
use super::{table, with_units, PHRASE, TOTAL};

#[no_mangle]
pub extern "C" fn phrase(lo: usize, hi: usize, len: usize) -> usize {
    assert!(len <= 31 && lo <= hi && hi <= TOTAL - PHRASE);
    let data = table(PHRASE, TOTAL-PHRASE);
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
