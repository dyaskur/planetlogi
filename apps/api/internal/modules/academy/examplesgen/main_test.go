package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"testing"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
)

const (
	repoRootDir      = "../../../../../.."
	repoManifestPath = "../../../../../../content/academy/g1-g6-lessons.json"
	repoExamplesDir  = "../../../../../../apps/web/src/routes/$locale/academy/examples/data"
)

func loadRepoManifest(t *testing.T) []byte {
	t.Helper()
	// Only skip when truly running in a standalone apps/api checkout outside CI.
	if os.Getenv("CI") != "true" {
		if _, err := os.Stat(filepath.Join(repoRootDir, "content")); errors.Is(err, os.ErrNotExist) {
			t.Skip("content directory not present in standalone apps/api checkout")
		}
	}
	raw, err := os.ReadFile(repoManifestPath)
	if err != nil {
		t.Fatalf("read manifest %s: %v", repoManifestPath, err)
	}
	return raw
}

func TestGenerateRealManifestIsDeterministicAndFresh(t *testing.T) {
	manifestRaw := loadRepoManifest(t)
	supplementalRaw, err := os.ReadFile("supplemental_examples.json")
	if err != nil {
		t.Fatalf("read supplemental_examples.json: %v", err)
	}

	first, err := generate(manifestRaw, supplementalRaw, GeneratorOptions{})
	if err != nil {
		t.Fatalf("first generate failed: %v", err)
	}
	second, err := generate(manifestRaw, supplementalRaw, GeneratorOptions{})
	if err != nil {
		t.Fatalf("second generate failed: %v", err)
	}

	raw1, _ := json.Marshal(first)
	raw2, _ := json.Marshal(second)
	if !bytes.Equal(raw1, raw2) {
		t.Fatal("generator output is not deterministic across repeated runs")
	}

	if first.Manifest.Total < 172 {
		t.Fatalf("expected at least 172 lessons, got %d", first.Manifest.Total)
	}
	if first.Manifest.BySrc["supplemental"] != 7 {
		t.Fatalf("expected 7 supplemental examples (6 tiny pools + g3-fr-l4), got %d", first.Manifest.BySrc["supplemental"])
	}
	if first.Manifest.PendingSupplementalCount != 7 {
		t.Fatalf("expected 7 pending supplemental examples, got %d", first.Manifest.PendingSupplementalCount)
	}
	pending := first.Manifest.PendingSupplementalLessons
	if len(pending) != 7 || !sort.StringsAreSorted(pending) {
		t.Fatalf("expected 7 sorted pending supplemental lessons, got %v", pending)
	}

	// Ensure committed generated files match freshly generated output byte-for-byte.
	if os.Getenv("CI") != "true" {
		if _, err := os.Stat(filepath.Join(repoRootDir, "apps", "web")); errors.Is(err, os.ErrNotExist) {
			t.Skip("apps/web directory not present in standalone apps/api checkout")
		}
	}
	for _, loc := range []string{"en", "id"} {
		for g := 1; g <= 6; g++ {
			wantBytes, err := marshalJSON(first.Bundles[loc][g])
			if err != nil {
				t.Fatal(err)
			}
			target := filepath.Join(repoExamplesDir, loc, fmt.Sprintf("g%d.json", g))
			gotBytes, err := os.ReadFile(target)
			if err != nil {
				t.Fatalf("read committed bundle %s: %v", target, err)
			}
			if !bytes.Equal(wantBytes, gotBytes) {
				t.Fatalf("%s is stale; run `make academy-examples-generate`", target)
			}
		}
	}
	wantManifest, err := marshalJSON(first.Manifest)
	if err != nil {
		t.Fatal(err)
	}
	manifestTarget := filepath.Join(repoExamplesDir, "manifest.json")
	gotManifest, err := os.ReadFile(manifestTarget)
	if err != nil {
		t.Fatalf("read committed manifest %s: %v", manifestTarget, err)
	}
	if !bytes.Equal(wantManifest, gotManifest) {
		t.Fatalf("%s is stale; run `make academy-examples-generate`", manifestTarget)
	}
}

func TestGenerateRejectsMissingSupplementalForTinyPool(t *testing.T) {
	mini := `{
		"version": "1.0.0",
		"topics": [{
			"code": "g2-shapes",
			"grade": 2,
			"ageBand": "7-9",
			"lessons": [{
				"code": "g2-ms-l4",
				"ageBand": "7-9",
				"templateCode": "g2_3d_shapes_faces",
				"skillCode": "geo-3d-shapes-faces",
				"translations": {"en": "3D Shapes", "id": "Bangun Ruang"},
				"storyVideo": {"en": "Story", "id": "Cerita"},
				"conceptVideo": {"en": "Concept", "id": "Konsep"}
			}]
		}]
	}`
	emptySupplemental := `{"version":"1.0.0","examples":{}}`
	_, err := generate([]byte(mini), []byte(emptySupplemental), GeneratorOptions{})
	if err == nil || !strings.Contains(err.Error(), "no supplemental example provided") {
		t.Fatalf("expected tiny pool error, got: %v", err)
	}
}

func TestGenerateRejectsDiagrammedNumericCollision(t *testing.T) {
	// Capture an actual live drill from g6-ch-l5 (diagrammed single_numeric with Parts populated).
	liveSeed := seedForLessonQuestion("g6-ch-l5", 1)
	liveEN, ok := mathengine.GenerateByCode("g6_quarter_circle_area", liveSeed, "en")
	if !ok {
		t.Fatal("failed to generate live g6-ch-l5 drill")
	}
	liveID, ok := mathengine.GenerateByCode("g6_quarter_circle_area", liveSeed, "id")
	if !ok {
		t.Fatal("failed to generate live g6-ch-l5 ID drill")
	}
	diagJSON, _ := json.Marshal(liveEN.Question.Diagram)

	mini := `{
		"version": "1.0.0",
		"topics": [{
			"code": "g6-circles",
			"grade": 6,
			"ageBand": "11-12",
			"lessons": [{
				"code": "g6-ch-l5",
				"ageBand": "11-12",
				"templateCode": "g6_quarter_circle_area",
				"skillCode": "geo-quarter-circle-area",
				"translations": {"en": "Quarter Circle", "id": "Seperempat Lingkaran"},
				"storyVideo": {"en": "Story", "id": "Cerita"},
				"conceptVideo": {"en": "Concept", "id": "Konsep"}
			}]
		}]
	}`
	colliding := fmt.Sprintf(`{
		"version": "1.0.0",
		"examples": {
			"g6-ch-l5": {
				"note": "regression test diagrammed numeric collision",
				"stem": {"en": %q, "id": %q},
				"conceptSummary": {"en": "Quarter circle area.", "id": "Luas seperempat lingkaran."},
				"hints": {"en": ["Hint"], "id": ["Petunjuk"]},
				"diagram": %s,
				"steps": [{"text": {"en": "Step.", "id": "Langkah."}}],
				"answer": {"en": "154 cm²", "id": "154 cm²"},
				"recap": {"en": "Recap.", "id": "Ringkasan."}
			}
		}
	}`, liveEN.Question.Stem, liveID.Question.Stem, string(diagJSON))

	_, err := generate([]byte(mini), []byte(colliding), GeneratorOptions{})
	if err == nil || !strings.Contains(err.Error(), "collides with a live drill problem") {
		t.Fatalf("expected diagrammed numeric collision error, got: %v", err)
	}
}

func TestGenerateRejectsMCQStemAndAnswerLeak(t *testing.T) {
	mini := `{
		"version": "1.0.0",
		"topics": [{
			"code": "g3-fractions",
			"grade": 3,
			"ageBand": "8-10",
			"lessons": [{
				"code": "g3-fr-l4",
				"ageBand": "8-10",
				"templateCode": "g3_compare_unlike_frac_mcq",
				"skillCode": "frac-compare-unlike",
				"translations": {"en": "Compare Fractions", "id": "Bandingkan Pecahan"},
				"storyVideo": {"en": "Story", "id": "Cerita"},
				"conceptVideo": {"en": "Concept", "id": "Konsep"}
			}]
		}]
	}`
	leaking := `{
		"version": "1.0.0",
		"examples": {
			"g3-fr-l4": {
				"note": "regression test MCQ answer leak with altered distractor",
				"stem": {
					"en": "Which of the following fractions is the greatest?",
					"id": "Pecahan manakah yang nilainya paling besar?"
				},
				"conceptSummary": {"en": "Compare with 1/2.", "id": "Bandingkan dengan 1/2."},
				"hints": {"en": ["Hint"], "id": ["Petunjuk"]},
				"options": [
					{"key": "A", "en": "1/7", "id": "1/7"},
					{"key": "B", "en": "1/4", "id": "1/4"},
					{"key": "C", "en": "1/3", "id": "1/3"},
					{"key": "D", "en": "3/4", "id": "3/4"}
				],
				"steps": [{"text": {"en": "Compare against 1/2.", "id": "Bandingkan dengan 1/2."}}],
				"answer": {"en": "D. 3/4", "id": "D. 3/4"},
				"recap": {"en": "Recap.", "id": "Ringkasan."}
			}
		}
	}`
	_, err := generate([]byte(mini), []byte(leaking), GeneratorOptions{})
	if err == nil || !strings.Contains(err.Error(), "leaks a live drill stem and answer") {
		t.Fatalf("expected MCQ stem+answer leak error, got: %v", err)
	}
}

func TestLocalizationHelpers(t *testing.T) {
	if got := formatLocalizedNumber("4.9", "id"); got != "4,9" {
		t.Fatalf("expected 4,9 got %q", got)
	}
	if got := formatLocalizedNumber("1386", "id"); got != "1.386" {
		t.Fatalf("expected 1.386 got %q", got)
	}
	if got := formatLocalizedNumber("1386", "en"); got != "1,386" {
		t.Fatalf("expected 1,386 got %q", got)
	}
	if got := joinValueWithAffix("", "124", "°"); got != "124°" {
		t.Fatalf("expected 124° got %q", got)
	}
	// Must preserve 3-digit thousands separators in ID prose while converting short decimals.
	if got := toDecimalLocale("5.544 ÷ 4 = 1.386 cm² dan 2.3 + 2.6 = 4.9 km", "id"); got != "5.544 ÷ 4 = 1.386 cm² dan 2,3 + 2,6 = 4,9 km" {
		t.Fatalf("unexpected mixed locale formatting: %q", got)
	}
	if got := localizeStepText("13:15 − 11:00 = 2h 15m", "id"); got != "13:15 − 11:00 = 2 jam 15 menit" {
		t.Fatalf("expected localized hour/minute duration, got %q", got)
	}
}

func TestGeneratedStepsAreReadable(t *testing.T) {
	supplementalRaw, err := os.ReadFile("supplemental_examples.json")
	if err != nil {
		t.Fatal(err)
	}
	out, err := generate(loadRepoManifest(t), supplementalRaw, GeneratorOptions{})
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct{ locale, lesson, want string }{
		{"en", "g2-fr-l1", "There are 4 shaded parts out of 5 equal parts, so the fraction is 4/5."},
		{"id", "g2-fr-l1", "Ada 4 bagian yang diarsir dari 5 bagian sama besar, sehingga pecahannya 4/5."},
		{"id", "g3-md-l1", "51 ÷ 4 = 12 sisa 3 (4 × 12 + 3 = 51)"},
		{"id", "g3-ap-l3", "Lebar = 48 ÷ 12 = 4 m → Keliling = 2 × (12 + 4) = 32 m"},
		{"id", "g4-fm-l3", "Angka 4 berada pada tempat ratusan: 4 × 100 = 400."},
		{"en", "g4-fm-l3", "The digit 4 is in the hundreds place: 4 × 100 = 400."},
		{"id", "g4-fm-l1", "Kelipatan 6: 6, 12, 18. Kelipatan 9: 9, 18. Kelipatan persekutuan terkecil (KPK) = 18."},
		{"id", "g3-mt-l1", "13:15 − 11:00 = 2 jam 15 menit"},
	} {
		grade := int(tc.lesson[1] - '0')
		if got := out.Bundles[tc.locale][grade].Examples[tc.lesson].Steps[0].Text; got != tc.want {
			t.Errorf("%s %s: got %q, want %q", tc.locale, tc.lesson, got, tc.want)
		}
	}
	if got := out.Bundles["id"][6].Examples["g6-sm-l4"].Answer; !strings.HasSuffix(got, "km/jam") {
		t.Errorf("g6-sm-l4 ID answer keeps an English unit: %q", got)
	}
}

func TestShadedFractionStepShowsSimplification(t *testing.T) {
	for seed := int64(1); seed <= 200; seed++ {
		prob, ok := mathengine.GenerateByCode("g2_fraction_shaded", seed, "en")
		if !ok {
			t.Fatal("g2_fraction_shaded not registered")
		}
		num, den := prob.Question.Diagram.Params["numerator"], prob.Question.Diagram.Params["denominator"]
		answer := prob.Solution.CorrectAnswers["numerator"] + "/" + prob.Solution.CorrectAnswers["denominator"]
		got := enrichSteps("g2-fr-l1", "en", prob, []WorkedExampleStep{{Text: "x"}})[0].Text
		if !strings.Contains(got, fmt.Sprintf("%v/%v", num, den)) || !strings.HasSuffix(got, answer+".") {
			t.Fatalf("seed %d: %q must show %v/%v and end with %s", seed, got, num, den, answer)
		}
	}
}

func TestBrokenFormattingIsRejected(t *testing.T) {
	dto := WorkedExampleDTO{Steps: []WorkedExampleStep{{Text: "There are <nil> shaded parts"}}}
	if brokenFormatting(dto) == "" {
		t.Fatal("expected <nil> to be rejected")
	}
	if got := brokenFormatting(WorkedExampleDTO{Answer: "88%"}); got != "" {
		t.Fatalf("plain percentage rejected: %q", got)
	}
}

func TestBorrowingLessonExampleNeedsBorrowing(t *testing.T) {
	for _, tc := range []struct {
		a, b int
		want bool
	}{{469, 140, false}, {432, 157, true}, {500, 499, true}, {305, 5, false}} {
		if got := needsRegrouping(tc.a, tc.b); got != tc.want {
			t.Errorf("needsRegrouping(%d, %d) = %v, want %v", tc.a, tc.b, got, tc.want)
		}
	}
}

func TestEnrichStepsGuardsMissingDiagramParams(t *testing.T) {
	missing := &mathengine.DiagramSpec{Type: "clock", Params: map[string]any{}}
	for _, tc := range []struct{ lesson, locale string }{
		{"g1-mm-l1", "en"},
		{"g2-tm-l2", "id"},
		{"g1-sh-l2", "en"},
		{"g2-fr-l1", "id"},
	} {
		prob := mathengine.GeneratedProblem{Question: mathengine.RenderedQuestion{Diagram: missing}}
		got := enrichSteps(tc.lesson, tc.locale, prob, []WorkedExampleStep{{Text: "keep me"}})[0].Text
		if got != "keep me" {
			t.Errorf("%s %s: missing diagram params rewrote step to %q", tc.locale, tc.lesson, got)
		}
	}
}

func TestClockFiveMinuteEnrichmentHandlesZeroMinutes(t *testing.T) {
	prob := mathengine.GeneratedProblem{Question: mathengine.RenderedQuestion{
		Diagram: &mathengine.DiagramSpec{Type: "clock", Params: map[string]any{"hour": 3, "minute": 0}},
	}}
	for _, locale := range []string{"en", "id"} {
		got := enrichSteps("g2-tm-l2", locale, prob, []WorkedExampleStep{{Text: "x"}})[0].Text
		if strings.Contains(got, "× 5 = 00") {
			t.Errorf("%s: zero minutes multiplies by 5: %q", locale, got)
		}
		if !strings.Contains(got, "3:00") {
			t.Errorf("%s: zero minutes step missing 3:00: %q", locale, got)
		}
	}
}

func TestMCQCorrectLabelKeepsDecimalAnswers(t *testing.T) {
	opts := []WorkedExampleOption{{Key: "A", Label: "0.5"}, {Key: "B", Label: "0.05"}}
	if got := supplementalMCQCorrectLabel("0.5", opts); got != "0.5" {
		t.Errorf("decimal answer without key prefix: got %q, want %q", got, "0.5")
	}
	if got := supplementalMCQCorrectLabel("A. 0.5", opts); got != "0.5" {
		t.Errorf("keyed decimal answer: got %q, want %q", got, "0.5")
	}
}

func TestRequireApprovedSupplementalFlag(t *testing.T) {
	mini := `{
		"version": "1.0.0",
		"topics": [{
			"code": "g1-whole-numbers-1",
			"grade": 1,
			"ageBand": "6-8",
			"lessons": [{
				"code": "g1-wn-l1",
				"ageBand": "6-8",
				"templateCode": "g1_add_within_20",
				"skillCode": "num-add-within-20",
				"translations": {"en": "Add Within 20", "id": "Penjumlahan sampai 20"},
				"storyVideo": {"en": "Story", "id": "Cerita"},
				"conceptVideo": {"en": "Concept", "id": "Konsep"}
			}]
		}]
	}`
	supplementalWithStatus := func(status string) []byte {
		return []byte(fmt.Sprintf(`{
			"version": "1.0.0",
			"examples": {
				"g1-wn-l1": {
					"reviewStatus": %q,
					"stem": {"en": "Reviewed sample: what is 2 + 3?", "id": "Contoh ditinjau: berapa 2 + 3?"},
					"conceptSummary": {"en": "Add two small numbers together.", "id": "Jumlahkan dua bilangan kecil."},
					"hints": {"en": ["Count on from 2."], "id": ["Hitung maju dari 2."]},
					"steps": [{"text": {"en": "2 + 3 = 5", "id": "2 + 3 = 5"}}],
					"answer": {"en": "5", "id": "5"},
					"recap": {"en": "Try another addition.", "id": "Coba penjumlahan lain."}
				}
			}
		}`, status))
	}

	if _, err := generate([]byte(mini), supplementalWithStatus("pending"), GeneratorOptions{RequireApprovedSupplemental: true}); err == nil ||
		!strings.Contains(err.Error(), "g1-wn-l1") || !strings.Contains(err.Error(), "approved") {
		t.Fatalf("expected pending supplemental rejection listing g1-wn-l1, got: %v", err)
	}

	approved, err := generate([]byte(mini), supplementalWithStatus("approved"), GeneratorOptions{RequireApprovedSupplemental: true})
	if err != nil {
		t.Fatalf("expected approved supplemental to pass, got: %v", err)
	}
	if approved.Manifest.PendingSupplementalCount != 0 || len(approved.Manifest.PendingSupplementalLessons) != 0 {
		t.Fatalf("approved supplemental should not be pending, got count=%d lessons=%v", approved.Manifest.PendingSupplementalCount, approved.Manifest.PendingSupplementalLessons)
	}

	mathengineOnly, err := generate([]byte(mini), []byte(`{"version":"1.0.0","examples":{}}`), GeneratorOptions{RequireApprovedSupplemental: true})
	if err != nil {
		t.Fatalf("normal mathengine examples must not be rejected, got: %v", err)
	}
	if got := mathengineOnly.Bundles["en"][1].Examples["g1-wn-l1"].Source; got != "mathengine" {
		t.Fatalf("expected mathengine source, got %q", got)
	}
}

func TestEquilateralTriangleFoldWording(t *testing.T) {
	supplementalRaw, err := os.ReadFile("supplemental_examples.json")
	if err != nil {
		t.Fatal(err)
	}
	out, err := generate(loadRepoManifest(t), supplementalRaw, GeneratorOptions{})
	if err != nil {
		t.Fatal(err)
	}
	wants := map[string]struct{ hint, step, contains, absent string }{
		"en": {
			hint:     "Fold along the straight line from each corner to the midpoint of the opposite side.",
			step:     "Fold along the line from each of the 3 vertices to the midpoint of the opposite side so both halves match exactly.",
			contains: "along the line",
			absent:   "onto the midpoint",
		},
		"id": {
			hint:     "Lipat sepanjang garis lurus dari setiap titik sudut ke titik tengah sisi di hadapannya.",
			step:     "Lipat sepanjang garis dari setiap 3 titik sudut ke titik tengah sisi di hadapannya sehingga kedua belahan saling menutupi sempurna.",
			contains: "sepanjang garis",
			absent:   "dilipat tepat ke titik tengah",
		},
	}
	for _, locale := range []string{"en", "id"} {
		ex := out.Bundles[locale][4].Examples["g4-ga-l2"]
		if len(ex.Hints) == 0 || ex.Hints[0] != wants[locale].hint {
			t.Errorf("%s g4-ga-l2 hint = %v, want %q", locale, ex.Hints, wants[locale].hint)
		}
		if len(ex.Steps) == 0 || ex.Steps[0].Text != wants[locale].step {
			t.Errorf("%s g4-ga-l2 step = %v, want %q", locale, ex.Steps, wants[locale].step)
		}
		all := strings.Join(append([]string{strings.Join(ex.Hints, "\n")}, stepTexts(ex.Steps)...), "\n")
		if !strings.Contains(all, wants[locale].contains) {
			t.Errorf("%s g4-ga-l2 must contain %q, got %q", locale, wants[locale].contains, all)
		}
		if strings.Contains(all, wants[locale].absent) {
			t.Errorf("%s g4-ga-l2 must not contain %q, got %q", locale, wants[locale].absent, all)
		}
	}
}

func stepTexts(steps []WorkedExampleStep) []string {
	out := make([]string, len(steps))
	for i, st := range steps {
		out[i] = st.Text
	}
	return out
}

func TestTrapeziumWorkedExampleAnglePlacement(t *testing.T) {
	supplementalRaw, err := os.ReadFile("supplemental_examples.json")
	if err != nil {
		t.Fatal(err)
	}
	out, err := generate(loadRepoManifest(t), supplementalRaw, GeneratorOptions{})
	if err != nil {
		t.Fatal(err)
	}
	for _, locale := range []string{"en", "id"} {
		ex := out.Bundles[locale][6].Examples["g6-gvc-l2"]
		if ex.Diagram == nil || ex.Diagram.Type != "quad_angle_figure" {
			t.Fatalf("%s g6-gvc-l2 missing quad_angle_figure diagram: %#v", locale, ex.Diagram)
		}
		angles, ok := ex.Diagram.Params["angles"].([]any)
		if !ok || len(angles) != 4 {
			t.Fatalf("%s g6-gvc-l2 angles = %#v", locale, ex.Diagram.Params["angles"])
		}
		if angles[0] != "?" || angles[1] != "" || angles[3] != "" {
			t.Fatalf("%s g6-gvc-l2 expected ?, empty, given, empty; got %#v", locale, angles)
		}
		given, ok := angles[2].(string)
		if !ok || given == "" || !strings.HasSuffix(given, "°") {
			t.Fatalf("%s g6-gvc-l2 angles[2] should be non-empty degree value, got %#v", locale, angles[2])
		}
	}
}
