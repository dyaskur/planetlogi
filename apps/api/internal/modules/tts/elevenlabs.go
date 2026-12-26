package tts

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"time"

	"golang.org/x/sync/singleflight"
	"golang.org/x/time/rate"
)

const (
	defaultElevenLabsBaseURL = "https://api.elevenlabs.io"
	defaultElevenLabsModel   = "eleven_v4_turbo"
	defaultElevenLabsFormat  = "mp3_44100_128"
	maxElevenLabsAudioBytes  = 10 << 20 // 10 MiB

	StorageScopePostgresCache = "POSTGRES_AUDIO_CACHE"
	StorageScopeMemoryAudio   = "PROCESS_MEMORY_AUDIO_CACHE"
)

// ElevenLabsConfig configures the ElevenLabs neural TTS backend.
type ElevenLabsConfig struct {
	APIKey         string
	DefaultVoiceID string
	VoiceIDEn      string
	VoiceIDId      string
	ModelID        string
	OutputFormat   string
	BaseURL        string
	PublicBaseURL  string
	HTTPClient     *http.Client
	Limiter        *rate.Limiter
}

// ElevenLabsBackend synthesizes MP3 speech via ElevenLabs and caches it in an AudioStore.
type ElevenLabsBackend struct {
	cfg     ElevenLabsConfig
	store   AudioStore
	client  *http.Client
	limiter *rate.Limiter
	logger  *slog.Logger
	flight  singleflight.Group
}

type elevenLabsVoiceSettings struct {
	Stability       float64 `json:"stability"`
	SimilarityBoost float64 `json:"similarity_boost"`
	Style           float64 `json:"style,omitempty"`
	UseSpeakerBoost *bool   `json:"use_speaker_boost,omitempty"`
}

type elevenLabsSynthRequest struct {
	Text          string                  `json:"text"`
	ModelID       string                  `json:"model_id"`
	LanguageCode  string                  `json:"language_code,omitempty"`
	VoiceSettings elevenLabsVoiceSettings `json:"voice_settings"`
}

func NewElevenLabsBackend(cfg ElevenLabsConfig, store AudioStore, logger *slog.Logger) *ElevenLabsBackend {
	if strings.TrimSpace(cfg.BaseURL) == "" {
		cfg.BaseURL = defaultElevenLabsBaseURL
	}
	cfg.BaseURL = strings.TrimRight(strings.TrimSpace(cfg.BaseURL), "/")
	cfg.PublicBaseURL = strings.TrimRight(strings.TrimSpace(cfg.PublicBaseURL), "/")
	if strings.TrimSpace(cfg.ModelID) == "" {
		cfg.ModelID = defaultElevenLabsModel
	}
	if strings.TrimSpace(cfg.OutputFormat) == "" {
		cfg.OutputFormat = defaultElevenLabsFormat
	}
	cfg.APIKey = strings.TrimSpace(cfg.APIKey)
	cfg.DefaultVoiceID = strings.TrimSpace(cfg.DefaultVoiceID)
	cfg.VoiceIDEn = strings.TrimSpace(cfg.VoiceIDEn)
	cfg.VoiceIDId = strings.TrimSpace(cfg.VoiceIDId)

	if store == nil {
		store = NewMemoryAudioStore(defaultMemoryAudioMax)
	}
	client := cfg.HTTPClient
	if client == nil {
		client = &http.Client{Timeout: 20 * time.Second}
	}
	limiter := cfg.Limiter
	if limiter == nil {
		limiter = rate.NewLimiter(rate.Limit(4), 12)
	}
	return &ElevenLabsBackend{
		cfg:     cfg,
		store:   store,
		client:  client,
		limiter: limiter,
		logger:  logger,
	}
}

func (b *ElevenLabsBackend) ResolveVoice(locale string) (voiceID, cacheSalt string) {
	if locale == "id" {
		if b.cfg.VoiceIDId != "" {
			voiceID = b.cfg.VoiceIDId
		} else if b.cfg.DefaultVoiceID != "" {
			voiceID = b.cfg.DefaultVoiceID
		} else {
			voiceID = b.cfg.VoiceIDEn
		}
	} else {
		if b.cfg.VoiceIDEn != "" {
			voiceID = b.cfg.VoiceIDEn
		} else if b.cfg.DefaultVoiceID != "" {
			voiceID = b.cfg.DefaultVoiceID
		} else {
			voiceID = b.cfg.VoiceIDId
		}
	}
	cacheSalt = b.cfg.ModelID + "|" + b.cfg.OutputFormat
	return voiceID, cacheSalt
}

func (b *ElevenLabsBackend) GetAudio(ctx context.Context, hash string) (*AudioBlob, error) {
	return b.store.Get(ctx, hash)
}

func (b *ElevenLabsBackend) DurableStorage() bool {
	return b.store.Durable()
}

func (b *ElevenLabsBackend) StorageScope() string {
	if b.store.Durable() {
		return StorageScopePostgresCache
	}
	return StorageScopeMemoryAudio
}

func (b *ElevenLabsBackend) audioURL(hash string) string {
	path := "/api/v1/tts/audio/" + hash + ".mp3"
	if b.cfg.PublicBaseURL != "" {
		return b.cfg.PublicBaseURL + path
	}
	return path
}

func modelSupportsLanguageCode(modelID string) bool {
	switch strings.ToLower(strings.TrimSpace(modelID)) {
	case "eleven_v4", "eleven_v4_turbo", "eleven_v3", "eleven_v3_conversational", "eleven_flash_v2_5", "eleven_turbo_v2_5":
		return true
	default:
		return false
	}
}

func isV4Model(modelID string) bool {
	return strings.HasPrefix(strings.ToLower(strings.TrimSpace(modelID)), "eleven_v4")
}

func contentTypeForFormat(format string) string {
	f := strings.ToLower(strings.TrimSpace(format))
	switch {
	case strings.HasPrefix(f, "mp3"):
		return "audio/mpeg"
	case strings.HasPrefix(f, "opus"):
		return "audio/ogg"
	default:
		return "audio/mpeg"
	}
}

func (b *ElevenLabsBackend) SynthesizeAndStore(ctx context.Context, locale, voiceID, verbalized, hash string) (string, error) {
	if b.cfg.APIKey == "" {
		return "", errors.New("elevenlabs api key is empty")
	}
	if strings.TrimSpace(voiceID) == "" {
		voiceID, _ = b.ResolveVoice(locale)
	}
	if voiceID == "" {
		return "", errors.New("elevenlabs voice id is empty")
	}

	// Fast path: check cache before hitting upstream or consuming rate-limit tokens.
	if cached, err := b.store.Get(ctx, hash); err == nil && cached != nil && len(cached.Data) > 0 {
		return b.audioURL(hash), nil
	}

	res, err, _ := b.flight.Do(hash, func() (any, error) {
		if cached, err := b.store.Get(ctx, hash); err == nil && cached != nil && len(cached.Data) > 0 {
			return b.audioURL(hash), nil
		}
		if err := b.limiter.Wait(ctx); err != nil {
			return "", fmt.Errorf("elevenlabs rate limit wait: %w", err)
		}
		audioBytes, err := b.callSynthesize(ctx, locale, voiceID, verbalized)
		if err != nil {
			return "", err
		}
		blob := AudioBlob{
			Hash:        hash,
			Locale:      locale,
			VoiceID:     voiceID,
			ModelID:     b.cfg.ModelID,
			ContentType: contentTypeForFormat(b.cfg.OutputFormat),
			Data:        audioBytes,
			CreatedAt:   time.Now().UTC(),
		}
		if err := b.store.Put(ctx, blob); err != nil {
			return "", err
		}
		return b.audioURL(hash), nil
	})
	if err != nil {
		if b.logger != nil {
			b.logger.WarnContext(ctx, "elevenlabs synthesis failed", "locale", locale, "model", b.cfg.ModelID, "hash", hash, "error", err)
		}
		return "", err
	}
	return res.(string), nil
}

func (b *ElevenLabsBackend) callSynthesize(ctx context.Context, locale, voiceID, text string) ([]byte, error) {
	settings := elevenLabsVoiceSettings{
		Stability:       0.50,
		SimilarityBoost: 0.78,
	}
	if !isV4Model(b.cfg.ModelID) {
		speakerBoost := true
		settings.UseSpeakerBoost = &speakerBoost
	}
	payload := elevenLabsSynthRequest{
		Text:          text,
		ModelID:       b.cfg.ModelID,
		VoiceSettings: settings,
	}
	if modelSupportsLanguageCode(b.cfg.ModelID) {
		payload.LanguageCode = locale
	}

	bodyBytes, err := json.Marshal(payload)
	if err != nil {
		return nil, fmt.Errorf("marshal elevenlabs request: %w", err)
	}

	endpoint := fmt.Sprintf(
		"%s/v1/text-to-speech/%s?output_format=%s",
		b.cfg.BaseURL,
		url.PathEscape(voiceID),
		url.QueryEscape(b.cfg.OutputFormat),
	)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(bodyBytes))
	if err != nil {
		return nil, fmt.Errorf("build elevenlabs request: %w", err)
	}
	req.Header.Set("xi-api-key", b.cfg.APIKey)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", contentTypeForFormat(b.cfg.OutputFormat))

	resp, err := b.client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("elevenlabs http request: %w", err)
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode != http.StatusOK {
		errSnippet, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return nil, fmt.Errorf("elevenlabs returned status %d: %s", resp.StatusCode, strings.TrimSpace(string(errSnippet)))
	}

	data, err := io.ReadAll(io.LimitReader(resp.Body, maxElevenLabsAudioBytes+1))
	if err != nil {
		return nil, fmt.Errorf("read elevenlabs audio body: %w", err)
	}
	if len(data) == 0 {
		return nil, errors.New("elevenlabs returned empty audio body")
	}
	if len(data) > maxElevenLabsAudioBytes {
		return nil, errors.New("elevenlabs audio exceeded maximum allowed size")
	}
	return data, nil
}
