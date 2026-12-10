// cspell:ignore pgcoord
package pgcoord

import (
	"context"
	"testing"
	"time"
)

func TestLeaderLeaseNilReleaseIsSafe(t *testing.T) {
	var nilLease *LeaderLease
	nilLease.Release()

	releasedLease := &LeaderLease{released: true}
	releasedLease.Release()
}

func TestWithExclusiveLeaderInvalidURLReturnsError(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
	defer cancel()

	err := WithExclusiveLeader(ctx, "postgres://127.0.0.1:1/invalid?sslmode=disable", 100*time.Millisecond, nil, func(*LeaderLease) error {
		t.Fatal("callback should not be invoked when connection fails")
		return nil
	})
	if err == nil {
		t.Fatal("expected error for unreachable database")
	}
}
