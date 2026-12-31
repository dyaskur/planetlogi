package mathengine

import (
	"math"
	"slices"
)

// poolForMix returns the templates PickTemplates may use for rules.Mix: the
// levels of the mix, everything in rules.Prefer, and the nearest other levels
// while there are too few skills to vary the sets.
func poolForMix(pool []TemplateMeta, rules PickRules) []TemplateMeta {
	levels := sortedKeys(rules.Mix)
	lo, hi := levels[0], levels[len(levels)-1]
	var out []TemplateMeta
	for d := 0; d < math.MaxInt8; d++ {
		for _, t := range pool {
			distance := max(lo-t.Difficulty, t.Difficulty-hi, 0)
			if rules.Prefer[t.Code] {
				distance = 0
			}
			if distance == d {
				out = append(out, t)
			}
		}
		if len(out) == len(pool) || 2*distinctSkills(out) >= 3*rules.Count {
			break
		}
	}
	return out
}

// planMix turns rules.Mix into a level band per position, from low to high. A
// level with too few templates passes questions on to the nearest level that
// has room: first up to three quarters of each level, so that the next set can
// differ, then all of it. spaced has the same meaning as in planLevels.
func planMix(pool []TemplateMeta, band map[int]int, mix map[int]int) (plan []int, spaced bool) {
	size := map[int]int{}
	for _, t := range pool {
		size[band[t.Difficulty]]++
	}
	levels := sortedKeys(size)
	gap := func(a, b int) int { return max(a-b, b-a) }
	want := map[int]int{}
	for _, level := range sortedKeys(mix) {
		b, ok := band[level]
		if !ok {
			b = slices.MinFunc(levels, func(x, y int) int { return gap(x, level) - gap(y, level) })
		}
		want[b] += mix[level]
	}
	for _, part := range [][2]int{{3, 4}, {1, 1}} {
		limit := func(l int) int { return (size[l]*part[0] + part[1] - 1) / part[1] }
		for _, from := range levels {
			for want[from] > limit(from) {
				to := -1
				for _, l := range levels {
					if want[l] < limit(l) && (to < 0 || gap(l, from) < gap(to, from)) {
						to = l
					}
				}
				if to < 0 {
					break
				}
				want[from]--
				want[to]++
			}
		}
	}
	spaced = true
	for _, l := range levels {
		for range want[l] {
			plan = append(plan, l)
		}
		spaced = spaced && 2*want[l] <= size[l]
	}
	return plan, spaced
}

// topicMaxForPlan returns how many questions one topic must be allowed to give
// so that every level can supply its part of the plan. Hard levels often come
// from a few topics only.
func topicMaxForPlan(pool []TemplateMeta, band map[int]int, plan []int) int {
	want := map[int]int{}
	for _, l := range plan {
		want[l]++
	}
	topics := map[int]map[string]int{}
	for _, t := range pool {
		l := band[t.Difficulty]
		if topics[l] == nil {
			topics[l] = map[string]int{}
		}
		topics[l][t.TopicCode]++
	}
	limit := 1
	for l, n := range want {
		for ; limit < len(plan); limit++ {
			room, all := 0, 0
			for _, size := range topics[l] {
				room += min(size, limit)
				all += size
			}
			// One place to spare, or the other levels could never use the
			// topics this level depends on.
			if room >= min(n+1, all) {
				break
			}
		}
	}
	return limit
}

// preferredLeft reports whether a preferred skill has not been used yet.
func (p *picker) preferredLeft(prefer map[string]bool) bool {
	return slices.ContainsFunc(p.pool, func(t TemplateMeta) bool {
		return prefer[t.Code] && p.skills[t.SkillCode] == 0
	})
}

// scarcestLevel returns the level band that still needs questions and has the
// fewest suitable templates (free) for each of them.
func (p *picker) scarcestLevel(free map[int]int) int {
	best := -1
	for _, l := range p.levels {
		if p.wanted[l] > 0 && (best < 0 || free[l]*p.wanted[best] < free[best]*p.wanted[l]) {
			best = l
		}
	}
	return best
}

// blocksOtherLevel reports whether picking t would leave another level band
// without enough skills for its questions, because t takes a place in a topic
// that the other level depends on. An overdue template may push the other level
// to skills of the previous set, or it would wait forever.
func (p *picker) blocksOtherLevel(t TemplateMeta) bool {
	fresh := p.spaced && p.setsWaited(t) < overdueSets
	for _, l := range p.levels {
		if l == p.band[t.Difficulty] || p.wanted[l] == 0 {
			continue
		}
		free := map[string]int{} // unused skills per topic
		for _, o := range p.pool {
			if p.band[o.Difficulty] == l && o.SkillCode != t.SkillCode && p.skills[o.SkillCode] == 0 && !(fresh && p.lastSkill[o.SkillCode]) {
				free[o.TopicCode]++
			}
		}
		room := 0
		for topic, n := range free {
			left := p.topicMax - p.topics[topic]
			if topic == t.TopicCode {
				left--
			}
			room += min(n, max(0, left))
		}
		if room < p.wanted[l] {
			return true
		}
	}
	return false
}
