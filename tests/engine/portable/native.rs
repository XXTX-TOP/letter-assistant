//! Standalone ABI proof. No JS engine, filesystem, network, mutable globals or callbacks.
//! Only the reviewed public vocabulary is owned. Input tails are borrowed registers.
#![deny(unsafe_op_in_unsafe_fn)]
mod ranges;
use core::ptr;
pub struct Dictionary {
    words: Box<[u16]>,
    index: [u16; ranges::BUCKETS],
    rows: usize,
}

fn han(x: u16) -> bool { (0x3400..=0x9fff).contains(&x) }
fn checked(packed: &[u16], rows: usize) -> bool {
    if rows == 0 || rows > 4400 || packed.len() < 1+3*rows ||
       packed[0] as usize != rows+1 || packed[rows] as usize != packed.len() { return false; }
    let mut prev: &[u16] = &[];
    for pair in packed[..=rows].windows(2) {
        let Some(word) = packed.get(pair[0] as usize..pair[1] as usize) else {return false};
        if !(2..=8).contains(&word.len()) || !word.iter().copied().all(han) || word <= prev {return false;}
        prev = word;
    }
    true
}

/// # Safety
/// data must point to units readable, aligned u16 values for the duration of this call.
#[no_mangle]
pub unsafe extern "C" fn la_words_open_v1(data: *const u16, units: u32, rows: u32) -> *mut Dictionary {
    if data.is_null() || !data.is_aligned() || units > 23500 || rows > 4400 {return ptr::null_mut();}
    // SAFETY: caller guarantees validity and no concurrent writer, with size bounded above.
    let data = unsafe { core::slice::from_raw_parts(data, units as usize) };
    let rows = rows as usize;
    if !checked(data,rows) { return ptr::null_mut(); }
    let mut index = [0; ranges::BUCKETS];
    ranges::build(data, &mut index, rows);
    Box::into_raw(Box::new(Dictionary {words:data.into(), index, rows}))
}

/// # Safety
/// Use a live handle from la_words_open_v1. Do not race with close.
#[no_mangle]
pub unsafe extern "C" fn la_words_find_v1(dict: *const Dictionary, len: u32, a: u32, b: u32, c: u32, d: u32) -> i32 {
    if dict.is_null() || !(3..=8).contains(&len) { return -2; }
    let key = [a as u16, (a>>16) as u16, b as u16, (b>>16) as u16,
               c as u16, (c>>16) as u16, d as u16, (d>>16) as u16];
    let tail = &key[..len as usize];
    if !tail.iter().copied().all(han) {return -2;}
    // SAFETY: caller retains the immutable dictionary for each read.
    let data = unsafe { &*dict };
    ranges::lookup(&data.words, &data.index, data.rows, tail)
}

/// # Safety
/// Release an exclusively owned open handle exactly once after the last read.
#[no_mangle]
pub unsafe extern "C" fn la_words_close_v1(dict: *mut Dictionary) {
    if !dict.is_null() {
        // SAFETY: ownership returns to the allocating Rust library.
        drop(unsafe { Box::from_raw(dict) });
    }
}
