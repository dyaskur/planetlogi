package supernova

import (
	"crypto/sha256"
	"encoding/binary"
	"fmt"
	"math"
	"math/rand"
	"sort"
)

const (
	// sightTargetRadius is the normalized (0..1) hit radius for each spot.
	sightTargetRadius = 0.07
	// sightMinSpacing ensures two chosen targets never overlap so a single tap
	// cannot accidentally hit two differences (strictly > 2 * sightTargetRadius).
	sightMinSpacing = 0.19
)

// SceneObject is a single code-drawn element in a Super Sight cosmic scene.
// Both SceneA (original) and SceneB (modified) are returned as complete lists
// so the client renders them without receiving an explicit list of differences.
type SceneObject struct {
	ID       string  `json:"id"`
	Kind     string  `json:"kind"`
	X        float64 `json:"x"`
	Y        float64 `json:"y"`
	Scale    float64 `json:"scale"`
	Rotation float64 `json:"rotation"`
	Color    string  `json:"color"`
	Accent   string  `json:"accent,omitempty"`
}

type sightChangeKind string

const (
	changeMissing sightChangeKind = "missing"
	changeColor   sightChangeKind = "color"
	changeRotate  sightChangeKind = "rotate"
	changeScale   sightChangeKind = "scale"
)

type sightChangeSpec struct {
	kind     sightChangeKind
	altColor string
	rotDelta float64
	scaleMul float64
}

type sightCatalogItem struct {
	base    SceneObject
	changes []sightChangeSpec
}

// sightCatalog holds 20 code-drawn cosmic objects spread across the normalized
// (0..1 x 0..1) canvas with generous margins so every target stays strictly
// inside [0, 1] including its hit radius.
var sightCatalog = []sightCatalogItem{
	{
		base:    SceneObject{ID: "obj-ringed-planet", Kind: "ringed_planet", X: 0.14, Y: 0.22, Scale: 1.0, Rotation: 0, Color: "#6366F1", Accent: "#FBBF24"},
		changes: []sightChangeSpec{{kind: changeColor, altColor: "#22D3EE"}, {kind: changeRotate, rotDelta: 45}},
	},
	{
		base:    SceneObject{ID: "obj-star-top", Kind: "star", X: 0.34, Y: 0.16, Scale: 1.0, Rotation: 0, Color: "#FBBF24", Accent: "#FEF08A"},
		changes: []sightChangeSpec{{kind: changeColor, altColor: "#EC4899"}, {kind: changeScale, scaleMul: 1.45}},
	},
	{
		base:    SceneObject{ID: "obj-comet", Kind: "comet", X: 0.52, Y: 0.18, Scale: 1.0, Rotation: -15, Color: "#38BDF8", Accent: "#E0F2FE"},
		changes: []sightChangeSpec{{kind: changeRotate, rotDelta: 180}, {kind: changeMissing}},
	},
	{
		base:    SceneObject{ID: "obj-crescent-moon", Kind: "moon", X: 0.70, Y: 0.16, Scale: 1.0, Rotation: 0, Color: "#E2E8F0", Accent: "#94A3B8"},
		changes: []sightChangeSpec{{kind: changeColor, altColor: "#FDE047"}, {kind: changeRotate, rotDelta: 160}},
	},
	{
		base:    SceneObject{ID: "obj-rocket", Kind: "rocket", X: 0.87, Y: 0.24, Scale: 1.0, Rotation: 0, Color: "#E2E8F0", Accent: "#3B82F6"},
		changes: []sightChangeSpec{{kind: changeColor, altColor: "#F97316"}, {kind: changeScale, scaleMul: 0.68}},
	},
	{
		base:    SceneObject{ID: "obj-satellite", Kind: "satellite", X: 0.22, Y: 0.40, Scale: 1.0, Rotation: 10, Color: "#94A3B8", Accent: "#22D3EE"},
		changes: []sightChangeSpec{{kind: changeRotate, rotDelta: 90}, {kind: changeMissing}},
	},
	{
		base:    SceneObject{ID: "obj-nebula", Kind: "nebula", X: 0.42, Y: 0.36, Scale: 1.0, Rotation: 0, Color: "#A855F7", Accent: "#EC4899"},
		changes: []sightChangeSpec{{kind: changeColor, altColor: "#14B8A6"}, {kind: changeScale, scaleMul: 1.4}},
	},
	{
		base:    SceneObject{ID: "obj-ufo", Kind: "ufo", X: 0.62, Y: 0.38, Scale: 1.0, Rotation: 0, Color: "#10B981", Accent: "#FBBF24"},
		changes: []sightChangeSpec{{kind: changeColor, altColor: "#F43F5E"}, {kind: changeMissing}},
	},
	{
		base:    SceneObject{ID: "obj-asteroid", Kind: "asteroid", X: 0.80, Y: 0.44, Scale: 1.0, Rotation: 0, Color: "#9CA3AF", Accent: "#6B7280"},
		changes: []sightChangeSpec{{kind: changeScale, scaleMul: 1.5}, {kind: changeRotate, rotDelta: 120}},
	},
	{
		base:    SceneObject{ID: "obj-mini-planet", Kind: "planet", X: 0.11, Y: 0.56, Scale: 1.0, Rotation: 0, Color: "#FB7185", Accent: "#FDA4AF"},
		changes: []sightChangeSpec{{kind: changeColor, altColor: "#34D399"}, {kind: changeMissing}},
	},
	{
		base:    SceneObject{ID: "obj-meteor", Kind: "meteor", X: 0.34, Y: 0.54, Scale: 1.0, Rotation: 20, Color: "#F97316", Accent: "#FDE047"},
		changes: []sightChangeSpec{{kind: changeRotate, rotDelta: 140}, {kind: changeScale, scaleMul: 0.65}},
	},
	{
		base:    SceneObject{ID: "obj-beacon", Kind: "beacon", X: 0.54, Y: 0.58, Scale: 1.0, Rotation: 0, Color: "#22D3EE", Accent: "#FFFFFF"},
		changes: []sightChangeSpec{{kind: changeColor, altColor: "#FACC15"}, {kind: changeMissing}},
	},
	{
		base:    SceneObject{ID: "obj-star-mid", Kind: "star", X: 0.72, Y: 0.56, Scale: 0.9, Rotation: 18, Color: "#38BDF8", Accent: "#BAE6FD"},
		changes: []sightChangeSpec{{kind: changeColor, altColor: "#F59E0B"}, {kind: changeScale, scaleMul: 1.5}},
	},
	{
		base:    SceneObject{ID: "obj-telescope", Kind: "telescope", X: 0.88, Y: 0.64, Scale: 1.0, Rotation: -20, Color: "#CBD5E1", Accent: "#6366F1"},
		changes: []sightChangeSpec{{kind: changeRotate, rotDelta: 60}, {kind: changeMissing}},
	},
	{
		base:    SceneObject{ID: "obj-dome", Kind: "dome", X: 0.19, Y: 0.74, Scale: 1.0, Rotation: 0, Color: "#A855F7", Accent: "#C084FC"},
		changes: []sightChangeSpec{{kind: changeColor, altColor: "#06B6D4"}, {kind: changeScale, scaleMul: 1.3}},
	},
	{
		base:    SceneObject{ID: "obj-antenna", Kind: "antenna", X: 0.36, Y: 0.76, Scale: 1.0, Rotation: 0, Color: "#22D3EE", Accent: "#0EA5E9"},
		changes: []sightChangeSpec{{kind: changeMissing}, {kind: changeRotate, rotDelta: 45}},
	},
	{
		base:    SceneObject{ID: "obj-crater", Kind: "crater", X: 0.50, Y: 0.82, Scale: 1.0, Rotation: 0, Color: "#475569", Accent: "#334155"},
		changes: []sightChangeSpec{{kind: changeScale, scaleMul: 1.45}, {kind: changeColor, altColor: "#7C3AED"}},
	},
	{
		base:    SceneObject{ID: "obj-solar-panel", Kind: "solar_panel", X: 0.64, Y: 0.78, Scale: 1.0, Rotation: 0, Color: "#2563EB", Accent: "#93C5FD"},
		changes: []sightChangeSpec{{kind: changeColor, altColor: "#16A34A"}, {kind: changeRotate, rotDelta: 35}},
	},
	{
		base:    SceneObject{ID: "obj-rover", Kind: "rover", X: 0.78, Y: 0.76, Scale: 1.0, Rotation: 0, Color: "#10B981", Accent: "#94A3B8"},
		changes: []sightChangeSpec{{kind: changeColor, altColor: "#F59E0B"}, {kind: changeScale, scaleMul: 0.7}},
	},
	{
		base:    SceneObject{ID: "obj-flag", Kind: "flag", X: 0.89, Y: 0.84, Scale: 1.0, Rotation: 0, Color: "#FBBF24", Accent: "#EF4444"},
		changes: []sightChangeSpec{{kind: changeMissing}, {kind: changeColor, altColor: "#EC4899"}},
	},
}

// sightPuzzle holds the complete generated puzzle for a session.
type sightPuzzle struct {
	id             string
	seed           int64
	sceneA         []SceneObject
	sceneB         []SceneObject
	targets        []DiffTarget
	practiceLayout bool
}

// challengeSightSeed derives a fair deterministic seed shared by every student
// on the same weekKey and attempt number.
func challengeSightSeed(weekKey string, attempt int) int64 {
	sum := sha256.Sum256([]byte(fmt.Sprintf("super-sight:challenge:%s:%d", weekKey, attempt)))
	v := int64(binary.BigEndian.Uint64(sum[:8]) & 0x7FFFFFFFFFFFFFFF)
	if v == 0 {
		return 1
	}
	return v
}

// practiceSightSeed derives a separate seed space for practice mode so
// practice runs never collide with or reveal challenge seeds.
func practiceSightSeed(raw int64) int64 {
	sum := sha256.Sum256([]byte(fmt.Sprintf("super-sight:practice:%d", raw)))
	v := int64(binary.BigEndian.Uint64(sum[:8]) & 0x7FFFFFFFFFFFFFFF)
	if v == 0 {
		return 2
	}
	return v
}

// generateSightPuzzle builds a deterministic Super Sight puzzle with two
// complete object lists and 5 well-spaced difference targets.
func generateSightPuzzle(seed int64, isPractice bool, puzzleID string) sightPuzzle {
	// Each catalog index has a unique position. The parity of their sum
	// partitions whole layouts independently of order, week and attempt.
	// Persist the accepted seed so resuming never repeats the selection.
	for range 64 {
		puzzle := sightPuzzleFromSeed(seed, isPractice, puzzleID)
		if len(puzzle.targets) == SuperSightDiffCount && puzzle.practiceLayout == isPractice {
			return puzzle
		}
		seed++
	}
	// Fail closed if catalog changes make a partition unreachable.
	return sightPuzzle{}
}

func sightPuzzleFromSeed(seed int64, isPractice bool, puzzleID string) sightPuzzle {
	rng := rand.New(rand.NewSource(seed))
	n := len(sightCatalog)

	// Pick 5 object indices with guaranteed minimum spacing.
	// Try shuffled passes first; in the unlikely event a greedy pass stalls
	// below 5, retry with another shuffle from the same deterministic stream.
	var picked []int
	for attempt := 0; attempt < 64 && len(picked) < SuperSightDiffCount; attempt++ {
		order := rng.Perm(n)
		cand := make([]int, 0, SuperSightDiffCount)
		for _, idx := range order {
			item := sightCatalog[idx].base
			if item.X-sightTargetRadius < 0 || item.X+sightTargetRadius > 1 ||
				item.Y-sightTargetRadius < 0 || item.Y+sightTargetRadius > 1 {
				continue
			}
			tooClose := false
			for _, prev := range cand {
				p := sightCatalog[prev].base
				if math.Hypot(item.X-p.X, item.Y-p.Y) < sightMinSpacing {
					tooClose = true
					break
				}
			}
			if !tooClose {
				cand = append(cand, idx)
				if len(cand) == SuperSightDiffCount {
					break
				}
			}
		}
		if len(cand) == SuperSightDiffCount {
			picked = cand
		}
	}

	diffSet := make(map[int]sightChangeSpec, len(picked))
	targets := make([]DiffTarget, 0, len(picked))
	indexSum := 0
	sortedIdx := append([]int(nil), picked...)
	sort.Ints(sortedIdx)
	for i, idx := range sortedIdx {
		item := sightCatalog[idx]
		changeIdx := 0
		if len(item.changes) > 1 {
			changeIdx = rng.Intn(len(item.changes))
		}
		diffSet[idx] = item.changes[changeIdx]
		targets = append(targets, DiffTarget{
			ID:     i + 1,
			X:      item.base.X,
			Y:      item.base.Y,
			Radius: sightTargetRadius,
			Found:  false,
		})
		indexSum += idx
	}

	// Build two complete object lists (SceneA original, SceneB modified).
	// Practice mode uses a subtly shifted ambient star/planet tint order so its
	// pool feels distinct from Challenge runs.
	sceneA := make([]SceneObject, 0, n)
	sceneB := make([]SceneObject, 0, n)
	for idx, item := range sightCatalog {
		objA := item.base
		if isPractice && idx%4 == 0 {
			// Subtle practice-only variation on unpicked objects? Keep A & B
			// identical unless idx is in diffSet so practice stays 100% fair!
			objA.Rotation = math.Mod(objA.Rotation+15, 360)
		}
		sceneA = append(sceneA, objA)

		chg, hasDiff := diffSet[idx]
		if !hasDiff {
			sceneB = append(sceneB, objA)
			continue
		}
		switch chg.kind {
		case changeMissing:
			// Omit from SceneB so the object is missing without leaking a flag.
			continue
		case changeColor:
			objB := objA
			objB.Color = chg.altColor
			sceneB = append(sceneB, objB)
		case changeRotate:
			objB := objA
			objB.Rotation = math.Mod(objB.Rotation+chg.rotDelta, 360)
			sceneB = append(sceneB, objB)
		case changeScale:
			objB := objA
			objB.Scale = math.Round(objB.Scale*chg.scaleMul*100) / 100
			sceneB = append(sceneB, objB)
		default:
			sceneB = append(sceneB, objA)
		}
	}

	// Deterministic shuffle of SceneB order? No, keeping catalog order keeps
	// SVG layering consistent so an unpicked object never occludes differently.
	return sightPuzzle{
		id:             puzzleID,
		seed:           seed,
		sceneA:         sceneA,
		sceneB:         sceneB,
		targets:        targets,
		practiceLayout: indexSum%2 != 0,
	}
}
