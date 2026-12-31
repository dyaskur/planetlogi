package dailyorbit

import (
	"log/slog"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
)

// slotsPerDay is the number of questions on one path.
const slotsPerDay = 10

// tierBand says what a tier means in one grade.
type tierBand struct {
	// min and max are the levels that belong to the tier.
	min, max int
	// mix is the number of questions per level on one path. At least seven of
	// the ten belong to the tier.
	mix map[int]int
}

// tierBands is relative to the grade, because the grades have very different
// numbers of question kinds per level: grade 1 has none above level 3, grade 6
// almost none below it. A tier leaves
// enough kinds of its levels unused each day to differ from the day before,
// except the hardest tiers, which have few. Each tier has a higher average level than the one
// before. When a grade gets new kinds of question, move its mixes up here.
var tierBands = map[int]map[Tier]tierBand{
	1: {
		TierElementary:   {1, 2, map[int]int{1: 4, 2: 6}},
		TierIntermediate: {1, 2, map[int]int{1: 2, 2: 8}},
		TierAdvanced:     {2, 3, map[int]int{2: 9, 3: 1}},
		TierMaster:       {2, 3, map[int]int{2: 7, 3: 3}},
	},
	2: {
		TierElementary:   {1, 2, map[int]int{1: 1, 2: 8, 3: 1}},
		TierIntermediate: {2, 3, map[int]int{2: 8, 3: 2}},
		TierAdvanced:     {2, 3, map[int]int{2: 6, 3: 4}},
		TierMaster:       {3, 4, map[int]int{2: 3, 3: 6, 4: 1}},
	},
	3: {
		TierElementary:   {2, 3, map[int]int{2: 6, 3: 4}},
		TierIntermediate: {2, 3, map[int]int{2: 4, 3: 6}},
		TierAdvanced:     {3, 4, map[int]int{2: 2, 3: 7, 4: 1}},
		TierMaster:       {3, 4, map[int]int{3: 7, 4: 3}},
	},
	4: {
		TierElementary:   {2, 3, map[int]int{2: 2, 3: 8}},
		TierIntermediate: {2, 3, map[int]int{2: 1, 3: 8, 4: 1}},
		TierAdvanced:     {3, 4, map[int]int{3: 8, 4: 2}},
		TierMaster:       {3, 4, map[int]int{3: 6, 4: 4}},
	},
	5: {
		TierElementary:   {2, 3, map[int]int{2: 1, 3: 9}},
		TierIntermediate: {3, 4, map[int]int{3: 8, 4: 2}},
		TierAdvanced:     {3, 4, map[int]int{3: 6, 4: 4}},
		TierMaster:       {4, 5, map[int]int{3: 3, 4: 6, 5: 1}},
	},
	6: {
		TierElementary:   {2, 4, map[int]int{2: 1, 3: 3, 4: 6}},
		TierIntermediate: {3, 4, map[int]int{3: 2, 4: 7, 5: 1}},
		TierAdvanced:     {4, 5, map[int]int{4: 8, 5: 2}},
		TierMaster:       {4, 5, map[int]int{4: 6, 5: 4}},
	},
}

// placementMixes is the number of questions per level in the placement check.
// Grades that have questions of masterProofLevel ask at least one.
var placementMixes = map[int]map[int]int{
	1: {1: 2, 2: 2, 3: 1},
	2: {2: 3, 3: 2},
	3: {2: 2, 3: 2, 4: 1},
	4: {2: 1, 3: 2, 4: 2},
	5: {3: 3, 4: 2},
	6: {3: 1, 4: 3, 5: 1},
}

func bandFor(grade int, tier Tier) tierBand {
	bands := tierBands[min(max(grade, 1), 6)]
	if band, ok := bands[tier]; ok {
		return band
	}
	return bands[TierElementary]
}

// orbitPool returns the question kinds of the student's own curricula. When
// these have fewer skills than a path has questions, others holds the rest of
// the grade to fill up with.
func orbitPool(prefs *studentPrefs) (own, others []mathengine.TemplateMeta) {
	own = templatesForPrefs(prefs)
	skills, codes := map[string]bool{}, map[string]bool{}
	for _, t := range own {
		skills[t.SkillCode] = true
		codes[t.Code] = true
	}
	if len(skills) >= slotsPerDay {
		return own, nil
	}
	for _, t := range mathengine.TemplatesForGrade(prefs.grade) {
		if !codes[t.Code] {
			others = append(others, t)
		}
	}
	return own, others
}

func preferredCodes(own, others []mathengine.TemplateMeta) map[string]bool {
	if len(others) == 0 {
		return nil
	}
	codes := make(map[string]bool, len(own))
	for _, t := range own {
		codes[t.Code] = true
	}
	return codes
}

// logFilledFromBelow reports a tier that had to use questions easier than its
// own levels, so that it is visible which grade needs new content.
func logFilledFromBelow(prefs *studentPrefs, band tierBand, picked []mathengine.TemplateMeta) {
	below := 0
	for _, t := range picked {
		if t.Code != "" && t.Difficulty < band.min {
			below++
		}
	}
	if below > 0 {
		slog.Info("daily orbit tier filled from below", "grade", prefs.grade, "tier", prefs.tier, "count", below)
	}
}
