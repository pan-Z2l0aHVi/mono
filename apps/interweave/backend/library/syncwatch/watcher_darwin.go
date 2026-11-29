//go:build darwin && cgo

package syncwatch

/*
#cgo LDFLAGS: -framework CoreServices
#include <CoreServices/CoreServices.h>
#include <dispatch/dispatch.h>
#include <stdlib.h>

extern void goFSEventsCallback(uintptr_t handle, size_t count, char **paths, FSEventStreamEventFlags *flags);

static void fsEventsBridge(
    ConstFSEventStreamRef streamRef,
    void *clientCallBackInfo,
    size_t numEvents,
    void *eventPaths,
    const FSEventStreamEventFlags eventFlags[],
    const FSEventStreamEventId eventIds[]
) {
    (void)streamRef;
    (void)eventIds;
    goFSEventsCallback((uintptr_t)clientCallBackInfo, numEvents, (char **)eventPaths, (FSEventStreamEventFlags *)eventFlags);
}

typedef struct {
    FSEventStreamRef stream;
    dispatch_queue_t queue;
} InterweaveFSEvents;

static InterweaveFSEvents *interweaveStartFSEvents(const char *path, uintptr_t handle, uint64_t sinceWhen) {
    CFStringRef cfPath = CFStringCreateWithCString(kCFAllocatorDefault, path, kCFStringEncodingUTF8);
    if (!cfPath) return NULL;
    CFArrayRef pathsToWatch = CFArrayCreate(kCFAllocatorDefault, (const void **)&cfPath, 1, &kCFTypeArrayCallBacks);
    CFRelease(cfPath);
    if (!pathsToWatch) return NULL;

    FSEventStreamContext ctx = {0, (void *)handle, NULL, NULL, NULL};
    FSEventStreamEventId since = sinceWhen == 0 ? kFSEventStreamEventIdSinceNow : (FSEventStreamEventId)sinceWhen;
    FSEventStreamCreateFlags flags = kFSEventStreamCreateFlagFileEvents | kFSEventStreamCreateFlagNoDefer;

    FSEventStreamRef stream = FSEventStreamCreate(
        kCFAllocatorDefault,
        &fsEventsBridge,
        &ctx,
        pathsToWatch,
        since,
        0.15,
        flags
    );
    CFRelease(pathsToWatch);
    if (!stream) return NULL;

    dispatch_queue_t queue = dispatch_queue_create("com.greypan.interweave.syncwatch", DISPATCH_QUEUE_SERIAL);
    FSEventStreamSetDispatchQueue(stream, queue);
    if (!FSEventStreamStart(stream)) {
        FSEventStreamInvalidate(stream);
        FSEventStreamRelease(stream);
        dispatch_release(queue);
        return NULL;
    }

    InterweaveFSEvents *box = (InterweaveFSEvents *)malloc(sizeof(InterweaveFSEvents));
    box->stream = stream;
    box->queue = queue;
    return box;
}

static void interweaveStopFSEvents(InterweaveFSEvents *box) {
    if (!box) return;
    FSEventStreamStop(box->stream);
    FSEventStreamInvalidate(box->stream);
    // 排空 dispatch queue 上所有已入队回调，再释放 stream 与 Go handle，彻底消除 UAF。
    dispatch_sync(box->queue, ^{});
    FSEventStreamRelease(box->stream);
    dispatch_release(box->queue);
    free(box);
}

static uint64_t interweaveCurrentEventId(void) {
    return (uint64_t)FSEventsGetCurrentEventId();
}
*/
import "C"

import (
	"errors"
	"path/filepath"
	"runtime/cgo"
	"sync"
	"unsafe"
)

func currentPlatformEventID() uint64 {
	return uint64(C.interweaveCurrentEventId())
}

type darwinTreeWatcher struct {
	rootPath string
	events   chan RawEvent
	box      *C.InterweaveFSEvents
	handle   cgo.Handle

	mu     sync.Mutex
	closed bool
}

//export goFSEventsCallback
func goFSEventsCallback(h C.uintptr_t, count C.size_t, cPaths **C.char, cFlags *C.FSEventStreamEventFlags) {
	tw, ok := cgo.Handle(h).Value().(*darwinTreeWatcher)
	if !ok || tw == nil {
		return
	}
	n := int(count)
	if n <= 0 {
		return
	}
	paths := unsafe.Slice(cPaths, n)
	flags := unsafe.Slice(cFlags, n)
	for i := range n {
		f := uint32(flags[i])
		p := filepath.Clean(C.GoString(paths[i]))
		switch {
		case f&uint32(C.kFSEventStreamEventFlagRootChanged) != 0:
			tw.sendNonBlocking(RawEvent{Path: p, Kind: EventRootChanged, IsDir: true})
		case f&uint32(C.kFSEventStreamEventFlagMustScanSubDirs) != 0:
			tw.sendNonBlocking(RawEvent{Path: p, Kind: EventOverflow, IsDir: true})
		default:
			isDir := f&uint32(C.kFSEventStreamEventFlagItemIsDir) != 0
			tw.sendNonBlocking(RawEvent{Path: p, Kind: EventChange, IsDir: isDir})
		}
	}
}

func newTreeWatcher(rootPath string, _ func(relPath string) bool, sinceEventID uint64) (TreeWatcher, error) {
	tw := &darwinTreeWatcher{
		rootPath: filepath.Clean(rootPath),
		events:   make(chan RawEvent, 256),
	}
	tw.handle = cgo.NewHandle(tw)
	cPath := C.CString(tw.rootPath)
	defer C.free(unsafe.Pointer(cPath))

	box := C.interweaveStartFSEvents(cPath, C.uintptr_t(tw.handle), C.uint64_t(sinceEventID))
	if box == nil {
		tw.handle.Delete()
		return nil, errors.New("failed to start macOS FSEventStream")
	}
	tw.box = box
	return tw, nil
}

func (t *darwinTreeWatcher) sendNonBlocking(ev RawEvent) {
	// 严格非阻塞投递，确保 Close() 中的 dispatch_sync 永不死锁。
	select {
	case t.events <- ev:
	default:
		select {
		case <-t.events:
		default:
		}
		fallback := RawEvent{Kind: EventOverflow}
		if ev.Kind == EventRootChanged || ev.Kind == EventDegraded {
			fallback = ev
		}
		select {
		case t.events <- fallback:
		default:
		}
	}
}

func (t *darwinTreeWatcher) Events() <-chan RawEvent {
	return t.events
}

func (t *darwinTreeWatcher) Close() error {
	t.mu.Lock()
	if t.closed {
		t.mu.Unlock()
		return nil
	}
	t.closed = true
	box := t.box
	t.box = nil
	h := t.handle
	t.mu.Unlock()

	if box != nil {
		C.interweaveStopFSEvents(box)
	}
	h.Delete()
	return nil
}
