package mathengine

import (
	"hash/fnv"
	"math/rand"
)

const mcqShuffleVersion = 2

const mcqShuffleSalt = "mcq-shuffle-v2:"

func mcqShuffleSeed(code string, seed int64) int64 {
	h := fnv.New64a()
	_, _ = h.Write([]byte(mcqShuffleSalt + code))
	return int64(h.Sum64() ^ uint64(seed))
}

func mcqOptionLetter(index int) string {
	return string(rune('A' + index))
}

func shuffleMCQOptions(prob GeneratedProblem, code string, seed int64) GeneratedProblem {
	if prob.Question.InputType != InputMCQ || len(prob.Question.Options) <= 1 {
		return prob
	}

	original := prob.Question.Options
	correctKey := prob.Solution.CorrectAnswers["choice"]
	correctIdx := -1
	for i, opt := range original {
		if opt.Key == correctKey {
			correctIdx = i
			break
		}
	}
	if correctIdx < 0 {
		return prob
	}

	n := len(original)
	order := make([]int, n)
	for i := range order {
		order[i] = i
	}
	rng := rand.New(rand.NewSource(mcqShuffleSeed(code, seed)))
	for i := n - 1; i > 0; i-- {
		j := rng.Intn(i + 1)
		order[i], order[j] = order[j], order[i]
	}

	options := make([]MCQOption, n)
	newCorrectKey := ""
	for newIdx, origIdx := range order {
		key := mcqOptionLetter(newIdx)
		options[newIdx] = MCQOption{Key: key, Label: original[origIdx].Label}
		if origIdx == correctIdx {
			newCorrectKey = key
		}
	}

	answers := make(map[string]string, len(prob.Solution.CorrectAnswers))
	for k, v := range prob.Solution.CorrectAnswers {
		answers[k] = v
	}
	answers["choice"] = newCorrectKey

	prob.Question.Options = options
	prob.Solution.CorrectAnswers = answers
	return prob
}
