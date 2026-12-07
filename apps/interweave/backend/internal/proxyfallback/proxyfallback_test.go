package proxyfallback

import (
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"strings"
	"syscall"
	"testing"
)

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(req *http.Request) (*http.Response, error) {
	return f(req)
}

func response(status int) *http.Response {
	return &http.Response{
		StatusCode: status,
		Body:       io.NopCloser(strings.NewReader("")),
		Header:     make(http.Header),
	}
}

func dialRefused() error {
	return &net.OpError{Op: "dial", Net: "tcp", Err: syscall.ECONNREFUSED}
}

func TestRoundTripUsesProxyResponse(t *testing.T) {
	directCalls := 0
	transport := New(
		roundTripFunc(func(*http.Request) (*http.Response, error) { return response(http.StatusOK), nil }),
		roundTripFunc(func(*http.Request) (*http.Response, error) {
			directCalls++
			return response(http.StatusNoContent), nil
		}),
	)

	req, _ := http.NewRequest(http.MethodGet, "http://example.com", nil)
	resp, err := transport.RoundTrip(req)
	if err != nil {
		t.Fatalf("RoundTrip failed: %v", err)
	}
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected proxy response, got %d", resp.StatusCode)
	}
	if directCalls != 0 {
		t.Fatalf("direct transport must not be used, got %d calls", directCalls)
	}
}

func TestRoundTripFallsBackToDirectOnDialFailure(t *testing.T) {
	directCalls := 0
	transport := New(
		roundTripFunc(func(*http.Request) (*http.Response, error) { return nil, dialRefused() }),
		roundTripFunc(func(*http.Request) (*http.Response, error) {
			directCalls++
			return response(http.StatusOK), nil
		}),
	)

	req, _ := http.NewRequest(http.MethodGet, "http://example.com", nil)
	resp, err := transport.RoundTrip(req)
	if err != nil {
		t.Fatalf("RoundTrip failed: %v", err)
	}
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected direct response, got %d", resp.StatusCode)
	}
	if directCalls != 1 {
		t.Fatalf("expected 1 direct call, got %d", directCalls)
	}
}

func TestRoundTripFallsBackOnProxyConnectEOF(t *testing.T) {
	directCalls := 0
	transport := New(
		roundTripFunc(func(*http.Request) (*http.Response, error) {
			return nil, &net.OpError{Op: "proxyconnect", Net: "tcp", Err: io.EOF}
		}),
		roundTripFunc(func(*http.Request) (*http.Response, error) {
			directCalls++
			return response(http.StatusOK), nil
		}),
	)

	req, _ := http.NewRequest(http.MethodGet, "https://example.com", nil)
	if _, err := transport.RoundTrip(req); err != nil {
		t.Fatalf("RoundTrip failed: %v", err)
	}
	if directCalls != 1 {
		t.Fatalf("expected 1 direct call, got %d", directCalls)
	}
}

func TestRoundTripKeepsProxyConnectAuthError(t *testing.T) {
	directCalls := 0
	transport := New(
		roundTripFunc(func(*http.Request) (*http.Response, error) {
			return nil, &net.OpError{
				Op:  "proxyconnect",
				Net: "tcp",
				Err: errors.New("407 Proxy Authentication Required"),
			}
		}),
		roundTripFunc(func(*http.Request) (*http.Response, error) {
			directCalls++
			return response(http.StatusOK), nil
		}),
	)

	req, _ := http.NewRequest(http.MethodGet, "https://example.com", nil)
	if _, err := transport.RoundTrip(req); err == nil {
		t.Fatal("expected proxy authentication error")
	}
	if directCalls != 0 {
		t.Fatalf("direct transport must not bypass a live proxy's CONNECT error, got %d calls", directCalls)
	}
}

func TestRoundTripKeepsProxyHTTPError(t *testing.T) {
	directCalls := 0
	transport := New(
		roundTripFunc(func(*http.Request) (*http.Response, error) {
			return response(http.StatusProxyAuthRequired), nil
		}),
		roundTripFunc(func(*http.Request) (*http.Response, error) {
			directCalls++
			return response(http.StatusOK), nil
		}),
	)

	req, _ := http.NewRequest(http.MethodGet, "http://example.com", nil)
	resp, err := transport.RoundTrip(req)
	if err != nil {
		t.Fatalf("RoundTrip failed: %v", err)
	}
	if resp.StatusCode != http.StatusProxyAuthRequired {
		t.Fatalf("expected proxy 407 response, got %d", resp.StatusCode)
	}
	if directCalls != 0 {
		t.Fatalf("direct transport must not be used for a proxy HTTP response, got %d calls", directCalls)
	}
}

func TestRoundTripDoesNotRetryRequestBody(t *testing.T) {
	directCalls := 0
	transport := New(
		roundTripFunc(func(*http.Request) (*http.Response, error) { return nil, dialRefused() }),
		roundTripFunc(func(*http.Request) (*http.Response, error) {
			directCalls++
			return response(http.StatusOK), nil
		}),
	)

	req, _ := http.NewRequest(http.MethodPost, "http://example.com", strings.NewReader("payload"))
	if _, err := transport.RoundTrip(req); err == nil {
		t.Fatal("expected dial error for request with body")
	}
	if directCalls != 0 {
		t.Fatalf("direct transport must not replay a request with body, got %d calls", directCalls)
	}
}

func TestRoundTripDoesNotRetryCanceledRequest(t *testing.T) {
	directCalls := 0
	transport := New(
		roundTripFunc(func(*http.Request) (*http.Response, error) { return nil, dialRefused() }),
		roundTripFunc(func(*http.Request) (*http.Response, error) {
			directCalls++
			return response(http.StatusOK), nil
		}),
	)

	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, "http://example.com", nil)
	if _, err := transport.RoundTrip(req); err == nil {
		t.Fatal("expected dial error for canceled request")
	}
	if directCalls != 0 {
		t.Fatalf("direct transport must not run after cancellation, got %d calls", directCalls)
	}
}

func TestRoundTripDoesNotRetryDeadlineExceeded(t *testing.T) {
	directCalls := 0
	transport := New(
		roundTripFunc(func(*http.Request) (*http.Response, error) {
			return nil, context.DeadlineExceeded
		}),
		roundTripFunc(func(*http.Request) (*http.Response, error) {
			directCalls++
			return response(http.StatusOK), nil
		}),
	)

	req, _ := http.NewRequest(http.MethodGet, "http://example.com", nil)
	if _, err := transport.RoundTrip(req); !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("expected deadline error, got %v", err)
	}
	if directCalls != 0 {
		t.Fatalf("direct transport must not start a second attempt after the budget is exhausted, got %d calls", directCalls)
	}
}

func TestRoundTripDoesNotRetryApplicationError(t *testing.T) {
	directCalls := 0
	transport := New(
		roundTripFunc(func(*http.Request) (*http.Response, error) {
			return nil, errors.New("malformed HTTP response")
		}),
		roundTripFunc(func(*http.Request) (*http.Response, error) {
			directCalls++
			return response(http.StatusOK), nil
		}),
	)

	req, _ := http.NewRequest(http.MethodGet, "http://example.com", nil)
	if _, err := transport.RoundTrip(req); err == nil {
		t.Fatal("expected application error")
	}
	if directCalls != 0 {
		t.Fatalf("direct transport must not be used for non-connection errors, got %d calls", directCalls)
	}
}
