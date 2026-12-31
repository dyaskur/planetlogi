package mathengine

// QuestionReview shows one question of a finished game: what the student
// answered and how it is solved. It holds the solution, so it must never be sent
// while the game can still be played.
type QuestionReview struct {
	Index           int               `json:"index"`
	Question        RenderedQuestion  `json:"question"`
	Answered        bool              `json:"answered" doc:"False when a box was left empty; that is no mistake"`
	IsCorrect       bool              `json:"isCorrect"`
	SubmittedAnswer map[string]string `json:"submittedAnswer,omitempty"`
	WorkedSolution  WorkedSolution    `json:"workedSolution"`
}

// ReviewAnswer grades one stored answer again and puts the solution next to it.
func ReviewAnswer(index int, problem GeneratedProblem, submitted map[string]string) QuestionReview {
	correct := Grade(problem, submitted).IsCorrect
	return QuestionReview{
		Index:           index,
		Question:        problem.Question,
		Answered:        correct || len(BlankAnswerKeys(problem, submitted)) == 0,
		IsCorrect:       correct,
		SubmittedAnswer: submitted,
		WorkedSolution:  problem.Solution,
	}
}
