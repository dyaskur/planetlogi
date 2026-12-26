package main

import (
	"encoding/csv"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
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

// TestG2BlockerGuards locks in the Grade 2 QA blocker fixes: valid clock
// times, balanced MCQ answer letters, clock diagrams, simplest-form
// fraction answers whose solutions end at the answer, and zero-digit
// place value.
func TestG2BlockerGuards(t *testing.T) {
	repoRoot, err := resolveRoot("")
	if err != nil {
		t.Fatalf("resolveRoot: %v", err)
	}
	pack, err := buildPack(repoRoot)
	if err != nil {
		t.Fatalf("buildPack failed: %v", err)
	}
	mcqLetters := map[string]int{}
	clockDiagrams := 0
	zeroPlaceValue := false
	for _, q := range pack.Questions {
		if q.Grade != 2 {
			continue
		}
		for _, txt := range []string{q.Stem.EN, q.Stem.ID, q.SolutionText.EN, q.SolutionText.ID} {
			if invalidClockTime.MatchString(txt) {
				t.Errorf("%s contains invalid clock time: %q", q.Code, txt)
			}
		}
		if q.InputType == "mcq" {
			mcqLetters[q.Answer]++
		}
		if q.SkillCode == "measure-clock-5min" {
			if q.Diagram == nil || q.Diagram.Type != "clock" {
				t.Errorf("%s clock item has no clock diagram", q.Code)
			} else {
				clockDiagrams++
			}
		}
		if q.InputType == "fraction" {
			parts := strings.Split(q.Answer, "/")
			if len(parts) == 2 {
				num, _ := strconv.Atoi(parts[0])
				den, _ := strconv.Atoi(parts[1])
				if gcdInt(num, den) != 1 {
					t.Errorf("%s fraction answer %s is not in simplest form", q.Code, q.Answer)
				}
				if !strings.Contains(q.SolutionText.EN, q.Answer) {
					t.Errorf("%s solution %q does not end at answer %s", q.Code, q.SolutionText.EN, q.Answer)
				}
			}
		}
		if q.SkillCode == "num-place-value-1000" && strings.Contains(q.Stem.EN, "0 tens") {
			zeroPlaceValue = true
		}
	}
	if clockDiagrams == 0 {
		t.Error("no G2 clock items carry a clock diagram")
	}
	if !zeroPlaceValue {
		t.Error("G2 place value set has no zero-digit item")
	}
	totalMCQ := 0
	for _, c := range mcqLetters {
		totalMCQ += c
	}
	if totalMCQ == 0 {
		t.Fatal("no G2 MCQ items found")
	}
	for _, letter := range []string{"A", "B", "C", "D"} {
		if mcqLetters[letter] == 0 {
			t.Errorf("G2 MCQ answer letter %s never used (distribution %v)", letter, mcqLetters)
		}
	}
	if mcqLetters["A"]*2 > totalMCQ {
		t.Errorf("G2 MCQ answers still skewed to A: %v of %d", mcqLetters, totalMCQ)
	}
	fmt.Printf("G2 MCQ answer distribution: %v\n", mcqLetters)
}

func TestInvalidClockTime(t *testing.T) {
	cases := map[string]bool{
		"The show ends at 4:60 PM.":        true,
		"Film selesai pukul 16.60.":        true,
		"Istirahat dari pukul 09.70.":      true,
		"Dari pukul 16.10 sampai 16.75.":   true,
		"Film selesai pukul 16.40.":        false,
		"The show ends at 5:00 PM.":        false,
		"85 ÷ 100 = 0.85":                  false,
		"Harga buku 1.600 rupiah.":         false,
		"Bilangan dari 1 sampai 1.000.":    false,
		"Lift naik sampai 12.750 kali ya.": false,
	}
	for txt, want := range cases {
		if got := invalidClockTime.MatchString(txt); got != want {
			t.Errorf("invalidClockTime(%q) = %v, want %v", txt, got, want)
		}
	}
}

// TestCommittedPackG2 checks the Grade 2 rows of the pack file that is really
// seeded. TestG2BlockerGuards only sees freshly generated questions, and the
// committed Grade 2 rows are hand-revised.
func TestCommittedPackG2(t *testing.T) {
	repoRoot, err := resolveRoot("")
	if err != nil {
		t.Fatalf("resolveRoot: %v", err)
	}
	pack, err := readPack(repoRoot)
	if err != nil {
		t.Fatalf("readPack: %v", err)
	}
	doc, _, _, err := loadCurriculum(repoRoot)
	if err != nil {
		t.Fatalf("loadCurriculum: %v", err)
	}
	skillMap := make(map[string]curriculumSkill, len(doc.Skills))
	for _, s := range doc.Skills {
		skillMap[s.Code] = s
	}
	if err := validatePack(pack, skillMap, false); err != nil {
		t.Fatalf("committed pack is invalid: %v", err)
	}

	// Skills that are about reading a picture need one on every question.
	needsDiagram := map[string]string{
		"frac-read-shaded":       "fraction_bar",
		"data-pictograph-scaled": "pictograph",
	}
	count, totalMCQ := 0, 0
	letters := map[string]int{}
	for _, q := range pack.Questions {
		if q.Grade != 2 {
			continue
		}
		count++
		if want, ok := needsDiagram[q.SkillCode]; ok && (q.Diagram == nil || q.Diagram.Type != want) {
			t.Errorf("%s (%s) has no %s diagram", q.Code, q.SkillCode, want)
		}
		switch q.InputType {
		case "mcq":
			totalMCQ++
			letters[q.Answer]++
		case "fraction":
			parts := strings.Split(q.Answer, "/")
			if len(parts) != 2 {
				t.Errorf("%s has fraction answer %q, want a/b", q.Code, q.Answer)
				continue
			}
			num, _ := strconv.Atoi(parts[0])
			den, _ := strconv.Atoi(parts[1])
			if den == 0 || gcdInt(num, den) != 1 {
				t.Errorf("%s fraction answer %s is not in simplest form", q.Code, q.Answer)
			}
		}
	}
	if count != TargetPerGrade {
		t.Errorf("expected %d Grade 2 questions, got %d", TargetPerGrade, count)
	}
	for _, letter := range []string{"A", "B", "C", "D"} {
		if n := letters[letter]; n*10 < totalMCQ || n*10 > totalMCQ*4 {
			t.Errorf("Grade 2 MCQ answer letters are unbalanced: %v of %d", letters, totalMCQ)
			break
		}
	}
}

// TestCommittedPackG4 locks in the Grade 4 committed pack invariants: 260
// unique bilingual rows, balanced MCQ letters, simplest-form fraction answers
// without redundant equations, valid non-leaking diagrams across required
// skills, EN/ID decimal and language parity, progressive difficulties 1..5,
// and at least 30 multi-step challenge questions.
func TestCommittedPackG4(t *testing.T) {
	repoRoot, err := resolveRoot("")
	if err != nil {
		t.Fatalf("resolveRoot: %v", err)
	}
	pack, err := readPack(repoRoot)
	if err != nil {
		t.Fatalf("readPack: %v", err)
	}
	doc, _, _, err := loadCurriculum(repoRoot)
	if err != nil {
		t.Fatalf("loadCurriculum: %v", err)
	}
	skillMap := make(map[string]curriculumSkill, len(doc.Skills))
	for _, s := range doc.Skills {
		skillMap[s.Code] = s
	}
	if pack.BilingualQaSignedOff {
		t.Fatal("committed pack must keep bilingualQaSignedOff=false")
	}
	if err := validatePack(pack, skillMap, false); err != nil {
		t.Fatalf("committed pack is invalid: %v", err)
	}

	allowedDiagrams := map[string]bool{
		"bar_model":      true,
		"fraction_bar":   true,
		"rectangle_grid": true,
		"bar_chart":      true,
		"angle_figure":   true,
		"shape_figure":   true,
		"clock":          true,
		"number_line":    true,
		"composite_rect": true,
	}
	stripClockID := regexp.MustCompile(`(?i)\b(?:pukul|sampai|jam)\s+\d{1,2}\.\d{2}\b`)
	stripClock24ID := regexp.MustCompile(`\b(?:[01]\d|2[0-3])\.\d{2}\b`)
	stripThousandsDot := regexp.MustCompile(`\b\d{1,3}(?:\.\d{3})+\b`)
	stripThousandsComma := regexp.MustCompile(`\b\d{1,3}(?:,\d{3})+\b`)
	dotDecimal := regexp.MustCompile(`\b\d+\.\d{1,2}\b`)
	commaDecimal := regexp.MustCompile(`\b\d+,\d{1,2}\b`)
	enLeakID := regexp.MustCompile(`LCM\(|\((?:PM|AM)\)|\bR\s+\d`)
	artificialTag := regexp.MustCompile(`^Set\s+\d+:|\(Set\s+\d+\)|\(Case\s+\d+\)|\(Kasus\s+\d+\)`)

	// Guard against redundant equations without backreferences (RE2 compatible).
	hasRedundantFrac := func(s string) bool {
		re := regexp.MustCompile(`(\d+/\d+)\s*=\s*(\d+/\d+)`)
		for _, m := range re.FindAllStringSubmatch(s, -1) {
			if m[1] == m[2] {
				return true
			}
		}
		return false
	}

	count, totalMCQ, challengeCount := 0, 0, 0
	letters := map[string]int{}
	diffCounts := map[int]int{}
	skillDiffs := map[string]map[int]bool{}
	seenEN := map[string]bool{}
	seenID := map[string]bool{}
	diagByType := map[string]int{}
	diagBySkillType := map[string]map[string]int{}
	fracBarCount := 0

	for _, q := range pack.Questions {
		if q.Grade != 4 {
			continue
		}
		count++
		if q.QaStatus != QAPendingHuman || q.QaReviewer != "" || q.QaReviewedAt != "" {
			t.Errorf("%s must stay PENDING_HUMAN_QA with empty reviewer metadata", q.Code)
		}

		nEN := normalizeStem(q.Stem.EN)
		nID := normalizeStem(q.Stem.ID)
		if seenEN[nEN] || seenID[nID] {
			t.Errorf("%s has duplicate normalized EN or ID stem within G4", q.Code)
		}
		seenEN[nEN] = true
		seenID[nID] = true

		diffCounts[q.Difficulty]++
		if skillDiffs[q.SkillCode] == nil {
			skillDiffs[q.SkillCode] = map[int]bool{}
		}
		skillDiffs[q.SkillCode][q.Difficulty] = true

		if strings.HasPrefix(q.QaNotes, "Soal tantangan:") {
			challengeCount++
		}

		enTexts := []string{q.Stem.EN, q.Hint.EN, q.SolutionText.EN}
		idTexts := []string{q.Stem.ID, q.Hint.ID, q.SolutionText.ID}
		for _, o := range q.Options {
			enTexts = append(enTexts, o.Label.EN)
			idTexts = append(idTexts, o.Label.ID)
		}

		for _, txt := range enTexts {
			cleaned := stripThousandsComma.ReplaceAllString(txt, "")
			if commaDecimal.MatchString(cleaned) {
				t.Errorf("%s EN text contains comma decimal: %q", q.Code, txt)
			}
			if artificialTag.MatchString(txt) {
				t.Errorf("%s EN text contains artificial tag: %q", q.Code, txt)
			}
		}
		for _, txt := range idTexts {
			if enLeakID.MatchString(txt) {
				t.Errorf("%s ID text contains English leak: %q", q.Code, txt)
			}
			if artificialTag.MatchString(txt) {
				t.Errorf("%s ID text contains artificial tag: %q", q.Code, txt)
			}
			cleaned := stripClockID.ReplaceAllString(txt, "")
			if q.SkillCode == "measure-24h-clock" {
				cleaned = stripClock24ID.ReplaceAllString(cleaned, "")
			}
			cleaned = stripThousandsDot.ReplaceAllString(cleaned, "")
			if dotDecimal.MatchString(cleaned) {
				t.Errorf("%s ID text contains dot decimal: %q", q.Code, txt)
			}
		}

		if hasRedundantFrac(q.SolutionText.EN) || hasRedundantFrac(q.SolutionText.ID) {
			t.Errorf("%s solution contains redundant fraction equation", q.Code)
		}

		switch q.InputType {
		case "mcq":
			totalMCQ++
			letters[q.Answer]++
		case "fraction":
			parts := strings.Split(q.Answer, "/")
			if len(parts) != 2 {
				t.Errorf("%s has fraction answer %q, want a/b", q.Code, q.Answer)
				continue
			}
			num, errN := strconv.Atoi(parts[0])
			den, errD := strconv.Atoi(parts[1])
			if errN != nil || errD != nil || den <= 1 || gcdInt(num, den) != 1 {
				t.Errorf("%s fraction answer %s is not in simplest form", q.Code, q.Answer)
			}
			if !strings.Contains(q.SolutionText.EN, q.Answer) || !strings.Contains(q.SolutionText.ID, q.Answer) {
				t.Errorf("%s fraction solutions must include canonical answer %s", q.Code, q.Answer)
			}
		}

		if q.Diagram != nil {
			dt := q.Diagram.Type
			if !allowedDiagrams[dt] {
				t.Errorf("%s uses unsupported diagram type %q", q.Code, dt)
			}
			diagByType[dt]++
			if diagBySkillType[q.SkillCode] == nil {
				diagBySkillType[q.SkillCode] = map[string]int{}
			}
			diagBySkillType[q.SkillCode][dt]++
			if strings.HasPrefix(q.SkillCode, "frac-") && dt == "fraction_bar" {
				fracBarCount++
			}
			switch dt {
			case "number_line":
				if fmt.Sprintf("%v", q.Diagram.Params["end"]) != "?" {
					t.Errorf("%s number_line leaks end=%v", q.Code, q.Diagram.Params["end"])
				}
			case "bar_model":
				rawBars, ok := q.Diagram.Params["bars"].([]any)
				if !ok || len(rawBars) == 0 {
					t.Errorf("%s bar_model missing bars", q.Code)
					break
				}
				hasUnknown := false
				for _, rb := range rawBars {
					bar, ok := rb.(map[string]any)
					if !ok {
						continue
					}
					val := fmt.Sprintf("%v", bar["value"])
					if val == "?" {
						hasUnknown = true
					}
					if q.InputType == "single_numeric" && val == q.Answer {
						t.Errorf("%s bar_model leaks answer %q", q.Code, q.Answer)
					}
				}
				if !hasUnknown {
					t.Errorf("%s bar_model has no '?' unknown bar", q.Code)
				}
			case "angle_figure":
				rawAngles, ok := q.Diagram.Params["angles"].([]any)
				if !ok || len(rawAngles) == 0 {
					t.Errorf("%s angle_figure missing angles", q.Code)
					break
				}
				hasUnknown := false
				for _, ra := range rawAngles {
					val := fmt.Sprintf("%v", ra)
					if val == "?" || val == "x" {
						hasUnknown = true
					}
					if q.InputType == "single_numeric" && val == q.Answer+"°" {
						t.Errorf("%s angle_figure leaks answer %s", q.Code, val)
					}
				}
				if !hasUnknown {
					t.Errorf("%s angle_figure has no '?' or 'x' unknown", q.Code)
				}
			case "composite_rect":
				shape := fmt.Sprintf("%v", q.Diagram.Params["shape"])
				if shape != "l_shape" && shape != "t_step" {
					t.Errorf("%s composite_rect has invalid shape %q", q.Code, shape)
				}
				for k, v := range q.Diagram.Params {
					if k == "shape" || k == "unit" {
						continue
					}
					if q.InputType == "single_numeric" && fmt.Sprintf("%v", v) == q.Answer {
						t.Errorf("%s composite_rect leaks answer %q in %s", q.Code, q.Answer, k)
					}
				}
			}
		} else if q.SkillCode == "data-bar-chart-diff" {
			t.Errorf("%s (data-bar-chart-diff) must carry a bar_chart diagram", q.Code)
		}
	}

	if count != TargetPerGrade {
		t.Errorf("expected %d Grade 4 questions, got %d", TargetPerGrade, count)
	}
	if totalMCQ < 20 {
		t.Errorf("expected at least 20 G4 MCQs, got %d", totalMCQ)
	}
	for _, letter := range []string{"A", "B", "C", "D"} {
		n := letters[letter]
		if n*100 < totalMCQ*15 || n*100 > totalMCQ*35 {
			t.Errorf("Grade 4 MCQ answer letters are unbalanced: %v of %d", letters, totalMCQ)
			break
		}
	}
	for d := 1; d <= 5; d++ {
		if diffCounts[d] == 0 {
			t.Errorf("Grade 4 missing difficulty level %d (dist=%v)", d, diffCounts)
		}
	}
	for sk, ds := range skillDiffs {
		if len(ds) < 2 {
			t.Errorf("Grade 4 skill %s has fewer than 2 difficulty levels: %v", sk, ds)
		}
	}
	if challengeCount < 30 {
		t.Errorf("expected at least 30 G4 challenge items, got %d", challengeCount)
	}
	checks := []struct {
		name string
		got  int
		min  int
	}{
		{"geo-line-symmetry shape_figure", diagBySkillType["geo-line-symmetry"]["shape_figure"], 5},
		{"geo-right-angle-split angle_figure", diagBySkillType["geo-right-angle-split"]["angle_figure"], 5},
		{"geo-straight-line-angle angle_figure", diagBySkillType["geo-straight-line-angle"]["angle_figure"], 5},
		{"geo-triangle-angles angle_figure", diagBySkillType["geo-triangle-angles"]["angle_figure"], 5},
		{"measure-24h-clock clock", diagBySkillType["measure-24h-clock"]["clock"], 3},
		{"geo-composite-area rectangle_grid", diagBySkillType["geo-composite-area"]["rectangle_grid"], 3},
		{"geo-composite-area composite_rect", diagBySkillType["geo-composite-area"]["composite_rect"], 3},
		{"frac-* fraction_bar", fracBarCount, 6},
		{"bar_model total", diagByType["bar_model"], 6},
		{"data-bar-chart-diff bar_chart", diagBySkillType["data-bar-chart-diff"]["bar_chart"], 7},
	}
	for _, tc := range checks {
		if tc.got < tc.min {
			t.Errorf("G4 diagram guard %s: got %d, want >= %d", tc.name, tc.got, tc.min)
		}
	}
}
