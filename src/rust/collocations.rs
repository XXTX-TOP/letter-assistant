// Variable-width public terms. A directory of u16 offsets, then UTF-16
// data. The directory includes an end marker. There are no draft keys here.
use super::{table, with_units, MAC, TOTAL};

pub(super) fn term(data: &[u16], i: usize) -> &[u16] {
    &data[data[i] as usize..data[i+1] as usize]
}

pub(super) fn range(data: &[u16], rows: usize, key: &[u16]) -> (usize, usize) {
    let (mut lo, mut hi) = (0,rows);
    while lo < hi {
        let mid = (lo+hi)/2;
        if term(data,mid) < key { lo=mid+1; } else { hi=mid; }
    }
    let first = lo;
    if first == rows || !term(data,first).starts_with(key) { return (first,first); }
    if first+1 == rows || !term(data,first+1).starts_with(key) { return (first,first+1); }
    lo += 2;
    hi = rows;
    while lo < hi {
        let mid = (lo+hi)/2;
        if term(data,mid).starts_with(key) { lo=mid+1; } else { hi=mid; }
    }
    (first,lo)
}

// One crossing for every suffix. A complete word can block shorter
// matches yet still be a prefix of a more specific noun. Never return it
// as a continuation of itself. Write at most ten half-open ranges.
#[no_mangle]
pub extern "C" fn stems(rows: usize, len: usize) -> usize {
    assert!(rows < 8192 && len <= 16);
    let data = table(MAC,24576);
    with_units(38, |w| {
        let (line,out) = w.split_at_mut(16);
        let mut depth = 0;
        for n in (2..=len).rev() {
            let (mut start,end) = range(data,rows,&line[len-n..len]);
            if start!=end && term(data,start).len()==n {
                depth = n;
                start += 1;
            }
            if n<=10 {
                out[2*n] = start as u16;
                out[2*n+1] = end as u16;
            }
            if depth!=0 { break; }
        }
        depth
    })
}

// Search by most recent end, longest match first. The two cue sets
// remain separate: field prediction and activity-to-verb ranking.
#[no_mangle]
pub extern "C" fn cue(activity: bool, rows: usize, end: usize, width: usize) -> usize {
    assert!(rows<=1024 && end<=72 && width<=14);
    let data = if activity {
        table(MAC + 24576, 2688)
    } else {
        table(MAC + 24576 + 2688, TOTAL-MAC-24576-2688)
    };
    with_units(end,|s| {
        for stop in (2..=end).rev() {
            for n in (2..=width.min(stop)).rev() {
                let key = &s[stop-n..stop];
                let (lo,hi) = range(data,rows,key);
                if lo < hi && term(data,lo).len()==n { return (stop<<8)|n; }
            }
        }
        0
    })
}
