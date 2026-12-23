package observability

import (
	"bufio"
	"context"
	"fmt"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

var durationBuckets = []float64{
	0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30,
}

type trackerCtxKey struct{}

type requestTracker struct {
	panicRecorded   atomic.Bool
	timeoutRecorded atomic.Bool
	routePattern    atomic.Value // stores string
}

func withRequestTracker(ctx context.Context) (context.Context, *requestTracker) {
	if existing, ok := ctx.Value(trackerCtxKey{}).(*requestTracker); ok && existing != nil {
		return ctx, existing
	}
	t := &requestTracker{}
	return context.WithValue(ctx, trackerCtxKey{}, t), t
}

func trackerFromContext(ctx context.Context) *requestTracker {
	if ctx == nil {
		return nil
	}
	t, _ := ctx.Value(trackerCtxKey{}).(*requestTracker)
	return t
}

func setRoutePattern(ctx context.Context, pattern string) {
	if pattern == "" {
		return
	}
	if tr := trackerFromContext(ctx); tr != nil {
		tr.routePattern.Store(pattern)
	}
}

func routePatternFromContext(ctx context.Context) string {
	tr := trackerFromContext(ctx)
	if tr == nil {
		return ""
	}
	pattern, _ := tr.routePattern.Load().(string)
	return pattern
}

// MetricsSnapshot captures a point-in-time view of HTTP counters for tests and diagnostics.
type MetricsSnapshot struct {
	RequestsTotal int64
	ErrorsTotal   int64
	Status2xx     int64
	Status3xx     int64
	Status4xx     int64
	Status5xx     int64
	StatusOther   int64
	PanicsTotal   int64
	TimeoutsTotal int64
	DurationCount int64
	DurationSum   float64
	Buckets       []int64
}

// Metrics tracks lightweight Prometheus-compatible HTTP counters and latency histograms
// using lock-free atomics.
type Metrics struct {
	startedAt     time.Time
	requestsTotal atomic.Int64
	errorsTotal   atomic.Int64
	status2xx     atomic.Int64
	status3xx     atomic.Int64
	status4xx     atomic.Int64
	status5xx     atomic.Int64
	statusOther   atomic.Int64
	panicsTotal   atomic.Int64
	timeoutsTotal atomic.Int64

	bucketCounts  []atomic.Int64
	durationNsSum atomic.Int64
	durationCount atomic.Int64
}

// NewMetrics creates a new Metrics registry anchored at the current time.
func NewMetrics() *Metrics {
	return &Metrics{
		startedAt:    time.Now(),
		bucketCounts: make([]atomic.Int64, len(durationBuckets)),
	}
}

// StatusWriter wraps http.ResponseWriter and records the first final HTTP status code
// and total body bytes written in a concurrency-safe manner.
type StatusWriter struct {
	http.ResponseWriter
	mu          sync.Mutex
	status      int
	wroteHeader bool
	bytes       int64
}

// WrapResponseWriter returns w unchanged if it is already a *StatusWriter;
// otherwise it wraps w in a new *StatusWriter.
func WrapResponseWriter(w http.ResponseWriter) *StatusWriter {
	if sw, ok := w.(*StatusWriter); ok {
		return sw
	}
	return &StatusWriter{
		ResponseWriter: w,
		status:         http.StatusOK,
	}
}

func isInterimStatus(code int) bool {
	return code >= 100 && code <= 199 && code != http.StatusSwitchingProtocols
}

func (sw *StatusWriter) WriteHeader(code int) {
	sw.mu.Lock()
	defer sw.mu.Unlock()
	if sw.wroteHeader {
		return
	}
	sw.ResponseWriter.WriteHeader(code)
	if !isInterimStatus(code) {
		sw.status = code
		sw.wroteHeader = true
	}
}

func (sw *StatusWriter) Write(b []byte) (int, error) {
	sw.mu.Lock()
	defer sw.mu.Unlock()
	n, err := sw.ResponseWriter.Write(b)
	sw.wroteHeader = true
	sw.bytes += int64(n)
	return n, err
}

func (sw *StatusWriter) Flush() {
	sw.mu.Lock()
	defer sw.mu.Unlock()
	if f, ok := sw.ResponseWriter.(http.Flusher); ok {
		f.Flush()
		sw.wroteHeader = true
	}
}

// Hijack transfers the connection away from HTTP recovery on success.
func (sw *StatusWriter) Hijack() (net.Conn, *bufio.ReadWriter, error) {
	sw.mu.Lock()
	defer sw.mu.Unlock()
	conn, rw, err := http.NewResponseController(sw.ResponseWriter).Hijack()
	if err == nil {
		sw.wroteHeader = true
	}
	return conn, rw, err
}

// Unwrap exposes the underlying http.ResponseWriter for http.ResponseController.
func (sw *StatusWriter) Unwrap() http.ResponseWriter {
	return sw.ResponseWriter
}

// Status returns the first final status code recorded, defaulting to 200 OK if nothing was written.
func (sw *StatusWriter) Status() int {
	sw.mu.Lock()
	defer sw.mu.Unlock()
	if !sw.wroteHeader {
		return http.StatusOK
	}
	return sw.status
}

// WroteHeader reports whether a final response header has been written.
func (sw *StatusWriter) WroteHeader() bool {
	sw.mu.Lock()
	defer sw.mu.Unlock()
	return sw.wroteHeader
}

// BytesWritten returns total body bytes written through this wrapper.
func (sw *StatusWriter) BytesWritten() int64 {
	sw.mu.Lock()
	defer sw.mu.Unlock()
	return sw.bytes
}

// HeaderWritten walks the Unwrap chain to determine whether any wrapper has already
// committed a final response header (or finalized the response on timeout).
func HeaderWritten(w http.ResponseWriter) bool {
	for w != nil {
		if hw, ok := w.(interface{ WroteHeader() bool }); ok {
			if hw.WroteHeader() {
				return true
			}
		}
		u, ok := w.(interface{ Unwrap() http.ResponseWriter })
		if !ok {
			return false
		}
		w = u.Unwrap()
	}
	return false
}

// RecordPanic increments planetlogi_http_panics_total at most once per tracked request.
func (m *Metrics) RecordPanic(ctx context.Context) {
	if m == nil {
		return
	}
	if tr := trackerFromContext(ctx); tr != nil {
		if !tr.panicRecorded.CompareAndSwap(false, true) {
			return
		}
	}
	m.panicsTotal.Add(1)
}

// RecordTimeout increments planetlogi_http_timeouts_total at most once per tracked request.
func (m *Metrics) RecordTimeout(ctx context.Context) {
	if m == nil {
		return
	}
	if tr := trackerFromContext(ctx); tr != nil {
		if !tr.timeoutRecorded.CompareAndSwap(false, true) {
			return
		}
	}
	m.timeoutsTotal.Add(1)
}

// Middleware records accurate first-WriteHeader status codes, 5xx counts, panic counts,
// and request latency histograms. Place it outside Recoverer and TimeoutMiddleware.
func (m *Metrics) Middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ctx, _ := withRequestTracker(r.Context())
		sw := WrapResponseWriter(w)
		start := time.Now()

		defer func() {
			duration := time.Since(start)
			if rvr := recover(); rvr != nil {
				if rvr == http.ErrAbortHandler {
					panic(rvr)
				}
				status := sw.Status()
				if !sw.WroteHeader() {
					status = http.StatusInternalServerError
				}
				m.RecordPanic(ctx)
				m.observe(status, duration)
				panic(rvr)
			}
			m.observe(sw.Status(), duration)
		}()

		next.ServeHTTP(sw, r.WithContext(ctx))
	})
}

func (m *Metrics) observe(status int, duration time.Duration) {
	m.requestsTotal.Add(1)
	if status >= 500 {
		m.errorsTotal.Add(1)
	}
	switch {
	case status >= 200 && status < 300:
		m.status2xx.Add(1)
	case status >= 300 && status < 400:
		m.status3xx.Add(1)
	case status >= 400 && status < 500:
		m.status4xx.Add(1)
	case status >= 500 && status < 600:
		m.status5xx.Add(1)
	default:
		m.statusOther.Add(1)
	}

	sec := duration.Seconds()
	if sec < 0 {
		sec = 0
		duration = 0
	}
	for i, upper := range durationBuckets {
		if sec <= upper {
			m.bucketCounts[i].Add(1)
		}
	}
	m.durationNsSum.Add(duration.Nanoseconds())
	m.durationCount.Add(1)
}

// Snapshot returns the current values of all counters and cumulative histogram buckets.
func (m *Metrics) Snapshot() MetricsSnapshot {
	buckets := make([]int64, len(m.bucketCounts))
	for i := range m.bucketCounts {
		buckets[i] = m.bucketCounts[i].Load()
	}
	return MetricsSnapshot{
		RequestsTotal: m.requestsTotal.Load(),
		ErrorsTotal:   m.errorsTotal.Load(),
		Status2xx:     m.status2xx.Load(),
		Status3xx:     m.status3xx.Load(),
		Status4xx:     m.status4xx.Load(),
		Status5xx:     m.status5xx.Load(),
		StatusOther:   m.statusOther.Load(),
		PanicsTotal:   m.panicsTotal.Load(),
		TimeoutsTotal: m.timeoutsTotal.Load(),
		DurationCount: m.durationCount.Load(),
		DurationSum:   float64(m.durationNsSum.Load()) / 1e9,
		Buckets:       buckets,
	}
}

// ServePrometheus writes Prometheus text exposition format metrics.
func (m *Metrics) ServePrometheus(w http.ResponseWriter, _ *http.Request) {
	snap := m.Snapshot()
	uptime := int64(time.Since(m.startedAt).Seconds())

	var b strings.Builder
	b.Grow(1024)
	fmt.Fprintf(&b,
		"# HELP planetlogi_http_requests_total Total HTTP requests handled\n"+
			"# TYPE planetlogi_http_requests_total counter\n"+
			"planetlogi_http_requests_total %d\n"+
			"# HELP planetlogi_http_errors_total Total HTTP 5xx errors\n"+
			"# TYPE planetlogi_http_errors_total counter\n"+
			"planetlogi_http_errors_total %d\n"+
			"# HELP planetlogi_http_responses_total Total HTTP responses partitioned by status class\n"+
			"# TYPE planetlogi_http_responses_total counter\n"+
			"planetlogi_http_responses_total{status_class=\"2xx\"} %d\n"+
			"planetlogi_http_responses_total{status_class=\"3xx\"} %d\n"+
			"planetlogi_http_responses_total{status_class=\"4xx\"} %d\n"+
			"planetlogi_http_responses_total{status_class=\"5xx\"} %d\n",
		snap.RequestsTotal,
		snap.ErrorsTotal,
		snap.Status2xx,
		snap.Status3xx,
		snap.Status4xx,
		snap.Status5xx,
	)
	if snap.StatusOther > 0 {
		fmt.Fprintf(&b, "planetlogi_http_responses_total{status_class=\"other\"} %d\n", snap.StatusOther)
	}
	fmt.Fprintf(&b,
		"# HELP planetlogi_http_panics_total Total recovered or observed HTTP handler panics\n"+
			"# TYPE planetlogi_http_panics_total counter\n"+
			"planetlogi_http_panics_total %d\n"+
			"# HELP planetlogi_http_timeouts_total Total HTTP requests that exceeded the server deadline\n"+
			"# TYPE planetlogi_http_timeouts_total counter\n"+
			"planetlogi_http_timeouts_total %d\n"+
			"# HELP planetlogi_http_request_duration_seconds HTTP request latency histogram in seconds\n"+
			"# TYPE planetlogi_http_request_duration_seconds histogram\n",
		snap.PanicsTotal,
		snap.TimeoutsTotal,
	)
	for i, upper := range durationBuckets {
		le := strconv.FormatFloat(upper, 'g', -1, 64)
		fmt.Fprintf(&b, "planetlogi_http_request_duration_seconds_bucket{le=\"%s\"} %d\n", le, snap.Buckets[i])
	}
	fmt.Fprintf(&b,
		"planetlogi_http_request_duration_seconds_bucket{le=\"+Inf\"} %d\n"+
			"planetlogi_http_request_duration_seconds_sum %s\n"+
			"planetlogi_http_request_duration_seconds_count %d\n"+
			"# HELP planetlogi_uptime_seconds Process uptime in seconds\n"+
			"# TYPE planetlogi_uptime_seconds gauge\n"+
			"planetlogi_uptime_seconds %d\n",
		snap.DurationCount,
		strconv.FormatFloat(snap.DurationSum, 'f', 6, 64),
		snap.DurationCount,
		uptime,
	)

	w.Header().Set("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(b.String()))
}
