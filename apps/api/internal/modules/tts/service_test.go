package tts

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/dyaskur/planetlogi/apps/api/internal/config"
	"github.com/dyaskur/planetlogi/apps/api/internal/server"
)

func TestMathVerbalizerBilingualAndCacheHitRate(t *testing.T) {
	en := VerbalizeMath("3/4 + 1/4 = 1", "en")
	if !strings.Contains(en, "three quarters") || !strings.Contains(en, "plus") || !strings.Contains(en, "one quarter") {
		t.Fatalf("unexpected EN verbalization: %q", en)
	}

	id := VerbalizeMath("3/4 + 2,5 = 3,25", "id")
	if !strings.Contains(id, "3 per 4") || !strings.Contains(id, "ditambah") || !strings.Contains(id, "2 koma 5") {
		t.Fatalf("unexpected ID verbalization: %q", id)
	}

	svc := NewService("https://cdn.planetlogi.com/tts")
	for i := 0; i < 100; i++ {
		res := svc.Synthesize("3/4 + 1/4 = 1", "en")
		if i == 0 && res.CacheHit {
			t.Fatalf("first request should be a cache miss")
		}
		if i > 0 && !res.CacheHit {
			t.Fatalf("repeat request %d should be a cache hit", i)
		}
	}
	metrics := svc.Metrics()
	if metrics.HitRatePct < 95.0 {
		t.Fatalf("expected >95%% TTS verbalization cache hit rate, got %.2f%%", metrics.HitRatePct)
	}
}

func TestCacheEvictsOldEntries(t *testing.T) {
	svc := NewService("")
	for i := 0; i <= maxCachedObjects; i++ {
		svc.Synthesize(fmt.Sprintf("question %d", i), "en")
	}
	if got := svc.Metrics().CachedObjects; got != maxCachedObjects {
		t.Fatalf("cache size = %d, want %d", got, maxCachedObjects)
	}
	if svc.Synthesize("question 0", "en").CacheHit {
		t.Fatal("oldest cached item should have been evicted")
	}
}

func TestUnconfiguredServiceReportsHonestFallbackWithoutFakeCDN(t *testing.T) {
	svc := NewService("https://cdn.planetlogi.com/tts")
	res := svc.Synthesize("1/2 + 1/4", "en")

	if res.AudioURL != "" {
		t.Fatalf("expected empty AudioURL when backend unconfigured, got %q", res.AudioURL)
	}
	if res.AudioAvailable || res.ProviderConfigured || res.CDNUploadConfigured {
		t.Fatalf("must not claim live TTS/CDN when backend is nil: %+v", res)
	}
	if res.Status != StatusFallbackOnly {
		t.Fatalf("status = %q, want %q", res.Status, StatusFallbackOnly)
	}
	if res.CacheControl != "no-store" {
		t.Fatalf("cacheControl = %q, want no-store", res.CacheControl)
	}
	if res.FallbackMode != FallbackWebSpeechAPI {
		t.Fatalf("fallbackMode = %q, want %q", res.FallbackMode, FallbackWebSpeechAPI)
	}
	if res.StorageScope != StorageScopeMemory {
		t.Fatalf("storageScope = %q, want %q", res.StorageScope, StorageScopeMemory)
	}
	if strings.TrimSpace(res.FallbackReason) == "" {
		t.Fatal("expected non-empty fallbackReason")
	}
}

func TestTTSHTTPContract(t *testing.T) {
	svc := NewService("https://cdn.planetlogi.com/tts")
	app := server.New(server.Dependencies{
		Config:     config.Config{JWTAccessSecret: "test-secret"},
		Registrars: []server.ModuleRegistrar{NewHandler(svc).RegisterRoutes},
	})

	// POST /api/v1/tts/synthesize
	req := httptest.NewRequest(http.MethodPost, "/api/v1/tts/synthesize", strings.NewReader(`{"text":"2/4 + 1/4 = 3/4","locale":"id"}`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	app.Router.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("synthesize status = %d, body = %s", rec.Code, rec.Body.String())
	}
	if got := rec.Header().Get("Cache-Control"); got != "no-store" {
		t.Fatalf("Cache-Control header = %q, want no-store", got)
	}
	var synth SynthesizeResult
	if err := json.Unmarshal(rec.Body.Bytes(), &synth); err != nil {
		t.Fatalf("decode synthesize response: %v", err)
	}
	if synth.AudioURL != "" || synth.AudioAvailable || synth.ProviderConfigured || synth.CDNUploadConfigured || synth.Status != StatusFallbackOnly {
		t.Fatalf("dishonest synthesize payload: %+v", synth)
	}
	if !strings.Contains(synth.Verbalized, "2 per 4") || !strings.Contains(synth.Verbalized, "ditambah") {
		t.Fatalf("unexpected verbalized text: %q", synth.Verbalized)
	}

	// GET /api/v1/tts/metrics
	mReq := httptest.NewRequest(http.MethodGet, "/api/v1/tts/metrics", nil)
	mRec := httptest.NewRecorder()
	app.Router.ServeHTTP(mRec, mReq)
	if mRec.Code != http.StatusOK {
		t.Fatalf("metrics status = %d, body = %s", mRec.Code, mRec.Body.String())
	}
	var metrics CacheMetrics
	if err := json.Unmarshal(mRec.Body.Bytes(), &metrics); err != nil {
		t.Fatalf("decode metrics response: %v", err)
	}
	if metrics.DurableStorage || metrics.ProviderConfigured || metrics.CDNUploadConfigured || metrics.AudioAvailable {
		t.Fatalf("metrics falsely claimed durable/configured TTS: %+v", metrics)
	}
	if metrics.CacheScope != StorageScopeMemory || metrics.Status != StatusFallbackOnly || metrics.TotalRequests != 1 {
		t.Fatalf("unexpected metrics payload: %+v", metrics)
	}

	// GET /api/v1/tts/status
	sReq := httptest.NewRequest(http.MethodGet, "/api/v1/tts/status", nil)
	sRec := httptest.NewRecorder()
	app.Router.ServeHTTP(sRec, sReq)
	if sRec.Code != http.StatusOK {
		t.Fatalf("status endpoint = %d, body = %s", sRec.Code, sRec.Body.String())
	}
	var status CapabilityStatus
	if err := json.Unmarshal(sRec.Body.Bytes(), &status); err != nil {
		t.Fatalf("decode status response: %v", err)
	}
	if status.Status != StatusFallbackOnly || status.ProviderConfigured || status.CDNUploadConfigured || status.DurableStorage || status.FallbackMode != FallbackWebSpeechAPI {
		t.Fatalf("unexpected status payload: %+v", status)
	}
}

func TestVerbalizeUnspacedOperators(t *testing.T) {
	for _, tc := range []struct{ input, locale, want string }{
		{"3+4=7", "en", "3 plus 4 equals 7"},
		{"3−1=2", "id", "3 dikurangi 1 sama dengan 2"},
		{"1/2+1/4", "en", "one half plus one quarter"},
		{"child-friendly", "en", "child-friendly"},
		{"Grades 1-6 on 2026-11-29", "en", "Grades 1-6 on 2026-11-29"},
		{"Kelas 1-6 pada 2026-11-29", "id", "Kelas 1-6 pada 2026-11-29"},
		{"3 - 1 = 2", "en", "3 minus 1 equals 2"},
		{"3 − 1 = 2", "id", "3 dikurangi 1 sama dengan 2"},
		{"3-1", "en", "3-1"},
		{"1/2.5", "en", "1/2 point 5"},
		{"1,5/2", "id", "1 koma 5/2"},
		{"Sekarang jam berapa?", "id", "Sekarang jam berapa?"},
		{"3 + 4 = ?", "id", "3 ditambah 4 sama dengan berapa"},
	} {
		if got := VerbalizeMath(tc.input, tc.locale); got != tc.want {
			t.Errorf("%q (%s): got %q, want %q", tc.input, tc.locale, got, tc.want)
		}
	}
}

type blockingBackend struct{ started, release chan struct{} }

func (b blockingBackend) SynthesizeAndStore(context.Context, string, string, string, string) (string, error) {
	close(b.started)
	<-b.release
	return "https://audio.example/test.mp3", nil
}

func TestBackendChangeDiscardsInFlightCacheWrite(t *testing.T) {
	svc := NewService("")
	b := blockingBackend{make(chan struct{}), make(chan struct{})}
	svc.SetBackend(b)
	done := make(chan SynthesizeResult, 1)
	go func() { done <- svc.Synthesize("1+2", "en") }()
	<-b.started
	svc.SetBackend(nil)
	close(b.release)
	if !(<-done).AudioAvailable {
		t.Fatal("backend did not finish")
	}
	if got := svc.Synthesize("1+2", "en"); got.CacheHit || got.AudioAvailable {
		t.Fatalf("obsolete cache hit: %+v", got)
	}
}
