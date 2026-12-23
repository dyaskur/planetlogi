package observability

import (
	"bufio"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestStatusWriterFirstWriteHeaderWins(t *testing.T) {
	t.Run("duplicate WriteHeader keeps first status", func(t *testing.T) {
		m := NewMetrics()
		h := m.Middleware(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(http.StatusCreated)
			w.WriteHeader(http.StatusInternalServerError)
			_, _ = w.Write([]byte("created"))
		}))

		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/v1/items", nil))

		if rec.Code != http.StatusCreated {
			t.Fatalf("expected wire status 201, got %d", rec.Code)
		}
		snap := m.Snapshot()
		if snap.RequestsTotal != 1 || snap.ErrorsTotal != 0 || snap.Status2xx != 1 || snap.Status5xx != 0 {
			t.Fatalf("unexpected snapshot: %+v", snap)
		}
	})

	t.Run("implicit 200 on Write blocks later WriteHeader 500", func(t *testing.T) {
		m := NewMetrics()
		h := m.Middleware(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			_, _ = w.Write([]byte("ok"))
			w.WriteHeader(http.StatusInternalServerError)
		}))

		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/ok", nil))

		if rec.Code != http.StatusOK {
			t.Fatalf("expected wire status 200, got %d", rec.Code)
		}
		snap := m.Snapshot()
		if snap.RequestsTotal != 1 || snap.ErrorsTotal != 0 || snap.Status2xx != 1 || snap.Status5xx != 0 {
			t.Fatalf("unexpected snapshot: %+v", snap)
		}
	})

	t.Run("interim 1xx does not lock final status", func(t *testing.T) {
		m := NewMetrics()
		h := m.Middleware(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Add("Link", "</app.js>; rel=preload")
			w.WriteHeader(http.StatusEarlyHints)
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte("ready"))
		}))

		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/early", nil))

		snap := m.Snapshot()
		if snap.RequestsTotal != 1 || snap.Status2xx != 1 || snap.StatusOther != 0 {
			t.Fatalf("expected final 2xx after 103 Early Hints, got %+v", snap)
		}
	})

	t.Run("no explicit write records 200", func(t *testing.T) {
		m := NewMetrics()
		h := m.Middleware(http.HandlerFunc(func(_ http.ResponseWriter, _ *http.Request) {}))

		h.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, "/noop", nil))
		snap := m.Snapshot()
		if snap.RequestsTotal != 1 || snap.Status2xx != 1 {
			t.Fatalf("expected implicit 200, got %+v", snap)
		}
	})
}

func TestMetricsMiddlewarePanicAndAbort(t *testing.T) {
	t.Run("unrecovered panic records 500, panic counter, and latency before re-panicking", func(t *testing.T) {
		m := NewMetrics()
		h := m.Middleware(http.HandlerFunc(func(_ http.ResponseWriter, _ *http.Request) {
			time.Sleep(5 * time.Millisecond)
			panic("boom")
		}))

		var recovered any
		func() {
			defer func() { recovered = recover() }()
			h.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, "/panic", nil))
		}()

		if recovered != "boom" {
			t.Fatalf("expected panic to propagate, got %v", recovered)
		}
		snap := m.Snapshot()
		if snap.RequestsTotal != 1 || snap.ErrorsTotal != 1 || snap.Status5xx != 1 || snap.PanicsTotal != 1 {
			t.Fatalf("unexpected panic snapshot: %+v", snap)
		}
		if snap.DurationCount != 1 || snap.DurationSum <= 0 {
			t.Fatalf("expected recorded latency histogram, got count=%d sum=%f", snap.DurationCount, snap.DurationSum)
		}
	})

	t.Run("ErrAbortHandler re-panics without counting 5xx or panic", func(t *testing.T) {
		m := NewMetrics()
		h := m.Middleware(http.HandlerFunc(func(_ http.ResponseWriter, _ *http.Request) {
			panic(http.ErrAbortHandler)
		}))

		var recovered any
		func() {
			defer func() { recovered = recover() }()
			h.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, "/abort", nil))
		}()

		if recovered != http.ErrAbortHandler {
			t.Fatalf("expected ErrAbortHandler, got %v", recovered)
		}
		snap := m.Snapshot()
		if snap.RequestsTotal != 0 || snap.ErrorsTotal != 0 || snap.PanicsTotal != 0 {
			t.Fatalf("ErrAbortHandler should not increment request/error/panic counters: %+v", snap)
		}
	})
}

func TestStatusWriterPreservesFlusherAndUnwrap(t *testing.T) {
	base := httptest.NewRecorder()
	sw := WrapResponseWriter(base)
	if WrapResponseWriter(sw) != sw {
		t.Fatal("WrapResponseWriter must be idempotent")
	}
	if sw.Unwrap() != base {
		t.Fatal("Unwrap must return underlying ResponseWriter")
	}
	rc := http.NewResponseController(sw)
	if err := rc.Flush(); err != nil {
		t.Fatalf("expected ResponseController.Flush to succeed, got %v", err)
	}
	if !base.Flushed || !sw.WroteHeader() || sw.Status() != http.StatusOK {
		t.Fatalf("unexpected flush state: flushed=%v wrote=%v status=%d", base.Flushed, sw.WroteHeader(), sw.Status())
	}
	if !HeaderWritten(sw) {
		t.Fatal("expected HeaderWritten(sw) to be true after Flush")
	}
}

func TestServePrometheusFormatAndHistogram(t *testing.T) {
	m := NewMetrics()
	h := m.Middleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/ok":
			w.WriteHeader(http.StatusOK)
		case "/redir":
			w.WriteHeader(http.StatusFound)
		case "/bad":
			w.WriteHeader(http.StatusBadRequest)
		case "/err":
			w.WriteHeader(http.StatusInternalServerError)
		}
	}))

	for _, path := range []string{"/ok", "/redir", "/bad", "/err"} {
		h.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, path, nil))
	}

	rec := httptest.NewRecorder()
	m.ServePrometheus(rec, httptest.NewRequest(http.MethodGet, "/metrics", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}
	if got := rec.Header().Get("Cache-Control"); got != "no-store" {
		t.Fatalf("expected Cache-Control: no-store, got %q", got)
	}
	body := rec.Body.String()
	for _, want := range []string{
		"# HELP planetlogi_http_requests_total",
		"# TYPE planetlogi_http_requests_total counter",
		"planetlogi_http_requests_total 4",
		"planetlogi_http_errors_total 1",
		`planetlogi_http_responses_total{status_class="2xx"} 1`,
		`planetlogi_http_responses_total{status_class="3xx"} 1`,
		`planetlogi_http_responses_total{status_class="4xx"} 1`,
		`planetlogi_http_responses_total{status_class="5xx"} 1`,
		"# TYPE planetlogi_http_panics_total counter",
		"planetlogi_http_panics_total 0",
		"# TYPE planetlogi_http_timeouts_total counter",
		"planetlogi_http_timeouts_total 0",
		"# TYPE planetlogi_http_request_duration_seconds histogram",
		`planetlogi_http_request_duration_seconds_bucket{le="+Inf"} 4`,
		"planetlogi_http_request_duration_seconds_count 4",
		"planetlogi_uptime_seconds ",
	} {
		if !strings.Contains(body, want) {
			t.Fatalf("missing %q in /metrics output:\n%s", want, body)
		}
	}

	// Verify cumulative histogram buckets are monotonically non-decreasing.
	var prev int64 = -1
	scanner := bufio.NewScanner(strings.NewReader(body))
	for scanner.Scan() {
		line := scanner.Text()
		if !strings.HasPrefix(line, "planetlogi_http_request_duration_seconds_bucket{le=") {
			continue
		}
		fields := strings.Fields(line)
		if len(fields) != 2 {
			t.Fatalf("malformed histogram line: %q", line)
		}
		val, err := strconv.ParseInt(fields[1], 10, 64)
		if err != nil {
			t.Fatalf("invalid bucket count in %q: %v", line, err)
		}
		if val < prev {
			t.Fatalf("bucket count decreased from %d to %d in %q", prev, val, line)
		}
		prev = val
	}
	if prev != 4 {
		t.Fatalf("expected final +Inf bucket count 4, got %d", prev)
	}
}

func TestRecordPanicAndTimeoutDeduplicatedPerRequest(t *testing.T) {
	m := NewMetrics()
	ctx, _ := withRequestTracker(t.Context())
	m.RecordPanic(ctx)
	m.RecordPanic(ctx)
	m.RecordTimeout(ctx)
	m.RecordTimeout(ctx)

	snap := m.Snapshot()
	if snap.PanicsTotal != 1 || snap.TimeoutsTotal != 1 {
		t.Fatalf("expected deduplicated panic=1 timeout=1, got %+v", snap)
	}

	// Nil receiver safety
	var nilMetrics *Metrics
	nilMetrics.RecordPanic(ctx)
	nilMetrics.RecordTimeout(ctx)

	// Confirm fmt.Sprint on MetricsSnapshot works without panic
	if !strings.Contains(fmt.Sprint(snap), "1") {
		t.Fatal("unexpected empty snapshot")
	}
}

type panicResponse struct{ *httptest.ResponseRecorder }

func (panicResponse) WriteHeader(int)           { panic("header") }
func (panicResponse) Write([]byte) (int, error) { panic("write") }
func (panicResponse) Flush()                    { panic("flush") }

func TestWriterPanicLeavesRecoveryAvailable(t *testing.T) {
	for _, op := range []func(*timeoutWriter){
		func(w *timeoutWriter) { w.WriteHeader(503) },
		func(w *timeoutWriter) { _, _ = w.Write(nil) },
		func(w *timeoutWriter) { w.Flush() },
	} {
		sw := WrapResponseWriter(panicResponse{httptest.NewRecorder()})
		tw := newTimeoutWriter(sw)
		func() {
			defer func() {
				if recover() == nil {
					t.Fatal("expected panic")
				}
			}()
			op(tw)
		}()
		if !sw.mu.TryLock() {
			t.Fatal("writer remained locked")
		}
		sw.mu.Unlock()
		if sw.WroteHeader() || tw.WroteHeader() {
			t.Fatal("panic committed response")
		}
	}
}

type hijackResponse struct{ *httptest.ResponseRecorder }

func (hijackResponse) Hijack() (net.Conn, *bufio.ReadWriter, error) {
	c, peer := net.Pipe()
	_ = peer.Close()
	return c, nil, nil
}

func TestTimeoutControllerIsolation(t *testing.T) {
	sw := WrapResponseWriter(hijackResponse{httptest.NewRecorder()})
	controller := http.NewResponseController(newTimeoutWriter(sw))
	if _, _, err := controller.Hijack(); !errors.Is(err, http.ErrNotSupported) {
		t.Fatal(err)
	}
	if sw.WroteHeader() {
		t.Fatal("timed handler hijacked connection")
	}
	conn, _, err := http.NewResponseController(sw).Hijack()
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = conn.Close() }()
	if !HeaderWritten(sw) {
		t.Fatal("recovery could write to hijacked connection")
	}
}

func TestDetectProxyHeaderPresence(t *testing.T) {
	for _, name := range []string{"X-Forwarded-For", "Forwarded", "Via", "X-Real-IP", "CF-Connecting-IP", "True-Client-IP", "x-forwarded-host"} {
		r := httptest.NewRequest("GET", "/metrics", nil)
		r.Header[name] = []string{"", "proxy"}
		if !hasProxyHeaders(r) {
			t.Error(name)
		}
	}
}

func TestTimeoutPropagatesWriterPanic(t *testing.T) {
	handler := TimeoutMiddleware(time.Second, nil, nil, nil)(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(200)
	}))
	sw := WrapResponseWriter(panicResponse{httptest.NewRecorder()})
	defer func() {
		if recover() != "header" || sw.WroteHeader() {
			t.Fatal("writer panic lost or response marked committed")
		}
	}()
	handler.ServeHTTP(sw, httptest.NewRequest("GET", "/", nil))
}
