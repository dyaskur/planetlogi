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

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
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

func TestGeneratePreservesExistingCommittedPackWithoutForce(t *testing.T) {
	repoRoot, err := resolveRoot("")
	if err != nil {
		t.Fatalf("resolveRoot: %v", err)
	}
	tmp := t.TempDir()
	copyFile(t,
		filepath.Join(repoRoot, "content", "curricula", "g1-g6-curricula.json"),
		filepath.Join(tmp, "content", "curricula", "g1-g6-curricula.json"),
	)
	committedPack, err := readPack(repoRoot)
	if err != nil {
		t.Fatalf("readPack: %v", err)
	}
	const sentinel = "Custom reviewed stem for PL-CUR-G5-191 — do not overwrite without force"
	found := false
	for i := range committedPack.Questions {
		if committedPack.Questions[i].Code == "PL-CUR-G5-191" {
			committedPack.Questions[i].Stem.EN = sentinel
			found = true
			break
		}
	}
	if !found {
		t.Fatal("PL-CUR-G5-191 not found in committed pack")
	}
	if err := writePackAndCSVs(tmp, committedPack); err != nil {
		t.Fatalf("writePackAndCSVs: %v", err)
	}
	packPath := filepath.Join(tmp, "content", "questions", "g1-g6-curated-pack.json")
	beforeBytes, err := os.ReadFile(packPath)
	if err != nil {
		t.Fatalf("read before bytes: %v", err)
	}

	if _, err := runGenerate(tmp, false); err == nil {
		t.Fatal("expected runGenerate(tmp, false) to refuse overwriting an existing pack")
	} else if !strings.Contains(err.Error(), "sync-csv") || !strings.Contains(err.Error(), "--force") {
		t.Fatalf("expected error to mention sync-csv and --force, got: %v", err)
	}
	afterRefusalBytes, err := os.ReadFile(packPath)
	if err != nil {
		t.Fatalf("read after refusal bytes: %v", err)
	}
	if string(beforeBytes) != string(afterRefusalBytes) {
		t.Fatal("runGenerate(tmp, false) modified existing curated pack despite returning an error")
	}
	preserved, err := readPack(tmp)
	if err != nil {
		t.Fatalf("readPack after refusal: %v", err)
	}
	preservedSentinel := false
	for _, q := range preserved.Questions {
		if q.Code == "PL-CUR-G5-191" && q.Stem.EN == sentinel {
			preservedSentinel = true
			break
		}
	}
	if !preservedSentinel {
		t.Fatal("PL-CUR-G5-191 custom edit was not preserved when force=false")
	}

	generated, err := runGenerate(tmp, true)
	if err != nil {
		t.Fatalf("expected runGenerate(tmp, true) to succeed, got: %v", err)
	}
	if len(generated.Questions) != TargetTotal {
		t.Fatalf("expected %d generated questions, got %d", TargetTotal, len(generated.Questions))
	}
	overwritten, err := readPack(tmp)
	if err != nil {
		t.Fatalf("readPack after force generate: %v", err)
	}
	for _, q := range overwritten.Questions {
		if q.Code == "PL-CUR-G5-191" && q.Stem.EN == sentinel {
			t.Fatal("expected runGenerate(tmp, true) to overwrite the existing pack")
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

// newSyncWorkspace writes a generated pack and its review sheets to a temp root.
func newSyncWorkspace(t *testing.T) (root string, pack CuratedPack) {
	t.Helper()
	repoRoot, err := resolveRoot("")
	if err != nil {
		t.Fatalf("resolveRoot: %v", err)
	}
	root = t.TempDir()
	copyFile(t,
		filepath.Join(repoRoot, "content", "curricula", "g1-g6-curricula.json"),
		filepath.Join(root, "content", "curricula", "g1-g6-curricula.json"),
	)
	pack, err = buildPack(root)
	if err != nil {
		t.Fatalf("buildPack: %v", err)
	}
	if err := writePackAndCSVs(root, pack); err != nil {
		t.Fatalf("writePackAndCSVs: %v", err)
	}
	return root, pack
}

func mustReadCSV(t *testing.T, path string) []map[string]string {
	t.Helper()
	records, err := readCSVRecords(path)
	if err != nil {
		t.Fatalf("readCSVRecords: %v", err)
	}
	return records
}

func TestSyncSingleFileKeepsOtherGradeSheets(t *testing.T) {
	root, _ := newSyncWorkspace(t)
	reviewDir := filepath.Join(root, "content", "questions", "review")
	g1CSV := filepath.Join(reviewDir, "g1-curated-review.csv")
	g2CSV := filepath.Join(reviewDir, "g2-curated-review.csv")

	// Grade 2 has an edit that nobody has synced yet.
	g2Rows := mustReadCSV(t, g2CSV)
	g2Rows[0]["qa_notes"] = "unsynced grade 2 note"
	writeTestCSV(t, g2CSV, g2Rows)
	before := make(map[int][]byte, 5)
	for g := 2; g <= 6; g++ {
		raw, err := os.ReadFile(filepath.Join(reviewDir, fmt.Sprintf("g%d-curated-review.csv", g)))
		if err != nil {
			t.Fatal(err)
		}
		before[g] = raw
	}

	// The synced file sits outside the review folder, as a download would.
	g1Rows := mustReadCSV(t, g1CSV)
	g1Rows[0]["qa_notes"] = "synced grade 1 note"
	input := filepath.Join(t.TempDir(), "download.csv")
	writeTestCSV(t, input, g1Rows)

	now := time.Date(2026, 12, 27, 1, 0, 0, 0, time.UTC)
	if _, err := syncAndWrite(root, input, false, now); err != nil {
		t.Fatalf("syncAndWrite single file: %v", err)
	}
	if got := mustReadCSV(t, g1CSV)[0]["qa_notes"]; got != "synced grade 1 note" {
		t.Errorf("grade 1 sheet qa_notes = %q, want the synced note", got)
	}
	for g := 2; g <= 6; g++ {
		raw, err := os.ReadFile(filepath.Join(reviewDir, fmt.Sprintf("g%d-curated-review.csv", g)))
		if err != nil {
			t.Fatal(err)
		}
		if !slices.Equal(raw, before[g]) {
			t.Errorf("grade %d sheet changed on a grade 1 sync", g)
		}
	}
	combined := mustReadCSV(t, filepath.Join(reviewDir, "all-g1-g6-curated-review.csv"))
	if len(combined) != TargetTotal || combined[0]["qa_notes"] != "synced grade 1 note" {
		t.Errorf("combined sheet: %d rows, first note %q", len(combined), combined[0]["qa_notes"])
	}
	saved, err := readPack(root)
	if err != nil {
		t.Fatal(err)
	}
	if saved.Questions[0].QaNotes != "synced grade 1 note" {
		t.Errorf("pack qa note = %q, want the synced note", saved.Questions[0].QaNotes)
	}

	// The grade 2 edit is still there for a full sync to pick up.
	full, err := syncAndWrite(root, "", false, now)
	if err != nil {
		t.Fatalf("syncAndWrite all files: %v", err)
	}
	if got := full.Questions[TargetPerGrade].QaNotes; got != "unsynced grade 2 note" {
		t.Errorf("grade 2 note after a full sync = %q", got)
	}
}

func TestSyncClearsEmptiedAnswerDisplay(t *testing.T) {
	root, pack := newSyncWorkspace(t)
	typed := slices.IndexFunc(pack.Questions, func(q CuratedQuestion) bool {
		return q.Grade == 1 && q.InputType != string(mathengine.InputMCQ)
	})
	choice := slices.IndexFunc(pack.Questions, func(q CuratedQuestion) bool {
		return q.Grade == 1 && q.InputType == string(mathengine.InputMCQ)
	})
	if typed < 0 || choice < 0 {
		t.Fatalf("missing test rows: typed=%d choice=%d", typed, choice)
	}
	now := time.Date(2026, 12, 27, 1, 0, 0, 0, time.UTC)
	g1CSV := filepath.Join(root, "content", "questions", "review", "g1-curated-review.csv")
	syncWithDisplay := func(en, id string) CuratedPack {
		t.Helper()
		rows := mustReadCSV(t, g1CSV)
		for _, row := range rows {
			if row["code"] == pack.Questions[typed].Code || row["code"] == pack.Questions[choice].Code {
				row["answer_display_en"], row["answer_display_id"] = en, id
			}
		}
		writeTestCSV(t, g1CSV, rows)
		synced, err := syncAndWrite(root, "", false, now)
		if err != nil {
			t.Fatalf("syncAndWrite: %v", err)
		}
		return synced
	}

	set := syncWithDisplay("5 books", "5 buku").Questions[typed].AnswerDisplay
	if set == nil || set.EN != "5 books" || set.ID != "5 buku" {
		t.Fatalf("answer display = %+v, want the CSV text", set)
	}
	cleared := syncWithDisplay("", " ")
	if got := cleared.Questions[typed].AnswerDisplay; got != nil {
		t.Errorf("answer display = %+v after emptying the CSV cells, want none", *got)
	}
	// A choice question always shows the label of its correct option.
	if cleared.Questions[choice].AnswerDisplay == nil {
		t.Error("choice question lost its answer display")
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
		"frac-read-shaded":               "fraction_bar",
		"data-pictograph-scaled":         "pictograph",
		"data-pictograph-scaled-key":     "pictograph",
		"data-pictograph-scaled-compare": "pictograph",
		"data-pictograph-scaled-missing": "pictograph",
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

// TestCommittedPackG3 checks the reviewed rows that the seed command consumes.
func TestCommittedPackG3(t *testing.T) {
	root, err := resolveRoot("")
	if err != nil {
		t.Fatal(err)
	}
	pack, err := readPack(root)
	if err != nil {
		t.Fatal(err)
	}
	doc, _, _, err := loadCurriculum(root)
	if err != nil {
		t.Fatal(err)
	}
	skills := make(map[string]curriculumSkill, len(doc.Skills))
	for _, skill := range doc.Skills {
		skills[skill.Code] = skill
	}
	// Includes stem uniqueness in both locales and cross-grade code uniqueness.
	if err := validatePack(pack, skills, false); err != nil {
		t.Fatal(err)
	}
	if len(pack.Questions) != TargetTotal+13 || pack.BilingualQaSignedOff != (pack.Summary.ByQaStatus[QAApproved] == len(pack.Questions)) {
		t.Fatalf("expected %d questions with consistent bilingual sign-off", TargetTotal+13)
	}

	count, challenges := 0, 0
	letters := map[string]int{}
	levels := map[string][6]bool{}
	challengeSkills := map[string]bool{}
	diagramBySkill := map[string][]string{
		"data-bar-chart-read":       {"bar_chart", "pictograph"},
		"data-bar-chart-horizontal": {"bar_chart"},
		"data-bar-chart-compare":    {"bar_chart"},
		"data-bar-chart-story":      {"bar_chart"},
		"geo-angle-types":           {"angle_figure"},
	}
	for _, q := range pack.Questions {
		if q.Code == "PL-CUR-G5-261" || q.Code == "PL-CUR-G5-262" ||
			q.Code == "PL-CUR-G6-261" || q.Code == "PL-CUR-G6-262" || q.Code == "PL-CUR-G6-263" ||
			q.SkillCode == "data-table-read" || q.SkillCode == "data-table-line-match" ||
			q.SkillCode == "data-line-graph-change" || q.SkillCode == "data-line-graph-largest-rise" {
			if q.QaStatus != QAPendingHuman || q.QaReviewer != "" || q.QaReviewedAt != "" {
				t.Errorf("%s must stay PENDING_HUMAN_QA awaiting human review", q.Code)
			}
		} else {
			if q.QaStatus != QAApproved || q.QaReviewer == "" || q.QaReviewedAt == "" {
				t.Errorf("%s missing approval status or metadata", q.Code)
			}
		}
		if q.Grade != 3 {
			continue
		}
		count++
		if q.Code != fmt.Sprintf("PL-CUR-G3-%03d", count) {
			t.Errorf("unexpected Grade 3 code at row %d: %s", count, q.Code)
		}
		seen := levels[q.SkillCode]
		seen[q.Difficulty] = true
		levels[q.SkillCode] = seen
		if strings.HasPrefix(q.QaNotes, "Tantangan HOTS — ") {
			challenges++
			if q.Difficulty < 4 {
				t.Errorf("%s challenge has difficulty %d", q.Code, q.Difficulty)
			}
			challengeSkills[q.SkillCode] = true
			if q.HeuristicCode == "" {
				t.Errorf("%s challenge has no heuristic code", q.Code)
			}
		}

		for _, pair := range []mathengine.LocaleText{q.Stem, q.Hint, q.SolutionText} {
			checkG3Numbers(t, q.Code, pair)
		}
		if q.InputType == "mcq" {
			letters[q.Answer]++
			if len(q.Options) != 4 {
				t.Errorf("%s must have four choices", q.Code)
			}
			seenEN, seenID := map[string]bool{}, map[string]bool{}
			for i, option := range q.Options {
				checkG3Numbers(t, q.Code, option.Label)
				en, id := normalizeStem(option.Label.EN), normalizeStem(option.Label.ID)
				if i >= 4 || option.ID != string(rune('A'+i)) || seenEN[en] || seenID[id] {
					t.Errorf("%s has invalid or duplicate choice %v", q.Code, option)
				}
				seenEN[en], seenID[id] = true, true
				if option.ID == q.Answer && (q.AnswerDisplay == nil || *q.AnswerDisplay != option.Label) {
					t.Errorf("%s has an incorrect choice display", q.Code)
				}
			}
		}
		if q.InputType == "fraction" {
			a, b, _ := strings.Cut(q.Answer, "/")
			n, _ := strconv.Atoi(a)
			d, _ := strconv.Atoi(b)
			if n <= 0 || n >= d || gcdInt(n, d) != 1 ||
				!strings.HasSuffix(q.SolutionText.EN, "= "+q.Answer+".") ||
				!strings.HasSuffix(q.SolutionText.ID, "= "+q.Answer+".") {
				t.Errorf("%s must finish with a reduced proper fraction, got %s", q.Code, q.Answer)
			}
		}
		if types := diagramBySkill[q.SkillCode]; len(types) != 0 &&
			(q.Diagram == nil || !slices.Contains(types, q.Diagram.Type)) {
			t.Errorf("%s needs a supported diagram for %s", q.Code, q.SkillCode)
		}
		if q.Diagram != nil {
			checkG3Diagram(t, q)
		}
	}
	if count != TargetPerGrade || len(levels) != 31 {
		t.Errorf("Grade 3 has %d items in %d skills, want %d in 31", count, len(levels), TargetPerGrade)
	}
	for skill, seen := range levels {
		for level := 1; level <= 5; level++ {
			if !seen[level] {
				t.Errorf("%s has no difficulty %d question", skill, level)
			}
		}
	}
	if challenges < 31 || challenges > 44 || len(challengeSkills) != 31 {
		t.Errorf("expected 31 to 44 Grade 3 challenges covering 31 skills, got %d in %d", challenges, len(challengeSkills))
	}
	letterCounts := []int{letters["A"], letters["B"], letters["C"], letters["D"]}
	if slices.Min(letterCounts) == 0 || slices.Max(letterCounts)-slices.Min(letterCounts) > 1 {
		t.Errorf("unbalanced Grade 3 answer keys: %v", letters)
	}
}

var (
	g3ENTime      = regexp.MustCompile(`\b\d+:\d+\b`)
	g3IDTime      = regexp.MustCompile(`(?i)\bpukul\s+(\d+(?:[.:]\d+)?)\b`)
	g3StrictClock = regexp.MustCompile(`^(?:[01]\d|2[0-3]):[0-5]\d$`)
	g3Number      = regexp.MustCompile(`\d+(?:[.,:]\d+)*`)
	g3ENGrouping  = regexp.MustCompile(`^\d{1,3}(?:,\d{3})+(?:\.\d+)?$`)
	g3IDGrouping  = regexp.MustCompile(`^\d{1,3}(?:\.\d{3})+(?:,\d+)?$`)
)

func checkG3Numbers(t *testing.T, code string, pair mathengine.LocaleText) {
	t.Helper()
	enTimes := g3ENTime.FindAllString(pair.EN, -1)
	for _, clock := range enTimes {
		if !g3StrictClock.MatchString(clock) {
			t.Errorf("%s: invalid English time %q", code, clock)
		}
	}
	var idTimes []string
	id := g3IDTime.ReplaceAllStringFunc(pair.ID, func(match string) string {
		clock := g3IDTime.FindStringSubmatch(match)[1]
		normalized := strings.ReplaceAll(clock, ".", ":")
		if !strings.Contains(clock, ".") || !g3StrictClock.MatchString(normalized) {
			t.Errorf("%s: invalid Indonesian time %q", code, match)
		}
		idTimes = append(idTimes, normalized)
		return normalized
	})
	slices.Sort(enTimes)
	slices.Sort(idTimes)
	if !slices.Equal(enTimes, idTimes) || g3ENTime.MatchString(pair.ID) {
		t.Errorf("%s: mismatched clock times: %q / %q", code, pair.EN, pair.ID)
	}
	enNumbers := g3Number.FindAllString(pair.EN, -1)
	for i, token := range enNumbers {
		if g3ENGrouping.MatchString(token) {
			enNumbers[i] = strings.ReplaceAll(token, ",", "")
		} else if strings.Contains(token, ",") {
			t.Errorf("%s: invalid English number %q", code, token)
		}
	}
	idNumbers := g3Number.FindAllString(id, -1)
	for i, token := range idNumbers {
		if g3IDGrouping.MatchString(token) {
			token = strings.ReplaceAll(token, ".", "")
		} else if strings.Contains(token, ".") {
			t.Errorf("%s: invalid Indonesian number %q", code, token)
		}
		idNumbers[i] = strings.ReplaceAll(token, ",", ".")
	}
	slices.Sort(enNumbers)
	slices.Sort(idNumbers)
	if !slices.Equal(enNumbers, idNumbers) {
		t.Errorf("%s: numbers disagree EN/ID: %v / %v", code, enNumbers, idNumbers)
	}
}

// The pack decoder represents numeric diagram parameters as float64.
func checkG3Diagram(t *testing.T, q CuratedQuestion) {
	t.Helper()
	d := q.Diagram
	p := d.Params
	number := func(params map[string]any, key string, min, max int) int {
		n, ok := params[key].(float64)
		if !ok || n != float64(int(n)) || n < float64(min) || n > float64(max) {
			t.Errorf("%s: %s has invalid %s: %v", q.Code, d.Type, key, params[key])
		}
		return int(n)
	}
	text := func(params map[string]any, key string) string {
		s, _ := params[key].(string)
		if strings.TrimSpace(s) == "" {
			t.Errorf("%s: %s needs a nonempty %s", q.Code, d.Type, key)
		}
		return s
	}
	switch d.Type {
	case "number_line":
		number(p, "start", 0, 10000)
		number(p, "jump", 1, 10000)
		// The committed-pack masking test also checks the endpoint for all grades.
	case "fraction_bar":
		den := number(p, "denominator", 2, 12)
		num := number(p, "numerator", 1, den-1)
		if q.InputType == "fraction" {
			if a, b, ok := strings.Cut(q.Answer, "/"); ok {
				n, _ := strconv.Atoi(a)
				d, _ := strconv.Atoi(b)
				// Simplification diagrams may show the unreduced input.
				if num*d == den*n && (q.SkillCode != "frac-simplify" || den <= d) {
					t.Errorf("%s: fraction bar gives the answer", q.Code)
				}
			}
		}
	case "rectangle_grid":
		number(p, "length", 1, 100)
		number(p, "width", 1, 100)
		if u := text(p, "unit"); u != "cm" && u != "dm" && u != "m" {
			t.Errorf("%s: unsupported rectangle unit %q", q.Code, u)
		}
	case "shape_figure":
		if s := text(p, "shape"); s != "square" && s != "rectangle" {
			t.Errorf("%s: unsupported shape %q", q.Code, s)
		}
	case "clock":
		number(p, "hour", 0, 23)
		number(p, "minute", 0, 59)
	case "angle_figure":
		angles, _ := p["angles"].([]any)
		if p["kind"] != "classify" || len(angles) != 1 {
			t.Errorf("%s: expected one labelled angle for classification", q.Code)
			return
		}
		label, _ := angles[0].(string)
		degrees, err := strconv.Atoi(strings.TrimSuffix(label, "°"))
		if err != nil || degrees < 10 || degrees > 170 || !strings.HasSuffix(label, "°") {
			t.Errorf("%s: angle %q outside the classification renderer's supported range", q.Code, label)
		}
	case "bar_chart", "bar_model", "pictograph":
		key := "bars"
		if d.Type == "pictograph" {
			key = "rows"
			number(p, "scale", 1, 20)
			text(p, "unit")
		}
		rows, _ := p[key].([]any)
		if len(rows) < 2 || len(rows) > 4 {
			t.Errorf("%s: %s needs two to four labelled rows", q.Code, d.Type)
		}
		step := 0
		if d.Type == "bar_chart" && (p["tickStep"] != nil || p["orientation"] != nil) {
			step = number(p, "tickStep", 1, 10000)
			orientation := text(p, "orientation")
			if orientation != "horizontal" && orientation != "vertical" {
				t.Errorf("%s: unsupported bar chart orientation %q", q.Code, orientation)
			}
		}
		labels := map[string]bool{}
		for _, raw := range rows {
			row, _ := raw.(map[string]any)
			label := text(row, "label")
			if labels[label] {
				t.Errorf("%s: duplicate diagram label %q", q.Code, label)
			}
			labels[label] = true
			switch d.Type {
			case "bar_chart":
				value := number(row, "value", 0, 10000)
				if step > 0 && value > 8*step {
					t.Errorf("%s: bar %q exceeds the supported eight scale intervals", q.Code, label)
				}
			case "bar_model":
				number(row, "units", 1, 10000)
				if text(row, "value") == q.Answer {
					t.Errorf("%s: bar model gives the answer", q.Code)
				}
			case "pictograph":
				number(row, "count", 0, 12)
			}
		}
	default:
		t.Errorf("%s: unsupported diagram type %q", q.Code, d.Type)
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
	if pack.BilingualQaSignedOff != (pack.Summary.ByQaStatus[QAApproved] == len(pack.Questions)) {
		t.Fatal("sign-off must match approved item count")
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
		"data_table":     true,
		"line_graph":     true,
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
		switch q.SkillCode {
		case "data-table-read", "data-table-line-match", "data-line-graph-change", "data-line-graph-largest-rise":
			if q.QaStatus != QAPendingHuman || q.QaReviewer != "" || q.QaReviewedAt != "" {
				t.Errorf("%s must stay PENDING_HUMAN_QA awaiting human review", q.Code)
			}
		default:
			if q.QaStatus != QAApproved || q.QaReviewer == "" || q.QaReviewedAt == "" {
				t.Errorf("%s missing approval metadata", q.Code)
			}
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

	if count != TargetPerGrade+8 {
		t.Errorf("expected %d Grade 4 questions, got %d", TargetPerGrade+8, count)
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
		"PL-CUR-G5-188": "shape_figure",
		"PL-CUR-G5-189": "shape_figure",
		"PL-CUR-G5-197": "angle_figure",
		"PL-CUR-G5-205": "rectangle_grid",
		"PL-CUR-G5-215": "angle_figure",
		"PL-CUR-G5-224": "rectangle_grid",
		"PL-CUR-G5-242": "bar_chart",
	}
	count, challenges := 0, 0
	quadWording := map[string]CuratedQuestion{}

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
		if q.Code == "PL-CUR-G5-188" || q.Code == "PL-CUR-G5-189" {
			if q.Diagram == nil || q.Diagram.Type != "shape_figure" {
				t.Errorf("%s must use a shape_figure cube diagram", q.Code)
			} else {
				shape, _ := q.Diagram.Params["shape"].(string)
				label, _ := q.Diagram.Params["label"].(string)
				if shape != "cube" || strings.TrimSpace(label) == "" {
					t.Errorf("%s must have shape=cube and a non-empty edge label, got shape=%q label=%q", q.Code, shape, label)
				}
			}
		}
		if q.Code == "PL-CUR-G5-191" || q.Code == "PL-CUR-G5-192" {
			quadWording[q.Code] = q
			if !strings.Contains(strings.ToLower(q.Stem.EN), "most specific name") {
				t.Errorf("%s EN stem must ask for \"most specific name\", got %q", q.Code, q.Stem.EN)
			}
			if !strings.Contains(strings.ToLower(q.SolutionText.EN), "most specific name") {
				t.Errorf("%s EN solution must explain \"most specific name\", got %q", q.Code, q.SolutionText.EN)
			}
			if !strings.Contains(strings.ToLower(q.Stem.ID), "nama paling spesifik") {
				t.Errorf("%s ID stem must ask for \"nama paling spesifik\", got %q", q.Code, q.Stem.ID)
			}
			if !strings.Contains(strings.ToLower(q.SolutionText.ID), "nama paling spesifik") {
				t.Errorf("%s ID solution must explain \"nama paling spesifik\", got %q", q.Code, q.SolutionText.ID)
			}
		}
		if q.Diagram != nil {
			diagramTypes[q.Diagram.Type] = true
			checkG5Diagram(t, q)
		}
	}
	for _, code := range []string{"PL-CUR-G5-191", "PL-CUR-G5-192"} {
		if _, ok := quadWording[code]; !ok {
			t.Errorf("missing expected quadrilateral question %s", code)
		}
	}
	for _, relCSV := range []string{
		filepath.Join("content", "questions", "review", "g5-curated-review.csv"),
		filepath.Join("content", "questions", "review", "all-g1-g6-curated-review.csv"),
	} {
		records, err := readCSVRecords(filepath.Join(root, relCSV))
		if err != nil {
			t.Fatalf("readCSVRecords(%s): %v", relCSV, err)
		}
		matched := map[string]bool{}
		for _, rec := range records {
			code := rec["code"]
			want, ok := quadWording[code]
			if !ok {
				continue
			}
			matched[code] = true
			if rec["stem_en"] != want.Stem.EN || rec["stem_id"] != want.Stem.ID ||
				rec["solution_en"] != want.SolutionText.EN || rec["solution_id"] != want.SolutionText.ID {
				t.Errorf("%s row %s does not match committed pack stem/solution", relCSV, code)
			}
		}
		for _, code := range []string{"PL-CUR-G5-191", "PL-CUR-G5-192"} {
			if !matched[code] {
				t.Errorf("%s missing row %s", relCSV, code)
			}
		}
	}
	if count != TargetPerGrade+2 || len(levels) != 29 {
		t.Errorf("G5 has %d questions and %d skills", count, len(levels))
	}
	for skill, found := range levels {
		if skill == "data-mean-total" || skill == "data-mean-add-value" {
			continue
		}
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
	if pack.BilingualQaSignedOff != (pack.Summary.ByQaStatus[QAApproved] == len(pack.Questions)) {
		t.Fatal("sign-off must match approved item count")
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

		switch q.Code {
		case "PL-CUR-G6-261", "PL-CUR-G6-262", "PL-CUR-G6-263":
			if q.QaStatus != QAPendingHuman || q.QaReviewer != "" || q.QaReviewedAt != "" {
				t.Errorf("%s must stay PENDING_HUMAN_QA awaiting human review", q.Code)
			}
		default:
			if q.QaStatus != QAApproved || q.QaReviewer == "" || q.QaReviewedAt == "" {
				t.Errorf("%s missing approval metadata", q.Code)
			}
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

	if count != TargetPerGrade+3 {
		t.Errorf("expected %d Grade 6 questions, got %d", TargetPerGrade+3, count)
	}
	if len(g6Skills) != 36 {
		t.Errorf("expected 36 Grade 6 skills in curriculum, got %d", len(g6Skills))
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
