package main

import (
	"embed"
	"fmt"
	"io"
	"strings"
)

// Keep the third-party notices with the standalone program even when the
// distribution consists of a single helper. No files are loaded at startup.
//
//go:embed vendor/modules.txt vendor/github.com/*/*/LICENSE vendor/github.com/*/*/v*/LICENSE vendor/golang.org/x/*/LICENSE vendor/golang.org/x/*/PATENTS
var notices embed.FS

func printNotices(w io.Writer) error {
	list, err := notices.ReadFile("vendor/modules.txt")
	if err != nil {
		return err
	}
	for line := range strings.Lines(string(list)) {
		if !strings.HasPrefix(line, "# ") {
			continue
		}
		fields := strings.Fields(line)
		if len(fields) < 3 {
			return errProtocol
		}
		name := "vendor/" + fields[1] + "/"
		license, err := notices.ReadFile(name + "LICENSE")
		if err != nil {
			return err
		}
		if _, err = fmt.Fprintf(w, "%s %s\n\n%s\n", fields[1], fields[2], license); err != nil {
			return err
		}
		if patents, err := notices.ReadFile(name + "PATENTS"); err == nil {
			if _, err = fmt.Fprintf(w, "%s\n", patents); err != nil {
				return err
			}
		}
	}
	return nil
}
