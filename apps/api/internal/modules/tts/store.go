package tts

import (
	"context"
	"errors"
	"log/slog"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const defaultMemoryAudioMax = 256

// AudioBlob represents a cached synthesized audio clip.
type AudioBlob struct {
	Hash        string
	Locale      string
	VoiceID     string
	ModelID     string
	ContentType string
	Data        []byte
	CreatedAt   time.Time
}

// AudioStore persists and retrieves synthesized TTS audio bytes.
type AudioStore interface {
	Get(ctx context.Context, hash string) (*AudioBlob, error)
	Put(ctx context.Context, blob AudioBlob) error
	Durable() bool
}

// MemoryAudioStore is a bounded concurrency-safe LRU cache for audio clips.
type MemoryAudioStore struct {
	mu      sync.Mutex
	max     int
	entries map[string]AudioBlob
	order   []string
}

func NewMemoryAudioStore(max int) *MemoryAudioStore {
	if max <= 0 {
		max = defaultMemoryAudioMax
	}
	return &MemoryAudioStore{
		max:     max,
		entries: make(map[string]AudioBlob),
	}
}

func (m *MemoryAudioStore) Durable() bool {
	return false
}

func (m *MemoryAudioStore) Get(_ context.Context, hash string) (*AudioBlob, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	blob, ok := m.entries[hash]
	if !ok {
		return nil, nil
	}
	m.touchLocked(hash)
	cp := cloneBlob(blob)
	return &cp, nil
}

func (m *MemoryAudioStore) Put(_ context.Context, blob AudioBlob) error {
	if blob.Hash == "" || len(blob.Data) == 0 {
		return nil
	}
	if blob.ContentType == "" {
		blob.ContentType = "audio/mpeg"
	}
	if blob.CreatedAt.IsZero() {
		blob.CreatedAt = time.Now().UTC()
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if _, exists := m.entries[blob.Hash]; exists {
		m.entries[blob.Hash] = cloneBlob(blob)
		m.touchLocked(blob.Hash)
		return nil
	}
	if len(m.order) >= m.max {
		oldest := m.order[0]
		m.order = m.order[1:]
		delete(m.entries, oldest)
	}
	m.entries[blob.Hash] = cloneBlob(blob)
	m.order = append(m.order, blob.Hash)
	return nil
}

func (m *MemoryAudioStore) touchLocked(hash string) {
	for i, k := range m.order {
		if k == hash {
			m.order = append(m.order[:i], m.order[i+1:]...)
			m.order = append(m.order, hash)
			return
		}
	}
}

func cloneBlob(b AudioBlob) AudioBlob {
	out := b
	if b.Data != nil {
		out.Data = make([]byte, len(b.Data))
		copy(out.Data, b.Data)
	}
	return out
}

// PGAudioStore backs TTS audio clips with PostgreSQL plus an in-memory hot LRU cache.
type PGAudioStore struct {
	pool   *pgxpool.Pool
	mem    *MemoryAudioStore
	logger *slog.Logger
}

func NewPGAudioStore(pool *pgxpool.Pool, logger *slog.Logger) *PGAudioStore {
	return &PGAudioStore{
		pool:   pool,
		mem:    NewMemoryAudioStore(defaultMemoryAudioMax),
		logger: logger,
	}
}

func (p *PGAudioStore) Durable() bool {
	return p.pool != nil
}

func (p *PGAudioStore) Get(ctx context.Context, hash string) (*AudioBlob, error) {
	if blob, err := p.mem.Get(ctx, hash); err == nil && blob != nil {
		return blob, nil
	}
	if p.pool == nil {
		return nil, nil
	}
	var blob AudioBlob
	err := p.pool.QueryRow(ctx, `
		SELECT hash, locale, voice_id, model_id, content_type, audio_bytes, created_at
		FROM tts_audio_cache
		WHERE hash = $1
	`, hash).Scan(
		&blob.Hash,
		&blob.Locale,
		&blob.VoiceID,
		&blob.ModelID,
		&blob.ContentType,
		&blob.Data,
		&blob.CreatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil
		}
		if p.logger != nil {
			p.logger.WarnContext(ctx, "tts audio cache postgres read failed", "hash", hash, "error", err)
		}
		return nil, err
	}
	_ = p.mem.Put(ctx, blob)
	return &blob, nil
}

func (p *PGAudioStore) Put(ctx context.Context, blob AudioBlob) error {
	if blob.ContentType == "" {
		blob.ContentType = "audio/mpeg"
	}
	if blob.CreatedAt.IsZero() {
		blob.CreatedAt = time.Now().UTC()
	}
	if err := p.mem.Put(ctx, blob); err != nil {
		return err
	}
	if p.pool == nil {
		return nil
	}
	_, err := p.pool.Exec(ctx, `
		INSERT INTO tts_audio_cache (hash, locale, voice_id, model_id, content_type, audio_bytes, created_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7)
		ON CONFLICT (hash) DO NOTHING
	`, blob.Hash, blob.Locale, blob.VoiceID, blob.ModelID, blob.ContentType, blob.Data, blob.CreatedAt)
	if err != nil {
		if p.logger != nil {
			p.logger.WarnContext(ctx, "tts audio cache postgres write failed; keeping clip in memory", "hash", blob.Hash, "error", err)
		}
		return nil
	}
	return nil
}
