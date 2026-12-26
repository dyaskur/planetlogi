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

// TestCommittedPackNumberLineEndMasked guards the number_line diagram: the
// renderer prints params.end in the picture and in its screen-reader label,
// so a committed question must keep end as "?" or it reveals its own answer.
// (Worked solutions may pass a resolved end at render time; the pack may not.)
func TestCommittedPackNumberLineEndMasked(t *testing.T) {
	repoRoot, err := resolveRoot("")
	if err != nil {
		t.Fatalf("resolveRoot: %v", err)
	}
	pack, err := readPack(repoRoot)
	if err != nil {
		t.Fatalf("readPack: %v", err)
	}
	seen := 0
	for _, q := range pack.Questions {
		if q.Diagram == nil || q.Diagram.Type != "number_line" {
			continue
		}
		seen++
		if end, ok := q.Diagram.Params["end"].(string); !ok || end != "?" {
			t.Errorf("%s number_line end = %v, want \"?\" so the diagram does not reveal the answer", q.Code, q.Diagram.Params["end"])
		}
	}
	if seen == 0 {
		t.Error("no number_line diagrams in committed pack; guard is not exercising anything")
	}
}

// TestCommittedPackG6 locks in the Grade 6 curated-pack revision invariants:
// 260 unique bilingual questions across all 33 skills, balanced MCQ keys,
// reduced non-integer fractions, multi-numeric answers, all 12 diagram types
// without answer leaks, progressive 1–5 difficulty with HOTS challenges,
// Rupiah-only currency, and strict EN/ID decimal & language hygiene.
func TestCommittedPackG6(t *testing.T) {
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
	g6Skills := make(map[string]bool)
	for _, s := range doc.Skills {
		skillMap[s.Code] = s
		if s.Grade == 6 {
			g6Skills[s.Code] = true
		}
	}
	if err := validatePack(pack, skillMap, false); err != nil {
		t.Fatalf("committed pack is invalid: %v", err)
	}
	if pack.BilingualQaSignedOff {
		t.Fatal("committed pack must keep bilingualQaSignedOff=false")
	}

	digitsRe := regexp.MustCompile(`\d+(?:[.,]\d+)?`)
	redundantFracRe := regexp.MustCompile(`\b(\d+/\d+)\s*=\s*(\d+/\d+)\b`)
	foreignCurrencyRe := regexp.MustCompile(`(?i)\$|\b(?:USD|SGD|dollars?|cents?|astro\s+coins?|coins?|koin)\b`)
	enLeakIDRe := regexp.MustCompile(`(?i)\b(?:hours?|years?|units?|km/h|m/s|m/min|cm/s|rovers?|wheels?|if\s+all|extra\s+wheels)\b|Diff\s*=`)
	dotDecimalRe := regexp.MustCompile(`\b\d+\.\d+\b`)
	timePrefixRe := regexp.MustCompile(`(?i)(?:pukul|sampai)\s*$`)

	count := 0
	totalMCQ := 0
	totalMultiNumeric := 0
	totalDiagrams := 0
	cubeNetCount := 0
	pieValueLabelCount := 0
	challengeCount := 0
	seenSkills := map[string]bool{}
	letters := map[string]int{}
	diffs := map[int]int{}
	diagTypes := map[string]int{}
	patsEN := map[string]bool{}
	patsID := map[string]bool{}

	for _, q := range pack.Questions {
		if q.Grade != 6 {
			continue
		}
		count++
		seenSkills[q.SkillCode] = true
		diffs[q.Difficulty]++
		patsEN[digitsRe.ReplaceAllString(q.Stem.EN, "N")] = true
		patsID[digitsRe.ReplaceAllString(q.Stem.ID, "N")] = true

		if q.QaStatus != QAPendingHuman || strings.TrimSpace(q.QaReviewer) != "" {
			t.Errorf("%s must stay PENDING_HUMAN_QA without reviewer (got %q / %q)", q.Code, q.QaStatus, q.QaReviewer)
		}
		if strings.HasPrefix(q.QaNotes, "Soal tantangan:") {
			challengeCount++
		}

		// Invalid clock time & foreign/coin currency checks.
		for _, txt := range []string{q.Stem.EN, q.Stem.ID, q.Hint.EN, q.Hint.ID, q.SolutionText.EN, q.SolutionText.ID} {
			if invalidClockTime.MatchString(txt) {
				t.Errorf("%s contains invalid clock time: %q", q.Code, txt)
			}
			if foreignCurrencyRe.MatchString(txt) {
				t.Errorf("%s contains non-Rupiah/coin currency token in %q", q.Code, txt)
			}
		}

		// English leakage & dot decimals in Indonesian text.
		for _, txt := range []string{q.Stem.ID, q.Hint.ID, q.SolutionText.ID} {
			if m := enLeakIDRe.FindString(txt); m != "" {
				t.Errorf("%s ID text leaks English %q in %q", q.Code, m, txt)
			}
			for _, loc := range dotDecimalRe.FindAllStringIndex(txt, -1) {
				prefix := txt[max(0, loc[0]-12):loc[0]]
				if !timePrefixRe.MatchString(prefix) {
					t.Errorf("%s ID text contains dot decimal %q in %q", q.Code, txt[loc[0]:loc[1]], txt)
				}
			}
		}

		// EN dot-decimal -> ID comma-decimal parity in stem and solution.
		for _, pair := range [][2]string{{q.Stem.EN, q.Stem.ID}, {q.SolutionText.EN, q.SolutionText.ID}, {q.Hint.EN, q.Hint.ID}} {
			for _, tok := range dotDecimalRe.FindAllString(pair[0], -1) {
				wantID := strings.ReplaceAll(tok, ".", ",")
				if !strings.Contains(pair[1], wantID) {
					t.Errorf("%s EN decimal %q missing ID comma form %q in %q", q.Code, tok, wantID, pair[1])
				}
			}
		}

		// Redundant fraction equality check (e.g. 5/6 = 5/6).
		for _, txt := range []string{q.SolutionText.EN, q.SolutionText.ID} {
			for _, m := range redundantFracRe.FindAllStringSubmatch(txt, -1) {
				if m[1] == m[2] {
					t.Errorf("%s has redundant fraction step %s = %s in %q", q.Code, m[1], m[2], txt)
				}
			}
		}

		switch q.InputType {
		case "mcq":
			totalMCQ++
			letters[q.Answer]++
			for _, o := range q.Options {
				if invalidClockTime.MatchString(o.Label.EN) || invalidClockTime.MatchString(o.Label.ID) {
					t.Errorf("%s option contains invalid clock time: %+v", q.Code, o)
				}
				if enLeakIDRe.MatchString(o.Label.ID) {
					t.Errorf("%s option ID leaks English: %q", q.Code, o.Label.ID)
				}
			}
		case "fraction":
			parts := strings.Split(q.Answer, "/")
			if len(parts) != 2 {
				t.Errorf("%s has fraction answer %q, want a/b", q.Code, q.Answer)
				continue
			}
			num, err1 := strconv.Atoi(parts[0])
			den, err2 := strconv.Atoi(parts[1])
			if err1 != nil || err2 != nil || den < 2 || gcdInt(num, den) != 1 {
				t.Errorf("%s fraction answer %q must be reduced with denominator >= 2", q.Code, q.Answer)
			}
		case "multi_numeric":
			totalMultiNumeric++
			segs := strings.Split(q.Answer, ";")
			if len(segs) < 2 {
				t.Errorf("%s multi_numeric answer %q must contain at least 2 ';'-separated fields", q.Code, q.Answer)
			}
			for _, seg := range segs {
				kv := strings.SplitN(strings.TrimSpace(seg), "=", 2)
				if len(kv) != 2 || strings.TrimSpace(kv[0]) == "" {
					t.Errorf("%s multi_numeric segment %q must be key=value", q.Code, seg)
					continue
				}
				if _, err := strconv.ParseFloat(strings.TrimSpace(kv[1]), 64); err != nil {
					t.Errorf("%s multi_numeric value %q is not a valid number", q.Code, kv[1])
				}
			}
		}

		if q.Diagram != nil {
			totalDiagrams++
			diagTypes[q.Diagram.Type]++
			switch q.Diagram.Type {
			case "pie_chart":
				rawSlices, _ := q.Diagram.Params["slices"].([]any)
				sumPct := 0.0
				for _, rs := range rawSlices {
					if m, ok := rs.(map[string]any); ok {
						if p, ok := m["pct"].(float64); ok {
							sumPct += p
						}
						if vl, ok := m["valueLabel"].(string); ok && strings.TrimSpace(vl) != "" {
							pieValueLabelCount++
							if vl == q.Answer || vl == q.Answer+"°" {
								t.Errorf("%s pie_chart valueLabel leaks answer %q", q.Code, vl)
							}
						}
					}
				}
				if len(rawSlices) == 0 || sumPct != 100 {
					t.Errorf("%s pie_chart slices must sum to 100 (got %v)", q.Code, sumPct)
				}
			case "angle_figure":
				rawAngles, _ := q.Diagram.Params["angles"].([]any)
				for _, ra := range rawAngles {
					lbl := fmt.Sprintf("%v", ra)
					if lbl == q.Answer || lbl == q.Answer+"°" {
						t.Errorf("%s angle_figure leaks answer %q via %q", q.Code, q.Answer, lbl)
					}
				}
			case "circle_figure":
				mode := fmt.Sprintf("%v", q.Diagram.Params["mode"])
				if mode == "full" {
					if dl, ok := q.Diagram.Params["diameterLabel"]; ok && strings.TrimSpace(fmt.Sprintf("%v", dl)) != "" {
						t.Errorf("%s circle_figure full mode must omit diameterLabel (got %v)", q.Code, dl)
					}
				}
			case "bar_model":
				rawBars, _ := q.Diagram.Params["bars"].([]any)
				hasUnknown := false
				for _, rb := range rawBars {
					if m, ok := rb.(map[string]any); ok {
						val := fmt.Sprintf("%v", m["value"])
						if val == "?" {
							hasUnknown = true
						}
						if q.InputType != "mcq" && val == q.Answer {
							t.Errorf("%s bar_model leaks answer %q", q.Code, q.Answer)
						}
					}
				}
				if !hasUnknown {
					t.Errorf("%s bar_model must contain at least one '?' unknown", q.Code)
				}
			case "quad_angle_figure":
				rawAngles, _ := q.Diagram.Params["angles"].([]any)
				ansVals := []string{q.Answer}
				if q.InputType == "multi_numeric" {
					ansVals = nil
					for _, seg := range strings.Split(q.Answer, ";") {
						kv := strings.SplitN(strings.TrimSpace(seg), "=", 2)
						if len(kv) == 2 {
							ansVals = append(ansVals, strings.TrimSpace(kv[1]))
						}
					}
				}
				for _, ra := range rawAngles {
					lbl := fmt.Sprintf("%v", ra)
					for _, v := range ansVals {
						if lbl == v || lbl == v+"°" {
							t.Errorf("%s quad_angle_figure leaks answer %q via %q", q.Code, v, lbl)
						}
					}
				}
			case "composite_circle":
				variant := fmt.Sprintf("%v", q.Diagram.Params["variant"])
				switch variant {
				case "square_minus_quadrant", "rugby_ball", "two_quadrants_rect":
				default:
					t.Errorf("%s composite_circle has unsupported variant %q", q.Code, variant)
				}
			case "cube_net":
				if q.SkillCode == "geo-3d-nets" {
					cubeNetCount++
				}
				layout := fmt.Sprintf("%v", q.Diagram.Params["layout"])
				switch layout {
				case "cross_141", "stair_222", "offset_132", "strip_16":
				default:
					t.Errorf("%s cube_net has unsupported layout %q", q.Code, layout)
				}
			case "coord_grid":
				maxX := 6.0
				maxY := 6.0
				if v, ok := q.Diagram.Params["maxX"].(float64); ok && v > 0 {
					maxX = v
				}
				if v, ok := q.Diagram.Params["maxY"].(float64); ok && v > 0 {
					maxY = v
				}
				rawPts, _ := q.Diagram.Params["points"].([]any)
				if len(rawPts) == 0 {
					t.Errorf("%s coord_grid must define at least one point", q.Code)
				}
				for _, rp := range rawPts {
					m, ok := rp.(map[string]any)
					if !ok {
						continue
					}
					lbl := strings.TrimSpace(fmt.Sprintf("%v", m["label"]))
					x, okX := m["x"].(float64)
					y, okY := m["y"].(float64)
					if lbl == "" || !okX || !okY || x < 0 || x > maxX || y < 0 || y > maxY {
						t.Errorf("%s coord_grid point %v is out of bounds [0,%v]x[0,%v]", q.Code, m, maxX, maxY)
					}
				}
			}
		}

		if q.SkillCode == "data-pie-chart" && (q.Diagram == nil || q.Diagram.Type != "pie_chart") {
			t.Errorf("%s (data-pie-chart) requires a pie_chart diagram", q.Code)
		}
		if q.SkillCode == "geo-isosceles-angle" && (q.Diagram == nil || q.Diagram.Type != "angle_figure") {
			t.Errorf("%s (geo-isosceles-angle) requires an angle_figure diagram", q.Code)
		}
		if q.SkillCode == "geo-composite-circles" && (q.Diagram == nil || q.Diagram.Type != "composite_circle") {
			t.Errorf("%s (geo-composite-circles) requires a composite_circle diagram", q.Code)
		}
		if q.SkillCode == "geo-quad-angles" && (q.Diagram == nil || q.Diagram.Type != "quad_angle_figure") {
			t.Errorf("%s (geo-quad-angles) requires a quad_angle_figure diagram", q.Code)
		}
		if q.SkillCode == "geo-coord-grid" && (q.Diagram == nil || q.Diagram.Type != "coord_grid") {
			t.Errorf("%s (geo-coord-grid) requires a coord_grid diagram", q.Code)
		}
	}

	if count != TargetPerGrade {
		t.Errorf("expected %d Grade 6 questions, got %d", TargetPerGrade, count)
	}
	if len(g6Skills) != 33 {
		t.Errorf("expected 33 Grade 6 skills in curriculum, got %d", len(g6Skills))
	}
	if len(seenSkills) != len(g6Skills) {
		t.Errorf("expected %d Grade 6 skills covered, got %d", len(g6Skills), len(seenSkills))
	}
	if totalMultiNumeric < 10 {
		t.Errorf("Grade 6 expected >=10 multi_numeric items, got %d", totalMultiNumeric)
	}
	if cubeNetCount < 4 {
		t.Errorf("Grade 6 expected >=4 cube_net diagrams in geo-3d-nets, got %d", cubeNetCount)
	}
	if pieValueLabelCount < 1 {
		t.Errorf("Grade 6 expected >=1 pie_chart slice using valueLabel (angles/fractions), got %d", pieValueLabelCount)
	}
	if totalMCQ == 0 {
		t.Fatal("expected Grade 6 MCQ questions")
	}
	for _, letter := range []string{"A", "B", "C", "D"} {
		n := letters[letter]
		if n == 0 || n*100 < totalMCQ*15 || n*100 > totalMCQ*35 {
			t.Errorf("Grade 6 MCQ answer letters unbalanced: %v of %d", letters, totalMCQ)
			break
		}
	}
	if len(patsEN) < 245 || len(patsID) < 245 {
		t.Errorf("Grade 6 unique sentence patterns too low: EN=%d ID=%d (want >=245)", len(patsEN), len(patsID))
	}
	for d := 1; d <= 5; d++ {
		if diffs[d] == 0 {
			t.Errorf("Grade 6 difficulty level %d has 0 questions (dist=%v)", d, diffs)
		}
	}
	if challengeCount < 30 {
		t.Errorf("Grade 6 expected >=30 challenge items tagged in qaNotes, got %d", challengeCount)
	}
	if totalDiagrams < 90 {
		t.Errorf("Grade 6 expected >=90 diagrams, got %d", totalDiagrams)
	}
	for _, dt := range []string{"bar_model", "circle_figure", "pie_chart", "angle_figure", "shape_figure", "bar_chart", "fraction_bar", "rectangle_grid", "composite_circle", "cube_net", "quad_angle_figure", "coord_grid"} {
		if diagTypes[dt] == 0 {
			t.Errorf("Grade 6 missing diagram type %q (counts=%v)", dt, diagTypes)
		}
	}
}
