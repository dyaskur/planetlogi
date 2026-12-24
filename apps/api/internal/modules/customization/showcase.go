package customization

import (
	"context"
	"encoding/json"
	"sort"
	"strings"
	"unicode"
)

const maxShowcaseEntries = 50

var (
	allowedBodyShapes  = map[string]bool{"round": true, "star": true, "pear": true, "cube": true}
	allowedHornsStyles = map[string]bool{"antennae": true, "cat_ears": true, "comet_horns": true, "halo": true}
	allowedEyesStyles  = map[string]bool{"bright": true, "starry": true, "cyclops": true, "visor": true}
	allowedMouthStyles = map[string]bool{"smile": true, "grin": true, "cat": true, "whistle": true}
)

type showcaseStudentProfile struct {
	firstName  string
	maskedName string
	grade      int
	starPoints int64
}

// Restrict the public name to one short token. Reject contact details,
// control characters and markup instead of trying to strip them out.
func safeFirstName(raw, fallback string) string {
	fields := strings.Fields(raw)
	if len(fields) == 0 || strings.Contains(raw, "@") {
		return fallback
	}
	token := []rune(fields[0])
	if len(token) > 32 || !unicode.IsLetter(token[0]) {
		return fallback
	}
	for _, r := range token {
		if !unicode.IsLetter(r) && !unicode.IsMark(r) && r != '-' && r != '\'' && r != '’' {
			return fallback
		}
	}
	return fields[0]
}

func sanitizeMaskedName(maskedDisplayName, firstName string) string {
	first := safeFirstName(maskedDisplayName, "")
	if first == "" {
		return safeFirstName(firstName, "Pilot") + " P."
	}
	fields := strings.Fields(maskedDisplayName)
	if len(fields) > 1 {
		initial := []rune(fields[len(fields)-1])[0]
		if unicode.IsLetter(initial) {
			return first + " " + string(unicode.ToUpper(initial)) + "."
		}
	}
	return first + " P."
}

func sanitizeAvatarChoice(packID, itemID string) (string, string) {
	packs := AvatarPacks("en")
	pack := strings.TrimSpace(packID)
	item := strings.TrimSpace(itemID)

	for _, p := range packs {
		if p.ID == pack {
			for _, it := range p.Items {
				if it == item {
					return p.ID, it
				}
			}
			if len(p.Items) > 0 {
				return p.ID, p.Items[0]
			}
		}
	}
	for _, p := range packs {
		for _, it := range p.Items {
			if it == item {
				return p.ID, it
			}
		}
	}
	return "space_pets", "astro_fox"
}

func sanitizeBuddyConfig(cfg AstroBuddyConfig, firstName string) AstroBuddyConfig {
	body := strings.TrimSpace(cfg.BodyShape)
	if !allowedBodyShapes[body] {
		body = "round"
	}

	color := "#6366F1"
	candidateColor := strings.TrimSpace(cfg.ColorHex)
	for _, c := range CosmicColors {
		if strings.EqualFold(c, candidateColor) {
			color = c
			break
		}
	}

	horns := strings.TrimSpace(cfg.HornsStyle)
	if !allowedHornsStyles[horns] {
		horns = "antennae"
	}

	eyes := strings.TrimSpace(cfg.EyesStyle)
	if !allowedEyesStyles[eyes] {
		eyes = "bright"
	}

	mouth := strings.TrimSpace(cfg.MouthStyle)
	if !allowedMouthStyles[mouth] {
		mouth = "smile"
	}

	adj := "Starry"
	candidateAdj := strings.TrimSpace(cfg.Adjective)
	for _, a := range CosmicAdjectives {
		if a == candidateAdj {
			adj = a
			break
		}
	}

	packID, itemID := sanitizeAvatarChoice(cfg.AvatarPackID, cfg.AvatarItemID)
	safeFirst := safeFirstName(firstName, "Pilot")

	return AstroBuddyConfig{
		BodyShape:    body,
		ColorHex:     color,
		HornsStyle:   horns,
		EyesStyle:    eyes,
		MouthStyle:   mouth,
		Adjective:    adj,
		FullName:     adj + " " + safeFirst,
		AvatarPackID: packID,
		AvatarItemID: itemID,
	}
}

// SetStudentShowcaseProfile registers a student's profile metadata for
// in-memory unit tests so GetShowcase can filter and rank saved buddies.
func (s *Service) SetStudentShowcaseProfile(studentID, firstName, maskedName string, grade int, starPoints int64) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.memProfiles == nil {
		s.memProfiles = make(map[string]showcaseStudentProfile)
	}
	s.memProfiles[studentID] = showcaseStudentProfile{
		firstName:  firstName,
		maskedName: maskedName,
		grade:      grade,
		starPoints: starPoints,
	}
}

// GetShowcase returns real persisted student Astro Buddy creations ranked by
// live Star Points for the requested grade (grade=0 returns all Grades 1-6).
// Only students with >=1 SP and an explicitly saved buddy appear, and names
// and buddy fields are sanitized for child privacy.
func (s *Service) GetShowcase(ctx context.Context, grade int) ([]ShowcaseEntry, error) {
	if grade < 0 || grade > 6 {
		return make([]ShowcaseEntry, 0), nil
	}

	if s.pool != nil {
		rows, err := s.pool.Query(ctx, `
			SELECT
				sp.first_name,
				sp.masked_display_name,
				sp.grade,
				w.total_sp,
				COALESCE(
					CASE
						WHEN jsonb_typeof(ps.payload->'buddy') = 'object' AND ps.payload->'buddy' <> '{}'::jsonb
						THEN ps.payload->'buddy'
					END,
					CASE
						WHEN jsonb_typeof(sp.astro_buddy_config) = 'object' AND sp.astro_buddy_config <> '{}'::jsonb
						THEN sp.astro_buddy_config
					END
				) AS buddy_json
			FROM student_profiles sp
			JOIN student_wallets w ON w.student_id = sp.id
			LEFT JOIN phase2_state ps
				ON ps.student_id = sp.id AND ps.module = $1
			WHERE w.total_sp >= 1
			  AND sp.grade BETWEEN 1 AND 6
			  AND (
			      (jsonb_typeof(ps.payload->'buddy') = 'object' AND ps.payload->'buddy' <> '{}'::jsonb)
			      OR (jsonb_typeof(sp.astro_buddy_config) = 'object' AND sp.astro_buddy_config <> '{}'::jsonb)
			  )
			  AND ($2 <= 0 OR sp.grade = $2)
			ORDER BY w.total_sp DESC, sp.id ASC
			LIMIT $3
		`, customizationProgressModule, grade, maxShowcaseEntries)
		if err != nil {
			return nil, err
		}
		defer rows.Close()

		entries := make([]ShowcaseEntry, 0)
		for rows.Next() {
			var firstName, maskedName string
			var studentGrade int
			var totalSP int64
			var rawBuddy []byte

			if err := rows.Scan(&firstName, &maskedName, &studentGrade, &totalSP, &rawBuddy); err != nil {
				return nil, err
			}
			var rawCfg AstroBuddyConfig
			if len(rawBuddy) > 0 {
				if err := json.Unmarshal(rawBuddy, &rawCfg); err != nil {
					rawCfg = AstroBuddyConfig{}
				}
			}
			publicName := sanitizeMaskedName(maskedName, firstName)
			entries = append(entries, ShowcaseEntry{
				Rank:       len(entries) + 1,
				MaskedName: publicName,
				Grade:      studentGrade,
				StarPoints: totalSP,
				Buddy:      sanitizeBuddyConfig(rawCfg, publicName),
			})
		}
		if err := rows.Err(); err != nil {
			return nil, err
		}
		return entries, nil
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	type candidate struct {
		studentID string
		entry     ShowcaseEntry
	}
	candidates := make([]candidate, 0, len(s.buddies))
	for id, cfg := range s.buddies {
		profile, ok := s.memProfiles[id]
		if !ok || profile.starPoints < 1 || profile.grade < 1 || profile.grade > 6 {
			continue
		}
		if grade > 0 && profile.grade != grade {
			continue
		}
		publicName := sanitizeMaskedName(profile.maskedName, profile.firstName)
		candidates = append(candidates, candidate{
			studentID: id,
			entry: ShowcaseEntry{
				MaskedName: publicName,
				Grade:      profile.grade,
				StarPoints: profile.starPoints,
				Buddy:      sanitizeBuddyConfig(cfg, publicName),
			},
		})
	}
	sort.Slice(candidates, func(i, j int) bool {
		if candidates[i].entry.StarPoints != candidates[j].entry.StarPoints {
			return candidates[i].entry.StarPoints > candidates[j].entry.StarPoints
		}
		return candidates[i].studentID < candidates[j].studentID
	})
	if len(candidates) > maxShowcaseEntries {
		candidates = candidates[:maxShowcaseEntries]
	}

	entries := make([]ShowcaseEntry, len(candidates))
	for i, c := range candidates {
		c.entry.Rank = i + 1
		entries[i] = c.entry
	}
	return entries, nil
}
