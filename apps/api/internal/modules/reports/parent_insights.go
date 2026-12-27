package reports

import (
	"context"
	"fmt"
	"log/slog"
	"sort"
	"strings"
	"time"

	"github.com/dyaskur/planetlogi/apps/api/internal/modules/academy"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/training"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/timewindow"
)

const (
	maxPrioritySkills   = 3
	maxUnattemptedItems = 3
	documentedSampleMin = 10
)

// ActivityKind identifies the reusable home-activity category mapped to a skill.
type ActivityKind string

const (
	ActivityPictureGraph  ActivityKind = "PICTURE_GRAPH"
	ActivityDataChart     ActivityKind = "DATA_CHART"
	ActivityAverage       ActivityKind = "AVERAGE"
	ActivityLength        ActivityKind = "LENGTH"
	ActivityMassVolume    ActivityKind = "MASS_VOLUME"
	ActivityTime          ActivityKind = "TIME"
	ActivityMoney         ActivityKind = "MONEY"
	ActivityAreaPerimeter ActivityKind = "AREA_PERIMETER"
	ActivityNumberSense   ActivityKind = "NUMBER_SENSE"
	ActivityArithmetic    ActivityKind = "ARITHMETIC"
	ActivityFractions     ActivityKind = "FRACTIONS"
	ActivityDecimalsPct   ActivityKind = "DECIMALS_PERCENT"
	ActivityGeneric       ActivityKind = "GENERIC"
)

// PriorityReason classifies why a practiced skill appears in parent insights.
// Never-attempted skills are never placed in PrioritySkills.
type PriorityReason string

const (
	ReasonWeakBeginning  PriorityReason = "WEAK_BEGINNING"
	ReasonSparseEvidence PriorityReason = "SPARSE_EVIDENCE"
	ReasonNeedsReinforce PriorityReason = "NEEDS_REINFORCE"
)

// InsightsStatus summarizes the child's current practice evidence state.
type InsightsStatus string

const (
	InsightsStatusNoHistory      InsightsStatus = "NO_HISTORY"
	InsightsStatusSparseEvidence InsightsStatus = "SPARSE_EVIDENCE"
	InsightsStatusNeedsSupport   InsightsStatus = "NEEDS_SUPPORT"
	InsightsStatusAllMastered    InsightsStatus = "ALL_MASTERED"
)

type PrioritySkillInsight struct {
	SkillCode        string                   `json:"skillCode"`
	SkillName        string                   `json:"skillName"`
	TopicCode        string                   `json:"topicCode"`
	TopicName        string                   `json:"topicName"`
	Grade            int                      `json:"grade"`
	ProficiencyTier  training.ProficiencyTier `json:"proficiencyTier"`
	ProficiencyPct   *int                     `json:"proficiencyPct"`
	AttemptsCount    int                      `json:"attemptsCount"`
	CorrectCount     int                      `json:"correctCount"`
	SampleTarget     int                      `json:"sampleTarget"`
	LastPracticedAt  string                   `json:"lastPracticedAt,omitempty" doc:"Last practice date (YYYY-MM-DD in student timezone) when available"`
	PriorityReason   PriorityReason           `json:"priorityReason"`
	ExplanationKey   string                   `json:"explanationKey"`
	Explanation      string                   `json:"explanation"`
	ActivityKind     ActivityKind             `json:"activityKind"`
	ActivityKey      string                   `json:"activityKey"`
	HomeActivity     string                   `json:"homeActivity"`
	LessonCode       string                   `json:"lessonCode,omitempty"`
	LessonTitle      string                   `json:"lessonTitle,omitempty"`
	LessonTopicTitle string                   `json:"lessonTopicTitle,omitempty"`
	LessonGrade      int                      `json:"lessonGrade,omitempty"`
}

type UnattemptedSkillPreview struct {
	SkillCode        string       `json:"skillCode"`
	SkillName        string       `json:"skillName"`
	TopicCode        string       `json:"topicCode"`
	TopicName        string       `json:"topicName"`
	Grade            int          `json:"grade"`
	ProficiencyPct   *int         `json:"proficiencyPct"`
	ActivityKind     ActivityKind `json:"activityKind"`
	ActivityKey      string       `json:"activityKey"`
	HomeActivity     string       `json:"homeActivity"`
	LessonCode       string       `json:"lessonCode,omitempty"`
	LessonTitle      string       `json:"lessonTitle,omitempty"`
	LessonTopicTitle string       `json:"lessonTopicTitle,omitempty"`
}

type ParentSkillInsights struct {
	StudentID            string                    `json:"studentId"`
	StudentName          string                    `json:"studentName"`
	Grade                int                       `json:"grade"`
	Locale               string                    `json:"locale"`
	Curriculum           string                    `json:"curriculum"`
	GeneratedAt          string                    `json:"generatedAt"`
	Status               InsightsStatus            `json:"status"`
	AttemptedSkillsCount int                       `json:"attemptedSkillsCount"`
	WeakSkillsCount      int                       `json:"weakSkillsCount"`
	SparseSkillsCount    int                       `json:"sparseSkillsCount"`
	MasteredSkillsCount  int                       `json:"masteredSkillsCount"`
	UnattemptedCount     int                       `json:"unattemptedCount"`
	PrioritySkills       []PrioritySkillInsight    `json:"prioritySkills"`
	NeverAttempted       []UnattemptedSkillPreview `json:"neverAttempted"`
}

// loadLastPracticedDates reads per-skill last-updated timestamps strictly for
// the authorized target student when PostgreSQL is configured.
func (h *Handler) loadLastPracticedDates(ctx context.Context, studentID string) (map[string]time.Time, error) {
	if h.pool == nil || !reqguard.IsUUID(studentID) {
		return nil, nil
	}
	rows, err := h.pool.Query(ctx, `
		SELECT skill_code, updated_at
		FROM training_skill_stats
		WHERE student_id = $1::uuid AND recent_window_count > 0
	`, studentID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make(map[string]time.Time)
	for rows.Next() {
		var code string
		var ts time.Time
		if err := rows.Scan(&code, &ts); err != nil {
			return nil, err
		}
		out[code] = ts
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

// classifyActivityKind maps canonical skill and topic codes to a reusable,
// age-appropriate home activity category, falling back to ActivityGeneric.
func classifyActivityKind(skillCode, topicCode string) ActivityKind {
	sk := strings.ToLower(strings.TrimSpace(skillCode))
	tp := strings.ToLower(strings.TrimSpace(topicCode))

	switch {
	case strings.Contains(sk, "pictograph"):
		return ActivityPictureGraph
	case strings.HasPrefix(sk, "data-average"):
		return ActivityAverage
	case strings.HasPrefix(sk, "data-bar-chart"),
		strings.HasPrefix(sk, "data-pie-chart"),
		strings.HasPrefix(sk, "data-probability"):
		return ActivityDataChart
	case strings.HasPrefix(sk, "measure-length"), strings.HasPrefix(sk, "measure-km-m"):
		return ActivityLength
	case strings.HasPrefix(sk, "measure-mass"),
		strings.HasPrefix(sk, "measure-volume"),
		strings.HasPrefix(sk, "measure-l-ml"),
		strings.HasPrefix(sk, "rate-volume-time"):
		return ActivityMassVolume
	case strings.HasPrefix(sk, "measure-clock"),
		strings.HasPrefix(sk, "measure-elapsed"),
		strings.HasPrefix(sk, "measure-24h"):
		return ActivityTime
	case strings.HasPrefix(sk, "measure-money"):
		return ActivityMoney
	case strings.HasPrefix(sk, "geo-area"),
		strings.HasPrefix(sk, "geo-perimeter"),
		strings.HasPrefix(sk, "geo-composite"),
		strings.HasPrefix(sk, "geo-triangle-area"),
		strings.HasPrefix(sk, "geo-volume"),
		strings.HasPrefix(sk, "geo-cube"),
		strings.HasPrefix(sk, "geo-circle"),
		strings.HasPrefix(sk, "geo-quarter"),
		strings.HasPrefix(sk, "geo-semicircle"):
		return ActivityAreaPerimeter
	case strings.HasPrefix(sk, "frac-"):
		return ActivityFractions
	case strings.HasPrefix(sk, "dec-"),
		strings.HasPrefix(sk, "pct-"),
		strings.HasPrefix(sk, "ratio-"):
		return ActivityDecimalsPct
	case strings.HasPrefix(sk, "num-add"),
		strings.HasPrefix(sk, "num-sub"),
		strings.HasPrefix(sk, "num-mul"),
		strings.HasPrefix(sk, "num-div"),
		strings.HasPrefix(sk, "num-factors"):
		return ActivityArithmetic
	case strings.HasPrefix(sk, "num-"):
		return ActivityNumberSense
	}

	switch {
	case strings.Contains(tp, "graph"):
		return ActivityDataChart
	case strings.Contains(tp, "numbers"):
		return ActivityNumberSense
	case strings.Contains(tp, "add-sub"), strings.Contains(tp, "mul-div"), strings.Contains(tp, "whole-ops"):
		return ActivityArithmetic
	case strings.Contains(tp, "measurement"):
		return ActivityLength
	case strings.Contains(tp, "fractions"):
		return ActivityFractions
	case strings.Contains(tp, "decimals"), strings.Contains(tp, "percentage"), strings.Contains(tp, "ratio"):
		return ActivityDecimalsPct
	case strings.Contains(tp, "area"), strings.Contains(tp, "volume"), strings.Contains(tp, "circles"):
		return ActivityAreaPerimeter
	default:
		return ActivityGeneric
	}
}

func activityKeyForKind(kind ActivityKind) string {
	return "reports:parentInsights.activities." + string(kind)
}

func localizedHomeActivity(kind ActivityKind, locale string) string {
	if locale == "id" {
		switch kind {
		case ActivityPictureGraph:
			return "Kelompokkan buah, camilan, atau mainan di rumah menjadi beberapa baris. Tempel atau gambar 1 stiker per benda (atau 1 stiker = 2 benda untuk grafik berskala), lalu hitung dan bandingkan: mana yang terbanyak, tersedikit, dan berapa selisihnya?"
		case ActivityDataChart:
			return "Buat daftar sederhana pilihan warna atau buah favorit anggota keluarga. Gambar batang pendek dari hasil hitungan, lalu bandingkan batang tertinggi dan terpendek serta hitung selisihnya."
		case ActivityAverage:
			return "Catat satu angka harian selama 3–5 hari (misalnya menit membaca atau gelas air). Jumlahkan semuanya lalu bagi rata ke jumlah hari untuk menemukan nilai rata-ratanya."
		case ActivityLength:
			return "Ukur 3 benda di rumah dengan penggaris atau meteran (cm/m). Urutkan dari terpendek ke terpanjang, lalu cari selisih panjang antara dua benda."
		case ActivityMassVolume:
			return "Bandingkan 2–3 kemasan dapur (gram/kg) atau takar air dalam gelas ukur (ml/l). Tebak dulu mana yang lebih berat atau lebih banyak, lalu cek label atau garis ukurnya bersama."
		case ActivityTime:
			return "Gunakan jam dinding saat kegiatan harian (makan atau bersiap tidur). Baca waktu mulai bersama, lalu hitung maju untuk mengetahui waktu selesai atau lama menitnya."
		case ActivityMoney:
			return "Ajak bermain toko-tokoan memakai koin/uang kecil atau label harga sederhana. Jumlahkan harga 2 barang dan cari sisa kembaliannya tanpa terburu-buru."
		case ActivityAreaPerimeter:
			return "Ukur sisi meja atau sampul buku bersama. Hitung total panjang tepi untuk keliling, atau hitung banyak kotak satuan di dalamnya untuk luas (dan tumpukan balok untuk volume)."
		case ActivityNumberSense:
			return "Hitung benda sehari-hari (anak tangga, sendok, atau kaus kaki berpasangan). Kelompokkan per sepuluh dan satuan, lalu tanya mana yang lebih besar serta satu lebih/kurang."
		case ActivityArithmetic:
			return "Gunakan benda kecil seperti kacang kering atau sendok untuk memeragakan kelompok sama banyak, penjumlahan, atau pembagian rata. Minta anak menjelaskan langkahnya dengan kata-kata sendiri."
		case ActivityFractions:
			return "Lipat kertas atau potong buah/roti menjadi bagian yang sama besar. Sebutkan nama tiap bagian bersama, bandingkan mana yang lebih besar, dan gabungkan bagian yang sama."
		case ActivityDecimalsPct:
			return "Lihat label berat, panjang, atau diskon belanjaan di sekitar rumah. Baca angka desimal atau persennya keras-keras, lalu bandingkan sebagai bagian dari 10 atau 100."
		default:
			return "Pilih 1–2 soal singkat dari kehidupan sehari-hari tanpa batas waktu. Minta anak menceritakan masalahnya dengan kata-kata sendiri atau membuat sketsa sederhana sebelum menghitung."
		}
	}

	switch kind {
	case ActivityPictureGraph:
		return "Sort fruits, snacks, or toys into rows at home. Draw or place 1 sticker per item (or 1 sticker = 2 items for scaled graphs), then count and compare: which has the most, the fewest, and how many more?"
	case ActivityDataChart:
		return "Make a quick family tally of favorite fruits or colors. Sketch simple bars for each total, then compare the tallest and shortest bars and find the difference."
	case ActivityAverage:
		return "Track one small daily number for 3–5 days (such as reading minutes or cups of water). Add them together and share equally across the days to find the average."
	case ActivityLength:
		return "Measure 3 household items with a ruler or tape measure (cm/m). Line them up from shortest to longest and find the difference between two items."
	case ActivityMassVolume:
		return "Compare 2–3 kitchen packages (g/kg) or measuring cups of water (ml/l). Estimate which is heavier or holds more first, then check the label or cup markings together."
	case ActivityTime:
		return "Use a wall clock during a daily routine (snack or bedtime). Read the start time together, then count forward to find the end time or how many minutes passed."
	case ActivityMoney:
		return "Play a quick home shop using small coins or simple price labels. Add two items together and figure out the change without rushing."
	case ActivityAreaPerimeter:
		return "Measure or trace a book cover or tabletop. Count the distance around the edges for perimeter, or count unit squares inside for area (and stacked blocks for volume)."
	case ActivityNumberSense:
		return "Count everyday objects (stairs, spoons, or pairs of socks). Group them into tens and ones, then ask which number is larger and what is one more or one less."
	case ActivityArithmetic:
		return "Use small counters like dry beans or spoons to act out totals, equal groups, or fair sharing. Invite your child to explain each step out loud."
	case ActivityFractions:
		return "Fold a sheet of paper or slice a snack into equal parts. Name each share together, compare which piece is larger, and combine matching parts."
	case ActivityDecimalsPct:
		return "Spot decimals or percentages on grocery weights, measurements, or discount tags. Read them aloud together and compare them as parts of 10 or 100."
	default:
		return "Try 1–2 short everyday questions with no timer. Ask your child to retell the problem in their own words or sketch a quick drawing before solving."
	}
}

func explanationKeyForReason(reason PriorityReason) string {
	switch reason {
	case ReasonWeakBeginning:
		return "reports:parentInsights.explanations.WEAK_BEGINNING"
	case ReasonSparseEvidence:
		return "reports:parentInsights.explanations.SPARSE_EVIDENCE"
	default:
		return "reports:parentInsights.explanations.NEEDS_REINFORCE"
	}
}

func localizedExplanation(reason PriorityReason, attempts, correct, pct int, locale string) string {
	if locale == "id" {
		switch reason {
		case ReasonWeakBeginning:
			return fmt.Sprintf("Dari %d soal terbaru, %d dijawab benar (%d%%). Hasil ini berada pada tingkat Pemula (0–59%%, minimal %d soal), sehingga cocok ditemani aktivitas singkat tanpa tekanan.", attempts, correct, pct, documentedSampleMin)
		case ReasonSparseEvidence:
			return fmt.Sprintf("Baru ada %d dari %d soal yang dibutuhkan untuk membaca tingkat penguasaan secara lengkap (%d benar sejauh ini). Ini masih bukti awal, belum tentu tanda kesulitan.", attempts, documentedSampleMin, correct)
		default:
			return fmt.Sprintf("Dari %d soal terbaru, %d dijawab benar (%d%%). Sudah berada di tingkat Cakap (60–79%%); sedikit latihan ringan dapat membantu mencapai Mahir (80%%+).", attempts, correct, pct)
		}
	}

	switch reason {
	case ReasonWeakBeginning:
		return fmt.Sprintf("Across %d recent questions, %d were answered correctly (%d%%). That places this skill in the Beginning band (0–59%%, 10+ questions), making it a good fit for calm hands-on practice.", attempts, correct, pct)
	case ReasonSparseEvidence:
		return fmt.Sprintf("Only %d of the %d questions needed for a full proficiency band have been tried so far (%d correct). Treat this as early evidence, not a weakness.", attempts, documentedSampleMin, correct)
	default:
		return fmt.Sprintf("Across %d recent questions, %d were answered correctly (%d%%). That places this skill in the Competent band (60–79%%); a short real-world activity can help build toward Mastery (80%%+).", attempts, correct, pct)
	}
}

func priorityReasonRank(r PriorityReason) int {
	switch r {
	case ReasonWeakBeginning:
		return 0
	case ReasonSparseEvidence:
		return 1
	default:
		return 2
	}
}

// BuildParentSkillInsights builds read-only, evidence-based skill insights for
// a parent's authorized linked child. It never modifies student progress state
// and strictly separates never-attempted skills from weak performance.
func (h *Handler) BuildParentSkillInsights(ctx context.Context, actor auth.Principal, targetStudentID, curriculum string, grade int, locale string) (ParentSkillInsights, error) {
	locale = normalizeLocale(locale)
	curriculum = normalizeCurriculum(curriculum)

	meta, err := h.loadStudentMeta(ctx, actor, targetStudentID, grade)
	if err != nil {
		return ParentSkillInsights{}, err
	}
	queryGrade := grade
	if queryGrade < 0 || queryGrade > 6 {
		queryGrade = 0
	}
	if queryGrade == 0 && meta.grade >= 1 && meta.grade <= 6 {
		queryGrade = meta.grade
	}

	prof, err := h.BuildProficiencyContext(ctx, targetStudentID, curriculum, queryGrade, locale)
	if err != nil {
		return ParentSkillInsights{}, err
	}

	lastPracticed, err := h.loadLastPracticedDates(ctx, targetStudentID)
	if err != nil {
		return ParentSkillInsights{}, err
	}

	// Catalog-only lookup (empty studentID) so reading parent insights never
	// initializes or mutates a child's Space Academy progress state.
	lessonLookup, lookupErr := h.loadAcademyLookup(ctx, "", locale)
	if lookupErr != nil {
		slog.WarnContext(ctx, "load academy catalog for parent insights failed", "err", lookupErr)
		lessonLookup = make(map[string]academyLessonMeta)
	}

	type candidate struct {
		skill  training.SkillView
		reason PriorityReason
	}

	candidates := make([]candidate, 0)
	unattempted := make([]training.SkillView, 0)
	var attemptedCount, weakCount, sparseCount, masteredCount int

	for _, sk := range prof.Skills {
		if sk.AttemptsCount <= 0 {
			unattempted = append(unattempted, sk)
			continue
		}
		attemptedCount++
		switch sk.ProficiencyTier {
		case training.TierMastery:
			masteredCount++
		case training.TierBeginning:
			weakCount++
			candidates = append(candidates, candidate{skill: sk, reason: ReasonWeakBeginning})
		case training.TierCompetent:
			candidates = append(candidates, candidate{skill: sk, reason: ReasonNeedsReinforce})
		default:
			sparseCount++
			candidates = append(candidates, candidate{skill: sk, reason: ReasonSparseEvidence})
		}
	}

	sort.SliceStable(candidates, func(i, j int) bool {
		ri, rj := priorityReasonRank(candidates[i].reason), priorityReasonRank(candidates[j].reason)
		if ri != rj {
			return ri < rj
		}
		si, sj := candidates[i].skill, candidates[j].skill
		if candidates[i].reason == ReasonSparseEvidence {
			// Cross-multiply to avoid float rounding: lower early accuracy first.
			left := si.CorrectCount * sj.AttemptsCount
			right := sj.CorrectCount * si.AttemptsCount
			if left != right {
				return left < right
			}
			if si.AttemptsCount != sj.AttemptsCount {
				return si.AttemptsCount > sj.AttemptsCount
			}
		} else if si.ProficiencyPct != sj.ProficiencyPct {
			return si.ProficiencyPct < sj.ProficiencyPct
		}
		if si.Grade != sj.Grade {
			return si.Grade < sj.Grade
		}
		return si.Code < sj.Code
	})

	prioritySkills := make([]PrioritySkillInsight, 0, maxPrioritySkills)
	for _, c := range candidates {
		if len(prioritySkills) >= maxPrioritySkills {
			break
		}
		sk := c.skill
		pct := sk.ProficiencyPct
		kind := classifyActivityKind(sk.Code, sk.TopicCode)
		item := PrioritySkillInsight{
			SkillCode:       sk.Code,
			SkillName:       sk.Name,
			TopicCode:       sk.TopicCode,
			TopicName:       sk.TopicName,
			Grade:           sk.Grade,
			ProficiencyTier: sk.ProficiencyTier,
			ProficiencyPct:  &pct,
			AttemptsCount:   sk.AttemptsCount,
			CorrectCount:    sk.CorrectCount,
			SampleTarget:    documentedSampleMin,
			PriorityReason:  c.reason,
			ExplanationKey:  explanationKeyForReason(c.reason),
			Explanation:     localizedExplanation(c.reason, sk.AttemptsCount, sk.CorrectCount, pct, locale),
			ActivityKind:    kind,
			ActivityKey:     activityKeyForKind(kind),
			HomeActivity:    localizedHomeActivity(kind, locale),
		}
		if ts, ok := lastPracticed[sk.Code]; ok && !ts.IsZero() {
			item.LastPracticedAt = timewindow.LocalDateString(ts, meta.timezone)
		}
		if lc := academy.LessonCodeForSkill(sk.Code); lc != "" {
			item.LessonCode = lc
			if lm, ok := lessonLookup[lc]; ok {
				item.LessonTitle = lm.title
				item.LessonTopicTitle = lm.topicTitle
				item.LessonGrade = lm.grade
			}
		}
		prioritySkills = append(prioritySkills, item)
	}

	neverAttempted := make([]UnattemptedSkillPreview, 0, maxUnattemptedItems)
	for _, sk := range unattempted {
		if len(neverAttempted) >= maxUnattemptedItems {
			break
		}
		kind := classifyActivityKind(sk.Code, sk.TopicCode)
		preview := UnattemptedSkillPreview{
			SkillCode:    sk.Code,
			SkillName:    sk.Name,
			TopicCode:    sk.TopicCode,
			TopicName:    sk.TopicName,
			Grade:        sk.Grade,
			ActivityKind: kind,
			ActivityKey:  activityKeyForKind(kind),
			HomeActivity: localizedHomeActivity(kind, locale),
		}
		if lc := academy.LessonCodeForSkill(sk.Code); lc != "" {
			preview.LessonCode = lc
			if lm, ok := lessonLookup[lc]; ok {
				preview.LessonTitle = lm.title
				preview.LessonTopicTitle = lm.topicTitle
			}
		}
		neverAttempted = append(neverAttempted, preview)
	}

	status := InsightsStatusNoHistory
	switch {
	case attemptedCount == 0:
		status = InsightsStatusNoHistory
	case len(prioritySkills) == 0:
		status = InsightsStatusAllMastered
	case weakCount > 0:
		status = InsightsStatusNeedsSupport
	case sparseCount > 0:
		status = InsightsStatusSparseEvidence
	default:
		status = InsightsStatusNeedsSupport
	}

	return ParentSkillInsights{
		StudentID:            targetStudentID,
		StudentName:          meta.maskedName,
		Grade:                queryGrade,
		Locale:               locale,
		Curriculum:           curriculum,
		GeneratedAt:          h.nowTime().UTC().Format(time.RFC3339),
		Status:               status,
		AttemptedSkillsCount: attemptedCount,
		WeakSkillsCount:      weakCount,
		SparseSkillsCount:    sparseCount,
		MasteredSkillsCount:  masteredCount,
		UnattemptedCount:     len(unattempted),
		PrioritySkills:       prioritySkills,
		NeverAttempted:       neverAttempted,
	}, nil
}
