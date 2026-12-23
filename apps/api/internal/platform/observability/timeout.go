package observability

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"runtime/debug"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
)

type timeoutWriter struct {
	w           http.ResponseWriter
	h           http.Header
	mu          sync.Mutex
	wroteHeader bool
	timedOut    bool
}

func newTimeoutWriter(w http.ResponseWriter) *timeoutWriter {
	return &timeoutWriter{
		w: w,
		h: make(http.Header),
	}
}

func (tw *timeoutWriter) Header() http.Header {
	return tw.h
}

func (tw *timeoutWriter) WriteHeader(code int) {
	tw.mu.Lock()
	defer tw.mu.Unlock()
	if tw.timedOut || tw.wroteHeader {
		return
	}
	copyHeaders(tw.w.Header(), tw.h)
	if isInterimStatus(code) {
		tw.w.WriteHeader(code)
		return
	}
	tw.w.WriteHeader(code)
	tw.wroteHeader = true
}

func (tw *timeoutWriter) Write(p []byte) (int, error) {
	tw.mu.Lock()
	defer tw.mu.Unlock()
	if tw.timedOut {
		return 0, http.ErrHandlerTimeout
	}
	if !tw.wroteHeader {
		copyHeaders(tw.w.Header(), tw.h)
	}
	n, err := tw.w.Write(p)
	tw.wroteHeader = true
	return n, err
}

func (tw *timeoutWriter) Flush() {
	tw.mu.Lock()
	defer tw.mu.Unlock()
	if tw.timedOut {
		return
	}
	if !tw.wroteHeader {
		copyHeaders(tw.w.Header(), tw.h)
	}
	if f, ok := tw.w.(http.Flusher); ok {
		f.Flush()
		tw.wroteHeader = true
	}
}

func (tw *timeoutWriter) WroteHeader() bool {
	tw.mu.Lock()
	defer tw.mu.Unlock()
	return tw.wroteHeader || tw.timedOut
}

func (tw *timeoutWriter) isTimedOut() bool {
	tw.mu.Lock()
	defer tw.mu.Unlock()
	return tw.timedOut
}

// Deliberately omit Unwrap so a timed handler cannot hijack the connection
// or change its deadlines through http.ResponseController.
func copyHeaders(dst, src http.Header) {
	for k, vv := range src {
		dst[k] = append([]string(nil), vv...)
	}
}

// TimeoutMiddleware enforces a server-side request deadline and responds with 504 Gateway Timeout
// without racing against slow handlers that write after the deadline expires.
func TimeoutMiddleware(timeout time.Duration, exempt func(*http.Request) bool, logger *slog.Logger, metrics *Metrics) func(http.Handler) http.Handler {
	safeLogger := NewScrubbingLogger(logger)
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if timeout <= 0 || (exempt != nil && exempt(r)) {
				next.ServeHTTP(w, r)
				return
			}

			ctx, cancel := context.WithTimeout(r.Context(), timeout)
			defer cancel()

			// Clone chi's pooled RouteContext so a handler goroutine that outlives
			// the deadline never races with Mux.ServeHTTP resetting/pooling rctx
			// or with RequestLogger reading RoutePattern after return.
			var clonedRCtx *chi.Context
			childCtx := ctx
			if origRCtx := chi.RouteContext(r.Context()); origRCtx != nil {
				clonedRCtx = origRCtx.Clone()
				childCtx = context.WithValue(ctx, chi.RouteCtxKey, clonedRCtx)
			}

			tw := newTimeoutWriter(w)
			doneCh := make(chan struct{})
			panicCh := make(chan any, 1)

			go func() {
				defer func() {
					if rvr := recover(); rvr != nil {
						if tw.isTimedOut() {
							safeLogger.ErrorContext(r.Context(), "late panic after request timeout",
								"request_id", middleware.GetReqID(r.Context()),
								"method", r.Method,
								"path", ScrubRequestPath(r.URL.Path),
								"panic", ScrubPII(fmt.Sprint(rvr)),
								"stack", ScrubPII(string(debug.Stack())),
							)
						} else {
							panicCh <- rvr
						}
					}
					close(doneCh)
				}()
				next.ServeHTTP(tw, r.WithContext(childCtx))
			}()

			writeTimeout := func() {
				if metrics != nil {
					metrics.RecordTimeout(r.Context())
				}
				safeLogger.WarnContext(r.Context(), "http request timed out",
					"request_id", middleware.GetReqID(r.Context()),
					"method", r.Method,
					"path", ScrubRequestPath(r.URL.Path),
					"timeout_ms", timeout.Milliseconds(),
				)
				w.Header().Set("Content-Type", "application/json; charset=utf-8")
				w.WriteHeader(http.StatusGatewayTimeout)
				_, _ = w.Write([]byte(`{"detail":"request timed out"}` + "\n"))
			}

			captureRoute := func() {
				if clonedRCtx != nil {
					setRoutePattern(r.Context(), clonedRCtx.RoutePattern())
				}
			}

			select {
			case p := <-panicCh:
				<-doneCh
				captureRoute()
				panic(p)
			case <-doneCh:
				captureRoute()
				tw.mu.Lock()
				if !tw.wroteHeader {
					if errors.Is(ctx.Err(), context.DeadlineExceeded) {
						tw.timedOut = true
						tw.mu.Unlock()
						writeTimeout()
						return
					}
					copyHeaders(w.Header(), tw.h)
				}
				tw.mu.Unlock()
			case <-ctx.Done():
				if errors.Is(ctx.Err(), context.DeadlineExceeded) {
					tw.mu.Lock()
					if !tw.wroteHeader {
						tw.timedOut = true
						tw.mu.Unlock()
						writeTimeout()
						return
					}
					tw.mu.Unlock()
				}
				select {
				case p := <-panicCh:
					<-doneCh
					captureRoute()
					panic(p)
				case <-doneCh:
					captureRoute()
					tw.mu.Lock()
					if !tw.wroteHeader {
						copyHeaders(w.Header(), tw.h)
					}
					tw.mu.Unlock()
				}
			}
		})
	}
}
