-- +goose Up
CREATE TABLE IF NOT EXISTS tts_audio_cache (
    hash         TEXT PRIMARY KEY,
    locale       TEXT NOT NULL,
    voice_id     TEXT NOT NULL,
    model_id     TEXT NOT NULL,
    content_type TEXT NOT NULL DEFAULT 'audio/mpeg',
    audio_bytes  BYTEA NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- +goose Down
DROP TABLE IF EXISTS tts_audio_cache;
