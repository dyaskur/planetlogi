package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"path/filepath"
)

func detectRepoRoot() (string, error) {
	candidates := []string{
		".",
		"..",
		filepath.Join("..", ".."),
		filepath.Join("..", "..", ".."),
		filepath.Join("..", "..", "..", ".."),
	}
	for _, c := range candidates {
		abs, err := filepath.Abs(c)
		if err != nil {
			continue
		}
		if _, err := os.Stat(filepath.Join(abs, "content", "curricula", "g1-g6-curricula.json")); err == nil {
			return abs, nil
		}
	}
	return "", fmt.Errorf("could not locate repo root containing content/curricula/g1-g6-curricula.json; pass -root")
}

func main() {
	rootFlag := flag.String("root", "", "path to PlanetLogi repository root (auto-detected when empty)")
	formatFlag := flag.String("format", "markdown", "output format: markdown or json")
	outFlag := flag.String("out", "", "optional output file path (stdout when empty)")
	strictFlag := flag.Bool("strict", false, "exit non-zero if any ERROR finding is reported")
	flag.Parse()

	root := *rootFlag
	if root == "" {
		var err error
		root, err = detectRepoRoot()
		if err != nil {
			fmt.Fprintf(os.Stderr, "curricula-audit: %v\n", err)
			os.Exit(2)
		}
	}

	inputs, err := LoadRepoInputs(root)
	if err != nil {
		fmt.Fprintf(os.Stderr, "curricula-audit: %v\n", err)
		os.Exit(1)
	}
	report := RunAudit(inputs)

	var output string
	switch *formatFlag {
	case "markdown", "md":
		output = RenderMarkdown(report)
	case "json":
		raw, err := json.MarshalIndent(report, "", "  ")
		if err != nil {
			fmt.Fprintf(os.Stderr, "curricula-audit: marshal json: %v\n", err)
			os.Exit(1)
		}
		output = string(raw) + "\n"
	default:
		fmt.Fprintf(os.Stderr, "curricula-audit: unsupported -format %q (use markdown or json)\n", *formatFlag)
		os.Exit(2)
	}

	if *outFlag != "" {
		if err := os.MkdirAll(filepath.Dir(*outFlag), 0o755); err != nil {
			fmt.Fprintf(os.Stderr, "curricula-audit: mkdir %s: %v\n", *outFlag, err)
			os.Exit(1)
		}
		if err := os.WriteFile(*outFlag, []byte(output), 0o644); err != nil {
			fmt.Fprintf(os.Stderr, "curricula-audit: write %s: %v\n", *outFlag, err)
			os.Exit(1)
		}
	} else {
		fmt.Print(output)
	}

	if *strictFlag && report.Summary.ErrorCount > 0 {
		fmt.Fprintf(os.Stderr, "curricula-audit: %d ERROR finding(s) detected\n", report.Summary.ErrorCount)
		os.Exit(1)
	}
}
