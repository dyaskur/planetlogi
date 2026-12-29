package training

import (
	"context"
	"testing"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/academy"
)

func TestIssue128Grade4TablesAndLineGraphSkillsMappedToTrainingAndAcademy(t *testing.T) {
	expected := []struct {
		skill       string
		template    string
		lesson      string
		diagramType string
		nameEN      string
		nameID      string
		lessonTitle string
	}{
		{skill: "data-table-read", template: "g4_table_read", lesson: "g4-dh-l5", diagramType: "data_table", nameEN: "Read a Data Table Cell", nameID: "Membaca Sel Tabel Data", lessonTitle: "Reading a Data Table Cell"},
		{skill: "data-table-line-match", template: "g4_table_line_match", lesson: "g4-dh-l6", diagramType: "line_graph", nameEN: "Match a Table to a Line Graph", nameID: "Mencocokkan Tabel ke Grafik Garis", lessonTitle: "Matching a Table to a Line Graph"},
		{skill: "data-line-graph-change", template: "g4_line_graph_change", lesson: "g4-dh-l7", diagramType: "line_graph", nameEN: "Calculate Adjacent Changes", nameID: "Menghitung Perubahan Berurutan", lessonTitle: "Calculating Adjacent Changes"},
		{skill: "data-line-graph-largest-rise", template: "g4_line_graph_largest_rise", lesson: "g4-dh-l8", diagramType: "line_graph", nameEN: "Identify the Largest Rise", nameID: "Menentukan Kenaikan Terbesar", lessonTitle: "Identifying the Largest Rise"},
	}

	train := NewService(nil)
	acad := academy.NewService(nil)
	ctx := context.Background()

	for _, tc := range expected {
		t.Run(tc.skill, func(t *testing.T) {
			for _, track := range []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "CAMBRIDGE_0096"} {
				for _, locale := range []string{"en", "id"} {
					skills, err := train.ListSkills("stu-128", track, 4, locale)
					if err != nil {
						t.Fatalf("ListSkills(%s, %s): %v", track, locale, err)
					}
					var matches []SkillView
					for _, sk := range skills {
						if sk.Code == tc.skill {
							matches = append(matches, sk)
						}
					}
					if len(matches) != 1 {
						t.Fatalf("skill %s appears %d times in %s/%s Training list, want 1", tc.skill, len(matches), track, locale)
					}
					got := matches[0]
					wantName := tc.nameEN
					if locale == "id" {
						wantName = tc.nameID
					}
					if got.Name != wantName || got.TemplateCode != tc.template || got.Grade != 4 || got.Category != "CORE" {
						t.Fatalf("skill %s view mismatch: %+v want name=%q template=%q", tc.skill, got, wantName, tc.template)
					}
				}
			}

			if got := academy.LessonCodeForSkill(tc.skill); got != tc.lesson {
				t.Fatalf("LessonCodeForSkill(%s)=%q want %q", tc.skill, got, tc.lesson)
			}

			for _, locale := range []string{"en", "id"} {
				sess, err := train.StartPracticeSession("stu-128", tc.skill, locale)
				if err != nil {
					t.Fatalf("StartPracticeSession(%s): %v", tc.skill, err)
				}
				if len(sess.Questions) != 10 {
					t.Fatalf("skill %s session has %d questions, want 10", tc.skill, len(sess.Questions))
				}
				seen := map[string]bool{}
				for _, q := range sess.Questions {
					if q.SkillCode != tc.skill || q.TemplateCode != tc.template {
						t.Fatalf("session question mismatch: skill=%q template=%q", q.SkillCode, q.TemplateCode)
					}
					if q.VideoTutorialID != tc.lesson {
						t.Fatalf("session question tutorial=%q want lesson %q", q.VideoTutorialID, tc.lesson)
					}
					if seen[q.ID] {
						t.Fatalf("duplicate question ID %q", q.ID)
					}
					seen[q.ID] = true
					if q.Stem == "" || len(q.Hints) == 0 || q.Diagram == nil || q.Diagram.Type != tc.diagramType {
						t.Fatalf("incomplete question %+v", q)
					}
				}

				detail, err := acad.GetLesson(ctx, "stu-128", tc.lesson, locale)
				if err != nil {
					t.Fatalf("GetLesson(%s, %s): %v", tc.lesson, locale, err)
				}
				if detail.SkillCode != tc.skill {
					t.Fatalf("lesson %s skill=%q want %q", tc.lesson, detail.SkillCode, tc.skill)
				}
				if locale == "en" && detail.Title != tc.lessonTitle {
					t.Fatalf("lesson %s title=%q want %q", tc.lesson, detail.Title, tc.lessonTitle)
				}
				if locale == "id" && detail.Title == "" {
					t.Fatalf("lesson %s missing Indonesian title", tc.lesson)
				}
				if len(detail.SelfCheck) == 0 || detail.SelfCheck[0].Label == "" {
					t.Fatalf("lesson %s missing localized self-check", tc.lesson)
				}
				if len(detail.DoAndLearn) != 4 {
					t.Fatalf("lesson %s has %d Do & Learn questions, want 4", tc.lesson, len(detail.DoAndLearn))
				}
				for _, q := range detail.DoAndLearn {
					if q.Question.SkillCode != tc.skill || q.Question.TemplateCode != tc.template {
						t.Fatalf("lesson %s Do & Learn question mismatch: %+v", tc.lesson, q.Question)
					}
					prob, ok := mathengine.GenerateByCode(q.Question.TemplateCode, q.Question.Seed, locale)
					if !ok {
						t.Fatalf("lesson %s template %s failed", tc.lesson, q.Question.TemplateCode)
					}
					if !mathengine.Grade(prob, prob.Solution.CorrectAnswers).IsCorrect {
						t.Fatalf("lesson %s question %d does not self-grade", tc.lesson, q.Index)
					}
					if prob.Question.Diagram == nil || prob.Question.Diagram.Type != tc.diagramType {
						t.Fatalf("lesson %s question %d diagram=%+v want %q", tc.lesson, q.Index, prob.Question.Diagram, tc.diagramType)
					}
				}
			}
		})
	}
}
