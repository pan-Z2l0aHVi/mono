package repository

import (
	"context"

	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/domain"
)

type RawEventStore interface {
	AppendBatch(ctx context.Context, events []domain.RawEvent) error
	Ping(ctx context.Context) error
	Close(ctx context.Context) error
}
