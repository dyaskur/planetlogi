package braingalaxy

import (
	"fmt"
)

// GameMove represents a single verifiable player action in a Brain Galaxy mini-game.
// Pointer fields distinguish omitted JSON properties from explicit zero/false values.
type GameMove struct {
	Kind        string `json:"kind"`
	Board       *int   `json:"board,omitempty"`
	FirstID     string `json:"firstId,omitempty"`
	SecondID    string `json:"secondId,omitempty"`
	Round       *int   `json:"round,omitempty"`
	Accept      *bool  `json:"accept,omitempty"`
	Side        string `json:"side,omitempty"`
	Level       *int   `json:"level,omitempty"`
	Weights     []int  `json:"weights,omitempty"`
	TileIndices []int  `json:"tileIndices,omitempty"`
}

type memoryCard struct {
	ID     string
	PairID int
}

type flexRound struct {
	Rule           string
	Number         int
	Color          string
	ExpectedAccept bool
}

type speedRound struct {
	LeftVal  int
	RightVal int
	Winner   string
}

type balancePuzzle struct {
	TargetWeight     int
	AvailableWeights []int
}

type pathfinderLevel struct {
	TargetSum int
	Tiles     []int
}

var allowedBalanceWeights = map[int]bool{
	2:  true,
	3:  true,
	5:  true,
	7:  true,
	8:  true,
	10: true,
}

func posMod(n, mod int) int {
	return ((n % mod) + mod) % mod
}

func normalizeSeed(seed int64) int {
	n := int(seed % 997)
	return posMod(n, 997)
}

func createMemoryDeck(seed int64) []memoryCard {
	const pairCount = 6
	cards := make([]memoryCard, 0, pairCount*2)
	for idx := 0; idx < pairCount; idx++ {
		cards = append(cards,
			memoryCard{ID: fmt.Sprintf("p%d-a", idx), PairID: idx},
			memoryCard{ID: fmt.Sprintf("p%d-b", idx), PairID: idx},
		)
	}
	s := normalizeSeed(seed)
	for i := len(cards) - 1; i > 0; i-- {
		j := posMod(i*7+s*3, i+1)
		cards[i], cards[j] = cards[j], cards[i]
	}
	return cards
}

func generateFlexRound(round int, seed int64) flexRound {
	s := normalizeSeed(seed)
	rule := "CYAN"
	if posMod(round+(s%4), 4) < 2 {
		rule = "EVEN"
	}
	num := posMod(round*7+3+s*3, 19) + 1
	color := "amber"
	if posMod(round*5+1+s, 2) == 0 {
		color = "cyan"
	}
	expected := color == "cyan"
	if rule == "EVEN" {
		expected = num%2 == 0
	}
	return flexRound{
		Rule:           rule,
		Number:         num,
		Color:          color,
		ExpectedAccept: expected,
	}
}

func generateSpeedRound(round int, seed int64) speedRound {
	s := normalizeSeed(seed)
	a := posMod(round*3+4+s, 9) + 2
	b := posMod(round*5+2+s*2, 8) + 2
	c := posMod(round*4+5+s*3, 9) + 2
	d := posMod(round*2+3+s*5, 8) + 2
	leftVal := a + b*2
	rightVal := c + d*2
	if rightVal == leftVal {
		rightVal++
	}
	winner := "right"
	if leftVal > rightVal {
		winner = "left"
	}
	return speedRound{
		LeftVal:  leftVal,
		RightVal: rightVal,
		Winner:   winner,
	}
}

func generateBalancePuzzle(level int, seed int64) balancePuzzle {
	s := normalizeSeed(seed)
	return balancePuzzle{
		TargetWeight:     10 + posMod(level+s, 6)*5,
		AvailableWeights: []int{2, 3, 5, 7, 8, 10},
	}
}

func generatePathfinderLevel(level int, seed int64) pathfinderLevel {
	s := normalizeSeed(seed)
	base := 4 + posMod(level+s, 5)*2
	tiles := []int{base, base + 2, base + 3, base + 5, base + 1, base + 4}
	return pathfinderLevel{
		TargetSum: tiles[0] + tiles[2] + tiles[3],
		Tiles:     tiles,
	}
}

// VerifyGameMoves replays and validates a player's submitted move transcript against
// the session's server-issued seed and elapsed play duration, returning the authoritative score.
func VerifyGameMoves(gameID string, seed int64, accountedMs int64, moves []GameMove) (int, error) {
	elapsedSec := int64(1)
	if accountedMs > 0 {
		elapsedSec = (accountedMs + 999) / 1000
		if elapsedSec < 1 {
			elapsedSec = 1
		}
	}

	var maxMoves int
	switch gameID {
	case "orbit-pairs":
		// Duration-based ceiling only: valid Orbit Pairs sessions can advance
		// beyond 100 boards (600 pairs) within the daily cap, so there is no
		// fixed board-count ceiling here.
		maxMoves = 6 + int(elapsedSec)*2
	case "rule-switcher", "comet-blitz":
		maxMoves = 12 + int(elapsedSec)*4
	case "balance-scale", "star-pathfinder":
		maxMoves = 10 + int(elapsedSec)*2
	default:
		return 0, ErrGameNotFound
	}
	if len(moves) > maxMoves {
		return 0, fmt.Errorf("%w: move count exceeds play duration ceiling", ErrInvalidScoreProof)
	}

	switch gameID {
	case "orbit-pairs":
		currentBoard := 0
		matched := make(map[int]bool, 6)
		deckByID := make(map[string]memoryCard, 12)
		loadBoard := func(board int) {
			deck := createMemoryDeck(seed + int64(board))
			clear(deckByID)
			for _, c := range deck {
				deckByID[c.ID] = c
			}
		}
		loadBoard(currentBoard)
		score := 0
		for _, m := range moves {
			if m.Kind != "memory_pair" || m.Board == nil || *m.Board < 0 {
				return 0, fmt.Errorf("%w: invalid memory move", ErrInvalidScoreProof)
			}
			if len(matched) == 6 {
				currentBoard++
				clear(matched)
				loadBoard(currentBoard)
			}
			if *m.Board != currentBoard {
				return 0, fmt.Errorf("%w: memory board sequence mismatch", ErrInvalidScoreProof)
			}
			if m.FirstID == "" || m.SecondID == "" || m.FirstID == m.SecondID {
				return 0, fmt.Errorf("%w: invalid memory card pair", ErrInvalidScoreProof)
			}
			first, ok1 := deckByID[m.FirstID]
			second, ok2 := deckByID[m.SecondID]
			if !ok1 || !ok2 || first.PairID != second.PairID || matched[first.PairID] {
				return 0, fmt.Errorf("%w: unmatched or duplicate memory pair", ErrInvalidScoreProof)
			}
			matched[first.PairID] = true
			score += 25
		}
		return score, nil

	case "rule-switcher":
		score := 0
		for idx, m := range moves {
			if m.Kind != "flex_answer" || m.Round == nil || m.Accept == nil || *m.Round != idx {
				return 0, fmt.Errorf("%w: invalid flexibility move", ErrInvalidScoreProof)
			}
			expected := generateFlexRound(idx, seed)
			if *m.Accept == expected.ExpectedAccept {
				score += 15
			}
		}
		return score, nil

	case "comet-blitz":
		score := 0
		for idx, m := range moves {
			if m.Kind != "speed_pick" || m.Round == nil || *m.Round != idx || (m.Side != "left" && m.Side != "right") {
				return 0, fmt.Errorf("%w: invalid speed move", ErrInvalidScoreProof)
			}
			expected := generateSpeedRound(idx, seed)
			if m.Side == expected.Winner {
				score += 20
			}
		}
		return score, nil

	case "balance-scale":
		score := 0
		for idx, m := range moves {
			if m.Kind != "balance_solve" || m.Level == nil || *m.Level != idx {
				return 0, fmt.Errorf("%w: invalid balance move", ErrInvalidScoreProof)
			}
			if len(m.Weights) < 1 || len(m.Weights) > 20 {
				return 0, fmt.Errorf("%w: invalid weight count", ErrInvalidScoreProof)
			}
			sum := 0
			for _, w := range m.Weights {
				if !allowedBalanceWeights[w] {
					return 0, fmt.Errorf("%w: invalid weight value", ErrInvalidScoreProof)
				}
				sum += w
			}
			puzzle := generateBalancePuzzle(idx, seed)
			if sum != puzzle.TargetWeight {
				return 0, fmt.Errorf("%w: weights do not match target", ErrInvalidScoreProof)
			}
			score += 30
		}
		return score, nil

	case "star-pathfinder":
		score := 0
		for idx, m := range moves {
			if m.Kind != "pathfinder_solve" || m.Level == nil || *m.Level != idx {
				return 0, fmt.Errorf("%w: invalid pathfinder move", ErrInvalidScoreProof)
			}
			if len(m.TileIndices) != 3 {
				return 0, fmt.Errorf("%w: pathfinder move requires 3 tile indices", ErrInvalidScoreProof)
			}
			lvl := generatePathfinderLevel(idx, seed)
			seen := make(map[int]bool, 3)
			sum := 0
			for _, tileIdx := range m.TileIndices {
				if tileIdx < 0 || tileIdx >= len(lvl.Tiles) || seen[tileIdx] {
					return 0, fmt.Errorf("%w: invalid or duplicate tile index", ErrInvalidScoreProof)
				}
				seen[tileIdx] = true
				sum += lvl.Tiles[tileIdx]
			}
			if sum != lvl.TargetSum {
				return 0, fmt.Errorf("%w: tiles do not match target sum", ErrInvalidScoreProof)
			}
			score += 35
		}
		return score, nil
	}
	return 0, ErrGameNotFound
}
