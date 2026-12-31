package dailyorbit

import (
	"log/slog"
	"maps"
	"slices"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
)

// slotsPerDay is the number of questions on one path.
const slotsPerDay = 10

// minInside is how many of them must be of the tier's own levels.
const minInside = 7

// maxPerTopic is how many questions of a path may come from one topic.
const maxPerTopic = 3

// allTiers lists the tiers from easy to hard.
var allTiers = []Tier{TierElementary, TierIntermediate, TierAdvanced, TierMaster}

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

// maxOwnExtra is how many questions of a path a small curriculum may supply on
// top of the tier's mix, so that its few questions come up in every tier.
const maxOwnExtra = 3

// orbitPlan returns the levels of a path and where its questions come from: own
// holds the question kinds of the student's curricula. For each level of which
// these have too few skills to supply the tier and still vary from day to day,
// others adds the rest of the grade.
func orbitPlan(prefs *studentPrefs) (band tierBand, own, others []mathengine.TemplateMeta) {
	band = bandFor(prefs.grade, prefs.tier)
	own = templatesForPrefs(prefs)
	skills, levels, codes := map[string]bool{}, map[int]int{}, map[string]bool{}
	for _, t := range own {
		codes[t.Code] = true
		if !skills[t.SkillCode] {
			skills[t.SkillCode] = true
			levels[t.Difficulty]++
		}
	}
	if len(skills) < slotsPerDay {
		band.mix = mixesWithOwn(prefs.grade, levels)[max(slices.Index(allTiers, prefs.tier), 0)]
	}
	for _, t := range mathengine.TemplatesForGrade(prefs.grade) {
		if !codes[t.Code] && 3*levels[t.Difficulty] < 4*band.mix[t.Difficulty] {
			others = append(others, t)
		}
	}
	return band, own, others
}

// mixesWithOwn returns the mix of every tier, in the order of allTiers, with as
// many places for the skills of a small curriculum as possible while each tier
// stays harder than the one before. own is the number of its skills per level.
// Without extra places the tiers always rise, so there is always a result.
func mixesWithOwn(grade int, own map[int]int) []map[int]int {
	var options [][]map[int]int
	for _, tier := range allTiers {
		var mixes []map[int]int
		for extra := range maxOwnExtra + 1 {
			mixes = append(mixes, mixWithOwn(bandFor(grade, tier), own, extra))
		}
		options = append(options, mixes)
	}
	var best, chosen []map[int]int
	bestLeast, bestTotal := -1, -1
	var choose func(previous, least, total int)
	choose = func(previous, least, total int) {
		if len(chosen) == len(options) {
			if least > bestLeast || (least == bestLeast && total > bestTotal) {
				best, bestLeast, bestTotal = slices.Clone(chosen), least, total
			}
			return
		}
		for _, mix := range options[len(chosen)] {
			sum, shown := 0, 0
			for level, n := range mix {
				sum += level * n
				shown += min(n, own[level])
			}
			if sum > previous {
				chosen = append(chosen, mix)
				choose(sum, min(least, shown), total+shown)
				chosen = chosen[:len(chosen)-1]
			}
		}
	}
	choose(0, slotsPerDay, 0)
	return best
}

// mixWithOwn makes room for the skills of a small curriculum that the mix has
// no place for, except those below the tier's levels. own is the number of its
// skills per level and maxExtra the most places to make. At least seven
// questions stay within the tier's levels.
func mixWithOwn(band tierBand, own map[int]int, maxExtra int) map[int]int {
	mix := maps.Clone(band.mix)
	outside := func(level int) bool { return level < band.min || level > band.max }
	out := 0
	for level, n := range mix {
		if outside(level) {
			out += n
		}
	}
	extra := 0
	for level := band.min; level <= 5; level++ {
		// Like the picker, use at most three quarters of a level each day.
		for 4*mix[level] < 3*own[level] && extra < maxExtra {
			// Take the place from the level that depends most on other curricula.
			from := 0
			for l := 1; l <= 5; l++ {
				if l != level && mix[l] > own[l] && (from == 0 || mix[l]-own[l] > mix[from]-own[from]) {
					from = l
				}
			}
			if from == 0 || (outside(level) && !outside(from) && out >= slotsPerDay-minInside) {
				break
			}
			if outside(level) && !outside(from) {
				out++
			}
			if !outside(level) && outside(from) {
				out--
			}
			mix[from]--
			mix[level]++
			extra++
		}
	}
	maps.DeleteFunc(mix, func(_, n int) bool { return n == 0 })
	return mix
}

// usesAny reports whether one of the slots has a question of the given kinds.
func usesAny(slots []*internalSlot, kinds []mathengine.TemplateMeta) bool {
	return slices.ContainsFunc(kinds, func(t mathengine.TemplateMeta) bool {
		return slices.ContainsFunc(slots, func(sl *internalSlot) bool { return sl.templateCode == t.Code })
	})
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
