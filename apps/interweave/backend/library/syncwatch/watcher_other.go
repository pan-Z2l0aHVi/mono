//go:build !linux && !(darwin && cgo) && !windows

package syncwatch

import "errors"

func currentPlatformEventID() uint64 { return 0 }

type stubTreeWatcher struct {
	events chan RawEvent
}

func newTreeWatcher(_ string, _ func(relPath string) bool, _ uint64) (TreeWatcher, error) {
	ch := make(chan RawEvent, 1)
	ch <- RawEvent{Kind: EventDegraded, Err: errors.New("recursive file watch not supported on this platform")}
	return &stubTreeWatcher{events: ch}, nil
}

func (s *stubTreeWatcher) Events() <-chan RawEvent { return s.events }
func (s *stubTreeWatcher) Close() error            { return nil }
