package training

import (
	"errors"
	"fmt"
	"sort"
)

const (
	// AdaptiveStrugglingConsecutiveErrors is the number of most-recent graded
	// attempts that must all be incorrect before the selector tries an easier
	// representation of the same skill.
	AdaptiveStrugglingConsecutiveErrors = 2

	// Sustained mastery reuses the Proficiency Mastery tier: at least 10 graded
	// attempts in the recent window with an accuracy of at least 80%.
	AdaptiveMasteryMinAttempts = 10
	AdaptiveMasteryMinPct      = 80
)

// ErrNoEligibleCandidate means no candidate survived the requested skill, grade,
// track and optional explicit difficulty filter constraints. The selector never
// falls back across skills, grades, or tracks.
var ErrNoEligibleCandidate = errors.New("no eligible practice candidate for requested skill")

// AdaptiveReason is a stable code that clients localize into EN/ID copy.
type AdaptiveReason string

const (
	AdaptiveReasonNewLearner       AdaptiveReason = "NEW_LEARNER"
	AdaptiveReasonStrugglingEasier AdaptiveReason = "STRUGGLING_EASIER"
	AdaptiveReasonStrugglingHelp   AdaptiveReason = "STRUGGLING_SUPPORT"
	AdaptiveReasonMasteredHarder   AdaptiveReason = "MASTERED_HARDER"
	AdaptiveReasonMasteredStay     AdaptiveReason = "MASTERED_STAY"
	AdaptiveReasonExplicitFilter   AdaptiveReason = "EXPLICIT_FILTER"
	AdaptiveReasonNormalLevel      AdaptiveReason = "NORMAL_LEVEL"
	AdaptiveReasonSingleLevel      AdaptiveReason = "SINGLE_LEVEL"
)

// AdaptiveCandidate is one playable representation of a skill at a difficulty
// level. Candidates always belong to one skill/grade; the selector rejects any
// candidate that does not match the requested skill and grade.
type AdaptiveCandidate struct {
	SkillCode    string
	Grade        int
	Curricula    []string
	TemplateCode string
	Difficulty   int
	LessonCode   string
}

// AdaptiveSelectionRequest describes the requested skill and the learner's
// recent graded evidence for that skill (oldest attempt first, newest last).
type AdaptiveSelectionRequest struct {
	SkillCode        string
	Grade            int
	Curriculum       string
	DifficultyFilter string
	NormalDifficulty int
	RecentEvidence   []bool
}

// AdaptiveRecommendation is the chosen candidate plus a deterministic reason.
type AdaptiveRecommendation struct {
	Candidate          AdaptiveCandidate
	Reason             AdaptiveReason
	Difficulty         int
	Adjusted           bool
	TutorialHint       bool
	TutorialLessonCode string
}

// SelectAdaptiveCandidate deterministically picks the next practice
// representation for one skill. Manual explicit difficulty filters always win,
// then evidence is evaluated with these documented thresholds:
//
//  1. Only candidates matching SkillCode, Grade, Curriculum (when given) and a
//     valid Difficulty 1..5 are eligible. No cross-skill/grade/track fallback.
//  2. An explicit DifficultyFilter restricts the pool before any adaptation.
//     If nothing matches, ErrNoEligibleCandidate is returned (never ignored).
//  3. If the eligible pool has a single difficulty, stay on it and set
//     TutorialHint so the UI can offer the tutorial link.
//  4. New/unseen learners (no recent evidence) get the normal grade-level
//     difficulty (request.NormalDifficulty, else median available difficulty).
//  5. Struggling (last 2 graded attempts both incorrect) gets the closest
//     strictly-easier available difficulty; if none exists, stay at the normal
//     level with TutorialHint.
//  6. Sustained mastery (ComputeProficiency tier MASTERY: >=10 attempts and
//     >=80% correct) gets the closest strictly-harder available difficulty; if
//     none exists, stay at the normal level.
//  7. All other evidence gets the normal level.
//
// Tie-breaking: candidates are sorted by Difficulty ascending then
// TemplateCode ascending. Closest-to-normal ties prefer the lower difficulty;
// equal-difficulty ties prefer lexicographically smaller TemplateCode.
func SelectAdaptiveCandidate(req AdaptiveSelectionRequest, candidates []AdaptiveCandidate) (AdaptiveRecommendation, error) {
	filter, err := NormalizeDifficultyFilter(req.DifficultyFilter)
	if err != nil {
		return AdaptiveRecommendation{}, err
	}

	pool := make([]AdaptiveCandidate, 0, len(candidates))
	seen := make(map[string]bool, len(candidates))
	for _, c := range candidates {
		if c.TemplateCode == "" || c.Difficulty < 1 || c.Difficulty > 5 {
			continue
		}
		if req.SkillCode != "" && c.SkillCode != req.SkillCode {
			continue
		}
		if req.Grade > 0 && c.Grade != req.Grade {
			continue
		}
		if track := req.Curriculum; track != "" && track != "ALL" && !containsStr(c.Curricula, track) {
			continue
		}
		if seen[c.TemplateCode] {
			continue
		}
		seen[c.TemplateCode] = true
		pool = append(pool, c)
	}
	if len(pool) == 0 {
		return AdaptiveRecommendation{}, fmt.Errorf("%w: skill=%q grade=%d", ErrNoEligibleCandidate, req.SkillCode, req.Grade)
	}

	sort.SliceStable(pool, func(i, j int) bool {
		if pool[i].Difficulty != pool[j].Difficulty {
			return pool[i].Difficulty < pool[j].Difficulty
		}
		if pool[i].TemplateCode != pool[j].TemplateCode {
			return pool[i].TemplateCode < pool[j].TemplateCode
		}
		if pool[i].SkillCode != pool[j].SkillCode {
			return pool[i].SkillCode < pool[j].SkillCode
		}
		return pool[i].Grade < pool[j].Grade
	})

	uniqueDiffs := make([]int, 0, len(pool))
	for _, c := range pool {
		if len(uniqueDiffs) == 0 || uniqueDiffs[len(uniqueDiffs)-1] != c.Difficulty {
			uniqueDiffs = append(uniqueDiffs, c.Difficulty)
		}
	}
	normal := req.NormalDifficulty
	if normal <= 0 {
		normal = uniqueDiffs[(len(uniqueDiffs)-1)/2]
	}

	recommend := func(selected AdaptiveCandidate, reason AdaptiveReason, adjusted bool, tutorialHint bool) AdaptiveRecommendation {
		lesson := ""
		if tutorialHint && selected.LessonCode != "" {
			lesson = selected.LessonCode
		}
		return AdaptiveRecommendation{
			Candidate:          selected,
			Reason:             reason,
			Difficulty:         selected.Difficulty,
			Adjusted:           adjusted,
			TutorialHint:       tutorialHint,
			TutorialLessonCode: lesson,
		}
	}

	if filter != DifficultyAll {
		filtered := make([]AdaptiveCandidate, 0, len(pool))
		for _, c := range pool {
			if MatchesDifficulty(c.Difficulty, filter) {
				filtered = append(filtered, c)
			}
		}
		if len(filtered) == 0 {
			return AdaptiveRecommendation{}, fmt.Errorf("%w: difficulty filter %q has no match for skill %q", ErrNoEligibleCandidate, filter, req.SkillCode)
		}
		selected := pickClosestToNormal(filtered, normal)
		return recommend(selected, AdaptiveReasonExplicitFilter, selected.Difficulty != normal, len(uniqueDiffs) <= 1), nil
	}

	if len(uniqueDiffs) <= 1 {
		selected := pickClosestToNormal(pool, normal)
		return recommend(selected, AdaptiveReasonSingleLevel, selected.Difficulty != normal, true), nil
	}

	if len(req.RecentEvidence) == 0 {
		selected := pickClosestToNormal(pool, normal)
		return recommend(selected, AdaptiveReasonNewLearner, selected.Difficulty != normal, false), nil
	}

	if isStrugglingEvidence(req.RecentEvidence) {
		easier := make([]AdaptiveCandidate, 0, len(pool))
		for _, c := range pool {
			if c.Difficulty < normal {
				easier = append(easier, c)
			}
		}
		if len(easier) > 0 {
			selected := pickHighestDifficulty(easier)
			return recommend(selected, AdaptiveReasonStrugglingEasier, true, false), nil
		}
		selected := pickClosestToNormal(pool, normal)
		return recommend(selected, AdaptiveReasonStrugglingHelp, selected.Difficulty != normal, true), nil
	}

	if isMasteredEvidence(req.RecentEvidence) {
		harder := make([]AdaptiveCandidate, 0, len(pool))
		for _, c := range pool {
			if c.Difficulty > normal {
				harder = append(harder, c)
			}
		}
		if len(harder) > 0 {
			selected := pickLowestDifficulty(harder)
			return recommend(selected, AdaptiveReasonMasteredHarder, true, false), nil
		}
		selected := pickClosestToNormal(pool, normal)
		return recommend(selected, AdaptiveReasonMasteredStay, selected.Difficulty != normal, false), nil
	}

	selected := pickClosestToNormal(pool, normal)
	return recommend(selected, AdaptiveReasonNormalLevel, selected.Difficulty != normal, false), nil
}

func isStrugglingEvidence(window []bool) bool {
	if len(window) < AdaptiveStrugglingConsecutiveErrors {
		return false
	}
	for i := len(window) - AdaptiveStrugglingConsecutiveErrors; i < len(window); i++ {
		if window[i] {
			return false
		}
	}
	return true
}

func isMasteredEvidence(window []bool) bool {
	if len(window) < AdaptiveMasteryMinAttempts {
		return false
	}
	pct, tier := ComputeProficiency(window)
	return tier == TierMastery && pct >= AdaptiveMasteryMinPct
}

func pickClosestToNormal(pool []AdaptiveCandidate, normal int) AdaptiveCandidate {
	best := pool[0]
	for _, c := range pool[1:] {
		bestDelta := absInt(best.Difficulty - normal)
		delta := absInt(c.Difficulty - normal)
		if delta < bestDelta || (delta == bestDelta && c.Difficulty < best.Difficulty) {
			best = c
		}
	}
	return best
}

func pickHighestDifficulty(pool []AdaptiveCandidate) AdaptiveCandidate {
	best := pool[0]
	for _, c := range pool[1:] {
		if c.Difficulty > best.Difficulty {
			best = c
		}
	}
	return best
}

func pickLowestDifficulty(pool []AdaptiveCandidate) AdaptiveCandidate {
	best := pool[0]
	for _, c := range pool[1:] {
		if c.Difficulty < best.Difficulty {
			best = c
		}
	}
	return best
}

func absInt(v int) int {
	if v < 0 {
		return -v
	}
	return v
}
