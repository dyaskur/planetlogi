package main

import (
	"context"
	"fmt"
	"log/slog"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/hibiken/asynq"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"

	"github.com/dyaskur/planetlogi/apps/api/internal/config"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/billing"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/profile"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/streak"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/training"
)

const (
	TaskLeaderboardRefresh   = "leaderboard:refresh"
	TaskMidnightStreakCheck  = "streak:midnight_reconcile"
	TaskAnnualGradeRollover  = "school:annual_rollover"
	TaskPrivacyJobReconcile  = "privacy:reconcile_jobs"
	TaskSkillAveragesRefresh = "training:refresh_skill_averages"
	TaskWeeklyParentDigest   = "parent:weekly_digest"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	cfg := config.Load()

	pool, err := pgxpool.New(context.Background(), cfg.DatabaseURL)
	if err != nil {
		logger.Error("failed to initialize postgres pool", "error", err)
		os.Exit(1)
	}
	defer pool.Close()

	streakSvc := streak.NewServiceWithPG(pool)
	trainingSvc := training.NewServiceWithPG(pool, nil)
	profileSvc := profile.NewServiceWithPG(pool, nil, streakSvc, nil, cfg.BillingEnabled)
	profileSvc.SetDigestConfig(cfg.AppEnv, cfg.WebOrigin)
	profileSvc.SetDigestParentOrigin(cfg.ParentOrigin)
	profileSvc.SetDigestUnsubscribeOrigin(cfg.DigestUnsubscribeOrigin)
	profileSvc.SetDigestSender(profile.NewLogOnlyDigestSender(cfg.AppEnv, logger))
	redisClient := redis.NewClient(&redis.Options{
		Addr:     cfg.RedisAddr,
		Password: cfg.RedisPassword,
		DB:       cfg.RedisDB,
	})
	defer func() { _ = redisClient.Close() }()
	privacySvc := billing.NewServiceWithPG(pool, redisClient, cfg.BillingEnabled)

	redisOpt := asynq.RedisClientOpt{
		Addr:     cfg.RedisAddr,
		Password: cfg.RedisPassword,
		DB:       cfg.RedisDB,
	}

	srv := asynq.NewServer(redisOpt, asynq.Config{
		Concurrency: 10,
		Queues: map[string]int{
			"critical": 6,
			"default":  3,
			"low":      1,
		},
	})

	mux := asynq.NewServeMux()
	mux.HandleFunc(TaskLeaderboardRefresh, func(_ context.Context, _ *asynq.Task) error {
		logger.Info("running leaderboard refresh job")
		return nil
	})
	mux.HandleFunc(TaskMidnightStreakCheck, func(ctx context.Context, _ *asynq.Task) error {
		count, err := streakSvc.ReconcileAllMidnight(ctx, time.Now())
		if err != nil {
			logger.Error("midnight orbit streak reconciliation failed", "error", err)
			return err
		}
		logger.Info("completed midnight orbit streak reconciliation job", "students", count)
		return nil
	})
	mux.HandleFunc(TaskAnnualGradeRollover, func(_ context.Context, _ *asynq.Task) error {
		logger.Info("running annual grade rollover check")
		return nil
	})
	hostname, _ := os.Hostname()
	workerID := fmt.Sprintf("privacy-worker-%s-%d", hostname, os.Getpid())
	mux.HandleFunc(TaskPrivacyJobReconcile, func(ctx context.Context, _ *asynq.Task) error {
		processed, err := privacySvc.RunPrivacyJobsOnce(ctx, workerID, billing.PrivacyJobLeaseDuration)
		if err != nil {
			logger.Error("privacy job reconcile failed", "error", err)
			return err
		}
		if processed > 0 {
			logger.Info("processed durable privacy jobs", "count", processed)
		}
		return nil
	})
	mux.HandleFunc(TaskSkillAveragesRefresh, func(ctx context.Context, _ *asynq.Task) error {
		published, err := trainingSvc.RefreshSkillAverages(ctx)
		if err != nil {
			logger.Error("training skill averages refresh failed", "error", err)
			return err
		}
		logger.Info("completed training skill averages refresh job", "publishedSkills", published)
		return nil
	})
	mux.HandleFunc(TaskWeeklyParentDigest, func(ctx context.Context, _ *asynq.Task) error {
		report, err := profileSvc.RunWeeklyDigests(ctx, time.Now())
		if err != nil {
			logger.Error("weekly parent digest job failed", "error", err)
			return err
		}
		logger.Info("completed weekly parent digest job",
			"processed", report.Processed,
			"sent", report.Sent,
			"skippedDevNoop", report.SkippedDevNoop,
			"skippedAlreadySent", report.SkippedAlreadySent,
			"skippedNotDue", report.SkippedNotDue,
			"failed", report.Failed,
		)
		return nil
	})

	scheduler := asynq.NewScheduler(redisOpt, nil)
	if _, err := scheduler.Register("@hourly", asynq.NewTask(TaskMidnightStreakCheck, nil), asynq.Queue("default")); err != nil {
		logger.Error("failed to register midnight streak scheduler", "error", err)
		os.Exit(1)
	}
	if _, err := scheduler.Register("@every 1m", asynq.NewTask(TaskPrivacyJobReconcile, nil), asynq.Queue("critical")); err != nil {
		logger.Error("failed to register privacy job reconcile scheduler", "error", err)
		os.Exit(1)
	}
	if _, err := scheduler.Register("@daily", asynq.NewTask(TaskSkillAveragesRefresh, nil), asynq.Queue("low")); err != nil {
		logger.Error("failed to register training skill averages scheduler", "error", err)
		os.Exit(1)
	}
	if _, err := scheduler.Register("@hourly", asynq.NewTask(TaskWeeklyParentDigest, nil), asynq.Queue("low")); err != nil {
		logger.Error("failed to register weekly parent digest scheduler", "error", err)
		os.Exit(1)
	}

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)

	go func() {
		<-sigCh
		logger.Info("shutdown signal received; stopping asynq worker gracefully")
		scheduler.Shutdown()
		srv.Shutdown()
	}()

	go func() {
		if err := scheduler.Run(); err != nil {
			logger.Error("asynq scheduler exited", "error", err)
		}
	}()

	logger.Info("planetlogi asynq worker starting", "redis", cfg.RedisAddr)
	if err := srv.Run(mux); err != nil {
		logger.Error("worker exited with error", "error", err)
		os.Exit(1)
	}
}
