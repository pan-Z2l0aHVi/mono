package middleware

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestBearerAuth(t *testing.T) {
	gin.SetMode(gin.TestMode)

	r := gin.New()
	r.GET("/protected", BearerAuth("super-secret"), func(c *gin.Context) {
		c.Status(http.StatusOK)
	})

	cases := []struct {
		name       string
		authHeader string
		wantCode   int
	}{
		{name: "missing header", authHeader: "", wantCode: http.StatusUnauthorized},
		{name: "wrong scheme", authHeader: "Basic super-secret", wantCode: http.StatusUnauthorized},
		{name: "empty bearer", authHeader: "Bearer ", wantCode: http.StatusUnauthorized},
		{name: "short wrong token", authHeader: "Bearer x", wantCode: http.StatusUnauthorized},
		{name: "same-length wrong token", authHeader: "Bearer super-secrex", wantCode: http.StatusUnauthorized},
		{name: "valid token", authHeader: "Bearer super-secret", wantCode: http.StatusOK},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, "/protected", nil)
			if tc.authHeader != "" {
				req.Header.Set("Authorization", tc.authHeader)
			}
			rec := httptest.NewRecorder()
			r.ServeHTTP(rec, req)
			if rec.Code != tc.wantCode {
				t.Fatalf("status=%d body=%s, want %d", rec.Code, rec.Body.String(), tc.wantCode)
			}
		})
	}
}
