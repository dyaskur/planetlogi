package main

import (
	"encoding/csv"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"slices"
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

func TestCommittedPackG5(t *testing.T) {
	root, err := resolveRoot("")
	if err != nil {
		t.Fatal(err)
	}
	pack, err := readPack(root)
	if err != nil {
		t.Fatal(err)
	}

	enNumber := regexp.MustCompile(`[0-9]+(?:\.[0-9]+)?`)
	idNumber := regexp.MustCompile(`[0-9]+(?:,[0-9]+)?`)
	invalidHour := regexp.MustCompile(`(?i)\b(?:[2-9][4-9]|[3-9][0-9]):[0-5][0-9]\b|\bpukul\s+(?:2[4-9]|[3-9][0-9])\.[0-5][0-9]\b`)
	englishLeak := regexp.MustCompile(`(?i)\b(tax|battery|units?|coins?|the|triangular|patch|piece|banner|pattern|mountain|school)\b`)
	seenEN, seenID := map[string]bool{}, map[string]bool{}
	levels := map[string]map[int]bool{}
	letters := map[string]int{"A": 0, "B": 0, "C": 0, "D": 0}
	diagramTypes := map[string]bool{}
	// These prompts use the figure as a source of given values.
	requiredDiagrams := map[string]string{
		"PL-CUR-G5-100": "bar_chart",
		"PL-CUR-G5-101": "pie_chart",
		"PL-CUR-G5-109": "pie_chart",
		"PL-CUR-G5-129": "bar_chart",
		"PL-CUR-G5-180": "angle_figure",
		"PL-CUR-G5-189": "shape_figure",
		"PL-CUR-G5-197": "angle_figure",
		"PL-CUR-G5-205": "rectangle_grid",
		"PL-CUR-G5-215": "angle_figure",
		"PL-CUR-G5-224": "rectangle_grid",
		"PL-CUR-G5-242": "bar_chart",
	}
	count, challenges := 0, 0

	for _, q := range pack.Questions {
		if q.Grade != 5 {
			continue
		}
		count++
		if want := fmt.Sprintf("PL-CUR-G5-%03d", count); q.Code != want {
			t.Errorf("G5 code %s, want %s", q.Code, want)
		}
		en, id := strings.ToLower(strings.TrimSpace(q.Stem.EN)), strings.ToLower(strings.TrimSpace(q.Stem.ID))
		if seenEN[en] || seenID[id] || en == "" || id == "" {
			t.Errorf("%s has an empty or duplicate stem", q.Code)
		}
		seenEN[en], seenID[id] = true, true

		if levels[q.SkillCode] == nil {
			levels[q.SkillCode] = map[int]bool{}
		}
		levels[q.SkillCode][q.Difficulty] = true

		checkText := func(en, id string) {
			t.Helper()
			if invalidClockTime.MatchString(en) || invalidClockTime.MatchString(id) ||
				invalidHour.MatchString(en) || invalidHour.MatchString(id) {
				t.Errorf("%s has an invalid time", q.Code)
			}
			if englishLeak.MatchString(id) {
				t.Errorf("%s contains an English term in Indonesian text", q.Code)
			}
			enValues := enNumber.FindAllString(en, -1)
			idValues := idNumber.FindAllString(id, -1)
			for i := range idValues {
				idValues[i] = strings.ReplaceAll(idValues[i], ",", ".")
			}
			if !slices.Equal(enValues, idValues) {
				t.Errorf("%s bilingual numbers differ: %v vs %v", q.Code, enValues, idValues)
			}
		}
		checkText(q.Stem.EN, q.Stem.ID)
		checkText(q.Hint.EN, q.Hint.ID)
		checkText(q.SolutionText.EN, q.SolutionText.ID)
		for _, option := range q.Options {
			checkText(option.Label.EN, option.Label.ID)
		}
		if q.AnswerDisplay != nil {
			checkText(q.AnswerDisplay.EN, q.AnswerDisplay.ID)
		}
		switch q.InputType {
		case "mcq":
			_, valid := letters[q.Answer]
			if !valid || len(q.Options) != len(letters) {
				t.Errorf("%s has invalid MCQ options or answer", q.Code)
			}
			letters[q.Answer]++
		case "fraction":
			num, den, ok := strings.Cut(q.Answer, "/")
			n, nErr := strconv.Atoi(num)
			d, dErr := strconv.Atoi(den)
			if !ok || nErr != nil || dErr != nil || d <= 0 || gcdInt(n, d) != 1 {
				t.Errorf("%s has invalid reduced fraction %q", q.Code, q.Answer)
			}
		}
		if strings.HasPrefix(q.QaNotes, "Tantangan: ") {
			challenges++
			if q.Difficulty < 4 {
				t.Errorf("%s tags a challenge at difficulty %d", q.Code, q.Difficulty)
			}
		}
		if want, usesDiagram := requiredDiagrams[q.Code]; usesDiagram &&
			(q.Diagram == nil || q.Diagram.Type != want) {
			t.Errorf("%s prompt requires a %s diagram", q.Code, want)
		}
		if q.Diagram != nil {
			diagramTypes[q.Diagram.Type] = true
			checkG5Diagram(t, q)
		}
	}
	if count != TargetPerGrade || len(levels) != 27 {
		t.Errorf("G5 has %d questions and %d skills", count, len(levels))
	}
	for skill, found := range levels {
		for level := 1; level <= 5; level++ {
			if !found[level] {
				t.Errorf("G5 skill %s is missing difficulty %d", skill, level)
			}
		}
	}
	for letter, n := range letters {
		if n != 2 {
			t.Errorf("G5 MCQ letter %s is used %d times, want 2", letter, n)
		}
	}
	if len(diagramTypes) != 7 {
		t.Errorf("G5 diagram coverage: %v", diagramTypes)
	}
	if challenges < 30 {
		t.Errorf("G5 has %d tagged challenges, want at least 30", challenges)
	}
}

func checkG5Diagram(t *testing.T, q CuratedQuestion) {
	t.Helper()
	d := q.Diagram
	positive := func(value any) bool {
		n, ok := value.(float64)
		return ok && n > 0
	}
	valid := false
	switch d.Type {
	case "fraction_bar":
		num, _ := d.Params["numerator"].(float64)
		den, _ := d.Params["denominator"].(float64)
		valid = num > 0 && den > num && num == math.Trunc(num) && den == math.Trunc(den)
	case "rectangle_grid":
		valid = positive(d.Params["length"]) && positive(d.Params["width"]) && d.Params["unit"] == "cm"
	case "shape_figure":
		switch d.Params["shape"] {
		case "triangle", "cube", "cuboid", "trapezium":
			valid = true
		}
	case "angle_figure":
		angles, _ := d.Params["angles"].([]any)
		kind, _ := d.Params["kind"].(string)
		valid = validG5Angles(kind, angles)
	case "bar_model", "bar_chart", "pie_chart":
		key := "bars"
		if d.Type == "pie_chart" {
			key = "slices"
		}
		items, _ := d.Params[key].([]any)
		valid = len(items) >= 2
		totalPct := 0.0
		for _, item := range items {
			part, _ := item.(map[string]any)
			label, _ := part["label"].(string)
			valid = valid && label != ""
			switch d.Type {
			case "bar_model":
				valid = valid && positive(part["units"]) && part["value"] == "?"
			case "bar_chart":
				valid = valid && positive(part["value"])
			case "pie_chart":
				pct, _ := part["pct"].(float64)
				totalPct += pct
				valid = valid && pct > 0 && pct < 100
			}
		}
		valid = valid && (d.Type != "pie_chart" || totalPct == 100)
	}
	if !valid {
		t.Errorf("%s has invalid %s parameters: %v", q.Code, d.Type, d.Params)
	}
}

func validG5Angles(kind string, labels []any) bool {
	var count, total int
	switch kind {
	case "point_360":
		count, total = 3, 360
	case "triangle":
		count, total = 3, 180
	case "straight_line":
		count, total = 2, 180
	default:
		return false
	}
	if len(labels) != count {
		return false
	}
	known, unknown := 0, 0
	for _, label := range labels {
		text, ok := label.(string)
		if !ok {
			return false
		}
		if text == "?" || (kind == "point_360" && (text == "A" || text == "B")) {
			unknown++
			continue
		}
		number, ok := strings.CutSuffix(text, "°")
		degrees, err := strconv.Atoi(number)
		if !ok || err != nil || degrees <= 0 {
			return false
		}
		known += degrees
	}
	return known > 0 && known < total && unknown > 0
}
