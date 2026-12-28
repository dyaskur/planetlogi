package mathengine

import (
	"errors"
	"reflect"
	"testing"
)

func TestValidateSubmissionRejectsBlankRequiredAnswerParts(t *testing.T) {
	cases := []struct {
		name       string
		inputType  InputType
		expected   map[string]string
		submitted  map[string]string
		wantBlank  []string
		wantReject bool
	}{
		{
			name:       "single numeric missing answer",
			inputType:  InputSingleNumeric,
			expected:   map[string]string{"answer": "5"},
			submitted:  nil,
			wantBlank:  []string{"answer"},
			wantReject: true,
		},
		{
			name:       "single numeric whitespace only",
			inputType:  InputSingleNumeric,
			expected:   map[string]string{"answer": "5"},
			submitted:  map[string]string{"answer": " \t\n"},
			wantBlank:  []string{"answer"},
			wantReject: true,
		},
		{
			name:      "single numeric filled",
			inputType: InputSingleNumeric,
			expected:  map[string]string{"answer": "5"},
			submitted: map[string]string{"answer": " 5 "},
		},
		{
			name:       "multi numeric partial answer rejected",
			inputType:  InputMultiNumeric,
			expected:   map[string]string{"tens": "3", "ones": "4"},
			submitted:  map[string]string{"tens": "3", "ones": "   "},
			wantBlank:  []string{"ones"},
			wantReject: true,
		},
		{
			name:       "multi numeric missing part rejected",
			inputType:  InputMultiNumeric,
			expected:   map[string]string{"tens": "3", "ones": "4"},
			submitted:  map[string]string{"tens": "3"},
			wantBlank:  []string{"ones"},
			wantReject: true,
		},
		{
			name:      "multi numeric all parts filled",
			inputType: InputMultiNumeric,
			expected:  map[string]string{"tens": "3", "ones": "4"},
			submitted: map[string]string{"tens": "3", "ones": "4"},
		},
		{
			name:       "fraction numerator and denominator required",
			inputType:  InputFraction,
			expected:   map[string]string{"numerator": "3", "denominator": "4"},
			submitted:  map[string]string{"numerator": "3", "denominator": "  "},
			wantBlank:  []string{"denominator"},
			wantReject: true,
		},
		{
			name:      "fraction both parts filled",
			inputType: InputFraction,
			expected:  map[string]string{"numerator": "3", "denominator": "4"},
			submitted: map[string]string{"numerator": "3", "denominator": "4"},
		},
		{
			name:       "single fraction answer whitespace only",
			inputType:  InputFraction,
			expected:   map[string]string{"answer": "3/4"},
			submitted:  map[string]string{"answer": "   "},
			wantBlank:  []string{"answer"},
			wantReject: true,
		},
		{
			name:      "single fraction answer filled",
			inputType: InputFraction,
			expected:  map[string]string{"answer": "3/4"},
			submitted: map[string]string{"answer": "3/4"},
		},
		{
			name:       "mcq missing choice",
			inputType:  InputMCQ,
			expected:   map[string]string{"choice": "B"},
			submitted:  map[string]string{},
			wantBlank:  []string{"choice"},
			wantReject: true,
		},
		{
			name:       "mcq whitespace choice",
			inputType:  InputMCQ,
			expected:   map[string]string{"choice": "B"},
			submitted:  map[string]string{"choice": "   "},
			wantBlank:  []string{"choice"},
			wantReject: true,
		},
		{
			name:      "mcq choice selected",
			inputType: InputMCQ,
			expected:  map[string]string{"choice": "B"},
			submitted: map[string]string{"choice": "B"},
		},
		{
			name:       "order independent parts require every key",
			inputType:  InputMultiNumeric,
			expected:   map[string]string{"b": "2", "a": "1"},
			submitted:  map[string]string{"b": " "},
			wantBlank:  []string{"a", "b"},
			wantReject: true,
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			problem := GeneratedProblem{
				Question: RenderedQuestion{InputType: tc.inputType},
				Solution: WorkedSolution{CorrectAnswers: tc.expected},
			}
			gotBlank := BlankAnswerKeys(problem, tc.submitted)
			if !reflect.DeepEqual(gotBlank, tc.wantBlank) {
				t.Fatalf("BlankAnswerKeys() = %v, want %v", gotBlank, tc.wantBlank)
			}
			err := ValidateSubmission(problem, tc.submitted)
			if tc.wantReject {
				if !errors.Is(err, ErrBlankAnswer) {
					t.Fatalf("ValidateSubmission() err = %v, want ErrBlankAnswer", err)
				}
			} else if err != nil {
				t.Fatalf("ValidateSubmission() err = %v, want nil", err)
			}
		})
	}
}
