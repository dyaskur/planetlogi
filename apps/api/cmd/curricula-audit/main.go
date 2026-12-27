package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"io"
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
	rootFlag := flag.String("root", "", "path to repo root for manifest/TS/audio files (NOTE: compiled Go packages mathengine, training, and academy are always loaded from the current module checkout)")
	formatFlag := flag.String("format", "markdown", "output format: markdown or json")
	outFlag := flag.String("out", "", "optional output file path (stdout when empty)")
	strictFlag := flag.Bool("strict", false, "exit non-zero if any ERROR finding is reported")
	flag.Parse()

	detected, detectErr := detectRepoRoot()
	root := *rootFlag
	if root == "" {
		if detectErr != nil {
			fmt.Fprintf(os.Stderr, "curricula-audit: %v\n", detectErr)
			os.Exit(2)
		}
		root = detected
	} else {
		absRoot, err := filepath.Abs(root)
		if err == nil {
			root = absRoot
		}
		if detectErr == nil && root != detected {
			fmt.Fprintf(os.Stderr, "curricula-audit: WARNING: -root (%s) differs from compiled module checkout (%s); manifests/TS/audio come from -root while mathengine/training/academy come from the compiled Go module.\n", root, detected)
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

	if err := writeReportOutput(*outFlag, output, os.Stdout); err != nil {
		fmt.Fprintf(os.Stderr, "curricula-audit: %v\n", err)
		os.Exit(1)
	}

	if *strictFlag && report.Summary.ErrorCount > 0 {
		fmt.Fprintf(os.Stderr, "curricula-audit: %d ERROR finding(s) detected\n", report.Summary.ErrorCount)
		os.Exit(1)
	}
}

func writeReportOutput(outPath, output string, stdout io.Writer) error {
	if outPath != "" {
		if err := os.MkdirAll(filepath.Dir(outPath), 0o755); err != nil {
			return fmt.Errorf("mkdir %s: %w", outPath, err)
		}
		if err := os.WriteFile(outPath, []byte(output), 0o644); err != nil {
			return fmt.Errorf("write %s: %w", outPath, err)
		}
		return nil
	}
	if _, err := io.WriteString(stdout, output); err != nil {
		return fmt.Errorf("write stdout: %w", err)
	}
	return nil
}
