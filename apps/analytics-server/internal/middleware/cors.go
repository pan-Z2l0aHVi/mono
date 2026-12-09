package middleware

import "github.com/gin-gonic/gin"

type CORSConfig struct {
	AllowAll       bool
	AllowedOrigins []string
}

// CORS attaches Access-Control-Allow-Origin (and Vary: Origin for allowlists) to all responses
// without hijacking OPTIONS on unregistered routes; preflight endpoints register OPTIONS explicitly.
func CORS(cfg CORSConfig) gin.HandlerFunc {
	allowed := make(map[string]struct{}, len(cfg.AllowedOrigins))
	for _, origin := range cfg.AllowedOrigins {
		allowed[origin] = struct{}{}
	}

	return func(c *gin.Context) {
		if cfg.AllowAll {
			c.Header("Access-Control-Allow-Origin", "*")
		} else {
			c.Writer.Header().Add("Vary", "Origin")
			if origin := c.GetHeader("Origin"); origin != "" {
				if _, ok := allowed[origin]; ok {
					c.Header("Access-Control-Allow-Origin", origin)
				}
			}
		}

		c.Next()
	}
}
