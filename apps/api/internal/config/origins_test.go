package config

import (
	"slices"
	"testing"
)

func TestLoadAllowedOrigins(t *testing.T) {
	t.Run("development defaults include web, admin, and isolated portal origins", func(t *testing.T) {
		t.Setenv("APP_ENV", "development")
		t.Setenv("WEB_ORIGIN", "")
		t.Setenv("ADMIN_ORIGIN", "")
		t.Setenv("PUBLIC_ORIGIN", "")
		t.Setenv("STUDENT_ORIGIN", "")
		t.Setenv("PARENT_ORIGIN", "")
		t.Setenv("TEACHER_ORIGIN", "")
		t.Setenv("ALLOWED_ORIGINS", "")

		cfg := Load()
		want := []string{
			"http://localhost:5173",
			"http://127.0.0.1:5174",
			"http://public.localhost:5175",
			"http://learn.localhost:5176",
			"http://parent.localhost:5177",
			"http://teacher.localhost:5178",
		}
		if !slices.Equal(cfg.AllowedOrigins, want) {
			t.Fatalf("got AllowedOrigins=%v, want %v", cfg.AllowedOrigins, want)
		}
	})

	t.Run("development includes custom ADMIN_ORIGIN and portal overrides when ALLOWED_ORIGINS is unset", func(t *testing.T) {
		t.Setenv("APP_ENV", "development")
		t.Setenv("WEB_ORIGIN", "http://localhost:5173")
		t.Setenv("ADMIN_ORIGIN", "http://admin.localhost:5180")
		t.Setenv("PUBLIC_ORIGIN", "http://public.localhost:5175")
		t.Setenv("STUDENT_ORIGIN", "http://learn.localhost:5176")
		t.Setenv("PARENT_ORIGIN", "http://parent.localhost:5177")
		t.Setenv("TEACHER_ORIGIN", "http://teacher.localhost:5178")
		t.Setenv("ALLOWED_ORIGINS", "")

		cfg := Load()
		want := []string{
			"http://localhost:5173",
			"http://admin.localhost:5180",
			"http://public.localhost:5175",
			"http://learn.localhost:5176",
			"http://parent.localhost:5177",
			"http://teacher.localhost:5178",
		}
		if !slices.Equal(cfg.AllowedOrigins, want) {
			t.Fatalf("got AllowedOrigins=%v, want %v", cfg.AllowedOrigins, want)
		}
	})

	t.Run("production defaults to WEB_ORIGIN only", func(t *testing.T) {
		t.Setenv("APP_ENV", "production")
		t.Setenv("WEB_ORIGIN", "https://planetlogi.yaskur.net")
		t.Setenv("ADMIN_ORIGIN", "http://127.0.0.1:5174")
		t.Setenv("PARENT_ORIGIN", "https://parent.planetlogi.yaskur.net")
		t.Setenv("DIGEST_UNSUBSCRIBE_ORIGIN", "https://parent.planetlogi.yaskur.net")
		t.Setenv("ALLOWED_ORIGINS", "")

		cfg := Load()
		want := []string{"https://planetlogi.yaskur.net"}
		if !slices.Equal(cfg.AllowedOrigins, want) {
			t.Fatalf("got AllowedOrigins=%v, want %v", cfg.AllowedOrigins, want)
		}
		if cfg.ParentOrigin != "https://parent.planetlogi.yaskur.net" {
			t.Fatalf("got ParentOrigin=%q", cfg.ParentOrigin)
		}
		if cfg.DigestUnsubscribeOrigin != "https://parent.planetlogi.yaskur.net" {
			t.Fatalf("got DigestUnsubscribeOrigin=%q", cfg.DigestUnsubscribeOrigin)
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
