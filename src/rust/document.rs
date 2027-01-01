//! Offline, single-threaded WebAssembly. No allocator, imports or filesystem.
//! A separate instance holds only the validated public vocabulary. In the
//! document instance the JS caller clears the used scratch space after a call.
#![no_std]
#![deny(unsafe_op_in_unsafe_fn)]

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

// Reuse the same aligned storage for the two instance types.
const WIDTH: usize = 8;
const WORDS: usize = 10_000;
const CAP: usize = WIDTH * WORDS;
static mut BLOCK: [u16; CAP] = [0; CAP];

#[no_mangle]
pub extern "C" fn input() -> *mut u16 {
    core::ptr::addr_of_mut!(BLOCK).cast()
}

#[no_mangle]
pub extern "C" fn capacity() -> usize {
    CAP
}

fn with_units<T>(n: usize, f: impl FnOnce(&mut [u16]) -> T) -> T {
    assert!(n <= CAP);
    // SAFETY: aligned fixed storage, no imports, callbacks or shared memory.
    // Callers never reenter or let this borrow escape into another operation.
    f(unsafe { core::slice::from_raw_parts_mut(input(), n) })
}

// ZIP CRC-32. The uncomplemented state also accepts the preceding JS chunk.
const fn tables() -> [[u32; 256]; 8] {
    let mut t = [[0; 256]; 8];
    let mut i = 0;
    while i < 256 {
        let mut v = i as u32;
        let mut j = 0;
        while j < 64 {
            v = (v >> 1) ^ (0xedb88320u32 & 0u32.wrapping_sub(v & 1));
            if j % 8 == 7 {
                t[j / 8][i] = v;
            }
            j += 1;
        }
        i += 1;
    }
    t
}
static T: [[u32; 256]; 8] = tables();

#[no_mangle]
pub extern "C" fn update(mut c: u32, n: usize) -> u32 {
    assert!(n <= 2 * CAP);
    // SAFETY: as above. A byte slice can read any initialized prefix.
    let buf = unsafe { core::slice::from_raw_parts(input().cast::<u8>(), n) };
    let chunks = buf.chunks_exact(8);
    let tail = chunks.remainder();
    for a in chunks {
        c ^= u32::from_le_bytes([a[0], a[1], a[2], a[3]]);
        c = T[7][(c as u8) as usize] ^ T[6][((c >> 8) as u8) as usize]
          ^ T[5][((c >> 16) as u8) as usize] ^ T[4][(c >> 24) as usize]
          ^ T[3][a[4] as usize] ^ T[2][a[5] as usize]
          ^ T[1][a[6] as usize] ^ T[0][a[7] as usize];
    }
    for a in tail {
        c = T[0][((c as u8) ^ a) as usize] ^ (c >> 8);
    }
    c
}

// Same UTF-16 units as the DOM. Unpaired surrogates count as one. The
// adapter never cuts a valid pair across blocks.
#[inline(always)]
fn paired(s: &[u16], i: usize) -> bool {
    matches!(s[i], 0xd800..=0xdbff) && matches!(s.get(i+1), Some(0xdc00..=0xdfff))
}

#[no_mangle]
pub extern "C" fn scalar(n: usize) -> usize {
    with_units(n, |s| {
        let mut count = 0;
        for (i, &v) in s.iter().enumerate() {
            match v {
                9..=13 | 32 | 160 | 0x1680 | 0x2000..=0x200a | 0x2028 | 0x2029 |
                0x202f | 0x205f | 0x3000 | 0xfeff => (),
                0xd800..=0xdbff if paired(s, i) => (),
                _ => count += 1,
            }
        }
        count
    })
}

// Public dictionary: 2..8 BMP Han units per row, sorted and zero-padded.
// Only the final eight eligible characters enter the registers. Never store
// the input in the dictionary. Result: -1 exact, 0 absent or prefix length
// (3 bits) and a half-open range (14 bits per endpoint).
#[no_mangle]
pub extern "C" fn lookup(rows: usize, len: usize, a: u32, b: u32, c: u32, d: u32) -> i32 {
    assert!(rows <= WORDS && (3..=WIDTH).contains(&len));
    let key = [a as u16, (a>>16) as u16, b as u16, (b>>16) as u16,
               c as u16, (c>>16) as u16, d as u16, (d>>16) as u16];
    with_units(rows * WIDTH, |s| {
        for n in (3..=len).rev() {
            let needle = &key[len-n..len];
            let bound = |upper: bool, mut lo: usize| {
                let mut hi = rows;
                while lo < hi {
                    let mid = (lo + hi) / 2;
                    let pos = mid * WIDTH;
                    let prefix = &s[pos..pos+n];
                    if prefix < needle || (upper && prefix == needle) {
                        lo = mid + 1;
                    } else {
                        hi = mid;
                    }
                }
                lo
            };
            let first = bound(false, 0);
            let pos = first * WIDTH;
            if first == rows || &s[pos..pos+n] != needle { continue; }
            if n == WIDTH || s[pos+n] == 0 { return -1; }
            let end = bound(true, first+1);
            return ((n << 28) | (end << 14) | first) as i32;
        }
        0
    })
}

// Overwrite the consumed prefix with scalar end offsets or line separator
// start offsets. No input normalization. End-of-line spelling stays in JS.
#[no_mangle]
pub extern "C" fn boundaries(n: usize, lines: bool) -> usize {
    assert!(n <= u16::MAX as usize);
    with_units(n, |s| {
        let (mut i, mut count) = (0, 0);
        while i < n {
            let start = i;
            if lines {
                let c = s[i];
                i += 1;
                if !matches!(c, 10 | 13 | 0x2028 | 0x2029) { continue; }
                if c == 13 && s.get(i) == Some(&10) { i += 1; }
            } else {
                i += if paired(s, i) { 2 } else { 1 };
            }
            s[count] = if lines { start } else { i } as u16;
            count += 1;
        }
        count
    })
}

mod scan;
mod count;
