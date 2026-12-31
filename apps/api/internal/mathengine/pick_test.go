package mathengine

import (
	"fmt"
	"slices"
	"testing"
)

func levelsOf(set []TemplateMeta) []int {
	levels := make([]int, len(set))
	for i, t := range set {
		levels[i] = t.Difficulty
	}
	return levels
}

func countBy(set []TemplateMeta, key func(TemplateMeta) string) (most int) {
	seen := map[string]int{}
	for _, t := range set {
		seen[key(t)]++
		most = max(most, seen[key(t)])
	}
	return most
}

func skillOf(t TemplateMeta) string { return t.SkillCode }
func topicOf(t TemplateMeta) string { return t.TopicCode }

func TestPickTemplatesIsRepeatableAndDependsOnSeed(t *testing.T) {
	pool := TemplatesForGrade(1)
	sets := map[string]bool{}
	for seed := int64(0); seed < 20; seed++ {
		rules := PickRules{Count: 10, Seed: seed}
		first, second := codesOf(PickTemplates(pool, rules)), codesOf(PickTemplates(TemplatesForGrade(1), rules))
		if !slices.Equal(first, second) {
			t.Fatalf("seed %d gave two different sets:\n%v\n%v", seed, first, second)
		}
		sets[fmt.Sprint(first)] = true
	}
	if len(sets) < 15 {
		t.Fatalf("20 seeds gave only %d different sets", len(sets))
	}
}

func codesOf(set []TemplateMeta) []string {
	codes := make([]string, len(set))
	for i, t := range set {
		codes[i] = t.Code
	}
	return codes
}

// Quick games choose without a history: 5 questions in a duel, 10 in Sunday
// Meteor, 15 in Super Warp.
func TestPickTemplatesQuickGames(t *testing.T) {
	for grade := 1; grade <= 6; grade++ {
		pool := TemplatesForGrade(grade)
		for _, count := range []int{5, 10, 15} {
			label := fmt.Sprintf("grade %d, %d questions", grade, count)
			seen := map[string]bool{}
			easiest, hardest := 1<<30, 0
			for seed := int64(1); seed <= 150; seed++ {
				set := PickTemplates(pool, PickRules{Count: count, Seed: seed})
				if len(set) != count {
					t.Fatalf("%s: got %d templates", label, len(set))
				}
				if !slices.IsSorted(levelsOf(set)) {
					t.Fatalf("%s: levels go down: %v", label, levelsOf(set))
				}
				if countBy(set, skillOf) > 1 {
					t.Fatalf("%s: a skill repeats: %v", label, codesOf(set))
				}
				if most, limit := countBy(set, topicOf), (count+5)/6; most > limit {
					t.Fatalf("%s: %d questions from one topic, want at most %d: %v", label, most, limit, codesOf(set))
				}
				sum := 0
				for _, tmpl := range set {
					sum += tmpl.Difficulty
					seen[tmpl.Code] = true
				}
				easiest, hardest = min(easiest, sum), max(hardest, sum)
			}
			if len(seen) != len(pool) {
				t.Errorf("%s: only %d of %d question types ever come up", label, len(seen), len(pool))
			}
			// Scores of different students are compared, so no set may be much
			// harder than another.
			if spread := float64(hardest-easiest) / float64(count); spread > 0.8 {
				t.Errorf("%s: average level differs by %.2f between sets", label, spread)
			}
		}
	}
}

func TestPickTemplatesAvoidsThePreviousSet(t *testing.T) {
	for grade := 1; grade <= 6; grade++ {
		var recent [][]string
		for seed := int64(1); seed <= 30; seed++ {
			set := PickTemplates(TemplatesForGrade(grade), PickRules{Count: 10, Seed: seed, Recent: recent})
			if len(recent) > 0 {
				for _, code := range codesOf(set) {
					if slices.Contains(recent[0], code) {
						t.Fatalf("grade %d set %d repeats %s from the set before", grade, seed, code)
					}
				}
			}
			recent = append([][]string{codesOf(set)}, recent...)
		}
	}
}

func TestPickTemplatesKeepsFixedPositions(t *testing.T) {
	fixed := map[int]string{0: "g1_add_within_20", 4: "g1_clock_oclock_half"}
	for seed := int64(1); seed <= 30; seed++ {
		set := PickTemplates(TemplatesForGrade(1), PickRules{Count: 10, Seed: seed, Fixed: fixed})
		for i, tmpl := range set {
			if _, ok := fixed[i]; ok {
				if tmpl.Code != "" {
					t.Fatalf("fixed position %d got %q", i, tmpl.Code)
				}
				continue
			}
			if tmpl.SkillCode == "num-add-within-20" || tmpl.SkillCode == "measure-clock-oclock-half" {
				t.Fatalf("position %d repeats the skill of a fixed question: %s", i, tmpl.Code)
			}
		}
	}
}

func TestPickTemplatesSmallPools(t *testing.T) {
	if got := PickTemplates(nil, PickRules{Count: 10}); got != nil {
		t.Fatalf("empty pool gave %v", got)
	}
	three := TemplatesForGrade(1)[:3]
	set := PickTemplates(three, PickRules{Count: 10, Seed: 7})
	seen := map[string]int{}
	for _, code := range codesOf(set) {
		seen[code]++
	}
	for _, tmpl := range three {
		if seen[tmpl.Code] < 3 || seen[tmpl.Code] > 4 {
			t.Fatalf("three templates should share ten positions evenly, got %v", seen)
		}
	}
}

// A level range with too few skills is filled up with the nearest level.
func TestPickTemplatesFillsUpFromTheNearestLevel(t *testing.T) {
	inRange, other := 0, map[int]int{}
	for _, tmpl := range PickTemplates(TemplatesForGrade(6), PickRules{Count: 10, Seed: 3, MinLevel: 1, MaxLevel: 3}) {
		if tmpl.Difficulty <= 3 {
			inRange++
		} else {
			other[tmpl.Difficulty]++
		}
	}
	if inRange < 5 || other[4] != 10-inRange {
		t.Fatalf("want at least 5 questions of level 1-3 and the rest of level 4, got %d and %v", inRange, other)
	}
}

// An answered question counts for its own level, not for its place in the path.
func TestMixCountsFixedQuestionsByTheirLevel(t *testing.T) {
	mix := map[int]int{3: 7, 4: 3}
	for seed := int64(1); seed <= 50; seed++ {
		levels := map[int]int{4: 1}
		for _, m := range PickTemplates(TemplatesForGrade(3), PickRules{Count: 10, Seed: seed, Mix: mix, Fixed: map[int]string{0: "g3_hots_sum_diff"}}) {
			if m.Code != "" {
				levels[m.Difficulty]++
			}
		}
		if levels[3] != 7 || levels[4] != 3 {
			t.Fatalf("seed %d: %v, want %v", seed, levels, mix)
		}
	}
}
