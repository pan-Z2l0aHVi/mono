package grpcclient

import (
	"context"
	"fmt"
	"io"
	"os"
	"time"

	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials"
	"google.golang.org/grpc/credentials/insecure"
)

type Config struct {
	Target  string
	Timeout time.Duration
	CAFile  string
}

func LoadConfigFromEnv() (Config, error) {
	cfg := Config{Target: os.Getenv("GRPC_CLIENT_TARGET"), Timeout: 3 * time.Second, CAFile: os.Getenv("GRPC_CLIENT_CA_FILE")}
	if value := os.Getenv("GRPC_CLIENT_TIMEOUT"); value != "" {
		duration, err := time.ParseDuration(value)
		if err != nil || duration <= 0 {
			return Config{}, fmt.Errorf("GRPC_CLIENT_TIMEOUT must be a positive duration")
		}
		cfg.Timeout = duration
	}
	return cfg, nil
}

// NewFromEnv creates a downstream connection from environment configuration.
// It returns an error when GRPC_CLIENT_TARGET is unset; callers that treat the
// downstream as optional should load the config and branch on Config.Target.
func NewFromEnv() (*grpc.ClientConn, error) {
	cfg, err := LoadConfigFromEnv()
	if err != nil {
		return nil, err
	}
	if cfg.Target == "" {
		return nil, fmt.Errorf("GRPC_CLIENT_TARGET is required")
	}
	return New(cfg.Target, cfg.Timeout, cfg.CAFile)
}

// New creates a connection with an enforced per-RPC deadline and retries disabled.
func New(target string, timeout time.Duration, caFile string) (*grpc.ClientConn, error) {
	if target == "" || timeout <= 0 {
		return nil, fmt.Errorf("gRPC target and positive timeout are required")
	}
	transportCredentials := credentials.TransportCredentials(insecure.NewCredentials())
	if caFile != "" {
		creds, err := credentials.NewClientTLSFromFile(caFile, "")
		if err != nil {
			return nil, err
		}
		transportCredentials = creds
	}
	return grpc.NewClient(target,
		grpc.WithTransportCredentials(transportCredentials),
		grpc.WithDisableRetry(),
		grpc.WithDisableServiceConfig(),
		grpc.WithUnaryInterceptor(unaryDeadline(timeout)),
		grpc.WithStreamInterceptor(streamDeadline(timeout)),
	)
}

func withDeadline(ctx context.Context, timeout time.Duration) (context.Context, context.CancelFunc) {
	if deadline, ok := ctx.Deadline(); ok && time.Until(deadline) <= timeout {
		return context.WithCancel(ctx)
	}
	return context.WithTimeout(ctx, timeout)
}

func unaryDeadline(timeout time.Duration) grpc.UnaryClientInterceptor {
	return func(ctx context.Context, method string, request, response any, connection *grpc.ClientConn, invoker grpc.UnaryInvoker, options ...grpc.CallOption) error {
		ctx, cancel := withDeadline(ctx, timeout)
		defer cancel()
		return invoker(ctx, method, request, response, connection, options...)
	}
}

func streamDeadline(timeout time.Duration) grpc.StreamClientInterceptor {
	return func(ctx context.Context, description *grpc.StreamDesc, connection *grpc.ClientConn, method string, streamer grpc.Streamer, options ...grpc.CallOption) (grpc.ClientStream, error) {
		ctx, cancel := withDeadline(ctx, timeout)
		stream, err := streamer(ctx, description, connection, method, options...)
		if err != nil {
			cancel()
			return nil, err
		}
		return &deadlineClientStream{ClientStream: stream, cancel: cancel}, nil
	}
}

type deadlineClientStream struct {
	grpc.ClientStream
	cancel context.CancelFunc
}

func (s *deadlineClientStream) RecvMsg(message any) error {
	err := s.ClientStream.RecvMsg(message)
	if err != nil && err != io.EOF {
		s.cancel()
	}
	if err == io.EOF {
		s.cancel()
	}
	return err
}

func (s *deadlineClientStream) SendMsg(message any) error {
	err := s.ClientStream.SendMsg(message)
	if err != nil {
		s.cancel()
	}
	return err
}
