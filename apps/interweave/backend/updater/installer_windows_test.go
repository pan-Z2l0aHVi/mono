//go:build windows

package updater

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestRejectReparsePointsFailClosed(t *testing.T) {
	t.Run("regular paths pass", func(t *testing.T) {
		err := rejectReparsePoints(func(string) (bool, error) {
			return false, nil
		}, `C:\Apps\Interweave.exe`, `C:\Apps`)
		if err != nil {
			t.Fatalf("expected nil error, got: %v", err)
		}
	})

	t.Run("reparse point rejected", func(t *testing.T) {
		err := rejectReparsePoints(func(p string) (bool, error) {
			return p == `C:\Apps`, nil
		}, `C:\Apps\Interweave.exe`, `C:\Apps`)
		if err == nil {
			t.Fatal("expected error for reparse point directory, got nil")
		}
	})

	t.Run("attribute lookup error fails closed", func(t *testing.T) {
		boom := errors.New("access denied")
		err := rejectReparsePoints(func(string) (bool, error) {
			return false, boom
		}, `C:\Apps\Interweave.exe`, `C:\Apps`)
		if !errors.Is(err, boom) {
			t.Fatalf("expected wrapped lookup error, got: %v", err)
		}
	})
}

func TestIsSafeToDeleteBackupFailSafe(t *testing.T) {
	target := filepath.Join(`C:\Apps`, "Interweave.exe.bak")
	parent := filepath.Dir(target)
	noopLstat := func(string) (os.FileInfo, error) { return nil, nil }

	t.Run("nonexistent file returns exists=false", func(t *testing.T) {
		exists, safe := isSafeToDeleteBackup(
			target,
			func(string) (os.FileInfo, error) { return nil, os.ErrNotExist },
			func(string) (bool, error) {
				t.Fatal("reparse check must not run for nonexistent file")
				return false, nil
			},
		)
		if exists || safe {
			t.Fatalf("got (exists=%v, safe=%v), want (false, false)", exists, safe)
		}
	})

	t.Run("non-NotExist lstat error fails safe", func(t *testing.T) {
		exists, safe := isSafeToDeleteBackup(
			target,
			func(string) (os.FileInfo, error) { return nil, os.ErrPermission },
			func(string) (bool, error) {
				t.Fatal("reparse check must not run after lstat permission error")
				return false, nil
			},
		)
		if !exists || safe {
			t.Fatalf("got (exists=%v, safe=%v), want (true, false)", exists, safe)
		}
	})

	t.Run("parent reparse check error fails safe before checking target", func(t *testing.T) {
		var checked []string
		exists, safe := isSafeToDeleteBackup(
			target,
			noopLstat,
			func(p string) (bool, error) {
				checked = append(checked, p)
				return false, errors.New("GetFileAttributes failed")
			},
		)
		if !exists || safe {
			t.Fatalf("got (exists=%v, safe=%v), want (true, false)", exists, safe)
		}
		if len(checked) != 1 || checked[0] != parent {
			t.Fatalf("checked = %v, want only parent %q", checked, parent)
		}
	})

	t.Run("parent reparse point fails safe", func(t *testing.T) {
		exists, safe := isSafeToDeleteBackup(
			target,
			noopLstat,
			func(p string) (bool, error) { return p == parent, nil },
		)
		if !exists || safe {
			t.Fatalf("got (exists=%v, safe=%v), want (true, false)", exists, safe)
		}
	})

	t.Run("target reparse point or lookup error fails safe", func(t *testing.T) {
		for _, tc := range []struct {
			name string
			isRP bool
			err  error
		}{
			{name: "target is reparse point", isRP: true, err: nil},
			{name: "target lookup error", isRP: false, err: errors.New("sharing violation")},
		} {
			t.Run(tc.name, func(t *testing.T) {
				exists, safe := isSafeToDeleteBackup(
					target,
					noopLstat,
					func(p string) (bool, error) {
						if p == parent {
							return false, nil
						}
						return tc.isRP, tc.err
					},
				)
				if !exists || safe {
					t.Fatalf("got (exists=%v, safe=%v), want (true, false)", exists, safe)
				}
			})
		}
	})

	t.Run("regular existing file in regular directory is safe", func(t *testing.T) {
		exists, safe := isSafeToDeleteBackup(
			target,
			noopLstat,
			func(string) (bool, error) { return false, nil },
		)
		if !exists || !safe {
			t.Fatalf("got (exists=%v, safe=%v), want (true, true)", exists, safe)
		}
	})
}

func TestRemoveBackupIfSafeWithSkipsOnErrorOrReparse(t *testing.T) {
	target := filepath.Join(`C:\Apps`, "Interweave.exe.bak")
	removed := false
	removeBackupIfSafeWith(
		target,
		50*time.Millisecond,
		func(string) (os.FileInfo, error) { return nil, nil },
		func(string) (bool, error) { return false, errors.New("attribute error") },
		func(string) error {
			removed = true
			return nil
		},
	)
	if removed {
		t.Fatal("expected removeFn not to be called when reparse check fails")
	}

	removeBackupIfSafeWith(
		target,
		50*time.Millisecond,
		func(string) (os.FileInfo, error) { return nil, os.ErrPermission },
		func(string) (bool, error) { return false, nil },
		func(string) error {
			removed = true
			return nil
		},
	)
	if removed {
		t.Fatal("expected removeFn not to be called on non-NotExist lstat error")
	}
}
