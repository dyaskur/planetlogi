package notifications

import (
	"context"

	"github.com/dyaskur/planetlogi/apps/api/internal/modules/assignments"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/leaderboards"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/social"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/training"
)

// Sources lists the messages of the bell in the order in which it shows them.
func Sources(duels *social.Service, tasks *assignments.Service, events *leaderboards.Service, goals *training.Service) []Source {
	return []Source{
		func(ctx context.Context, st Student) ([]NotificationItem, error) {
			open, err := duels.OpenIncoming(ctx, st.ID, st.Grade)
			if err != nil {
				return nil, err
			}
			items := make([]NotificationItem, len(open))
			for i, duel := range open {
				items[i] = NotificationItem{ID: "duel:" + duel.ID, Type: TypeDuelIncoming, PilotName: duel.Opponent.MaskedName}
			}
			return items, nil
		},
		func(ctx context.Context, st Student) ([]NotificationItem, error) {
			open, err := tasks.ListForStudent(ctx, st.ID, "INCOMPLETE", "", 0)
			if err != nil {
				return nil, err
			}
			var items []NotificationItem
			for _, task := range open {
				if task.CompletedCount == 0 {
					items = append(items, NotificationItem{ID: "assignment:" + task.ID, Type: TypeAssignmentNew, Assignment: task.Title})
				}
			}
			return items, nil
		},
		func(ctx context.Context, st Student) ([]NotificationItem, error) {
			date, waiting, err := events.SundayMeteorWaiting(ctx, st.ID, st.Timezone)
			if err != nil || !waiting {
				return nil, err
			}
			return []NotificationItem{{ID: "meteor:" + date, Type: TypeSundayMeteor}}, nil
		},
		func(ctx context.Context, st Student) ([]NotificationItem, error) {
			gift, err := events.GetBonusGift(ctx, st.ID, st.Timezone)
			if err != nil || gift.Claimed {
				return nil, err
			}
			return []NotificationItem{{ID: "gift:" + gift.LocalDate, Type: TypeBonusGift, RewardAC: gift.RewardAC}}, nil
		},
		func(ctx context.Context, st Student) ([]NotificationItem, error) {
			goal, err := goals.GetWeeklyGoal(ctx, st.ID, st.Timezone)
			if err != nil || !goal.IsCompleted {
				return nil, err
			}
			return []NotificationItem{{ID: "weekly-goal:" + goal.WeekStartDate, Type: TypeWeeklyGoalReach}}, nil
		},
	}
}
