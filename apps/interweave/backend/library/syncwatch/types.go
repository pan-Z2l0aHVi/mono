package syncwatch

// EventKind 归一化跨平台递归目录监听器的原始事件类别。
type EventKind int

const (
	EventChange EventKind = iota
	EventOverflow
	EventRootChanged
	EventDegraded
)

// RawEvent 是底层平台监听器投递给每目录串行协调器的原始事件。
type RawEvent struct {
	Path  string
	Kind  EventKind
	IsDir bool
	Err   error
}

// TreeWatcher 是单同步根目录的跨平台递归监听抽象。
type TreeWatcher interface {
	Events() <-chan RawEvent
	Close() error
}
