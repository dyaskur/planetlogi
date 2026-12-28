package main

import (
	"bytes"
	"encoding/csv"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
)

var utf8BOM = []byte{0xEF, 0xBB, 0xBF}

// invalidClockTime matches clock text whose minute part is 60 or more: HH:MM
// anywhere, and the Indonesian HH.MM form after "pukul" or "sampai" (the dot is
// only read as a time there, so a decimal such as 0.85 is left alone).
var invalidClockTime = regexp.MustCompile(`(?i)\b\d{1,2}:[6-9]\d\b|\b(?:pukul|sampai)\s+\d{1,2}\.[6-9]\d\b`)

// clockLabelEN and invalidClockLabelID cover option labels, where the
// Indonesian time stands alone (07.35) next to an English time (7:35).
var (
	clockLabelEN        = regexp.MustCompile(`^\d{1,2}:\d{2}( [AP]M)?$`)
	invalidClockLabelID = regexp.MustCompile(`^\d{1,2}[.:][6-9]\d$`)
)

func main() {
	if len(os.Args) < 2 {
		fmt.Fprintln(os.Stderr, "usage: curatedpack <generate|sync-csv|status> [--root path] [--file csv] [--sign-off] [--force]")
		os.Exit(1)
	}
	sub := os.Args[1]
	fs := flag.NewFlagSet(sub, flag.ExitOnError)
	rootFlag := fs.String("root", "", "repository root path (auto-detected if empty)")
	fileFlag := fs.String("file", "", "single CSV file to sync; only the sheets of its grades are rewritten (default: all g1..g6 review CSVs)")
	signOffFlag := fs.Bool("sign-off", false, "set bilingualQaSignedOff=true when 100% of items are APPROVED with reviewer")
	forceFlag := fs.Bool("force", false, "allow generate to overwrite an existing committed curated pack")
	_ = fs.Parse(os.Args[2:])

	root, err := resolveRoot(*rootFlag)
	if err != nil {
		fmt.Fprintf(os.Stderr, "error: %v\n", err)
		os.Exit(1)
	}

	switch sub {
	case "generate":
		pack, err := runGenerate(root, *forceFlag)
		if err != nil {
			fmt.Fprintf(os.Stderr, "generate failed: %v\n", err)
			os.Exit(1)
		}
		printStatus(pack)
	case "sync-csv":
		pack, err := syncAndWrite(root, *fileFlag, *signOffFlag, time.Now().UTC())
		if err != nil {
			fmt.Fprintf(os.Stderr, "sync-csv failed: %v\n", err)
			os.Exit(1)
		}
		printStatus(pack)
	case "status":
		pack, err := readPack(root)
		if err != nil {
			fmt.Fprintf(os.Stderr, "status failed: %v\n", err)
			os.Exit(1)
		}
		printStatus(pack)
	default:
		fmt.Fprintf(os.Stderr, "unknown subcommand %q (expected generate, sync-csv, or status)\n", sub)
		os.Exit(1)
	}
}

func runGenerate(root string, force bool) (CuratedPack, error) {
	packPath := filepath.Join(root, "content", "questions", "g1-g6-curated-pack.json")
	if !force {
		if _, err := os.Stat(packPath); err == nil {
			return CuratedPack{}, fmt.Errorf(
				"refusing to overwrite existing curated pack at %s without --force; edit content/questions/review/*.csv and run curatedpack sync-csv to preserve reviewed wording, or pass --force only to bootstrap from scratch",
				packPath,
			)
		} else if !errors.Is(err, os.ErrNotExist) {
			return CuratedPack{}, fmt.Errorf("stat curated pack: %w", err)
		}
	}
	pack, err := buildPack(root)
	if err != nil {
		return CuratedPack{}, err
	}
	if err := writePackAndCSVs(root, pack); err != nil {
		return CuratedPack{}, err
	}
	return pack, nil
}

func resolveRoot(explicit string) (string, error) {
	if explicit != "" {
		return filepath.Abs(explicit)
	}
	dir, err := os.Getwd()
	if err != nil {
		return "", err
	}
	for {
		marker := filepath.Join(dir, "content", "curricula", "g1-g6-curricula.json")
		if _, statErr := os.Stat(marker); statErr == nil {
			return dir, nil
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			return "", errors.New("could not auto-detect repository root containing content/curricula/g1-g6-curricula.json")
		}
		dir = parent
	}
}

func loadCurriculum(root string) (curriculumDoc, map[string]mathengine.LocaleText, map[string]int, error) {
	raw, err := os.ReadFile(filepath.Join(root, "content", "curricula", "g1-g6-curricula.json"))
	if err != nil {
		return curriculumDoc{}, nil, nil, fmt.Errorf("read curricula: %w", err)
	}
	var doc curriculumDoc
	if err := json.Unmarshal(raw, &doc); err != nil {
		return curriculumDoc{}, nil, nil, fmt.Errorf("parse curricula: %w", err)
	}
	topicNames := make(map[string]mathengine.LocaleText, len(doc.Topics))
	topicOrders := make(map[string]int, len(doc.Topics))
	for _, t := range doc.Topics {
		topicNames[t.Code] = t.Translations
		topicOrders[t.Code] = t.Order
	}
	return doc, topicNames, topicOrders, nil
}

func buildPack(root string) (CuratedPack, error) {
	doc, topicNames, topicOrders, err := loadCurriculum(root)
	if err != nil {
		return CuratedPack{}, err
	}

	templatesByCode := make(map[string]mathengine.TemplateMeta)
	templatesBySkill := make(map[string][]mathengine.TemplateMeta)
	for _, tmpl := range mathengine.Registry() {
		templatesByCode[tmpl.Code] = tmpl
		templatesBySkill[tmpl.SkillCode] = append(templatesBySkill[tmpl.SkillCode], tmpl)
	}

	// Group skills by grade, sorted deterministically by (topicOrder, skillCode).
	skillsByGrade := make(map[int][]curriculumSkill)
	skillMap := make(map[string]curriculumSkill, len(doc.Skills))
	for _, s := range doc.Skills {
		skillsByGrade[s.Grade] = append(skillsByGrade[s.Grade], s)
		skillMap[s.Code] = s
	}
	for g := 1; g <= 6; g++ {
		sort.Slice(skillsByGrade[g], func(i, j int) bool {
			oi := topicOrders[skillsByGrade[g][i].TopicCode]
			oj := topicOrders[skillsByGrade[g][j].TopicCode]
			if oi != oj {
				return oi < oj
			}
			return skillsByGrade[g][i].Code < skillsByGrade[g][j].Code
		})
	}

	// Gather all original bilingual story questions keyed by skillCode.
	storyBySkill := make(map[string][]CuratedQuestion)
	for _, sq := range generateAllStoryQuestions() {
		sk, ok := skillMap[sq.SkillCode]
		if !ok {
			return CuratedPack{}, fmt.Errorf("story question references unknown skillCode %q", sq.SkillCode)
		}
		if sq.Grade != sk.Grade {
			return CuratedPack{}, fmt.Errorf("story question for skill %q has grade %d, expected %d", sq.SkillCode, sq.Grade, sk.Grade)
		}
		if sq.Difficulty < 1 || sq.Difficulty > 5 {
			return CuratedPack{}, fmt.Errorf("story question for skill %q has invalid difficulty %d", sq.SkillCode, sq.Difficulty)
		}
		sq.TopicCode = sk.TopicCode
		sq.TopicName = topicNames[sk.TopicCode]
		sq.SkillName = sk.Translations
		sq.Curricula = append([]string(nil), sk.Curricula...)
		sq.Category = sk.Category
		if sq.HeuristicCode == "" {
			sq.HeuristicCode = sk.HeuristicCode
		}
		sq.Source = SourceStoryCurated
		sq.QaStatus = QAPendingHuman
		storyBySkill[sq.SkillCode] = append(storyBySkill[sq.SkillCode], sq)
	}

	usedEN := make(map[string]bool, TargetTotal)
	usedID := make(map[string]bool, TargetTotal)
	allQuestions := make([]CuratedQuestion, 0, TargetTotal)

	for g := 1; g <= 6; g++ {
		skills := skillsByGrade[g]
		if len(skills) == 0 {
			return CuratedPack{}, fmt.Errorf("grade %d has no skills", g)
		}

		storyPool := make(map[string][]CuratedQuestion, len(skills))
		tplPool := make(map[string][]CuratedQuestion, len(skills))

		for _, sk := range skills {
			storyPool[sk.Code] = storyBySkill[sk.Code]

			// Build verified TEMPLATE_CURATED candidates using deterministic seeds.
			tmpls := templatesBySkill[sk.Code]
			if sk.TemplateCode != "" {
				if t, ok := templatesByCode[sk.TemplateCode]; ok {
					found := false
					for _, existing := range tmpls {
						if existing.Code == t.Code {
							found = true
							break
						}
					}
					if !found {
						tmpls = append([]mathengine.TemplateMeta{t}, tmpls...)
					}
				}
			}
			// Keep up to 16 distinct verified template variants per skill to keep generation fast.
			const maxTplPerSkill = 16
			localEN := make(map[string]bool)
			localID := make(map[string]bool)
			for _, tmpl := range tmpls {
				for seed := int64(1); seed <= 500 && len(tplPool[sk.Code]) < maxTplPerSkill; seed++ {
					cand, ok := buildVerifiedTemplateQuestion(tmpl, sk, topicNames[sk.TopicCode], seed)
					if !ok {
						continue
					}
					normEN := normalizeStem(cand.Stem.EN)
					normID := normalizeStem(cand.Stem.ID)
					if localEN[normEN] || localID[normID] {
						continue
					}
					localEN[normEN] = true
					localID[normID] = true
					tplPool[sk.Code] = append(tplPool[sk.Code], cand)
				}
			}
		}

		// Track per-skill cursors and selected counts.
		storyIdx := make(map[string]int, len(skills))
		tplIdx := make(map[string]int, len(skills))
		selectedCount := make(map[string]int, len(skills))
		gradeSelected := make([]CuratedQuestion, 0, TargetPerGrade)

		tryTake := func(skCode string, preferStory bool) bool {
			orders := []bool{true, false}
			if !preferStory {
				orders = []bool{false, true}
			}
			for _, useStory := range orders {
				if useStory {
					pool := storyPool[skCode]
					for storyIdx[skCode] < len(pool) {
						cand := pool[storyIdx[skCode]]
						storyIdx[skCode]++
						nEN := normalizeStem(cand.Stem.EN)
						nID := normalizeStem(cand.Stem.ID)
						if usedEN[nEN] || usedID[nID] {
							continue
						}
						usedEN[nEN] = true
						usedID[nID] = true
						gradeSelected = append(gradeSelected, cand)
						selectedCount[skCode]++
						return true
					}
				} else {
					pool := tplPool[skCode]
					for tplIdx[skCode] < len(pool) {
						cand := pool[tplIdx[skCode]]
						tplIdx[skCode]++
						nEN := normalizeStem(cand.Stem.EN)
						nID := normalizeStem(cand.Stem.ID)
						if usedEN[nEN] || usedID[nID] {
							continue
						}
						usedEN[nEN] = true
						usedID[nID] = true
						gradeSelected = append(gradeSelected, cand)
						selectedCount[skCode]++
						return true
					}
				}
			}
			return false
		}

		// Pass 1: Guarantee zero empty skills and at least 5 items per skill where available.
		const minPerSkill = 5
		for round := 0; round < minPerSkill; round++ {
			for _, sk := range skills {
				if selectedCount[sk.Code] >= minPerSkill {
					continue
				}
				// Favor STORY_CURATED on rounds 0, 1, 2, 4 for rich word-problem coverage.
				preferStory := round != 2
				tryTake(sk.Code, preferStory)
			}
		}

		for _, sk := range skills {
			if selectedCount[sk.Code] < 4 {
				return CuratedPack{}, fmt.Errorf("skill %s (G%d) only yielded %d unique questions (minimum 4)", sk.Code, g, selectedCount[sk.Code])
			}
		}

		// Pass 2: Round-robin across all skills in grade g until hitting TargetPerGrade exactly.
		round := 0
		for len(gradeSelected) < TargetPerGrade {
			added := false
			for _, sk := range skills {
				if len(gradeSelected) >= TargetPerGrade {
					break
				}
				preferStory := (round % 2) == 0
				if tryTake(sk.Code, preferStory) {
					added = true
				}
			}
			if !added {
				return CuratedPack{}, fmt.Errorf("grade %d exhausted unique questions at %d/%d", g, len(gradeSelected), TargetPerGrade)
			}
			round++
		}

		// Deterministic ordering within each grade.
		sort.Slice(gradeSelected, func(i, j int) bool {
			oi := topicOrders[gradeSelected[i].TopicCode]
			oj := topicOrders[gradeSelected[j].TopicCode]
			if oi != oj {
				return oi < oj
			}
			if gradeSelected[i].SkillCode != gradeSelected[j].SkillCode {
				return gradeSelected[i].SkillCode < gradeSelected[j].SkillCode
			}
			if gradeSelected[i].Difficulty != gradeSelected[j].Difficulty {
				return gradeSelected[i].Difficulty < gradeSelected[j].Difficulty
			}
			if gradeSelected[i].Source != gradeSelected[j].Source {
				return gradeSelected[i].Source < gradeSelected[j].Source
			}
			return gradeSelected[i].Stem.EN < gradeSelected[j].Stem.EN
		})

		for i := range gradeSelected {
			gradeSelected[i].Code = fmt.Sprintf("PL-CUR-G%d-%03d", g, i+1)
			gradeSelected[i].QaStatus = QAPendingHuman
			gradeSelected[i].QaReviewer = ""
			gradeSelected[i].QaReviewedAt = ""
			gradeSelected[i].QaNotes = ""
		}

		allQuestions = append(allQuestions, gradeSelected...)
	}

	pack := CuratedPack{
		Version:              "2.0.0",
		Brand:                "PlanetLogi",
		Scope:                "Grades 1-6 Elementary Mathematics Curated Static Bank (Bilingual EN & ID)",
		BilingualQaSignedOff: false,
		Questions:            allQuestions,
	}
	pack.Summary = computeStats(pack.Questions, len(doc.Skills), skillMap)

	if err := validatePack(pack, skillMap, false); err != nil {
		return CuratedPack{}, err
	}
	return pack, nil
}

func buildVerifiedTemplateQuestion(
	tmpl mathengine.TemplateMeta,
	sk curriculumSkill,
	topicName mathengine.LocaleText,
	seed int64,
) (CuratedQuestion, bool) {
	probEN, okEN := mathengine.GenerateByCode(tmpl.Code, seed, "en")
	probID, okID := mathengine.GenerateByCode(tmpl.Code, seed, "id")
	if !okEN || !okID {
		return CuratedQuestion{}, false
	}
	if probEN.Question.InputType != probID.Question.InputType {
		return CuratedQuestion{}, false
	}
	// Avoid duplicating diagram-less ambiguous prompts when a template strictly needs an image.
	ansEN := formatAnswer(probEN.Solution.CorrectAnswers)
	ansID := formatAnswer(probID.Solution.CorrectAnswers)
	if ansEN == "" || ansEN != ansID {
		return CuratedQuestion{}, false
	}
	if strings.TrimSpace(probEN.Question.Stem) == "" || strings.TrimSpace(probID.Question.Stem) == "" {
		return CuratedQuestion{}, false
	}

	// Self-verify both EN and ID answers with the authoritative server grader.
	if !mathengine.Grade(probEN, probEN.Solution.CorrectAnswers).IsCorrect {
		return CuratedQuestion{}, false
	}
	if !mathengine.Grade(probID, probID.Solution.CorrectAnswers).IsCorrect {
		return CuratedQuestion{}, false
	}

	// Verify question diagram does not leak numeric answer fields on known patterns.
	if diagramLeaksAnswer(probEN.Question.Diagram, ansEN) || diagramLeaksAnswer(probID.Question.Diagram, ansID) {
		return CuratedQuestion{}, false
	}

	var opts []CuratedOption
	var ansDisplay *mathengine.LocaleText
	if probEN.Question.InputType == mathengine.InputMCQ {
		if len(probEN.Question.Options) < 2 || len(probEN.Question.Options) != len(probID.Question.Options) {
			return CuratedQuestion{}, false
		}
		opts = make([]CuratedOption, 0, len(probEN.Question.Options))
		foundAns := false
		for i := range probEN.Question.Options {
			oe := probEN.Question.Options[i]
			oi := probID.Question.Options[i]
			if oe.Key != oi.Key || strings.TrimSpace(oe.Label) == "" || strings.TrimSpace(oi.Label) == "" {
				return CuratedQuestion{}, false
			}
			labelEN := strings.ReplaceAll(strings.TrimSpace(oe.Label), " | ", " / ")
			labelID := strings.ReplaceAll(strings.TrimSpace(oi.Label), " | ", " / ")
			opts = append(opts, CuratedOption{
				ID:    oe.Key,
				Label: mathengine.LocaleText{EN: labelEN, ID: labelID},
			})
			if oe.Key == ansEN {
				foundAns = true
				ansDisplay = &mathengine.LocaleText{EN: labelEN, ID: labelID}
			}
		}
		if !foundAns {
			return CuratedQuestion{}, false
		}
	}

	hintEN := firstNonEmpty(probEN.Question.Hints, "Read the question carefully and solve step by step.")
	hintID := firstNonEmpty(probID.Question.Hints, "Baca soal dengan teliti lalu selesaikan langkah demi langkah.")
	solEN := joinSteps(probEN.Solution.Steps)
	solID := joinSteps(probID.Solution.Steps)
	if solEN == "" || solID == "" {
		return CuratedQuestion{}, false
	}

	diff := sk.Difficulty
	if diff < 1 || diff > 5 {
		diff = tmpl.Difficulty
	}
	if diff < 1 || diff > 5 {
		diff = 2
	}

	return CuratedQuestion{
		Grade:         sk.Grade,
		TopicCode:     sk.TopicCode,
		TopicName:     topicName,
		SkillCode:     sk.Code,
		SkillName:     sk.Translations,
		Curricula:     append([]string(nil), sk.Curricula...),
		Category:      sk.Category,
		HeuristicCode: firstStr(sk.HeuristicCode, tmpl.HeuristicCode),
		Difficulty:    diff,
		InputType:     string(probEN.Question.InputType),
		Stem: mathengine.LocaleText{
			EN: strings.TrimSpace(probEN.Question.Stem),
			ID: strings.TrimSpace(probID.Question.Stem),
		},
		Options:       opts,
		Answer:        ansEN,
		AnswerDisplay: ansDisplay,
		Hint: mathengine.LocaleText{
			EN: strings.TrimSpace(hintEN),
			ID: strings.TrimSpace(hintID),
		},
		SolutionText: mathengine.LocaleText{
			EN: solEN,
			ID: solID,
		},
		Diagram:      probEN.Question.Diagram,
		DiagramNote:  summarizeDiagram(probEN.Question.Diagram),
		Source:       SourceTemplateCurated,
		TemplateCode: tmpl.Code,
		QaStatus:     QAPendingHuman,
	}, true
}

func diagramLeaksAnswer(d *mathengine.DiagramSpec, ans string) bool {
	if d == nil || ans == "" {
		return false
	}
	if d.Type == "number_line" {
		if end, ok := d.Params["end"]; ok && fmt.Sprintf("%v", end) == ans {
			return true
		}
	}
	if d.Type == "bar_model" {
		if bars, ok := d.Params["bars"].([]map[string]any); ok {
			hasUnknown := false
			for _, b := range bars {
				if fmt.Sprintf("%v", b["value"]) == "?" {
					hasUnknown = true
				}
			}
			if !hasUnknown && len(bars) > 0 {
				return true
			}
		}
	}
	return false
}

func firstNonEmpty(items []string, fallback string) string {
	for _, s := range items {
		if strings.TrimSpace(s) != "" {
			return strings.TrimSpace(s)
		}
	}
	return fallback
}

func firstStr(a, b string) string {
	if strings.TrimSpace(a) != "" {
		return a
	}
	return b
}

func joinSteps(steps []mathengine.SolutionStep) string {
	parts := make([]string, 0, len(steps))
	for _, st := range steps {
		txt := strings.TrimSpace(st.Text)
		if txt != "" {
			parts = append(parts, txt)
		}
	}
	return strings.Join(parts, " ")
}

func computeStats(questions []CuratedQuestion, totalSkills int, skillMap map[string]curriculumSkill) CuratedPackStats {
	byGrade := map[string]int{"1": 0, "2": 0, "3": 0, "4": 0, "5": 0, "6": 0}
	bySource := map[string]int{SourceStoryCurated: 0, SourceTemplateCurated: 0}
	byQa := map[string]int{QAPendingHuman: 0, QAApproved: 0, QANeedsEdit: 0, QARejected: 0}
	seenSkills := make(map[string]bool, totalSkills)

	for _, q := range questions {
		byGrade[strconv.Itoa(q.Grade)]++
		bySource[q.Source]++
		byQa[q.QaStatus]++
		if _, ok := skillMap[q.SkillCode]; ok {
			seenSkills[q.SkillCode] = true
		}
	}
	empty := totalSkills - len(seenSkills)
	if empty < 0 {
		empty = 0
	}
	return CuratedPackStats{
		TotalQuestions: len(questions),
		ByGrade:        byGrade,
		BySource:       bySource,
		UniqueSkills:   len(seenSkills),
		TotalSkills:    totalSkills,
		EmptySkills:    empty,
		ByQaStatus:     byQa,
	}
}

func validatePack(pack CuratedPack, skillMap map[string]curriculumSkill, requireApproved bool) error {
	if len(pack.Questions) == 0 {
		return errors.New("curated pack has 0 questions")
	}
	seenCodes := make(map[string]bool, len(pack.Questions))
	seenEN := make(map[string]bool, len(pack.Questions))
	seenID := make(map[string]bool, len(pack.Questions))
	seenSkills := make(map[string]bool, len(skillMap))

	for i, q := range pack.Questions {
		if q.Code == "" {
			return fmt.Errorf("question[%d] has empty code", i)
		}
		if seenCodes[q.Code] {
			return fmt.Errorf("duplicate question code %q", q.Code)
		}
		seenCodes[q.Code] = true

		sk, ok := skillMap[q.SkillCode]
		if !ok {
			return fmt.Errorf("question %s references unknown skill %q", q.Code, q.SkillCode)
		}
		if q.Grade != sk.Grade {
			return fmt.Errorf("question %s grade %d does not match skill %s grade %d", q.Code, q.Grade, sk.Code, sk.Grade)
		}
		seenSkills[q.SkillCode] = true

		if q.Difficulty < 1 || q.Difficulty > 5 {
			return fmt.Errorf("question %s has invalid difficulty %d", q.Code, q.Difficulty)
		}
		if !validQAStatuses[q.QaStatus] {
			return fmt.Errorf("question %s has invalid qaStatus %q", q.Code, q.QaStatus)
		}
		if strings.TrimSpace(q.Stem.EN) == "" || strings.TrimSpace(q.Stem.ID) == "" {
			return fmt.Errorf("question %s has empty en/id stem", q.Code)
		}
		if strings.TrimSpace(q.SolutionText.EN) == "" || strings.TrimSpace(q.SolutionText.ID) == "" {
			return fmt.Errorf("question %s has empty en/id solutionText", q.Code)
		}
		if strings.TrimSpace(q.Hint.EN) == "" || strings.TrimSpace(q.Hint.ID) == "" {
			return fmt.Errorf("question %s has empty en/id hint", q.Code)
		}
		if strings.TrimSpace(q.Answer) == "" {
			return fmt.Errorf("question %s has empty answer", q.Code)
		}
		nEN := normalizeStem(q.Stem.EN)
		nID := normalizeStem(q.Stem.ID)
		if seenEN[nEN] {
			return fmt.Errorf("question %s duplicates EN stem: %q", q.Code, q.Stem.EN)
		}
		if seenID[nID] {
			return fmt.Errorf("question %s duplicates ID stem: %q", q.Code, q.Stem.ID)
		}
		seenEN[nEN] = true
		seenID[nID] = true

		if q.InputType == string(mathengine.InputMCQ) {
			if len(q.Options) < 2 {
				return fmt.Errorf("MCQ question %s requires at least 2 options", q.Code)
			}
			validOpt := false
			for _, o := range q.Options {
				if strings.TrimSpace(o.ID) == "" || strings.TrimSpace(o.Label.EN) == "" || strings.TrimSpace(o.Label.ID) == "" {
					return fmt.Errorf("MCQ question %s has incomplete option %+v", q.Code, o)
				}
				if o.ID == q.Answer {
					validOpt = true
				}
			}
			if !validOpt {
				return fmt.Errorf("MCQ question %s answer %q does not match any option ID", q.Code, q.Answer)
			}
		}

		// Clock-time sanity: no generated text may contain an invalid
		// time such as 4:60 or 16.60 (minutes must carry into the hour).
		for _, txt := range []string{q.Stem.EN, q.Stem.ID, q.Hint.EN, q.Hint.ID, q.SolutionText.EN, q.SolutionText.ID} {
			if invalidClockTime.MatchString(txt) {
				return fmt.Errorf("question %s contains an invalid clock time in %q", q.Code, txt)
			}
		}
		for _, o := range q.Options {
			if invalidClockTime.MatchString(o.Label.EN) || invalidClockTime.MatchString(o.Label.ID) ||
				(clockLabelEN.MatchString(o.Label.EN) && invalidClockLabelID.MatchString(o.Label.ID)) {
				return fmt.Errorf("question %s contains an invalid clock time in an option label", q.Code)
			}
		}

		// Brand hygiene check.
		allText := strings.Join([]string{
			q.Stem.EN, q.Stem.ID, q.Hint.EN, q.Hint.ID, q.SolutionText.EN, q.SolutionText.ID, q.QaNotes,
		}, " ")
		if containsForbiddenBrand(allText) {
			return fmt.Errorf("question %s contains a forbidden external brand token", q.Code)
		}

		if requireApproved {
			if q.QaStatus != QAApproved {
				return fmt.Errorf("cannot sign off: question %s has qaStatus=%s (expected APPROVED)", q.Code, q.QaStatus)
			}
			if strings.TrimSpace(q.QaReviewer) == "" {
				return fmt.Errorf("cannot sign off: question %s is APPROVED without qaReviewer", q.Code)
			}
		}
	}

	if len(seenSkills) < len(skillMap) {
		var missing []string
		for code := range skillMap {
			if !seenSkills[code] {
				missing = append(missing, code)
			}
		}
		sort.Strings(missing)
		return fmt.Errorf("missing curated coverage for %d skill(s): %s", len(missing), strings.Join(missing, ", "))
	}
	return nil
}

func readPack(root string) (CuratedPack, error) {
	raw, err := os.ReadFile(filepath.Join(root, "content", "questions", "g1-g6-curated-pack.json"))
	if err != nil {
		return CuratedPack{}, err
	}
	var pack CuratedPack
	if err := json.Unmarshal(raw, &pack); err != nil {
		return CuratedPack{}, err
	}
	return pack, nil
}

var allGrades = []int{1, 2, 3, 4, 5, 6}

// writePackAndCSVs writes the pack JSON, every grade sheet and the combined sheet.
func writePackAndCSVs(root string, pack CuratedPack) error {
	return writePackAndGradeCSVs(root, pack, allGrades)
}

// writePackAndGradeCSVs writes the pack JSON, the sheets of the given grades and
// the combined sheet. Other grade sheets stay as they are on disk.
func writePackAndGradeCSVs(root string, pack CuratedPack, grades []int) error {
	qDir := filepath.Join(root, "content", "questions")
	rDir := filepath.Join(qDir, "review")
	if err := os.MkdirAll(rDir, 0o755); err != nil {
		return err
	}
	data, err := json.MarshalIndent(pack, "", "  ")
	if err != nil {
		return err
	}
	data = append(data, '\n')
	if err := os.WriteFile(filepath.Join(qDir, "g1-g6-curated-pack.json"), data, 0o644); err != nil {
		return err
	}

	byGrade := make(map[int][]CuratedQuestion, 6)
	for _, q := range pack.Questions {
		byGrade[q.Grade] = append(byGrade[q.Grade], q)
	}
	for _, g := range grades {
		if err := writeCSVFile(filepath.Join(rDir, fmt.Sprintf("g%d-curated-review.csv", g)), byGrade[g]); err != nil {
			return err
		}
	}
	return writeCSVFile(filepath.Join(rDir, "all-g1-g6-curated-review.csv"), pack.Questions)
}

func writeCSVFile(path string, rows []CuratedQuestion) error {
	var buf bytes.Buffer
	buf.Write(utf8BOM)
	w := csv.NewWriter(&buf)
	if err := w.Write(csvHeader); err != nil {
		return err
	}
	for _, q := range rows {
		dispEN, dispID := "", ""
		if q.AnswerDisplay != nil {
			dispEN = q.AnswerDisplay.EN
			dispID = q.AnswerDisplay.ID
		}
		rec := []string{
			q.Code,
			strconv.Itoa(q.Grade),
			q.TopicCode,
			q.TopicName.EN,
			q.TopicName.ID,
			q.SkillCode,
			q.SkillName.EN,
			q.SkillName.ID,
			strconv.Itoa(q.Difficulty),
			q.InputType,
			q.Source,
			q.Stem.EN,
			q.Stem.ID,
			formatOptions(q.Options, "en"),
			formatOptions(q.Options, "id"),
			q.Answer,
			dispEN,
			dispID,
			q.Hint.EN,
			q.Hint.ID,
			q.SolutionText.EN,
			q.SolutionText.ID,
			q.DiagramNote,
			q.QaStatus,
			q.QaReviewer,
			q.QaReviewedAt,
			q.QaNotes,
		}
		if err := w.Write(rec); err != nil {
			return err
		}
	}
	w.Flush()
	if err := w.Error(); err != nil {
		return err
	}
	return os.WriteFile(path, buf.Bytes(), 0o644)
}

func readCSVRecords(path string) ([]map[string]string, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	raw = bytes.TrimPrefix(raw, utf8BOM)
	r := csv.NewReader(bytes.NewReader(raw))
	r.FieldsPerRecord = -1
	all, err := r.ReadAll()
	if err != nil {
		return nil, fmt.Errorf("parse %s: %w", path, err)
	}
	if len(all) == 0 {
		return nil, fmt.Errorf("empty CSV %s", path)
	}
	header := all[0]
	for i := range header {
		header[i] = strings.TrimSpace(header[i])
	}
	out := make([]map[string]string, 0, len(all)-1)
	for rowIdx := 1; rowIdx < len(all); rowIdx++ {
		rec := all[rowIdx]
		if len(rec) != len(header) {
			return nil, fmt.Errorf("%s row %d has %d columns, expected %d", path, rowIdx+1, len(rec), len(header))
		}
		m := make(map[string]string, len(header))
		for i, col := range header {
			m[col] = rec[i]
		}
		out = append(out, m)
	}
	return out, nil
}

func syncFromCSVs(root, singleFile string, signOff bool, now time.Time) (CuratedPack, error) {
	doc, _, _, err := loadCurriculum(root)
	if err != nil {
		return CuratedPack{}, err
	}
	skillMap := make(map[string]curriculumSkill, len(doc.Skills))
	for _, s := range doc.Skills {
		skillMap[s.Code] = s
	}

	pack, err := readPack(root)
	if err != nil {
		return CuratedPack{}, err
	}
	idxByCode := make(map[string]int, len(pack.Questions))
	for i, q := range pack.Questions {
		idxByCode[q.Code] = i
	}

	var csvPaths []string
	if singleFile != "" {
		csvPaths = []string{singleFile}
	} else {
		for g := 1; g <= 6; g++ {
			csvPaths = append(csvPaths, filepath.Join(root, "content", "questions", "review", fmt.Sprintf("g%d-curated-review.csv", g)))
		}
	}

	for _, p := range csvPaths {
		records, err := readCSVRecords(p)
		if err != nil {
			return CuratedPack{}, err
		}
		for _, rec := range records {
			code := strings.TrimSpace(rec["code"])
			idx, ok := idxByCode[code]
			if !ok {
				return CuratedPack{}, fmt.Errorf("%s references unknown question code %q", p, code)
			}
			q := &pack.Questions[idx]

			diffStr := strings.TrimSpace(rec["difficulty"])
			if diffStr != "" {
				diff, err := strconv.Atoi(diffStr)
				if err != nil || diff < 1 || diff > 5 {
					return CuratedPack{}, fmt.Errorf("%s %s has invalid difficulty %q", p, code, diffStr)
				}
				q.Difficulty = diff
			}
			q.Stem.EN = strings.TrimSpace(rec["stem_en"])
			q.Stem.ID = strings.TrimSpace(rec["stem_id"])
			q.Hint.EN = strings.TrimSpace(rec["hint_en"])
			q.Hint.ID = strings.TrimSpace(rec["hint_id"])
			q.SolutionText.EN = strings.TrimSpace(rec["solution_en"])
			q.SolutionText.ID = strings.TrimSpace(rec["solution_id"])
			q.Answer = strings.TrimSpace(rec["answer"])

			opts, err := parseOptions(rec["options_en"], rec["options_id"])
			if err != nil {
				return CuratedPack{}, fmt.Errorf("%s %s: %w", p, code, err)
			}
			if len(opts) > 0 || q.InputType == string(mathengine.InputMCQ) {
				q.Options = opts
			}
			dispEN := strings.TrimSpace(rec["answer_display_en"])
			dispID := strings.TrimSpace(rec["answer_display_id"])
			if q.InputType == string(mathengine.InputMCQ) {
				for _, o := range q.Options {
					if o.ID == q.Answer {
						q.AnswerDisplay = &mathengine.LocaleText{EN: o.Label.EN, ID: o.Label.ID}
						break
					}
				}
			} else if dispEN != "" || dispID != "" {
				q.AnswerDisplay = &mathengine.LocaleText{EN: dispEN, ID: dispID}
			} else {
				q.AnswerDisplay = nil
			}

			status := strings.ToUpper(strings.TrimSpace(rec["qa_status"]))
			if status == "" {
				status = QAPendingHuman
			}
			if !validQAStatuses[status] {
				return CuratedPack{}, fmt.Errorf("%s %s has invalid qa_status %q", p, code, status)
			}
			q.QaStatus = status
			q.QaReviewer = strings.TrimSpace(rec["qa_reviewer"])
			reviewedAt := strings.TrimSpace(rec["qa_reviewed_at"])
			if status == QAPendingHuman {
				q.QaReviewedAt = reviewedAt
			} else if reviewedAt == "" {
				q.QaReviewedAt = now.UTC().Format(time.RFC3339)
			} else {
				q.QaReviewedAt = reviewedAt
			}
			q.QaNotes = strings.TrimSpace(rec["qa_notes"])
		}
	}

	pack.Summary = computeStats(pack.Questions, len(doc.Skills), skillMap)
	if err := validatePack(pack, skillMap, signOff); err != nil {
		return CuratedPack{}, err
	}
	pack.BilingualQaSignedOff = signOff
	return pack, nil
}

// syncAndWrite applies the review sheets to the pack and writes the result. With
// a single file, only the sheets of the grades in that file are rewritten, so
// edits in other sheets that nobody has synced yet are not lost.
func syncAndWrite(root, singleFile string, signOff bool, now time.Time) (CuratedPack, error) {
	pack, err := syncFromCSVs(root, singleFile, signOff, now)
	if err != nil {
		return CuratedPack{}, err
	}
	grades := allGrades
	if singleFile != "" {
		if grades, err = gradesInCSV(singleFile, pack); err != nil {
			return CuratedPack{}, err
		}
	}
	if err := writePackAndGradeCSVs(root, pack, grades); err != nil {
		return CuratedPack{}, fmt.Errorf("write: %w", err)
	}
	return pack, nil
}

// gradesInCSV lists the grades of the questions in a sheet. It looks each code up
// in the pack, since the sheet's own grade column is not synced.
func gradesInCSV(path string, pack CuratedPack) ([]int, error) {
	records, err := readCSVRecords(path)
	if err != nil {
		return nil, err
	}
	inFile := make(map[string]bool, len(records))
	for _, rec := range records {
		inFile[strings.TrimSpace(rec["code"])] = true
	}
	var grades []int
	for _, q := range pack.Questions {
		if inFile[q.Code] && !slices.Contains(grades, q.Grade) {
			grades = append(grades, q.Grade)
		}
	}
	return grades, nil
}

func printStatus(pack CuratedPack) {
	s := pack.Summary
	fmt.Printf("PlanetLogi Curated Pack v%s\n", pack.Version)
	fmt.Printf("  Total questions: %d\n", s.TotalQuestions)
	fmt.Printf("  By grade: G1=%d G2=%d G3=%d G4=%d G5=%d G6=%d\n",
		s.ByGrade["1"], s.ByGrade["2"], s.ByGrade["3"], s.ByGrade["4"], s.ByGrade["5"], s.ByGrade["6"])
	fmt.Printf("  By source: STORY_CURATED=%d TEMPLATE_CURATED=%d\n",
		s.BySource[SourceStoryCurated], s.BySource[SourceTemplateCurated])
	fmt.Printf("  Skills covered: %d/%d (empty=%d)\n", s.UniqueSkills, s.TotalSkills, s.EmptySkills)
	fmt.Printf("  QA status: PENDING_HUMAN_QA=%d APPROVED=%d NEEDS_EDIT=%d REJECTED=%d\n",
		s.ByQaStatus[QAPendingHuman], s.ByQaStatus[QAApproved], s.ByQaStatus[QANeedsEdit], s.ByQaStatus[QARejected])
	fmt.Printf("  bilingualQaSignedOff: %v\n", pack.BilingualQaSignedOff)
}
