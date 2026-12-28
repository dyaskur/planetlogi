package training

import (
	"context"
	"errors"
	"reflect"
	"testing"
)

func TestActivePracticeRestoresLatestForStudent(t *testing.T) {
	ctx := context.Background()
	svc := NewService(nil)
	if _, err := svc.ActivePracticeSession(ctx, "one", "en"); !errors.Is(err, ErrSessionNotFound) {
		t.Fatalf("empty: %v", err)
	}
	first, err := svc.StartPracticeSession("one", "num-add-within-20", "en")
	if err != nil {
		t.Fatal(err)
	}
	latest, err := svc.StartPracticeSession("one", "num-add-within-20", "en")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.StartPracticeSession("other", "num-add-within-20", "en"); err != nil {
		t.Fatal(err)
	}
	svc.sessions[latest.SessionID].answered[3] = true
	svc.sessions[latest.SessionID].correct = 1
	svc.sessions[latest.SessionID].bookmarked[4] = true
	restored, err := svc.ActivePracticeSession(ctx, "one", "en")
	if err != nil {
		t.Fatal(err)
	}
	if restored.SessionID != latest.SessionID || restored.Answered != 1 || restored.Correct != 1 || !reflect.DeepEqual(restored.AnsweredIndexes, []int{3}) || !reflect.DeepEqual(restored.BookmarkedIndexes, []int{4}) || !reflect.DeepEqual(restored.Questions, latest.Questions) {
		t.Fatalf("incorrect restoration: %+v", restored)
	}
	for i := 1; i <= len(latest.Questions); i++ {
		svc.sessions[latest.SessionID].answered[i] = true
	}
	restored, err = svc.ActivePracticeSession(ctx, "one", "en")
	if err != nil || restored.SessionID != first.SessionID {
		t.Fatalf("completed selection: %+v %v", restored, err)
	}
}
