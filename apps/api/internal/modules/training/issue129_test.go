package training

import (
	"context"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/academy"
	"testing"
)

func TestIssue129MeanSkillMappings(t *testing.T) {
	train := NewService(nil)
	acad := academy.NewService(nil)
	cases := []struct {
		skill, template, lesson string
		tracks                  []string
	}{
		{"data-mean-total", "g5_mean_recover_total", "g5-aa-l7", []string{"SINGAPORE_MOE", "CAMBRIDGE_0096"}},
		{"data-average-missing", "g5_average_find_missing", "g5-aa-l6", []string{"SINGAPORE_MOE", "CAMBRIDGE_0096", "CHALLENGING_MATHS"}},
		{"data-mean-add-value", "g5_mean_add_value", "g5-aa-l8", []string{"SINGAPORE_MOE", "CAMBRIDGE_0096"}},
	}
	for _, tc := range cases {
		for _, locale := range []string{"en", "id"} {
			for _, track := range tc.tracks {
				skills, err := train.ListSkills("issue129", track, 5, locale)
				if err != nil {
					t.Fatal(err)
				}
				count := 0
				for _, s := range skills {
					if s.Code == tc.skill {
						count++
						if s.TemplateCode != tc.template || s.Grade != 5 || s.Name == "" {
							t.Fatalf("bad skill: %+v", s)
						}
					}
				}
				if count != 1 {
					t.Fatalf("%s %s %s: %d", tc.skill, track, locale, count)
				}
			}
			if got := academy.LessonCodeForSkill(tc.skill); got != tc.lesson {
				t.Fatalf("lesson %s: %s", tc.skill, got)
			}
			detail, err := acad.GetLesson(context.Background(), "issue129", tc.lesson, locale)
			if err != nil {
				t.Fatal(err)
			}
			if detail.SkillCode != tc.skill || len(detail.SelfCheck) == 0 || detail.SelfCheck[0].Label == "" {
				t.Fatalf("bad lesson %+v", detail)
			}
			sess, err := train.StartPracticeSession("issue129", tc.skill, locale)
			if err != nil {
				t.Fatal(err)
			}
			if len(sess.Questions) != 10 {
				t.Fatal("bad session size")
			}
			for _, q := range sess.Questions {
				if q.SkillCode != tc.skill || q.VideoTutorialID != tc.lesson {
					t.Fatalf("bad question: %+v", q)
				}
			}
		}
	}
}
