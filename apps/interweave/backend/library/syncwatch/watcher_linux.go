//go:build linux

package syncwatch

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"syscall"

	"github.com/fsnotify/fsnotify"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
)

func currentPlatformEventID() uint64 { return 0 }

type linuxTreeWatcher struct {
	rootPath      string
	shouldSkipDir func(relPath string) bool
	watcher       *fsnotify.Watcher
	events        chan RawEvent

	mu      sync.Mutex
	watched map[string]bool
	closed  bool
	done    chan struct{}
}

func newTreeWatcher(rootPath string, shouldSkipDir func(relPath string) bool, _ uint64) (TreeWatcher, error) {
	w, err := fsnotify.NewWatcher()
	if err != nil {
		return nil, err
	}
	tw := &linuxTreeWatcher{
		rootPath:      filepath.Clean(rootPath),
		shouldSkipDir: shouldSkipDir,
		watcher:       w,
		events:        make(chan RawEvent, 256),
		watched:       make(map[string]bool),
		done:          make(chan struct{}),
	}
	if err := tw.addTree(tw.rootPath); err != nil {
		_ = w.Close()
		if isInotifyLimitErr(err) {
			return &degradedTreeWatcher{events: makeDegradedEvents(err)}, nil
		}
		return nil, err
	}
	go tw.loop()
	return tw, nil
}

func (t *linuxTreeWatcher) Events() <-chan RawEvent {
	return t.events
}

func (t *linuxTreeWatcher) Close() error {
	t.mu.Lock()
	if t.closed {
		t.mu.Unlock()
		return nil
	}
	t.closed = true
	w := t.watcher
	t.mu.Unlock()
	err := w.Close()
	<-t.done
	return err
}

func (t *linuxTreeWatcher) addTree(dir string) error {
	return filepath.WalkDir(dir, func(p string, d fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			if d != nil && d.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if !d.IsDir() {
			return nil
		}
		if p != t.rootPath {
			if core.IsDefaultIgnoredEntry(d.Name(), true) || d.Type()&os.ModeSymlink != 0 {
				return filepath.SkipDir
			}
			if rel, ok := core.SyncRelativePath(t.rootPath, p); ok && t.shouldSkipDir != nil && t.shouldSkipDir(rel) {
				return filepath.SkipDir
			}
		}
		clean := filepath.Clean(p)
		t.mu.Lock()
		already := t.watched[clean]
		t.mu.Unlock()
		if already {
			return nil
		}
		if err := t.watcher.Add(clean); err != nil {
			if isInotifyLimitErr(err) {
				return err
			}
			// 权限拒绝或瞬时消失跳过子树
			return filepath.SkipDir
		}
		t.mu.Lock()
		t.watched[clean] = true
		t.mu.Unlock()
		return nil
	})
}

func (t *linuxTreeWatcher) removePrefix(prefix string) {
	cleanPrefix := filepath.Clean(prefix)
	t.mu.Lock()
	var toRemove []string
	for dir := range t.watched {
		if dir == cleanPrefix || strings.HasPrefix(dir, cleanPrefix+string(filepath.Separator)) {
			toRemove = append(toRemove, dir)
		}
	}
	for _, dir := range toRemove {
		delete(t.watched, dir)
	}
	t.mu.Unlock()

	for _, dir := range toRemove {
		_ = t.watcher.Remove(dir)
	}
}

func (t *linuxTreeWatcher) sendNonBlocking(ev RawEvent) {
	select {
	case t.events <- ev:
	default:
		// 队列满时投递溢出信号（如通道已有事件则确保至少有一条溢出或变更待处理）。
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

func (t *linuxTreeWatcher) loop() {
	defer close(t.done)
	for {
		select {
		case ev, ok := <-t.watcher.Events:
			if !ok {
				return
			}
			if ev.Op&(fsnotify.Create|fsnotify.Write|fsnotify.Remove|fsnotify.Rename) == 0 {
				continue
			}
			clean := filepath.Clean(ev.Name)
			if clean == t.rootPath && ev.Op&(fsnotify.Remove|fsnotify.Rename) != 0 {
				t.sendNonBlocking(RawEvent{Path: clean, Kind: EventRootChanged, IsDir: true})
				continue
			}

			isDir := false
			if ev.Op&(fsnotify.Remove|fsnotify.Rename) != 0 {
				t.mu.Lock()
				_, wasDir := t.watched[clean]
				t.mu.Unlock()
				if wasDir {
					isDir = true
					// Linux inotify wd 绑定 inode 而非路径：目录移动/删除时立即递归回收旧前缀下全部 wd。
					t.removePrefix(clean)
				}
			}
			if ev.Op&fsnotify.Create != 0 {
				if info, err := os.Lstat(clean); err == nil && info.IsDir() && info.Mode()&os.ModeSymlink == 0 {
					isDir = true
					if !core.IsDefaultIgnoredEntry(info.Name(), true) {
						rel, relOK := core.SyncRelativePath(t.rootPath, clean)
						if !relOK || t.shouldSkipDir == nil || !t.shouldSkipDir(rel) {
							if addErr := t.addTree(clean); addErr != nil && isInotifyLimitErr(addErr) {
								// 命中 ENOSPC/EMFILE 立即释放该目录全部 wd 再降级 60s 轮询。
								_ = t.watcher.Close()
								t.sendNonBlocking(RawEvent{Kind: EventDegraded, Err: addErr})
								return
							}
						}
					}
				}
			}

			t.sendNonBlocking(RawEvent{Path: clean, Kind: EventChange, IsDir: isDir})

		case err, ok := <-t.watcher.Errors:
			if !ok {
				return
			}
			if isInotifyLimitErr(err) {
				_ = t.watcher.Close()
				t.sendNonBlocking(RawEvent{Kind: EventDegraded, Err: err})
				return
			}
			t.sendNonBlocking(RawEvent{Kind: EventOverflow, Err: err})
		}
	}
}

func isInotifyLimitErr(err error) bool {
	return errors.Is(err, syscall.ENOSPC) || errors.Is(err, syscall.EMFILE)
}

type degradedTreeWatcher struct {
	events chan RawEvent
}

func makeDegradedEvents(err error) chan RawEvent {
	ch := make(chan RawEvent, 1)
	ch <- RawEvent{Kind: EventDegraded, Err: err}
	return ch
}

func (d *degradedTreeWatcher) Events() <-chan RawEvent { return d.events }
func (d *degradedTreeWatcher) Close() error            { return nil }
