//go:build windows

package syncwatch

import (
	"errors"
	"path/filepath"
	"sync"
	"unsafe"

	"golang.org/x/sys/windows"
)

func currentPlatformEventID() uint64 { return 0 }

const (
	// 单次缓冲限定 ≤ 64 KB，兼容 SMB / UNC 网络共享（超过 64 KB 会返回 ERROR_INVALID_PARAMETER）。
	winNotifyBufSize = 64 * 1024
	winNotifyFilter  = windows.FILE_NOTIFY_CHANGE_FILE_NAME |
		windows.FILE_NOTIFY_CHANGE_DIR_NAME |
		windows.FILE_NOTIFY_CHANGE_SIZE |
		windows.FILE_NOTIFY_CHANGE_LAST_WRITE
)

type windowsTreeWatcher struct {
	rootPath      string
	handle        windows.Handle
	evHandle      windows.Handle
	closeEvHandle windows.Handle
	events        chan RawEvent

	mu     sync.Mutex
	closed bool
	done   chan struct{}
}

func newTreeWatcher(rootPath string, _ func(relPath string) bool, _ uint64) (TreeWatcher, error) {
	clean := filepath.Clean(rootPath)
	pathPtr, err := windows.UTF16PtrFromString(clean)
	if err != nil {
		return nil, err
	}
	h, err := windows.CreateFile(
		pathPtr,
		windows.FILE_LIST_DIRECTORY,
		windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE|windows.FILE_SHARE_DELETE,
		nil,
		windows.OPEN_EXISTING,
		windows.FILE_FLAG_BACKUP_SEMANTICS|windows.FILE_FLAG_OVERLAPPED,
		0,
	)
	if err != nil {
		return nil, err
	}
	evHandle, err := windows.CreateEvent(nil, 1, 0, nil)
	if err != nil {
		_ = windows.CloseHandle(h)
		return nil, err
	}
	closeEvHandle, err := windows.CreateEvent(nil, 1, 0, nil)
	if err != nil {
		_ = windows.CloseHandle(evHandle)
		_ = windows.CloseHandle(h)
		return nil, err
	}
	tw := &windowsTreeWatcher{
		rootPath:      clean,
		handle:        h,
		evHandle:      evHandle,
		closeEvHandle: closeEvHandle,
		events:        make(chan RawEvent, 256),
		done:          make(chan struct{}),
	}
	go tw.loop()
	return tw, nil
}

func (t *windowsTreeWatcher) Events() <-chan RawEvent {
	return t.events
}

func (t *windowsTreeWatcher) Close() error {
	t.mu.Lock()
	if t.closed {
		t.mu.Unlock()
		return nil
	}
	t.closed = true
	h := t.handle
	closeEv := t.closeEvHandle
	t.mu.Unlock()

	// 先置位手动重置退出事件，再 CancelIoEx：无论 loop 处于挂起前还是等待中都能立即唤醒并安全排空。
	_ = windows.SetEvent(closeEv)
	_ = windows.CancelIoEx(h, nil)
	<-t.done
	_ = windows.CloseHandle(closeEv)
	_ = windows.CloseHandle(t.evHandle)
	return windows.CloseHandle(h)
}

func (t *windowsTreeWatcher) sendNonBlocking(ev RawEvent) {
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

func (t *windowsTreeWatcher) loop() {
	defer close(t.done)
	buf := make([]byte, winNotifyBufSize)
	var ov windows.Overlapped
	ov.HEvent = t.evHandle
	waitHandles := []windows.Handle{t.evHandle, t.closeEvHandle}

	for {
		if t.isClosed() {
			return
		}
		_ = windows.ResetEvent(t.evHandle)
		var bytesReturned uint32
		err := windows.ReadDirectoryChanges(
			t.handle,
			&buf[0],
			uint32(len(buf)),
			true, // bWatchSubtree = true 原生递归
			winNotifyFilter,
			&bytesReturned,
			&ov,
			0,
		)
		if err != nil && !errors.Is(err, windows.ERROR_IO_PENDING) {
			if t.isClosed() || errors.Is(err, windows.ERROR_OPERATION_ABORTED) {
				return
			}
			if errors.Is(err, windows.ERROR_NOTIFY_ENUM_DIR) {
				t.sendNonBlocking(RawEvent{Kind: EventOverflow})
				continue
			}
			t.sendNonBlocking(RawEvent{Path: t.rootPath, Kind: EventRootChanged, IsDir: true, Err: err})
			return
		}

		waitRes, waitErr := windows.WaitForMultipleObjects(waitHandles, false, windows.INFINITE)
		if waitErr != nil || waitRes == windows.WAIT_OBJECT_0+1 || t.isClosed() {
			// 确保内核在退出前释放对 buf/ov 的异步写入引用。
			_ = windows.CancelIoEx(t.handle, &ov)
			var drained uint32
			_ = windows.GetOverlappedResult(t.handle, &ov, &drained, true)
			return
		}

		var transferred uint32
		resErr := windows.GetOverlappedResult(t.handle, &ov, &transferred, false)
		if resErr != nil {
			if t.isClosed() || errors.Is(resErr, windows.ERROR_OPERATION_ABORTED) {
				return
			}
			if errors.Is(resErr, windows.ERROR_NOTIFY_ENUM_DIR) {
				t.sendNonBlocking(RawEvent{Kind: EventOverflow})
				continue
			}
			t.sendNonBlocking(RawEvent{Path: t.rootPath, Kind: EventRootChanged, IsDir: true, Err: resErr})
			return
		}
		if transferred == 0 {
			t.sendNonBlocking(RawEvent{Kind: EventOverflow})
			continue
		}
		t.parseNotifications(buf[:transferred])
	}
}

func (t *windowsTreeWatcher) parseNotifications(data []byte) {
	offset := uint32(0)
	for int(offset) < len(data) {
		raw := (*windows.FileNotifyInformation)(unsafe.Pointer(&data[offset]))
		nameLen := int(raw.FileNameLength / 2)
		if nameLen > 0 {
			nameSlice := unsafe.Slice(&raw.FileName, nameLen)
			rel := windows.UTF16ToString(nameSlice)
			full := filepath.Join(t.rootPath, rel)
			t.sendNonBlocking(RawEvent{Path: filepath.Clean(full), Kind: EventChange})
		}
		if raw.NextEntryOffset == 0 {
			break
		}
		offset += raw.NextEntryOffset
	}
}

func (t *windowsTreeWatcher) isClosed() bool {
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.closed
}
