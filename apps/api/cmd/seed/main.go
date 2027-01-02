package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	_ "github.com/jackc/pgx/v5/stdlib"
	"golang.org/x/crypto/bcrypt"

	dbmigrations "github.com/dyaskur/planetlogi/apps/api/db"
	"github.com/dyaskur/planetlogi/apps/api/internal/config"
	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/braingalaxy"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/school"
)

// The demo accounts. The student sign-in page prints this login during development
// (apps/web/src/config/demoLogin.ts).
const (
	demoStudentLogin = "pilot1"
	demoPassword     = "planet123"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	cfg := config.Load()
	ctx := context.Background()

	sqlDB, err := sql.Open("pgx", cfg.DatabaseURL)
	if err != nil {
		logger.Error("open sql db failed", "error", err)
		os.Exit(1)
	}
	defer func() { _ = sqlDB.Close() }()

	if err := dbmigrations.Up(ctx, sqlDB); err != nil {
		logger.Error("migrations failed", "error", err)
		os.Exit(1)
	}

	pool, err := pgxpool.New(ctx, cfg.DatabaseURL)
	if err != nil {
		logger.Error("pgxpool init failed", "error", err)
		os.Exit(1)
	}
	defer pool.Close()

	if err := runSeedPipeline(ctx, pool, cfg, logger); err != nil {
		logger.Error("seed failed", "error", err)
		os.Exit(1)
	}
	logger.Info("planetlogi seed completed cleanly")
}

func runSeedPipeline(ctx context.Context, pool *pgxpool.Pool, cfg config.Config, logger *slog.Logger) error {
	if err := seedCore(ctx, pool, cfg, logger); err != nil {
		return fmt.Errorf("seed core: %w", err)
	}
	// Legacy cutover must run after core seeding so demo teacher prerequisites exist
	// before legacy classroom teacher bindings are resolved.
	if err := school.NewServiceWithPG(pool).MigrateLegacySchoolState(ctx); err != nil {
		return fmt.Errorf("legacy school cutover failed: %w", err)
	}
	if err := braingalaxy.BackfillLegacyAll(ctx, pool); err != nil {
		return fmt.Errorf("brain galaxy legacy backfill failed: %w", err)
	}
	return nil
}

func resolveContentFile(rel string) (string, bool) {
	candidates := []string{
		rel,
		filepath.Join("..", rel),
		filepath.Join("..", "..", rel),
		filepath.Join("/app", rel),
	}
	if dir := os.Getenv("CONTENT_DIR"); dir != "" {
		candidates = append([]string{filepath.Join(dir, rel)}, candidates...)
	}
	for _, p := range candidates {
		if st, err := os.Stat(p); err == nil && !st.IsDir() {
			return p, true
		}
	}
	return "", false
}

func seedCore(ctx context.Context, pool *pgxpool.Pool, cfg config.Config, logger *slog.Logger) error {
	// 1. Seed multi-subject catalog (only Math active at launch)
	subjects := []struct {
		code   string
		en     string
		id     string
		active bool
		order  int
	}{
		{"math", "Mathematics", "Matematika", true, 1},
		{"science", "Science", "IPA", false, 2},
		{"english", "English", "Bahasa Inggris", false, 3},
	}

	var mathSubjectID string
	for _, s := range subjects {
		var id string
		err := pool.QueryRow(ctx, `
			INSERT INTO subjects (code, translations, is_active, sort_order)
			VALUES ($1, jsonb_build_object('en', $2::text, 'id', $3::text), $4, $5)
			ON CONFLICT (code) DO UPDATE SET translations = EXCLUDED.translations
			RETURNING id
		`, s.code, s.en, s.id, s.active, s.order).Scan(&id)
		if err != nil {
			return fmt.Errorf("seed subject %s: %w", s.code, err)
		}
		if s.code == "math" {
			mathSubjectID = id
		}
	}

	// 2. Seed 6 elementary math curriculum shells
	curricula := []struct {
		code  string
		en    string
		id    string
		order int
	}{
		{"KURIKULUM_MERDEKA", "Kurikulum Merdeka (Indonesia)", "Kurikulum Merdeka (SD)", 1},
		{"SINGAPORE_MOE", "Singapore Math MOE", "Matematika Singapura (MOE)", 2},
		{"CAMBRIDGE_0096", "Cambridge Primary 0096", "Cambridge Primary 0096", 3},
		{"CHALLENGING_MATHS", "Challenging Maths", "Matematika Tantangan", 4},
		{"HOTS_WHEEL", "HOTS Constellation", "HOTS (Strategi Pemecahan Masalah)", 5},
		{"EXPLORER_SERIES", "Real-World Explorer Series", "Seri Eksplorasi Dunia Nyata", 6},
	}
	for _, c := range curricula {
		if _, err := pool.Exec(ctx, `
			INSERT INTO curricula (subject_id, code, translations, sort_order, is_active)
			VALUES ($1, $2, jsonb_build_object('en', $3::text, 'id', $4::text), $5, TRUE)
			ON CONFLICT (code) DO NOTHING
		`, mathSubjectID, c.code, c.en, c.id, c.order); err != nil {
			return fmt.Errorf("seed curriculum %s: %w", c.code, err)
		}
	}

	// 3. Seed demo school (stable UUID so repeated runs reuse the same school), parent, and Grade 1 student (pilot1 / planet123)
	const demoSchoolUUID = "00000000-0000-0000-0000-000000000001"
	var schoolID string
	err := pool.QueryRow(ctx, `
		INSERT INTO schools (id, name, country_code, academic_rollover_month, academic_rollover_day)
		VALUES ($1::uuid, 'SDN Bintang Galaksi 01', 'ID', 7, 1)
		ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name
		RETURNING id
	`, demoSchoolUUID).Scan(&schoolID)
	if err != nil {
		return fmt.Errorf("seed school: %w", err)
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(demoPassword), bcrypt.DefaultCost)
	if err != nil {
		return fmt.Errorf("hash demo password: %w", err)
	}

	var parentID string
	err = pool.QueryRow(ctx, `
		INSERT INTO user_accounts (role, email, display_name, password_hash, otp_enabled, preferred_locale, timezone)
		VALUES ('PARENT', 'parent@planetlogi.local', 'Budi Santoso', $1, FALSE, 'id', 'Asia/Jakarta')
		ON CONFLICT (LOWER(email)) WHERE email IS NOT NULL DO UPDATE SET display_name = EXCLUDED.display_name
		RETURNING id
	`, string(hash)).Scan(&parentID)
	if err != nil {
		return fmt.Errorf("seed parent: %w", err)
	}

	// Seed demo Teacher & Admin accounts ONLY when explicitly opted in via
	// SEED_DEMO_STAFF=true in a non-production environment (defaults off).
	seedStaff := os.Getenv("SEED_DEMO_STAFF") == "true" && !strings.EqualFold(cfg.AppEnv, "production")
	if seedStaff {
		const (
			demoTeacherUUID = "00000000-0000-0000-0000-000000000010"
			demoAdminUUID   = "00000000-0000-0000-0000-000000000020"
		)
		if _, err := pool.Exec(ctx, `
			INSERT INTO user_accounts (id, role, email, display_name, password_hash, otp_enabled, preferred_locale, timezone)
			VALUES ($1::uuid, 'TEACHER', 'teacher@planetlogi.local', 'Ibu Sari Wijaya', $2, FALSE, 'id', 'Asia/Jakarta')
			ON CONFLICT (LOWER(email)) WHERE email IS NOT NULL DO UPDATE SET display_name = EXCLUDED.display_name
		`, demoTeacherUUID, string(hash)); err != nil {
			return fmt.Errorf("seed teacher: %w", err)
		}
		if _, err := pool.Exec(ctx, `
			INSERT INTO user_accounts (id, role, email, display_name, password_hash, otp_enabled, preferred_locale, timezone)
			VALUES ($1::uuid, 'ADMIN', 'admin@planetlogi.local', 'Admin Galaksi', $2, FALSE, 'en', 'Asia/Jakarta')
			ON CONFLICT (LOWER(email)) WHERE email IS NOT NULL DO UPDATE SET display_name = EXCLUDED.display_name
		`, demoAdminUUID, string(hash)); err != nil {
			return fmt.Errorf("seed admin: %w", err)
		}
		logger.Info("seeded non-production demo teacher and admin accounts")
	}

	var studentID string
	err = pool.QueryRow(ctx, `
		INSERT INTO student_profiles (
			parent_account_id, school_id, login_id, password_hash, first_name, masked_display_name,
			grade, preferred_locale, timezone, crew_code, next_promotion_date
		)
		VALUES ($1, $2, $4, $3, 'Raka', 'Raka S.', 1, 'id', 'Asia/Jakarta', '100200300', '2027-07-01')
		ON CONFLICT (LOWER(login_id)) DO UPDATE SET first_name = EXCLUDED.first_name
		RETURNING id
	`, parentID, schoolID, string(hash), demoStudentLogin).Scan(&studentID)
	if err != nil {
		return fmt.Errorf("seed student: %w", err)
	}

	if seedStaff {
		if err := school.NewServiceWithPG(pool).EnsureDemoSchoolData(ctx); err != nil {
			return fmt.Errorf("seed demo classroom: %w", err)
		}
	}
	walletTx, err := pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin wallet seed tx: %w", err)
	}
	defer func() { _ = walletTx.Rollback(ctx) }()

	walletTag, err := walletTx.Exec(ctx, `
		INSERT INTO student_wallets (student_id, total_sp, astro_coins, pilot_xp, pilot_level, total_star_scrolls)
		VALUES ($1, 12, 25, 10, 2, 0)
		ON CONFLICT (student_id) DO NOTHING
	`, studentID)
	if err != nil {
		return fmt.Errorf("seed wallet: %w", err)
	}

	// Record opening ledger entries only when this seed initializes the wallet row
	if walletTag.RowsAffected() > 0 {
		openingEntries := []struct {
			currency string
			amount   int64
			idemKey  string
		}{
			{"SP", 12, "seed:pilot1:opening:sp"},
			{"AC", 25, "seed:pilot1:opening:ac"},
			{"XP", 10, "seed:pilot1:opening:xp"},
		}
		for _, entry := range openingEntries {
			if _, err := walletTx.Exec(ctx, `
				INSERT INTO currency_transactions
					(student_id, subject_id, currency, delta, balance_after, source_type, source_id, idempotency_key)
				VALUES ($1::uuid, $2::uuid, $3, $4, $4, 'SEED_OPENING_BALANCE', 'seed', $5)
				ON CONFLICT (idempotency_key) DO NOTHING
			`, studentID, mathSubjectID, entry.currency, entry.amount, entry.idemKey); err != nil {
				return fmt.Errorf("seed ledger %s: %w", entry.currency, err)
			}
		}
	}

	if err := walletTx.Commit(ctx); err != nil {
		return fmt.Errorf("commit wallet seed tx: %w", err)
	}

	if _, err := pool.Exec(ctx, `
		INSERT INTO student_streaks (student_id, subject_id, current_streak, longest_streak, cryo_shields, nova_pet_stage)
		VALUES ($1, $2, 3, 3, 2, 2)
		ON CONFLICT (student_id, subject_id) DO NOTHING
	`, studentID, mathSubjectID); err != nil {
		return fmt.Errorf("seed streak: %w", err)
	}

	if err := seedContentPacks(ctx, pool, mathSubjectID, logger); err != nil {
		return fmt.Errorf("seed content packs: %w", err)
	}

	return nil
}

func seedContentPacks(ctx context.Context, pool *pgxpool.Pool, mathSubjectID string, logger *slog.Logger) error {
	currPath, ok := resolveContentFile(filepath.Join("content", "curricula", "g1-g6-curricula.json"))
	if !ok {
		logger.Warn("content packs not found on disk; skipping static JSON import")
		return nil
	}
	currBytes, err := os.ReadFile(currPath)
	if err != nil {
		return fmt.Errorf("read curricula pack: %w", err)
	}

	type seedSkill struct {
		Code          string            `json:"code"`
		Grade         int               `json:"grade"`
		Curricula     []string          `json:"curricula"`
		Category      string            `json:"category"`
		HeuristicCode string            `json:"heuristicCode"`
		AgeBand       string            `json:"ageBand"`
		Difficulty    int               `json:"difficulty"`
		Translations  map[string]string `json:"translations"`
	}
	var currDoc struct {
		Skills []seedSkill `json:"skills"`
	}
	if err := json.Unmarshal(currBytes, &currDoc); err != nil {
		return fmt.Errorf("parse curricula pack: %w", err)
	}
	templates := mathengine.Registry()
	knownSkills := make(map[string]bool)
	for _, sk := range currDoc.Skills {
		knownSkills[sk.Code] = true
	}
	for _, tmpl := range templates {
		if knownSkills[tmpl.SkillCode] {
			continue
		}
		currDoc.Skills = append(currDoc.Skills, seedSkill{
			Code: tmpl.SkillCode, Grade: tmpl.Grade, Curricula: []string{tmpl.CurriculumCode},
			Difficulty: tmpl.Difficulty, HeuristicCode: tmpl.HeuristicCode,
			Translations: map[string]string{"en": tmpl.SkillName.EN, "id": tmpl.SkillName.ID},
		})
		knownSkills[tmpl.SkillCode] = true
	}

	// Map curriculum code -> id
	currIDs := make(map[string]string)
	rows, err := pool.Query(ctx, `SELECT code, id::text FROM curricula WHERE subject_id = $1::uuid`, mathSubjectID)
	if err != nil {
		return fmt.Errorf("load curricula ids: %w", err)
	}
	for rows.Next() {
		var code, id string
		if scanErr := rows.Scan(&code, &id); scanErr == nil {
			currIDs[code] = id
		}
	}
	rows.Close()

	topicIDs := make(map[string]string)
	skillIDs := make(map[string]string)

	for _, sk := range currDoc.Skills {
		primaryCurr := "SINGAPORE_MOE"
		if len(sk.Curricula) > 0 {
			primaryCurr = sk.Curricula[0]
		}
		currID := currIDs[primaryCurr]
		if currID == "" {
			continue
		}
		cat := sk.Category
		switch cat {
		case "CORE", "WORD_PROBLEM", "CHALLENGING", "HOTS", "EXPLORER":
		default:
			cat = "CORE"
		}
		topicKey := fmt.Sprintf("%s:%d:%s", currID, sk.Grade, cat)
		topicID, hasTopic := topicIDs[topicKey]
		if !hasTopic {
			err := pool.QueryRow(ctx, `
				SELECT id::text FROM topics WHERE curriculum_id = $1::uuid AND grade = $2 AND category = $3 LIMIT 1
			`, currID, sk.Grade, cat).Scan(&topicID)
			if err != nil {
				err = pool.QueryRow(ctx, `
					INSERT INTO topics (curriculum_id, grade, category, translations)
					VALUES ($1::uuid, $2, $3, jsonb_build_object('en', $4::text, 'id', $5::text))
					RETURNING id::text
				`, currID, sk.Grade, cat, fmt.Sprintf("Grade %d %s", sk.Grade, cat), fmt.Sprintf("Kelas %d %s", sk.Grade, cat)).Scan(&topicID)
				if err != nil {
					return fmt.Errorf("insert topic %s: %w", topicKey, err)
				}
			}
			topicIDs[topicKey] = topicID
		}

		// The update below replaces the saved names, so never let it save an empty one.
		if sk.Translations["en"] == "" || sk.Translations["id"] == "" {
			return fmt.Errorf("skill %s needs an en and an id name", sk.Code)
		}
		trRaw, _ := json.Marshal(sk.Translations)
		var skillID string
		err := pool.QueryRow(ctx, `
			UPDATE skills SET heuristic_code = NULLIF($2,''), difficulty = $3, age_band = NULLIF($4,''), translations = $5::jsonb
			WHERE canonical_code = $1 RETURNING id::text
		`, sk.Code, sk.HeuristicCode, sk.Difficulty, sk.AgeBand, trRaw).Scan(&skillID)
		if err != nil && err != pgx.ErrNoRows {
			return fmt.Errorf("update skill %s: %w", sk.Code, err)
		}
		if err == pgx.ErrNoRows {
			var heur, band any
			if sk.HeuristicCode != "" {
				heur = sk.HeuristicCode
			}
			if sk.AgeBand != "" {
				band = sk.AgeBand
			}
			err = pool.QueryRow(ctx, `
				INSERT INTO skills (canonical_code, topic_id, difficulty, heuristic_code, age_band, translations)
				VALUES ($1, $2::uuid, $3, $4, $5, $6::jsonb)
				RETURNING id::text
			`, sk.Code, topicID, sk.Difficulty, heur, band, trRaw).Scan(&skillID)
			if err != nil {
				return fmt.Errorf("insert skill %s: %w", sk.Code, err)
			}
		}
		skillIDs[sk.Code] = skillID
	}

	// Import curated static questions
	qPath, ok := resolveContentFile(filepath.Join("content", "questions", "g1-g6-curated-pack.json"))
	if ok {
		qBytes, err := os.ReadFile(qPath)
		if err != nil {
			return fmt.Errorf("read curated questions: %w", err)
		}
		var qDoc struct {
			Questions []struct {
				Code         string            `json:"code"`
				Grade        int               `json:"grade"`
				SkillCode    string            `json:"skillCode"`
				Difficulty   int               `json:"difficulty"`
				Heuristic    string            `json:"heuristicCode"`
				InputType    string            `json:"inputType"`
				Stem         map[string]string `json:"stem"`
				Hint         map[string]string `json:"hint"`
				Options      []map[string]any  `json:"options"`
				Diagram      map[string]any    `json:"diagram"`
				Answer       string            `json:"answer"`
				SolutionText map[string]string `json:"solutionText"`
				QaStatus     string            `json:"qaStatus"`
			} `json:"questions"`
		}
		if err := json.Unmarshal(qBytes, &qDoc); err != nil {
			return fmt.Errorf("parse curated questions: %w", err)
		}

		const batchSize = 200
		batch := &pgx.Batch{}
		queued := 0
		flush := func() error {
			if queued == 0 {
				return nil
			}
			br := pool.SendBatch(ctx, batch)
			for i := 0; i < queued; i++ {
				if _, execErr := br.Exec(); execErr != nil {
					_ = br.Close()
					return fmt.Errorf("upsert curated question batch item %d: %w", i, execErr)
				}
			}
			if closeErr := br.Close(); closeErr != nil {
				return fmt.Errorf("close curated question batch: %w", closeErr)
			}
			batch = &pgx.Batch{}
			queued = 0
			return nil
		}

		imported := 0
		for _, q := range qDoc.Questions {
			skID := skillIDs[q.SkillCode]
			if skID == "" {
				continue
			}
			inputType := q.InputType
			if inputType == "" {
				inputType = "single_numeric"
			}
			strategy := "exact_numeric"
			switch inputType {
			case "mcq":
				strategy = "exact_mcq"
			case "fraction":
				strategy = "fraction_equiv"
			case "multi_numeric":
				strategy = "multi_numeric"
			}
			dbStatus := "IN_REVIEW"
			switch q.QaStatus {
			case "APPROVED":
				dbStatus = "PUBLISHED"
			case "NEEDS_EDIT":
				dbStatus = "DRAFT"
			case "REJECTED":
				dbStatus = "ARCHIVED"
			case "PENDING_HUMAN_QA", "":
				dbStatus = "IN_REVIEW"
			}
			trPayload := map[string]any{"stem": q.Stem, "solutionText": q.SolutionText}
			if len(q.Hint) > 0 {
				trPayload["hint"] = q.Hint
			}
			if len(q.Options) > 0 {
				trPayload["options"] = q.Options
			}
			trRaw, _ := json.Marshal(trPayload)
			mediaPayload := map[string]any{}
			if len(q.Diagram) > 0 {
				mediaPayload["diagram"] = q.Diagram
			}
			mediaRaw, _ := json.Marshal(mediaPayload)
			rulePayload := map[string]any{"strategy": strategy, "answer": q.Answer}
			if inputType == "multi_numeric" {
				if parts, answers := parseMultiNumericRule(q.Answer); len(parts) > 0 {
					rulePayload["parts"] = parts
					rulePayload["answers"] = answers
				}
			}
			ruleRaw, _ := json.Marshal(rulePayload)
			batch.Queue(`
				INSERT INTO questions (code, subject_id, skill_id, kind, grade, difficulty, input_type, translations, media, grading_rule, status, heuristic_code)
				VALUES ($1, $2::uuid, $3::uuid, 'STATIC', $4, $5, $6, $7::jsonb, $8::jsonb, $9::jsonb, $10, NULLIF($11, ''))
				ON CONFLICT (code) DO UPDATE SET
					skill_id = EXCLUDED.skill_id,
					difficulty = EXCLUDED.difficulty,
					input_type = EXCLUDED.input_type,
					translations = EXCLUDED.translations,
					media = EXCLUDED.media,
					grading_rule = EXCLUDED.grading_rule,
					status = EXCLUDED.status,
					heuristic_code = EXCLUDED.heuristic_code,
					updated_at = NOW()
			`, q.Code, mathSubjectID, skID, q.Grade, q.Difficulty, inputType, trRaw, mediaRaw, ruleRaw, dbStatus, q.Heuristic)
			queued++
			imported++
			if queued >= batchSize {
				if err := flush(); err != nil {
					return err
				}
			}
		}
		if err := flush(); err != nil {
			return err
		}
		logger.Info("imported curated questions", "count", imported)
	}

	// Import procedural template descriptors
	for _, tmpl := range templates {
		skID := skillIDs[tmpl.SkillCode]
		if skID == "" {
			return fmt.Errorf("missing skill %s for template %s", tmpl.SkillCode, tmpl.Code)
		}
		trRaw, _ := json.Marshal(map[string]any{"skillName": map[string]string{"en": tmpl.SkillName.EN, "id": tmpl.SkillName.ID}})
		cfgRaw, _ := json.Marshal(map[string]any{"templateCode": tmpl.Code, "curriculumCode": tmpl.CurriculumCode})
		ruleRaw, _ := json.Marshal(map[string]any{"strategy": "procedural"})
		var heur any
		if tmpl.HeuristicCode != "" {
			heur = tmpl.HeuristicCode
		}
		if _, err := pool.Exec(ctx, `
			INSERT INTO questions (code, subject_id, skill_id, kind, grade, difficulty, input_type, heuristic_code, template_config, translations, grading_rule, status)
			VALUES ($1, $2::uuid, $3::uuid, 'PROCEDURAL', $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10::jsonb, 'PUBLISHED')
			ON CONFLICT (code) DO UPDATE SET
				skill_id = EXCLUDED.skill_id,
				heuristic_code = EXCLUDED.heuristic_code,
				template_config = EXCLUDED.template_config,
				translations = EXCLUDED.translations,
				status = 'PUBLISHED',
				updated_at = NOW()
		`, "PL-TPL-"+tmpl.Code, mathSubjectID, skID, tmpl.Grade, tmpl.Difficulty, string(tmpl.InputType), heur, cfgRaw, trRaw, ruleRaw); err != nil {
			return fmt.Errorf("upsert procedural template %s: %w", tmpl.Code, err)
		}
	}
	logger.Info("imported procedural templates", "count", len(templates))

	return nil
}

// parseMultiNumericRule parses ";"-separated "key=value" static answers (e.g.
// "area=168; perimeter=100") into ordered player parts and a key->value map.
func parseMultiNumericRule(raw string) ([]map[string]string, map[string]string) {
	segs := strings.Split(raw, ";")
	parts := make([]map[string]string, 0, len(segs))
	answers := make(map[string]string, len(segs))
	for _, seg := range segs {
		kv := strings.SplitN(strings.TrimSpace(seg), "=", 2)
		if len(kv) != 2 {
			continue
		}
		key := strings.TrimSpace(kv[0])
		val := strings.TrimSpace(kv[1])
		if key == "" || val == "" {
			continue
		}
		parts = append(parts, map[string]string{"key": key, "label": key})
		answers[key] = val
	}
	return parts, answers
}
