package main

import (
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"syscall"
	"unsafe"
)

// Key material is scoped to the interactive Windows account via DPAPI.
// The ACLs for the new directory inherit from this account's LocalAppData.
func safePermissions(info os.FileInfo) bool { return info.Mode()&os.ModeSymlink == 0 }
func seal(raw []byte) ([]byte, error)       { return protect(raw, "CryptProtectData") }
func unseal(raw []byte) ([]byte, error)     { return protect(raw, "CryptUnprotectData") }

func protect(raw []byte, operation string) ([]byte, error) {
	type blob struct {
		length uint32
		data   *byte
	}
	if len(raw) == 0 || len(raw) > 16384 {
		return nil, errors.New("invalid key envelope")
	}
	dir := make([]uint16, 512)
	sys := syscall.NewLazyDLL("kernel32.dll").NewProc("GetSystemDirectoryW")
	n, _, _ := sys.Call(uintptr(unsafe.Pointer(&dir[0])), uintptr(len(dir)))
	if n == 0 || n >= uintptr(len(dir)) {
		return nil, errors.New("system directory unavailable")
	}
	fn := syscall.NewLazyDLL(filepath.Join(syscall.UTF16ToString(dir), "crypt32.dll")).NewProc(operation)
	if err := fn.Find(); err != nil {
		return nil, err
	}
	in := blob{uint32(len(raw)), &raw[0]}
	out := blob{}
	ok, _, err := fn.Call(uintptr(unsafe.Pointer(&in)), 0, 0, 0, 0, 1, uintptr(unsafe.Pointer(&out)))
	runtime.KeepAlive(raw)
	if ok == 0 {
		return nil, err
	}
	defer syscall.LocalFree(syscall.Handle(unsafe.Pointer(out.data)))
	if out.data == nil || out.length == 0 || out.length > 16384 {
		return nil, errors.New("invalid DPAPI output")
	}
	return append([]byte(nil), unsafe.Slice(out.data, out.length)...), nil
}
