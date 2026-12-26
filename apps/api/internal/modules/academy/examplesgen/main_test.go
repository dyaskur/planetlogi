package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestGenerateRealManifestIsDeterministicAndDistinct(t *testing.T) {
	manifestRaw, err := os.ReadFile(filepath.Join("..", "..", "..", "..", "..", "..", "content", "academy", "g1-g6-lessons.json"))
	if err != nil {
		t.Fatalf("read manifest: %v", err)
	}
	reviewedRaw, err := os.ReadFile("reviewed_examples.json")
	if err != nil {
		t.Fatalf("read reviewed_examples.json: %v", err)
	}

	first, err := generate(manifestRaw, reviewedRaw)
	if err != nil {
		t.Fatalf("first generate failed: %v", err)
	}
	second, err := generate(manifestRaw, reviewedRaw)
	if err != nil {
		t.Fatalf("second generate failed: %v", err)
	}

	raw1, _ := json.Marshal(first)
	raw2, _ := json.Marshal(second)
	if string(raw1) != string(raw2) {
		t.Fatal("generator output is not deterministic across repeated runs")
	}

	if first.Manifest.Total < 172 {
		t.Fatalf("expected at least 172 lessons, got %d", first.Manifest.Total)
	}
	if first.Manifest.BySrc["reviewed"] != 6 {
		t.Fatalf("expected 6 reviewed tiny-pool fallbacks, got %d", first.Manifest.BySrc["reviewed"])
	}

	// Ensure every single entry is distinct from all 4 live drills in both locales.
	for _, entry := range first.Manifest.Lessons {
		for _, h := range entry.LiveKeyHashes {
			if entry.ExampleKeyEN == h {
				t.Fatalf("lesson %s EN example collided with a live drill hash %s", entry.LessonCode, h)
			}
			if entry.ExampleKeyID == h {
				t.Fatalf("lesson %s ID example collided with a live drill hash %s", entry.LessonCode, h)
			}
		}
		if entry.StepCountEN < 1 || entry.StepCountID < 1 {
			t.Fatalf("lesson %s missing explanation steps: en=%d id=%d", entry.LessonCode, entry.StepCountEN, entry.StepCountID)
		}
	}
}

func TestGenerateRejectsMissingReviewedForTinyPool(t *testing.T) {
	mini := `{
		"version": "1.0.0",
		"topics": [{
			"code": "g2-shapes",
			"grade": 2,
			"ageBand": "7-9",
			"lessons": [{
				"code": "g2-ms-l4",
				"ageBand": "7-9",
				"templateCode": "g2_3d_shapes_faces",
				"skillCode": "geo-3d-shapes-faces",
				"translations": {"en": "3D Shapes", "id": "Bangun Ruang"},
				"storyVideo": {"en": "Story", "id": "Cerita"},
				"conceptVideo": {"en": "Concept", "id": "Konsep"}
			}]
		}]
	}`
	emptyReviewed := `{"version":"1.0.0","examples":{}}`
	_, err := generate([]byte(mini), []byte(emptyReviewed))
	if err == nil || !strings.Contains(err.Error(), "no reviewed example provided") {
		t.Fatalf("expected tiny pool error, got: %v", err)
	}
}

func TestGenerateRejectsReviewedCollidingWithLiveDrill(t *testing.T) {
	mini := `{
		"version": "1.0.0",
		"topics": [{
			"code": "g2-shapes",
			"grade": 2,
			"ageBand": "7-9",
			"lessons": [{
				"code": "g2-ms-l4",
				"ageBand": "7-9",
				"templateCode": "g2_3d_shapes_faces",
				"skillCode": "geo-3d-shapes-faces",
				"translations": {"en": "3D Shapes", "id": "Bangun Ruang"},
				"storyVideo": {"en": "Story", "id": "Cerita"},
				"conceptVideo": {"en": "Concept", "id": "Konsep"}
			}]
		}]
	}`
	colliding := `{
		"version": "1.0.0",
		"examples": {
			"g2-ms-l4": {
				"reviewNote": "test collision",
				"stem": {
					"en": "How many flat square faces does a cube have?",
					"id": "Berapa banyak sisi datar berbentuk persegi pada kubus?"
				},
				"conceptSummary": {"en": "Count faces.", "id": "Hitung sisi."},
				"hints": {"en": ["Hint"], "id": ["Petunjuk"]},
				"steps": [{"text": {"en": "6 faces.", "id": "6 sisi."}}],
				"answer": {"en": "C. 6", "id": "C. 6"},
				"recap": {"en": "Cube has 6.", "id": "Kubus punya 6."}
			}
		}
	}`
	_, err := generate([]byte(mini), []byte(colliding))
	if err == nil || !strings.Contains(err.Error(), "collides with a live drill") {
		t.Fatalf("expected collision error, got: %v", err)
	}
}
