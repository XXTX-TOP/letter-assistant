//! Shared by the isolated native and Wasm entry points. The caller
//! validates the sorted public dictionary once. No globals or allocation.
pub(super) const BUCKETS: usize = 434;
fn bucket(u: u16) -> usize {
    (usize::from(u.saturating_sub(0x3400))/64).min(BUCKETS-2)
}

pub(super) fn build(data: &[u16], dest: &mut [u16], rows: usize) {
    let mut next=0;
    for i in 0..rows {
        let at=bucket(term(data,i)[0]);
        while next<=at { dest[next]=i as u16; next+=1; }
    }
    dest[next..].fill(rows as u16);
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

#[cfg(target_arch="wasm32")]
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

pub(super) fn lookup(s: &[u16], buckets: &[u16], rows: usize, key: &[u16]) -> i32 {
    let len = key.len();
    for n in (3..=len).rev() {
        let (first,end) = indexed(s,buckets,rows,&key[len-n..len]);
        if first==end { continue; }
        if term(s,first).len()==n { return -1; }
        return ((n << 28) | (end << 14) | first) as i32;
    }
    0
}
