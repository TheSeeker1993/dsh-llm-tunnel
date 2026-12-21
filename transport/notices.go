//go:build ignore

// Run with go run notices.go <go.exe>. Collect module and package-level notices.
package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strings"
)

func check(err error) {
	if err != nil {
		panic(err)
	}
}
func main() {
	cmd := exec.Command(os.Args[1], "list", "-deps", "-tags", "ts_omit_logtail", "-mod=readonly", "-json=Dir,Module,Standard", ".")
	cmd.Stderr = os.Stderr
	raw, err := cmd.Output()
	check(err)
	dec := json.NewDecoder(bytes.NewReader(raw))
	files := map[string]string{}
	seen := map[string]bool{}
	pattern := regexp.MustCompile(`(?i)^(licen[cs]e[s]?|notice[s]?|copying|copyright|patents)([-.].+)?$`)
	for dec.More() {
		var pkg struct {
			Dir      string
			Standard bool
			Module   *struct {
				Dir, Path, Version string
				Main               bool
			}
		}
		check(dec.Decode(&pkg))
		root, label := runtime.GOROOT(), "Go "+runtime.Version()
		if pkg.Module != nil {
			if pkg.Module.Main {
				continue
			}
			root, label = pkg.Module.Dir, pkg.Module.Path+" "+pkg.Module.Version
		} else if !pkg.Standard {
			panic("unknown dependency")
		}
		for dir := pkg.Dir; !seen[dir]; dir = filepath.Dir(dir) {
			rel, err := filepath.Rel(root, dir)
			check(err)
			if !filepath.IsLocal(rel) {
				panic("outside module")
			}
			seen[dir] = true
			entries, err := os.ReadDir(dir)
			check(err)
			found := false
			for _, e := range entries {
				if !e.Type().IsRegular() || !pattern.MatchString(e.Name()) || strings.HasSuffix(e.Name(), ".go") {
					continue
				}
				found = true
				files[label+" / "+filepath.ToSlash(filepath.Join(rel, e.Name()))] = filepath.Join(dir, e.Name())
			}
			if rel == "." {
				if !found {
					panic("missing license: " + label)
				}
				break
			}
		}
	}
	var names []string
	for name := range files {
		names = append(names, name)
	}
	slices.Sort(names)
	var out bytes.Buffer
	fmt.Fprintln(&out, "Third-party notices for dsh-llm-tunnel (Windows amd64).")
	for _, name := range names {
		data, err := os.ReadFile(files[name])
		check(err)
		fmt.Fprintf(&out, "\n===== %s =====\n\n%s\n", name, data)
	}
	check(os.WriteFile("THIRD_PARTY_NOTICES.txt", out.Bytes(), 0644))
	fmt.Println("Collected notices:", len(names))
}
