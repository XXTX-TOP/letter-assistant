//go:build !windows

package main

import "os"

func safePermissions(info os.FileInfo) bool { return info.Mode().Perm()&0077 == 0 }
func seal(raw []byte) ([]byte, error)       { return raw, nil }
func unseal(raw []byte) ([]byte, error)     { return raw, nil }
