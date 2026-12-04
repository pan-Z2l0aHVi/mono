package config

import (
	"fmt"
	"os"
	"time"
)

type Config struct {
	HTTPAddr        string
	GRPCAddr        string
	LogFormat       string
	ShutdownTimeout time.Duration
	TLSCertFile     string
	TLSKeyFile      string
}

func Load() (Config, error) {
	cfg := Config{
		HTTPAddr:        envAllowEmpty("HTTP_ADDR", ":8080"),
		GRPCAddr:        os.Getenv("GRPC_ADDR"),
		LogFormat:       env("LOG_FORMAT", "json"),
		ShutdownTimeout: 10 * time.Second,
		TLSCertFile:     os.Getenv("GRPC_TLS_CERT_FILE"),
		TLSKeyFile:      os.Getenv("GRPC_TLS_KEY_FILE"),
	}
	if value := os.Getenv("SHUTDOWN_TIMEOUT"); value != "" {
		duration, err := time.ParseDuration(value)
		if err != nil || duration <= 0 {
			return Config{}, fmt.Errorf("SHUTDOWN_TIMEOUT must be a positive duration")
		}
		cfg.ShutdownTimeout = duration
	}
	if (cfg.TLSCertFile == "") != (cfg.TLSKeyFile == "") {
		return Config{}, fmt.Errorf("GRPC_TLS_CERT_FILE and GRPC_TLS_KEY_FILE must be set together")
	}
	if cfg.LogFormat != "json" && cfg.LogFormat != "pretty" {
		return Config{}, fmt.Errorf("LOG_FORMAT must be json or pretty")
	}
	return cfg, nil
}

func env(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}

func envAllowEmpty(key, fallback string) string {
	if value, ok := os.LookupEnv(key); ok {
		return value
	}
	return fallback
}
