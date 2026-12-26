package main

import (
	"encoding/csv"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func copyFile(t *testing.T, src, dst string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(src)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(dst, raw, 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestBuildPackInvariantsAndDeterminism(t *testing.T) {
	repoRoot, err := resolveRoot("")
	if err != nil {
		t.Fatalf("resolveRoot: %v", err)
	}
	packA, err := buildPack(repoRoot)
	if err != nil {
		t.Fatalf("buildPack A failed: %v", err)
	}
	if len(packA.Questions) != TargetTotal {
		t.Fatalf("expected %d questions, got %d", TargetTotal, len(packA.Questions))
	}
	if packA.BilingualQaSignedOff {
		t.Fatal("generated pack must keep bilingualQaSignedOff=false")
	}
	if packA.Summary.EmptySkills != 0 || packA.Summary.UniqueSkills != packA.Summary.TotalSkills {
		t.Fatalf("expected 0 empty skills, got summary=%+v", packA.Summary)
	}
	for g := 1; g <= 6; g++ {
		key := string(rune('0' + g))
		if got := packA.Summary.ByGrade[key]; got != TargetPerGrade {
			t.Fatalf("grade %d expected %d questions, got %d", g, TargetPerGrade, got)
		}
	}
	if got := packA.Summary.ByQaStatus[QAPendingHuman]; got != TargetTotal {
		t.Fatalf("expected all %d questions in PENDING_HUMAN_QA, got %d", TargetTotal, got)
	}

	packB, err := buildPack(repoRoot)
	if err != nil {
		t.Fatalf("buildPack B failed: %v", err)
	}
	for i := range packA.Questions {
		if packA.Questions[i].Code != packB.Questions[i].Code ||
			packA.Questions[i].Stem.EN != packB.Questions[i].Stem.EN ||
			packA.Questions[i].Answer != packB.Questions[i].Answer {
			t.Fatalf("non-deterministic output at index %d: %+v vs %+v", i, packA.Questions[i].Code, packB.Questions[i].Code)
		}
	}
}

func TestSyncCSVRoundTripAndValidation(t *testing.T) {
	repoRoot, err := resolveRoot("")
	if err != nil {
		t.Fatalf("resolveRoot: %v", err)
	}
	tmp := t.TempDir()
	copyFile(t,
		filepath.Join(repoRoot, "content", "curricula", "g1-g6-curricula.json"),
		filepath.Join(tmp, "content", "curricula", "g1-g6-curricula.json"),
	)

	pack, err := buildPack(tmp)
	if err != nil {
		t.Fatalf("buildPack in tmp: %v", err)
	}
	if err := writePackAndCSVs(tmp, pack); err != nil {
		t.Fatalf("writePackAndCSVs: %v", err)
	}

	// Edit one G1 CSV row to simulate human QA approval.
	g1CSV := filepath.Join(tmp, "content", "questions", "review", "g1-curated-review.csv")
	records, err := readCSVRecords(g1CSV)
	if err != nil {
		t.Fatalf("readCSVRecords: %v", err)
	}
	if len(records) != TargetPerGrade {
		t.Fatalf("expected %d G1 CSV rows, got %d", TargetPerGrade, len(records))
	}
	editedCode := records[0]["code"]
	records[0]["stem_id"] = records[0]["stem_id"] + " (sudah dicek)"
	records[0]["solution_id"] = records[0]["solution_id"] + " [verified]"
	records[0]["qa_status"] = QAApproved
	records[0]["qa_reviewer"] = "reviewer-test"
	records[0]["qa_notes"] = "looks good"
	writeTestCSV(t, g1CSV, records)

	fixedNow := time.Date(2026, 12, 26, 1, 0, 0, 0, time.UTC)
	synced, err := syncFromCSVs(tmp, "", false, fixedNow)
	if err != nil {
		t.Fatalf("syncFromCSVs: %v", err)
	}
	if synced.Summary.ByQaStatus[QAApproved] != 1 {
		t.Fatalf("expected 1 APPROVED, got %+v", synced.Summary.ByQaStatus)
	}
	if synced.Questions[0].Code != editedCode || synced.Questions[0].QaReviewedAt != fixedNow.Format(time.RFC3339) {
		t.Fatalf("unexpected synced metadata: code=%s reviewedAt=%s", synced.Questions[0].Code, synced.Questions[0].QaReviewedAt)
	}
	if err := writePackAndCSVs(tmp, synced); err != nil {
		t.Fatalf("writePackAndCSVs after sync: %v", err)
	}
	allRecords, err := readCSVRecords(filepath.Join(tmp, "content", "questions", "review", "all-g1-g6-curated-review.csv"))
	if err != nil {
		t.Fatalf("read all CSV: %v", err)
	}
	if len(allRecords) != TargetTotal || allRecords[0]["qa_status"] != QAApproved {
		t.Fatalf("all CSV did not sync properly: len=%d status=%q", len(allRecords), allRecords[0]["qa_status"])
	}

	// Sign-off must fail closed if any row is not APPROVED.
	if _, err := syncFromCSVs(tmp, "", true, fixedNow); err == nil {
		t.Fatal("expected --sign-off to fail when not all rows are APPROVED")
	}

	// Invalid qa_status must fail closed.
	records[1]["qa_status"] = "BOGUS"
	writeTestCSV(t, g1CSV, records)
	if _, err := syncFromCSVs(tmp, "", false, fixedNow); err == nil {
		t.Fatal("expected invalid qa_status to fail")
	}

	// Empty stem_id must fail closed.
	records[1]["qa_status"] = QAPendingHuman
	records[1]["stem_id"] = "   "
	writeTestCSV(t, g1CSV, records)
	if _, err := syncFromCSVs(tmp, "", false, fixedNow); err == nil {
		t.Fatal("expected empty stem_id to fail")
	}
}

func TestForbiddenBrandCheck(t *testing.T) {
	tok := string([]byte{75, 111, 111, 66, 105, 116, 115})
	if !containsForbiddenBrand("This text mentions " + tok) {
		t.Fatal("expected forbidden token to be detected")
	}
	if containsForbiddenBrand("PlanetLogi Daily Orbit stars and comets") {
		t.Fatal("clean PlanetLogi text must pass brand check")
	}
}

func writeTestCSV(t *testing.T, path string, rows []map[string]string) {
	t.Helper()
	var sb strings.Builder
	sb.Write(utf8BOM)
	w := csv.NewWriter(&sb)
	if err := w.Write(csvHeader); err != nil {
		t.Fatal(err)
	}
	for _, r := range rows {
		rec := make([]string, len(csvHeader))
		for i, col := range csvHeader {
			rec[i] = r[col]
		}
		if err := w.Write(rec); err != nil {
			t.Fatal(err)
		}
	}
	w.Flush()
	if err := w.Error(); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(sb.String()), 0o644); err != nil {
		t.Fatal(err)
	}
}
