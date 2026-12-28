package dailyorbit

import (
	"context"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
)

type metaSpyRecorder struct {
	source string
	tz     string
	skill  string
	calls  int
}

func (m *metaSpyRecorder) RecordSkillAttempt(_ context.Context, _, _, _ string, _ bool) error {
	m.calls++
	return nil
}

func (m *metaSpyRecorder) RecordSkillAttemptWithMeta(_ context.Context, _, _, skillCode, source, tz string, _ bool) error {
	m.calls++
	m.skill = skillCode
	m.source = source
	m.tz = tz
	return nil
}

func (m *metaSpyRecorder) RecordSkillAttemptWithMetaTx(_ context.Context, _ pgx.Tx, _, _, skillCode, source, tz string, _ bool) error {
	m.calls++
	m.skill = skillCode
	m.source = source
	m.tz = tz
	return nil
}

func TestDailyOrbitPassesSourceAndTimezoneToMetaAttemptRecorder(t *testing.T) {
	svc := NewService(nil, nil)
	svc.nowClock = func() time.Time { return time.Date(2026, 12, 28, 3, 0, 0, 0, time.UTC) } // 10:00 WIB
	spy := &metaSpyRecorder{}
	svc.SetAttemptRecorder(spy)

	ctx := context.Background()
	sess, err := svc.GetToday(ctx, "stu-meta", 1, "Asia/Makassar", "en")
	if err != nil {
		t.Fatalf("GetToday: %v", err)
	}
	slot := sess.Slots[0]
	prob, _ := mathengine.GenerateByCode(slot.Question.TemplateCode, slot.Question.Seed, "en")
	if _, _, err := svc.SubmitAnswer(ctx, "stu-meta", 1, "Asia/Makassar", "en", 1, prob.Solution.CorrectAnswers, slot.Question.TemplateCode, slot.Question.Seed); err != nil {
		t.Fatalf("SubmitAnswer: %v", err)
	}
	if spy.calls != 1 || spy.source != "DAILY_ORBIT" || spy.tz != "Asia/Makassar" || spy.skill == "" {
		t.Fatalf("expected meta recorder called with DAILY_ORBIT/Asia/Makassar, got %+v", spy)
	}
}
