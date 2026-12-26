package tts

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"sync"

	"github.com/danielgtaylor/huma/v2"
	"github.com/go-chi/chi/v5"
)

const (
	StatusFallbackOnly    = "FALLBACK_ONLY"
	StatusReady           = "READY"
	FallbackWebSpeechAPI  = "WEB_SPEECH_API"
	StorageScopeMemory    = "PROCESS_MEMORY_VERBALIZATION_ONLY"
	StorageScopeExternal  = "EXTERNAL_CDN"
	unconfiguredTTSNotice = "External neural TTS synthesis and durable CDN audio upload are not configured. This API only verbalizes math text and caches metadata in ephemeral process memory; clients fall back to browser Web Speech API."
)

// AudioBackend represents an optional real neural TTS synthesizer and durable
// audio storage uploader. When nil, the service honestly exposes FALLBACK_ONLY status.
type AudioBackend interface {
	SynthesizeAndStore(ctx context.Context, locale, voiceID, verbalized, hash string) (audioURL string, err error)
}

// VoiceResolver lets a backend supply locale-specific voice IDs and cache salts.
type VoiceResolver interface {
	ResolveVoice(locale string) (voiceID, cacheSalt string)
}

// AudioReader lets the HTTP handler stream cached synthesized MP3 bytes with Range support.
type AudioReader interface {
	GetAudio(ctx context.Context, hash string) (*AudioBlob, error)
}

// StorageDescriptor lets a backend accurately advertise durability and cache scope.
type StorageDescriptor interface {
	DurableStorage() bool
	StorageScope() string
}

type SynthesizeResult struct {
	Hash                string `json:"hash"`
	Locale              string `json:"locale"`
	VoiceID             string `json:"voiceId"`
	Verbalized          string `json:"verbalized"`
	AudioURL            string `json:"audioUrl"`
	AudioAvailable      bool   `json:"audioAvailable"`
	Status              string `json:"status"` // FALLBACK_ONLY | READY
	ProviderConfigured  bool   `json:"providerConfigured"`
	CDNUploadConfigured bool   `json:"cdnUploadConfigured"`
	StorageScope        string `json:"storageScope"`
	FallbackReason      string `json:"fallbackReason,omitempty"`
	CacheHit            bool   `json:"cacheHit"`
	CacheControl        string `json:"cacheControl"`
	FallbackMode        string `json:"fallbackMode"` // WEB_SPEECH_API | NEURAL_CDN
}

type CacheMetrics struct {
	TotalRequests       int64   `json:"totalRequests"`
	CacheHits           int64   `json:"cacheHits"`
	HitRatePct          float64 `json:"hitRatePct"`
	CachedObjects       int     `json:"cachedObjects"`
	MaxCachedObjects    int     `json:"maxCachedObjects"`
	CacheScope          string  `json:"cacheScope"`
	DurableStorage      bool    `json:"durableStorage"`
	Status              string  `json:"status"`
	ProviderConfigured  bool    `json:"providerConfigured"`
	CDNUploadConfigured bool    `json:"cdnUploadConfigured"`
	AudioAvailable      bool    `json:"audioAvailable"`
	FallbackMode        string  `json:"fallbackMode"`
	Notice              string  `json:"notice"`
}

type CapabilityStatus struct {
	Status              string `json:"status"`
	ProviderConfigured  bool   `json:"providerConfigured"`
	CDNUploadConfigured bool   `json:"cdnUploadConfigured"`
	AudioAvailable      bool   `json:"audioAvailable"`
	DurableStorage      bool   `json:"durableStorage"`
	CacheScope          string `json:"cacheScope"`
	FallbackMode        string `json:"fallbackMode"`
	Notice              string `json:"notice"`
}

type Service struct {
	mu         sync.Mutex
	cdnBaseURL string
	backend    AudioBackend
	generation uint64
	cache      map[string]SynthesizeResult
	cacheOrder []string
	totalReq   int64
	cacheHits  int64
}

const maxCachedObjects = 1024

// NewService constructs the TTS math-verbalization service. A configured
// cdnBaseURL string alone does NOT imply live synthesis or CDN upload; until
// an AudioBackend is attached via SetBackend, the service truthfully reports
// FALLBACK_ONLY with no AudioURL and no-store cache headers.
func NewService(cdnBaseURL string) *Service {
	return &Service{
		cdnBaseURL: strings.TrimRight(strings.TrimSpace(cdnBaseURL), "/"),
		cache:      make(map[string]SynthesizeResult),
	}
}

func (s *Service) SetBackend(backend AudioBackend) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.backend = backend
	s.generation++
	s.cache = make(map[string]SynthesizeResult)
	s.cacheOrder = nil
}

var (
	fractionRe = regexp.MustCompile(`\b(\d+)\s*/\s*(\d+)\b`)
	decimalRe  = regexp.MustCompile(`\b(\d+)[.,](\d+)\b`)
	operatorRe = regexp.MustCompile(`(\d)(\s*[+−×*÷=]\s*|\s+-\s+)(\d)`)
)

func replaceFractions(text string, replace func(string) string) string {
	var out strings.Builder
	last := 0
	for _, match := range fractionRe.FindAllStringIndex(text, -1) {
		start, end := match[0], match[1]
		out.WriteString(text[last:start])
		decimalBefore := start >= 2 && (text[start-1] == '.' || text[start-1] == ',') && text[start-2] >= '0' && text[start-2] <= '9'
		decimalAfter := end+1 < len(text) && (text[end] == '.' || text[end] == ',') && text[end+1] >= '0' && text[end+1] <= '9'
		if decimalBefore || decimalAfter {
			out.WriteString(text[start:end])
		} else {
			out.WriteString(replace(text[start:end]))
		}
		last = end
	}
	out.WriteString(text[last:])
	return out.String()
}

// VerbalizeMath converts elementary math expressions (fractions, operators, decimals) into natural EN or ID speech.
func VerbalizeMath(text, locale string) string {
	out := strings.TrimSpace(text)
	words := map[string]string{"+": "plus", "-": "minus", "−": "minus", "×": "times", "*": "times", "÷": "divided by", "=": "equals"}
	if locale == "id" {
		words = map[string]string{"+": "ditambah", "-": "dikurangi", "−": "dikurangi", "×": "dikali", "*": "dikali", "÷": "dibagi", "=": "sama dengan"}
	}
	for operatorRe.MatchString(out) {
		out = operatorRe.ReplaceAllStringFunc(out, func(match string) string {
			parts := operatorRe.FindStringSubmatch(match)
			return parts[1] + " " + words[strings.TrimSpace(parts[2])] + " " + parts[3]
		})
	}
	if locale == "id" {
		out = replaceFractions(out, func(m string) string {
			parts := fractionRe.FindStringSubmatch(m)
			return fmt.Sprintf("%s per %s", parts[1], parts[2])
		})
		out = decimalRe.ReplaceAllString(out, "$1 koma $2")
		replacer := strings.NewReplacer(
			" + ", " ditambah ",
			" - ", " dikurangi ",
			" × ", " dikali ",
			" * ", " dikali ",
			" ÷ ", " dibagi ",
			" = ?", " sama dengan berapa",
			" = ", " sama dengan ",
		)
		return strings.TrimSpace(replacer.Replace(out))
	}

	// English natural verbalizer
	out = replaceFractions(out, func(m string) string {
		parts := fractionRe.FindStringSubmatch(m)
		num, den := parts[1], parts[2]
		if num == "1" && den == "2" {
			return "one half"
		}
		if num == "1" && den == "4" {
			return "one quarter"
		}
		if num == "3" && den == "4" {
			return "three quarters"
		}
		if num == "1" && den == "3" {
			return "one third"
		}
		return fmt.Sprintf("%s over %s", num, den)
	})
	out = decimalRe.ReplaceAllString(out, "$1 point $2")
	replacer := strings.NewReplacer(
		" + ", " plus ",
		" - ", " minus ",
		" × ", " times ",
		" * ", " times ",
		" ÷ ", " divided by ",
		" = ", " equals ",
	)
	return strings.TrimSpace(replacer.Replace(out))
}

func (s *Service) Synthesize(text, locale string) SynthesizeResult {
	return s.SynthesizeContext(context.Background(), text, locale)
}

func (s *Service) SynthesizeContext(ctx context.Context, text, locale string) SynthesizeResult {
	if locale != "id" {
		locale = "en"
	}
	verbalized := VerbalizeMath(text, locale)
	voiceID := "planetlogi-child-en-v1"
	if locale == "id" {
		voiceID = "planetlogi-child-id-v1"
	}

	s.mu.Lock()
	backend := s.backend
	generation := s.generation
	hashInput := locale + "|" + voiceID + "|" + verbalized
	if vr, ok := backend.(VoiceResolver); ok {
		resolvedVoice, cacheSalt := vr.ResolveVoice(locale)
		if strings.TrimSpace(resolvedVoice) != "" {
			voiceID = strings.TrimSpace(resolvedVoice)
		}
		if cacheSalt != "" {
			hashInput = locale + "|" + voiceID + "|" + cacheSalt + "|" + verbalized
		} else {
			hashInput = locale + "|" + voiceID + "|" + verbalized
		}
	}
	sum := sha256.Sum256([]byte(hashInput))
	hash := hex.EncodeToString(sum[:])

	s.totalReq++
	if cached, ok := s.cache[hash]; ok {
		s.cacheHits++
		cached.CacheHit = true
		s.mu.Unlock()
		return cached
	}
	s.mu.Unlock()

	res := SynthesizeResult{
		Hash:                hash,
		Locale:              locale,
		VoiceID:             voiceID,
		Verbalized:          verbalized,
		AudioURL:            "",
		AudioAvailable:      false,
		Status:              StatusFallbackOnly,
		ProviderConfigured:  false,
		CDNUploadConfigured: false,
		StorageScope:        StorageScopeMemory,
		FallbackReason:      unconfiguredTTSNotice,
		CacheHit:            false,
		CacheControl:        "no-store",
		FallbackMode:        FallbackWebSpeechAPI,
	}

	if backend != nil {
		audioURL, err := backend.SynthesizeAndStore(ctx, locale, voiceID, verbalized, hash)
		if err == nil && strings.TrimSpace(audioURL) != "" {
			scope := StorageScopeExternal
			if sd, ok := backend.(StorageDescriptor); ok && sd.StorageScope() != "" {
				scope = sd.StorageScope()
			}
			res.AudioURL = strings.TrimSpace(audioURL)
			res.AudioAvailable = true
			res.Status = StatusReady
			res.ProviderConfigured = true
			res.CDNUploadConfigured = true
			res.StorageScope = scope
			res.FallbackReason = ""
			res.CacheControl = "public, max-age=31536000, immutable"
			res.FallbackMode = "NEURAL_CDN"
		} else {
			res.ProviderConfigured = true
			res.CDNUploadConfigured = true
			res.FallbackReason = "Configured TTS audio backend failed to synthesize/upload audio; falling back to browser Web Speech API."
			// Do not cache transient backend failures.
			return res
		}
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	if generation != s.generation {
		return res
	}
	if _, exists := s.cache[hash]; !exists {
		if len(s.cacheOrder) == maxCachedObjects {
			delete(s.cache, s.cacheOrder[0])
			s.cacheOrder = s.cacheOrder[1:]
		}
		s.cacheOrder = append(s.cacheOrder, hash)
	}
	s.cache[hash] = res
	return res
}

func (s *Service) GetAudio(ctx context.Context, hash string) (*AudioBlob, error) {
	s.mu.Lock()
	backend := s.backend
	s.mu.Unlock()
	reader, ok := backend.(AudioReader)
	if !ok {
		return nil, nil
	}
	return reader.GetAudio(ctx, hash)
}

func backendStorageInfo(backend AudioBackend) (durable bool, scope string) {
	if backend == nil {
		return false, StorageScopeMemory
	}
	durable = true
	scope = StorageScopeExternal
	if sd, ok := backend.(StorageDescriptor); ok {
		durable = sd.DurableStorage()
		if sd.StorageScope() != "" {
			scope = sd.StorageScope()
		}
	}
	return durable, scope
}

func (s *Service) Status() CapabilityStatus {
	s.mu.Lock()
	defer s.mu.Unlock()
	configured := s.backend != nil
	status := StatusFallbackOnly
	durable, scope := backendStorageInfo(s.backend)
	fallbackMode := FallbackWebSpeechAPI
	notice := unconfiguredTTSNotice
	if configured {
		status = StatusReady
		fallbackMode = "NEURAL_CDN"
		notice = "External TTS audio backend is attached."
	}
	return CapabilityStatus{
		Status:              status,
		ProviderConfigured:  configured,
		CDNUploadConfigured: configured,
		AudioAvailable:      configured,
		DurableStorage:      durable,
		CacheScope:          scope,
		FallbackMode:        fallbackMode,
		Notice:              notice,
	}
}

func (s *Service) Metrics() CacheMetrics {
	s.mu.Lock()
	defer s.mu.Unlock()
	rate := 0.0
	if s.totalReq > 0 {
		rate = (float64(s.cacheHits) / float64(s.totalReq)) * 100.0
	}
	configured := s.backend != nil
	status := StatusFallbackOnly
	durable, scope := backendStorageInfo(s.backend)
	fallbackMode := FallbackWebSpeechAPI
	notice := unconfiguredTTSNotice
	if configured {
		status = StatusReady
		fallbackMode = "NEURAL_CDN"
		notice = "External TTS audio backend is attached."
	}
	return CacheMetrics{
		TotalRequests:       s.totalReq,
		CacheHits:           s.cacheHits,
		HitRatePct:          rate,
		CachedObjects:       len(s.cache),
		MaxCachedObjects:    maxCachedObjects,
		CacheScope:          scope,
		DurableStorage:      durable,
		Status:              status,
		ProviderConfigured:  configured,
		CDNUploadConfigured: configured,
		AudioAvailable:      configured,
		FallbackMode:        fallbackMode,
		Notice:              notice,
	}
}

type Handler struct {
	svc *Service
}

func NewHandler(svc *Service) *Handler {
	return &Handler{svc: svc}
}

var sha256HexRe = regexp.MustCompile(`^[0-9a-f]{64}$`)

func (h *Handler) serveAudio(w http.ResponseWriter, req *http.Request) {
	filename := chi.URLParam(req, "filename")
	hash, ok := strings.CutSuffix(filename, ".mp3")
	if !ok || !sha256HexRe.MatchString(hash) {
		http.NotFound(w, req)
		return
	}
	blob, err := h.svc.GetAudio(req.Context(), hash)
	if err != nil || blob == nil || len(blob.Data) == 0 {
		http.NotFound(w, req)
		return
	}
	ct := blob.ContentType
	if ct == "" {
		ct = "audio/mpeg"
	}
	w.Header().Set("Content-Type", ct)
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	http.ServeContent(w, req, hash+".mp3", blob.CreatedAt, bytes.NewReader(blob.Data))
}

func (h *Handler) RegisterRoutes(r chi.Router, api huma.API) {
	if r != nil {
		r.Get("/api/v1/tts/audio/{filename}", h.serveAudio)
		r.Head("/api/v1/tts/audio/{filename}", h.serveAudio)
	}
	huma.Register(api, huma.Operation{
		OperationID: "tts-synthesize",
		Method:      http.MethodPost,
		Path:        "/api/v1/tts/synthesize",
		Summary:     "Verbalize EN/ID math text with SHA-256 process-memory metadata cache and Web Speech API fallback (no fake CDN audio URL when unconfigured)",
		Tags:        []string{"TTS"},
	}, func(ctx context.Context, in *struct {
		Body struct {
			Text   string `json:"text" minLength:"1" maxLength:"1000"`
			Locale string `json:"locale" default:"en"`
		}
	}) (*struct {
		CacheControl string `header:"Cache-Control"`
		Body         SynthesizeResult
	}, error) {
		res := h.svc.SynthesizeContext(ctx, in.Body.Text, in.Body.Locale)
		return &struct {
			CacheControl string `header:"Cache-Control"`
			Body         SynthesizeResult
		}{
			CacheControl: res.CacheControl,
			Body:         res,
		}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "tts-metrics",
		Method:      http.MethodGet,
		Path:        "/api/v1/tts/metrics",
		Summary:     "Inspect TTS verbalization process-memory cache metrics and honest provider/CDN capability status",
		Tags:        []string{"TTS"},
	}, func(_ context.Context, _ *struct{}) (*struct{ Body CacheMetrics }, error) {
		return &struct{ Body CacheMetrics }{Body: h.svc.Metrics()}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "tts-status",
		Method:      http.MethodGet,
		Path:        "/api/v1/tts/status",
		Summary:     "Inspect honest TTS synthesis, CDN upload, durable storage, and fallback status",
		Tags:        []string{"TTS"},
	}, func(_ context.Context, _ *struct{}) (*struct{ Body CapabilityStatus }, error) {
		return &struct{ Body CapabilityStatus }{Body: h.svc.Status()}, nil
	})
}
