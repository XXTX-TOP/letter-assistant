//! Benchmark only. No crate, host file access, allocation or OS dependency.
#![no_std]
use core::panic::PanicInfo;
#[panic_handler]
fn panic(_: &PanicInfo) -> ! { core::arch::wasm32::unreachable() }

const fn tables()->[[u32;256];8] {
    let mut t=[[0u32;256];8];
    let mut i=0;
    while i<256 {
        let mut v=i as u32;
        let mut j=0;
        while j<64 {
            v=(v>>1) ^ (0xedb88320u32 & 0u32.wrapping_sub(v&1));
            if j%8==7 {t[j/8][i]=v;}
            j+=1;
        }
        i+=1;
    }
    t
}
static T:[[u32;256];8]=tables();
const CAP:usize=131072;
static mut BLOCK:[u8;CAP]=[0;CAP];
#[no_mangle]
pub extern "C" fn input() -> *mut u8 { core::ptr::addr_of_mut!(BLOCK).cast() }
#[no_mangle]
pub extern "C" fn update(mut c:u32,n:usize) -> u32 {
    if n>CAP {return 0;}
    // Safety: BLOCK is fixed and in-bounds, JS owns the single-threaded
    // instance and no callback or mutable access occurs during update().
    let buf=unsafe{core::slice::from_raw_parts(input(),n)};
    let chunks=buf.chunks_exact(8);
    let tail=chunks.remainder();
    for a in chunks {
        c ^= u32::from_le_bytes([a[0],a[1],a[2],a[3]]);
        c = T[7][(c as u8) as usize] ^ T[6][((c>>8) as u8) as usize]
          ^ T[5][((c>>16) as u8) as usize] ^ T[4][(c>>24) as usize]
          ^ T[3][a[4] as usize] ^ T[2][a[5] as usize]
          ^ T[1][a[6] as usize] ^ T[0][a[7] as usize];
    }
    for a in tail {c=T[0][((c as u8)^a) as usize] ^ (c>>8);}
    c
}
