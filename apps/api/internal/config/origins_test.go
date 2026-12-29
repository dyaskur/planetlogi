package config

import (
	"slices"
	"testing"
)

func TestLoadAllowedOrigins(t *testing.T) {
	t.Run("development defaults include both web and admin origins", func(t *testing.T) {
		t.Setenv("APP_ENV", "development")
		t.Setenv("WEB_ORIGIN", "")
		t.Setenv("ADMIN_ORIGIN", "")
		t.Setenv("ALLOWED_ORIGINS", "")

		cfg := Load()
		want := []string{"http://localhost:5173", "http://127.0.0.1:5174"}
		if !slices.Equal(cfg.AllowedOrigins, want) {
			t.Fatalf("got AllowedOrigins=%v, want %v", cfg.AllowedOrigins, want)
		}
	})

	t.Run("development includes custom ADMIN_ORIGIN when ALLOWED_ORIGINS is unset", func(t *testing.T) {
		t.Setenv("APP_ENV", "development")
		t.Setenv("WEB_ORIGIN", "http://localhost:5173")
		t.Setenv("ADMIN_ORIGIN", "http://admin.localhost:5180")
		t.Setenv("ALLOWED_ORIGINS", "")

		cfg := Load()
		want := []string{"http://localhost:5173", "http://admin.localhost:5180"}
		if !slices.Equal(cfg.AllowedOrigins, want) {
			t.Fatalf("got AllowedOrigins=%v, want %v", cfg.AllowedOrigins, want)
		}
	})

	t.Run("production defaults to WEB_ORIGIN only", func(t *testing.T) {
		t.Setenv("APP_ENV", "production")
		t.Setenv("WEB_ORIGIN", "https://planetlogi.yaskur.net")
		t.Setenv("ADMIN_ORIGIN", "http://127.0.0.1:5174")
		t.Setenv("ALLOWED_ORIGINS", "")

		cfg := Load()
		want := []string{"https://planetlogi.yaskur.net"}
		if !slices.Equal(cfg.AllowedOrigins, want) {
			t.Fatalf("got AllowedOrigins=%v, want %v", cfg.AllowedOrigins, want)
		}
	})

	t.Run("explicit ALLOWED_ORIGINS overrides defaults in dev and prod", func(t *testing.T) {
		for _, env := range []string{"development", "production"} {
			t.Setenv("APP_ENV", env)
			t.Setenv("WEB_ORIGIN", "https://planetlogi.yaskur.net")
			t.Setenv("ADMIN_ORIGIN", "http://127.0.0.1:5174")
			t.Setenv("ALLOWED_ORIGINS", "https://a.example.test, https://b.example.test")

			cfg := Load()
			want := []string{"https://a.example.test", "https://b.example.test"}
			if !slices.Equal(cfg.AllowedOrigins, want) {
				t.Fatalf("%s: got AllowedOrigins=%v, want %v", env, cfg.AllowedOrigins, want)
			}
		}
	})
}
