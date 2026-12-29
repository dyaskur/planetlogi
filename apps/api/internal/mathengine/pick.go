package mathengine

import (
	"math"
	"math/rand"
	"slices"
	"sort"
)

// minBandSize is the smallest number of templates a level needs to be planned
// on its own. A level with only one or two templates shares the plan of its
// neighbour, otherwise its few skills would come up in every set.
const minBandSize = 3

// overdueSets is how many sets a template may be passed over before it goes
// ahead of the exact mix of levels.
const overdueSets = 6

// PickRules describes one question set for PickTemplates.
type PickRules struct {
	// Count is the size of the whole set, including positions in Fixed.
	Count int
	// Seed makes the choice repeatable: same pool, rules and seed, same set.
	Seed int64
	// MinLevel and MaxLevel are the wanted difficulty range (0 = no limit).
	// Levels outside it only fill up a range with fewer skills than Count.
	MinLevel, MaxLevel int
	// Recent holds the template codes of earlier sets, newest first. Templates
	// that waited longest go first and yesterday's skills are avoided.
	Recent [][]string
	// Fixed maps positions (0-based) that must not change to their template
	// code, such as questions the student has already answered.
	Fixed map[int]string
	// Priority optionally ranks skills for each draw before sorting by level.
	// Lower values win after avoiding duplicates and overrepresented topics.
	Priority func(draw int, skill string) int
}

// PickTemplates chooses a varied question set from pool and returns it in
// position order, from the lowest level to the highest. Positions listed in
// rules.Fixed keep the zero TemplateMeta. Within a set, skills do not repeat
// while the pool has unused ones, and topics are spread evenly. The number of
// questions per level follows from the pool and the rules. The seed moves it by
// about one question, so sets of one grade stay comparable in difficulty.
func PickTemplates(pool []TemplateMeta, rules PickRules) []TemplateMeta {
	if len(pool) == 0 || rules.Count <= 0 {
		return nil
	}
	pool, inRange := poolForRange(pool, rules)
	band := levelBands(pool)
	targets, spaced := planLevels(pool, inRange, band, rules.Count)

	p := newPicker(pool, band, rules, spaced)
	open := make([]int, 0, rules.Count)
	for pos := 0; pos < rules.Count; pos++ {
		if _, ok := rules.Fixed[pos]; !ok {
			open = append(open, pos)
		}
	}
	for _, pos := range open {
		p.wanted[targets[pos]]++
	}
	picked := make([]TemplateMeta, 0, len(open))
	for _, pos := range open {
		picked = append(picked, p.next(pos, rules.Priority))
	}
	sort.SliceStable(picked, func(i, j int) bool { return picked[i].Difficulty < picked[j].Difficulty })

	out := make([]TemplateMeta, rules.Count)
	for i, pos := range open {
		out[pos] = picked[i]
	}
	return out
}

func distinctSkills(list []TemplateMeta) int {
	seen := map[string]bool{}
	for _, t := range list {
		seen[t.SkillCode] = true
	}
	return len(seen)
}

// poolForRange returns the templates in the wanted level range. When they have
// too few skills for one set, the nearest other levels are added. inRange
// tells which levels were asked for.
func poolForRange(pool []TemplateMeta, rules PickRules) ([]TemplateMeta, func(level int) bool) {
	lo, hi := rules.MinLevel, rules.MaxLevel
	if hi == 0 {
		hi = math.MaxInt
	}
	distance := func(level int) int { return max(lo-level, level-hi, 0) }
	nearest := math.MaxInt
	farthest := 0
	for _, t := range pool {
		nearest = min(nearest, distance(t.Difficulty))
		farthest = max(farthest, distance(t.Difficulty))
	}
	out := make([]TemplateMeta, 0, len(pool))
	for d := nearest; d <= farthest; d++ {
		for _, t := range pool {
			if distance(t.Difficulty) == d {
				out = append(out, t)
			}
		}
		if distinctSkills(out) >= rules.Count {
			break
		}
	}
	return out, func(level int) bool { return distance(level) == nearest }
}

// levelBands maps every level of the pool to the level it is planned with.
func levelBands(pool []TemplateMeta) map[int]int {
	size := map[int]int{}
	band := map[int]int{}
	for _, t := range pool {
		size[t.Difficulty]++
		band[t.Difficulty] = t.Difficulty
	}
	for len(size) > 1 {
		levels := sortedKeys(size)
		small := -1
		for i, l := range levels {
			if size[l] < minBandSize && (small < 0 || size[l] < size[levels[small]]) {
				small = i
			}
		}
		if small < 0 {
			break
		}
		into := small - 1
		if small == 0 || (small+1 < len(levels) && size[levels[small+1]] > size[levels[small-1]]) {
			into = small + 1
		}
		from, to := levels[small], levels[into]
		size[to] += size[from]
		delete(size, from)
		for l, b := range band {
			if b == from {
				band[l] = to
			}
		}
	}
	return band
}

func sortedKeys(m map[int]int) []int {
	keys := make([]int, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Ints(keys)
	return keys
}

// planLevels returns the wanted level band for each position, never going
// down: the first half easy, the last fifth hard, the rest in between. spaced
// reports whether the pool is large enough to skip the previous set's skills.
func planLevels(pool []TemplateMeta, inRange func(int) bool, band map[int]int, count int) (plan []int, spaced bool) {
	size := map[int]int{}
	wantedBand := map[int]bool{}
	for _, t := range pool {
		size[band[t.Difficulty]]++
		if inRange(t.Difficulty) {
			wantedBand[band[t.Difficulty]] = true
		}
	}
	levels := sortedKeys(size)

	limit, spaced := levelLimits(size, wantedBand, count)
	used := map[int]int{}
	take := func(l int) {
		used[l]++
		plan = append(plan, l)
	}
	easy, hard := count/2, max(1, count/5)
	for _, l := range levels {
		for len(plan) < easy && used[l] < limit[l] {
			take(l)
		}
	}
	for i := len(levels) - 1; i >= 0; i-- {
		for l := levels[i]; len(plan) < easy+hard && used[l] < limit[l]; {
			take(l)
		}
	}
	for len(plan) < count {
		best := -1
		for _, l := range levels {
			// Compare used/size without division: the level whose skills
			// would otherwise wait longest gets the next question.
			if used[l] < limit[l] && (best < 0 || used[l]*size[best] < used[best]*size[l]) {
				best = l
			}
		}
		take(best)
	}
	sort.Ints(plan)
	return plan, spaced
}

// levelLimits sets how many questions of a set each level band may supply.
// The sum is always at least count.
func levelLimits(size map[int]int, wanted map[int]bool, count int) (limit map[int]int, spaced bool) {
	limit = map[int]int{}
	total := func() (sum int) {
		for _, n := range limit {
			sum += n
		}
		return sum
	}
	if len(wanted) == len(size) {
		// Using only a part of a level leaves the rest for the next sets.
		for _, part := range [][2]int{{1, 3}, {1, 2}, {2, 3}} {
			for l, n := range size {
				limit[l] = (n*part[0] + part[1] - 1) / part[1]
			}
			if total() >= count {
				return limit, 2*part[0] <= part[1]
			}
		}
	} else {
		// The wanted levels are too small for a set. Use two thirds of them,
		// so that they still vary, and fill up with the nearest other level.
		for l, n := range size {
			if wanted[l] {
				limit[l] = (2*n + 2) / 3
			}
		}
		others := make([]int, 0, len(size))
		for l := range size {
			if !wanted[l] {
				others = append(others, l)
			}
		}
		gap := func(l int) int {
			best := math.MaxInt
			for w := range wanted {
				best = min(best, max(l-w, w-l))
			}
			return best
		}
		sort.Slice(others, func(i, j int) bool {
			if gap(others[i]) != gap(others[j]) {
				return gap(others[i]) < gap(others[j])
			}
			return others[i] < others[j]
		})
		for _, l := range others {
			limit[l] = min(size[l], max(0, count-total()))
		}
		if total() >= count {
			return limit, false
		}
	}
	for times := 1; ; times++ {
		for l, n := range size {
			limit[l] = n * times
		}
		if total() >= count {
			return limit, false
		}
	}
}

type picker struct {
	pool      []TemplateMeta
	band      map[int]int
	spaced    bool
	order     []int          // shuffled rank per pool index
	sets      int            // number of earlier sets known
	waited    map[string]int // sets since the template was last used
	lastSkill map[string]bool
	skills    map[string]int
	topics    map[string]int
	templates map[string]int
	topicMax  int
	levels    []int       // level bands of the pool, lowest first
	wanted    map[int]int // questions still to pick per level band
}

func newPicker(pool []TemplateMeta, band map[int]int, rules PickRules, spaced bool) *picker {
	p := &picker{
		pool: pool, band: band, spaced: spaced, sets: len(rules.Recent),
		order:     rand.New(rand.NewSource(rules.Seed)).Perm(len(pool)),
		waited:    map[string]int{},
		lastSkill: map[string]bool{},
		skills:    map[string]int{},
		topics:    map[string]int{},
		templates: map[string]int{},
		wanted:    map[int]int{},
	}
	byCode := map[string]TemplateMeta{}
	for _, t := range Registry() {
		byCode[t.Code] = t
	}
	for i, set := range rules.Recent {
		for _, code := range set {
			if _, ok := p.waited[code]; !ok {
				p.waited[code] = i
			}
			if i == 0 {
				p.lastSkill[byCode[code].SkillCode] = true
			}
		}
	}
	for _, code := range rules.Fixed {
		p.use(byCode[code])
	}
	topics, bands := map[string]bool{}, map[int]int{}
	for _, t := range pool {
		topics[t.TopicCode] = true
		bands[band[t.Difficulty]]++
	}
	p.levels = sortedKeys(bands)
	p.topicMax = (rules.Count + len(topics) - 1) / len(topics)
	return p
}

func (p *picker) use(t TemplateMeta) {
	p.templates[t.Code]++
	p.skills[t.SkillCode]++
	p.topics[t.TopicCode]++
}

// next picks one more template. The reasons against a template are listed from
// the strongest to the weakest. Waiting time counts across all levels, so a
// skill cannot be kept out by others of its topic day after day.
func (p *picker) next(draw int, priority func(int, string) int) TemplateMeta {
	reasons := func(t TemplateMeta, order int) [9]int {
		last := 0
		if p.lastSkill[t.SkillCode] {
			last = 1
		}
		early := 0
		if p.spaced {
			early = last
		}
		_, off := p.nearestWanted(t)
		used := 0 // never used
		if sets, ok := p.waited[t.Code]; ok {
			used = math.MaxInt - sets
		}
		rank := 0
		if priority != nil {
			rank = priority(draw, t.SkillCode)
		}
		return [9]int{
			p.skills[t.SkillCode],
			p.templates[t.Code],
			max(0, p.topics[t.TopicCode]+1-p.topicMax),
			rank,
			early,
			off,
			last,
			used,
			order,
		}
	}
	// A level that has just enough suitable templates left goes first, before
	// other levels use up its topics, unless some template is overdue.
	why := make([][9]int, len(p.pool))
	free := map[int]int{}
	overdue := false
	for i, t := range p.pool {
		r := reasons(t, p.order[i])
		why[i] = r
		if r[0]+r[1]+r[2]+r[3]+r[4]+r[5] > 0 {
			continue
		}
		free[p.band[t.Difficulty]]++
		sets, ok := p.waited[t.Code]
		overdue = overdue || sets >= overdueSets || (!ok && p.sets >= overdueSets)
	}
	tight := map[int]bool{}
	for l, n := range p.wanted {
		if !overdue && n > 0 && free[l] > 0 && free[l] <= n {
			tight[l] = true
		}
	}
	best := -1
	for i, t := range p.pool {
		if len(tight) > 0 && !tight[p.band[t.Difficulty]] {
			continue
		}
		if best < 0 || slices.Compare(why[i][:], why[best][:]) < 0 {
			best = i
		}
	}
	t := p.pool[best]
	level, _ := p.nearestWanted(t)
	p.wanted[level]--
	p.use(t)
	return t
}

// nearestWanted returns the closest level band that still needs questions and
// how far the template is from it.
func (p *picker) nearestWanted(t TemplateMeta) (level, distance int) {
	distance = math.MaxInt
	for _, l := range p.levels {
		if d := max(p.band[t.Difficulty]-l, l-p.band[t.Difficulty]); p.wanted[l] > 0 && d < distance {
			level, distance = l, d
		}
	}
	return level, distance
}
