package tts

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"golang.org/x/time/rate"

	"github.com/dyaskur/planetlogi/apps/api/internal/config"
	"github.com/dyaskur/planetlogi/apps/api/internal/server"
)

func TestElevenLabsSynthesizeCacheAndRangeServing(t *testing.T) {
	fakeMP3 := []byte("ID3\x03\x00\x00\x00\x00\x00\x00FAKE_MP3_AUDIO_BYTES_0123456789")
	var calls atomic.Int32
	var gotKey, gotPath, gotQuery string
	var gotPayload map[string]any

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		gotKey = r.Header.Get("xi-api-key")
		gotPath = r.URL.Path
		gotQuery = r.URL.RawQuery
		body, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(body, &gotPayload)
		w.Header().Set("Content-Type", "audio/mpeg")
		_, _ = w.Write(fakeMP3)
	}))
	defer upstream.Close()

	svc := NewService("")
	store := NewMemoryAudioStore(16)
	backend := NewElevenLabsBackend(ElevenLabsConfig{
		APIKey:         "test-elevenlabs-key",
		DefaultVoiceID: "ali-voice-123",
		ModelID:        "eleven_v4_turbo",
		OutputFormat:   "mp3_44100_128",
		BaseURL:        upstream.URL,
		Limiter:        rate.NewLimiter(rate.Inf, 100),
	}, store, nil)
	svc.SetBackend(backend)

	app := server.New(server.Dependencies{
		Config:     config.Config{JWTAccessSecret: "test-secret"},
		Registrars: []server.ModuleRegistrar{NewHandler(svc).RegisterRoutes},
	})

	// First request synthesizes via ElevenLabs and caches.
	req1 := httptest.NewRequest(http.MethodPost, "/api/v1/tts/synthesize", strings.NewReader(`{"text":"Halo Ali! 1/2 + 1/2 = 1","locale":"id"}`))
	req1.Header.Set("Content-Type", "application/json")
	rec1 := httptest.NewRecorder()
	app.Router.ServeHTTP(rec1, req1)
	if rec1.Code != http.StatusOK {
		t.Fatalf("first synthesize status = %d, body = %s", rec1.Code, rec1.Body.String())
	}
	var res1 SynthesizeResult
	if err := json.Unmarshal(rec1.Body.Bytes(), &res1); err != nil {
		t.Fatalf("decode first response: %v", err)
	}
	if res1.Status != StatusReady || !res1.AudioAvailable || res1.CacheHit {
		t.Fatalf("unexpected first result: %+v", res1)
	}
	if res1.StorageScope != StorageScopeMemoryAudio {
		t.Fatalf("storageScope = %q, want %q", res1.StorageScope, StorageScopeMemoryAudio)
	}
	if !strings.HasPrefix(res1.AudioURL, "/api/v1/tts/audio/") || !strings.HasSuffix(res1.AudioURL, ".mp3") {
		t.Fatalf("unexpected audioUrl: %q", res1.AudioURL)
	}
	if gotKey != "test-elevenlabs-key" {
		t.Fatalf("unexpected xi-api-key header: %q", gotKey)
	}
	if gotPath != "/v1/text-to-speech/ali-voice-123" || !strings.Contains(gotQuery, "output_format=mp3_44100_128") {
		t.Fatalf("unexpected upstream request: %s?%s", gotPath, gotQuery)
	}
	if gotPayload["language_code"] != "id" || gotPayload["model_id"] != "eleven_v4_turbo" {
		t.Fatalf("unexpected payload: %+v", gotPayload)
	}
	if vs, ok := gotPayload["voice_settings"].(map[string]any); ok {
		if _, hasBoost := vs["use_speaker_boost"]; hasBoost {
			t.Fatalf("eleven_v4_turbo should omit legacy use_speaker_boost field: %+v", vs)
		}
	}
	if calls.Load() != 1 {
		t.Fatalf("upstream calls = %d, want 1", calls.Load())
	}

	// Second request hits cache without calling ElevenLabs again.
	req2 := httptest.NewRequest(http.MethodPost, "/api/v1/tts/synthesize", strings.NewReader(`{"text":"Halo Ali! 1/2 + 1/2 = 1","locale":"id"}`))
	req2.Header.Set("Content-Type", "application/json")
	rec2 := httptest.NewRecorder()
	app.Router.ServeHTTP(rec2, req2)
	var res2 SynthesizeResult
	if err := json.Unmarshal(rec2.Body.Bytes(), &res2); err != nil {
		t.Fatalf("decode second response: %v", err)
	}
	if !res2.CacheHit || res2.AudioURL != res1.AudioURL {
		t.Fatalf("expected cache hit with matching URL: %+v", res2)
	}
	if calls.Load() != 1 {
		t.Fatalf("upstream calls after cache hit = %d, want 1", calls.Load())
	}

	// GET full audio clip.
	audioReq := httptest.NewRequest(http.MethodGet, res1.AudioURL, nil)
	audioRec := httptest.NewRecorder()
	app.Router.ServeHTTP(audioRec, audioReq)
	if audioRec.Code != http.StatusOK {
		t.Fatalf("audio GET status = %d", audioRec.Code)
	}
	if got := audioRec.Header().Get("Content-Type"); got != "audio/mpeg" {
		t.Fatalf("Content-Type = %q, want audio/mpeg", got)
	}
	if got := audioRec.Header().Get("Accept-Ranges"); got != "bytes" {
		t.Fatalf("Accept-Ranges = %q, want bytes", got)
	}
	if !bytes.Equal(audioRec.Body.Bytes(), fakeMP3) {
		t.Fatalf("audio bytes mismatch: got %q", audioRec.Body.String())
	}

	// GET byte-range (iOS Safari requirement).
	rangeReq := httptest.NewRequest(http.MethodGet, res1.AudioURL, nil)
	rangeReq.Header.Set("Range", "bytes=0-3")
	rangeRec := httptest.NewRecorder()
	app.Router.ServeHTTP(rangeRec, rangeReq)
	if rangeRec.Code != http.StatusPartialContent {
		t.Fatalf("range GET status = %d, want 206", rangeRec.Code)
	}
	if got := rangeRec.Header().Get("Content-Range"); !strings.HasPrefix(got, "bytes 0-3/") {
		t.Fatalf("Content-Range = %q, want prefix bytes 0-3/", got)
	}
	if !bytes.Equal(rangeRec.Body.Bytes(), fakeMP3[:4]) {
		t.Fatalf("range bytes = %q, want %q", rangeRec.Body.String(), string(fakeMP3[:4]))
	}

	// HEAD request succeeds with byte-range header.
	headReq := httptest.NewRequest(http.MethodHead, res1.AudioURL, nil)
	headRec := httptest.NewRecorder()
	app.Router.ServeHTTP(headRec, headReq)
	if headRec.Code != http.StatusOK || headRec.Header().Get("Accept-Ranges") != "bytes" {
		t.Fatalf("HEAD failed: status=%d accept-ranges=%q", headRec.Code, headRec.Header().Get("Accept-Ranges"))
	}

	// Invalid hash/path returns 404.
	for _, bad := range []string{"/api/v1/tts/audio/not-a-hash.mp3", "/api/v1/tts/audio/../secret.mp3", "/api/v1/tts/audio/" + strings.Repeat("a", 64) + ".wav"} {
		badReq := httptest.NewRequest(http.MethodGet, bad, nil)
		badRec := httptest.NewRecorder()
		app.Router.ServeHTTP(badRec, badReq)
		if badRec.Code != http.StatusNotFound {
			t.Fatalf("bad path %q status = %d, want 404", bad, badRec.Code)
		}
	}

	// Status reports non-durable memory audio store honestly.
	status := svc.Status()
	if !status.AudioAvailable || status.DurableStorage || status.CacheScope != StorageScopeMemoryAudio {
		t.Fatalf("unexpected status: %+v", status)
	}
}

func TestElevenLabsUpstreamErrorFallsBackWithoutCaching(t *testing.T) {
	var calls atomic.Int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		calls.Add(1)
		http.Error(w, "upstream failure", http.StatusInternalServerError)
	}))
	defer upstream.Close()

	svc := NewService("")
	svc.SetBackend(NewElevenLabsBackend(ElevenLabsConfig{
		APIKey:         "test-key",
		DefaultVoiceID: "ali-voice",
		BaseURL:        upstream.URL,
		Limiter:        rate.NewLimiter(rate.Inf, 100),
	}, NewMemoryAudioStore(8), nil))

	res1 := svc.Synthesize("Halo Ali", "id")
	if res1.Status != StatusFallbackOnly || res1.AudioAvailable || res1.AudioURL != "" {
		t.Fatalf("expected fallback on upstream 500, got %+v", res1)
	}
	res2 := svc.Synthesize("Halo Ali", "id")
	if res2.CacheHit || calls.Load() != 2 {
		t.Fatalf("expected failure not to be cached: calls=%d res2=%+v", calls.Load(), res2)
	}
}

func TestElevenLabsDefaultModelIsV4Turbo(t *testing.T) {
	backend := NewElevenLabsBackend(ElevenLabsConfig{
		APIKey:         "test-key",
		DefaultVoiceID: "ali-voice",
	}, NewMemoryAudioStore(4), nil)
	if backend.cfg.ModelID != "eleven_v4_turbo" {
		t.Fatalf("default model = %q, want eleven_v4_turbo", backend.cfg.ModelID)
	}
}

func TestElevenLabsMultilingualV2OmitsLanguageCode(t *testing.T) {
	var gotPayload map[string]any
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(body, &gotPayload)
		w.Header().Set("Content-Type", "audio/mpeg")
		_, _ = w.Write([]byte("MP3DATA"))
	}))
	defer upstream.Close()

	backend := NewElevenLabsBackend(ElevenLabsConfig{
		APIKey:         "test-key",
		DefaultVoiceID: "ali-voice",
		ModelID:        "eleven_multilingual_v2",
		BaseURL:        upstream.URL,
		Limiter:        rate.NewLimiter(rate.Inf, 100),
	}, NewMemoryAudioStore(8), nil)

	if _, err := backend.SynthesizeAndStore(t.Context(), "id", "ali-voice", "Halo Ali", strings.Repeat("b", 64)); err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if _, exists := gotPayload["language_code"]; exists {
		t.Fatalf("eleven_multilingual_v2 must omit language_code, got payload: %+v", gotPayload)
	}
}
