// Variable-width public terms. A directory of u16 offsets, then UTF-16
// data. The directory includes an end marker. There are no draft keys here.
use super::{table, with_units, INDEX, MAC, OFFICE, CAP};

// Three coarse first-character indexes, plus two bitmaps of the last
// pair of a cue. All fit in the unused tail of the original four pages.
// The bitmap is a negative filter only. Always verify positives in full.
const BUCKETS: usize = 434;
const FILTER: usize = 128;
pub(super) const DIRECTORY: usize = 3*BUCKETS + 2*FILTER;

fn bucket(u: u16) -> usize {
    (usize::from(u.saturating_sub(0x3400))/64).min(BUCKETS-2)
}

fn bit(a: u16, b: u16) -> (usize, u16) {
    let k = (usize::from(a)*67 ^ usize::from(b)*4051) & (FILTER*16-1);
    (k>>4, 1u16 << (k&15))
}

pub(super) fn directory(kind: usize) -> &'static [u16] {
    assert!(kind<3);
    table(INDEX+kind*BUCKETS,BUCKETS)
}

fn topics(activity: bool) -> &'static [u16] {
    if activity { table(MAC+24576,2688) }
    else { table(MAC+27264,INDEX-MAC-27264) }
}

#[no_mangle]
pub extern "C" fn build_index(kind: usize, rows: usize) {
    let (data,offset,width) = match kind {
        0 => (table(CAP,super::word_capacity()),0,BUCKETS),
        1 => (table(OFFICE,super::office_capacity()),BUCKETS,BUCKETS),
        2 => (table(MAC,24576),2*BUCKETS,BUCKETS),
        3|4 => (topics(kind==3),3*BUCKETS+(kind-3)*FILTER,FILTER),
        _ => panic!()
    };
    assert!(rows < 8192 && offset+width<=DIRECTORY);
    // SAFETY: the directory lies strictly beyond all word and text buffers.
    // No callbacks/imports. Each region is initialized once before use.
    let dest = unsafe { core::slice::from_raw_parts_mut(super::input().add(INDEX+offset),width) };
    if kind<3 {
        let mut next=0;
        for i in 0..rows {
            let at=bucket(term(data,i)[0]);
            while next<=at { dest[next]=i as u16; next+=1; }
        }
        dest[next..].fill(rows as u16);
    } else {
        dest.fill(0);
        for i in 0..rows {
            let entry=term(data,i);
            if entry.len()<2 { continue; }
            let (word,mask)=bit(entry[entry.len()-2],entry[entry.len()-1]);
            dest[word] |= mask;
        }
    }
}

pub(super) fn indexed(data: &[u16], dir: &[u16], rows: usize, key: &[u16]) -> (usize,usize) {
    let k=bucket(key[0]);
    let (lo,hi)=(dir[k] as usize,dir[k+1] as usize);
    assert!(lo<=hi && hi<=rows);
    bounds(data,lo,hi,key)
}

pub(super) fn term(data: &[u16], i: usize) -> &[u16] {
    &data[data[i] as usize..data[i+1] as usize]
}

pub(super) fn range(data: &[u16], rows: usize, key: &[u16]) -> (usize, usize) {
    bounds(data,0,rows,key)
}

fn bounds(data:&[u16], mut lo:usize, rows:usize, key:&[u16]) -> (usize,usize) {
    let mut hi = rows;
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
    let dir=directory(2);
    with_units(38, |w| {
        let (line,out) = w.split_at_mut(16);
        let mut depth = 0;
        for n in (2..=len).rev() {
            let (mut start,end) = indexed(data,dir,rows,&line[len-n..len]);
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
    let data=topics(activity);
    let filter=table(INDEX+3*BUCKETS+usize::from(!activity)*FILTER,FILTER);
    with_units(end,|s| {
        for stop in (2..=end).rev() {
            let (word,mask)=bit(s[stop-2],s[stop-1]);
            if filter[word]&mask==0 { continue; }
            for n in (2..=width.min(stop)).rev() {
                let key = &s[stop-n..stop];
                let (lo,hi) = range(data,rows,key);
                if lo < hi && term(data,lo).len()==n { return (stop<<8)|n; }
            }
        }
        0
    })
}
