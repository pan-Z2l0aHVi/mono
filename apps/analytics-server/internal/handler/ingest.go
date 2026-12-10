package handler

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"mime"
	"net"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/domain"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/httpx"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/service"
)

const defaultLogBurstPerSecond = 5

type IngestHandler struct {
	service      *service.IngestService
	logger       *slog.Logger
	maxBodyBytes int64
	limiter      *logRateLimiter
}

type ingestLogMeta struct {
	result    domain.IngestResult
	requestID string
	bodyBytes int
	latencyMs int64
}

func NewIngestHandler(svc *service.IngestService, logger *slog.Logger, maxBodyBytes int64) *IngestHandler {
	return &IngestHandler{
		service:      svc,
		logger:       logger,
		maxBodyBytes: maxBodyBytes,
		limiter:      newLogRateLimiter(defaultLogBurstPerSecond, time.Second),
	}
}

func (h *IngestHandler) Handle(c *gin.Context) {
	started := time.Now()
	requestID := c.GetString(httpx.RequestIDContextKey)

	if !isAllowedContentType(c.GetHeader("Content-Type")) {
		httpx.WriteError(c, http.StatusUnsupportedMediaType, "unsupported_media_type", "Content-Type must be text/plain or application/json")
		return
	}

	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, h.maxBodyBytes)
	rawBody, err := io.ReadAll(c.Request.Body)
	if err != nil {
		latencyMs := time.Since(started).Milliseconds()
		var maxBytesErr *http.MaxBytesError
		if errors.As(err, &maxBytesErr) {
			httpx.WriteError(c, http.StatusRequestEntityTooLarge, "payload_too_large", "request body exceeds maximum allowed size")
			return
		}
		var netErr net.Error
		if errors.As(err, &netErr) && netErr.Timeout() {
			h.logSummary(slog.LevelWarn, "ingest_read_timeout", "ingest request body read timed out", ingestLogMeta{
				requestID: requestID, bodyBytes: len(rawBody), latencyMs: latencyMs,
			})
			httpx.WriteError(c, http.StatusRequestTimeout, "request_timeout", "request body read timed out")
			return
		}
		if errors.Is(err, context.Canceled) || errors.Is(c.Request.Context().Err(), context.Canceled) {
			c.Abort()
			return
		}
		h.logSummary(slog.LevelWarn, "ingest_read_error", "ingest failed to read request body", ingestLogMeta{
			requestID: requestID, bodyBytes: len(rawBody), latencyMs: latencyMs,
		})
		httpx.WriteError(c, http.StatusBadRequest, "invalid_payload", "failed to read request body")
		return
	}

	result, err := h.service.Ingest(c.Request.Context(), rawBody, requestID)
	meta := ingestLogMeta{
		result:    result,
		requestID: requestID,
		bodyBytes: len(rawBody),
		latencyMs: time.Since(started).Milliseconds(),
	}

	if err != nil {
		if errors.Is(err, domain.ErrInvalidPayload) {
			h.logSummary(slog.LevelWarn, "ingest_invalid", "ingest rejected", meta)
			httpx.WriteError(c, http.StatusBadRequest, "invalid_payload", "invalid ingest payload")
			return
		}
		if errors.Is(err, domain.ErrStoreUnavailable) {
			h.logSummary(slog.LevelError, "ingest_store_error", "ingest store unavailable", meta)
			httpx.WriteError(c, http.StatusServiceUnavailable, "ingest_unavailable", "analytics store temporarily unavailable")
			return
		}
		h.logSummary(slog.LevelError, "ingest_internal", "ingest failed", meta)
		httpx.WriteInternal(c)
		return
	}

	if result.Rejected > 0 {
		h.logSummary(slog.LevelWarn, "ingest_partial", "ingest partially accepted", meta)
	} else {
		h.logSummary(slog.LevelDebug, "ingest_ok", "ingest accepted", meta)
	}

	c.JSON(http.StatusAccepted, result)
}

func (h *IngestHandler) logSummary(level slog.Level, category, msg string, meta ingestLogMeta) {
	if h.logger == nil {
		return
	}

	suppressed := 0
	if level >= slog.LevelWarn {
		var allowed bool
		allowed, suppressed = h.limiter.Allow(category, time.Now())
		if !allowed {
			return
		}
	}

	attrs := []any{
		"request_id", meta.requestID,
		"accepted", meta.result.Accepted,
		"rejected", meta.result.Rejected,
		"body_bytes", meta.bodyBytes,
		"latency_ms", meta.latencyMs,
	}
	if len(meta.result.RejectedReasons) > 0 {
		attrs = append(attrs, "rejected_reasons", meta.result.RejectedReasons)
	}
	if suppressed > 0 {
		attrs = append(attrs, "suppressed", suppressed)
	}
	h.logger.Log(context.Background(), level, msg, attrs...)
}

func isAllowedContentType(header string) bool {
	if strings.TrimSpace(header) == "" {
		return true
	}
	mediaType, _, err := mime.ParseMediaType(header)
	if err != nil {
		return false
	}
	return mediaType == "text/plain" || mediaType == "application/json"
}
