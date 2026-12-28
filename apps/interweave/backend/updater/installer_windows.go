//go:build windows

// cspell:ignore CDROM runas

package updater

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

const (
	driveCDROM               = 5
	driveRemote              = 4
	fileReadOnlyVolume       = 0x00080000
	fileAttrReparsePoint     = 0x00000400
	seeMaskNoCloseProcess    = 0x00000040
	swHide                   = 0
	errorCancelled           = 1223
	moveFileDelayUntilReboot = 0x00000004
)

type shellExecuteInfoW struct {
	cbSize         uint32
	fMask          uint32
	hwnd           uintptr
	lpVerb         *uint16
	lpFile         *uint16
	lpParameters   *uint16
	lpDirectory    *uint16
	nShow          int32
	hInstApp       uintptr
	lpIDList       uintptr
	lpClass        *uint16
	hkeyClass      uintptr
	dwHotKey       uint32
	hIconOrMonitor uintptr
	hProcess       windows.Handle
}

var (
	shell32             = windows.NewLazySystemDLL("shell32.dll")
	procShellExecuteExW = shell32.NewProc("ShellExecuteExW")
)

type windowsInstaller struct{}

// NewPlatformInstaller 返回 Windows 单文件自举提权安装器。
func NewPlatformInstaller() Installer {
	return &windowsInstaller{}
}

func (w *windowsInstaller) CheckTargetWritable() (TargetWriteStatus, string, error) {
	exePath, err := os.Executable()
	if err != nil {
		return TargetReadOnly, "", err
	}
	exePath = filepath.Clean(exePath)
	dir := filepath.Dir(exePath)

	// 先判物理只读（光驱、网络映射或只读卷），命中直接降级，绝不唤起 UAC。
	root := filepath.VolumeName(dir) + `\`
	if rootPtr, err := windows.UTF16PtrFromString(root); err == nil {
		dt := windows.GetDriveType(rootPtr)
		if dt == driveCDROM || dt == driveRemote {
			return TargetReadOnly, "只读光驱或网络共享路径", nil
		}
		var flags uint32
		if err := windows.GetVolumeInformation(rootPtr, nil, 0, nil, nil, &flags, nil, 0); err == nil {
			if flags&fileReadOnlyVolume != 0 {
				return TargetReadOnly, "只读文件系统卷", nil
			}
		}
	}

	// 探测目标目录写权限。
	probe, err := os.CreateTemp(dir, ".interweave-write-probe-*")
	if err != nil {
		if errors.Is(err, os.ErrPermission) || errors.Is(err, windows.ERROR_ACCESS_DENIED) {
			return TargetNeedsElevation, "安装目录需要管理员权限", nil
		}
		return TargetReadOnly, err.Error(), nil
	}
	probeName := probe.Name()
	_ = probe.Close()
	_ = os.Remove(probeName)
	return TargetWritable, "", nil
}

func (w *windowsInstaller) Prepare(ctx context.Context, stagedPath string, release *ReleaseInfo) error {
	info, err := os.Stat(stagedPath)
	if err != nil {
		return err
	}
	if info.Size() == 0 {
		return errors.New("downloaded exe is empty")
	}
	return nil
}

func (w *windowsInstaller) OpenDownloadedPackage(ctx context.Context, stagedPath string) (string, error) {
	cleanPath := filepath.Clean(stagedPath)
	cmd := exec.CommandContext(ctx, "explorer.exe", "/select,"+cleanPath)
	return cleanPath, cmd.Start()
}

func (w *windowsInstaller) InstallAndRelaunch(ctx context.Context, req InstallRequest) error {
	exePath, err := os.Executable()
	if err != nil {
		return fmt.Errorf("resolve current executable: %w", err)
	}
	exePath = filepath.Clean(exePath)
	oldPID := os.Getpid()
	nonce := time.Now().UnixNano()
	doneEventName := fmt.Sprintf("Local\\InterweaveUpdateDone-%d-%d", oldPID, nonce)
	readyEventName := fmt.Sprintf("Local\\InterweaveWatchdogReady-%d-%d", oldPID, nonce)
	startEventName := fmt.Sprintf("Local\\InterweaveUpdateStart-%d-%d", oldPID, nonce)

	doneEventHandle, err := createNamedEvent(doneEventName)
	if err != nil {
		return fmt.Errorf("create update sync event: %w", err)
	}
	defer windows.CloseHandle(doneEventHandle)

	readyEventHandle, err := createNamedEvent(readyEventName)
	if err != nil {
		return fmt.Errorf("create watchdog ready event: %w", err)
	}
	defer windows.CloseHandle(readyEventHandle)

	startEventHandle, err := createNamedEvent(startEventName)
	if err != nil {
		return fmt.Errorf("create update start event: %w", err)
	}
	defer windows.CloseHandle(startEventHandle)

	// 先启动普通用户态（Medium IL）watchdog 并等待其打开 doneEvent/startEvent 后通过 readyEvent 握手确认：
	// 1. watchdog 握手失败时尚未弹出 UAC 也未启动 helper，零孤儿 helper 风险；
	// 2. watchdog 收到 startEvent 后才开始 120s 的 doneEvent 倒计时，与 UAC 人工确认时间彻底解耦；
	// 3. 在父进程关闭句柄或退出前，doneEvent 内核对象始终由 watchdog 持有，不会过早销毁。
	watchdogArgs := []string{
		SubcommandWatchdogRelaunch,
		"--old-pid=" + strconv.Itoa(oldPID),
		"--target=" + exePath,
		"--sha256=" + req.ExpectedSHA256,
		"--done-event=" + doneEventName,
		"--ready-event=" + readyEventName,
		"--start-event=" + startEventName,
	}
	wdCmd := exec.Command(exePath, watchdogArgs...)
	wdCmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: windows.CREATE_NEW_PROCESS_GROUP | windows.DETACHED_PROCESS}
	if err := wdCmd.Start(); err != nil {
		return fmt.Errorf("start relaunch watchdog: %w", err)
	}

	// 若后续任一步骤（握手超时、用户取消 UAC、启动 helper 失败）出错，立即终止 watchdog，避免残留孤儿进程。
	keepWatchdog := false
	defer func() {
		if !keepWatchdog && wdCmd.Process != nil {
			_ = wdCmd.Process.Kill()
		}
	}()

	readyRes, readyErr := windows.WaitForSingleObject(readyEventHandle, 5_000)
	if readyErr != nil || readyRes != windows.WAIT_OBJECT_0 {
		return fmt.Errorf("wait relaunch watchdog ready: res=%d err=%v", readyRes, readyErr)
	}

	applyArgs := []string{
		SubcommandApplyUpdate,
		"--pid=" + strconv.Itoa(oldPID),
		"--source=" + req.StagedFilePath,
		"--target=" + exePath,
		"--sha256=" + req.ExpectedSHA256,
		"--version=" + req.TargetVersion.String(),
		"--done-event=" + doneEventName,
	}

	// 需提权时，改由已安装在受保护目录的当前旧版 exe 自举执行 --apply-update（消除用户态缓存提权自校验 TOCTOU）。
	if req.NeedsElevation {
		hProc, err := shellExecuteElevated(exePath, buildWindowsArgLine(applyArgs))
		if err != nil {
			return err
		}
		if hProc != 0 {
			_ = windows.CloseHandle(hProc)
		}
	} else {
		cmd := exec.Command(exePath, applyArgs...)
		cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: windows.CREATE_NEW_PROCESS_GROUP | windows.DETACHED_PROCESS}
		if err := cmd.Start(); err != nil {
			return fmt.Errorf("start update helper: %w", err)
		}
	}

	// helper 已启动（UAC 已通过），通知 watchdog 开始等待 doneEvent 的 120s 替换预算。
	if err := windows.SetEvent(startEventHandle); err != nil {
		return fmt.Errorf("signal watchdog start event: %w", err)
	}

	keepWatchdog = true

	// 通知主进程优雅退出（关闭 SQLite 与 Wails OnShutdown），解除对旧 exe 的占用。
	if req.OnReadyToQuit != nil {
		req.OnReadyToQuit()
	}
	return nil
}

func runApplyUpdate(args ApplyUpdateArgs) error {
	targetPath := filepath.Clean(args.TargetPath)
	targetDir := filepath.Dir(targetPath)

	// 1. 拒绝目标路径或父目录为 NTFS 重解析点（属性查询失败亦严格 Fail-Closed）。
	if err := rejectReparsePoints(isReparsePoint, targetPath, targetDir); err != nil {
		return err
	}

	// 2. 精确等待旧主进程 PID 退出（15–30s 超时，已退出视为成功）。
	if err := waitProcessExit(args.OldPID, 25*time.Second); err != nil {
		return fmt.Errorf("wait old process exit: %w", err)
	}

	// 3. 将新 exe 流式拷贝到目标受保护目录的 .new 暂存文件，并对落盘后的 .new 复核 SHA-256。
	newPath := targetPath + ".new"
	bakPath := targetPath + ".bak"
	_ = os.Remove(newPath)
	if err := copyFileExclusive(args.SourcePath, newPath); err != nil {
		return fmt.Errorf("stage new exe in target dir: %w", err)
	}
	if err := VerifyFileSHA256(newPath, args.ExpectedHash); err != nil {
		_ = os.Remove(newPath)
		return fmt.Errorf("verify staged exe in protected dir: %w", err)
	}

	// 4. 清理历史遗留 .bak，再以指数退避重试完成原子切换（防 Defender / 句柄短暂占用）。
	_ = os.Remove(bakPath)
	if err := renameWithRetry(targetPath, bakPath); err != nil {
		_ = os.Remove(newPath)
		return fmt.Errorf("backup existing exe: %w", err)
	}
	if err := renameWithRetry(newPath, targetPath); err != nil {
		// 切换失败立即回滚 .bak。
		_ = renameWithRetry(bakPath, targetPath)
		_ = os.Remove(newPath)
		return fmt.Errorf("swap new exe into place: %w", err)
	}

	// 5. 立即通知普通用户态 watchdog 替换成功，让其拉起新版本并尽快退出以释放旧 exe（.bak）映像锁。
	if args.DoneEvent != "" {
		if err := signalNamedEvent(args.DoneEvent); err != nil {
			return fmt.Errorf("signal update completion event: %w", err)
		}
	}

	// 6. Windows 上当前 apply-update 进程与 watchdog 仍以旧 exe 映像（即 .bak）运行，
	// 直接 os.Remove 通常会因映像占用返回 ERROR_ACCESS_DENIED。
	// 若立即删除失败，则注册重启兜底删除，并拉起已校验的新版 targetPath --cleanup-backup
	// （继承当前权限且不占用 .bak）在旧进程退出后立即清除 .bak。
	if err := os.Remove(bakPath); err != nil && !os.IsNotExist(err) {
		cleanupCmd := exec.Command(
			targetPath,
			SubcommandCleanupBackup,
			"--wait-pid="+strconv.Itoa(os.Getpid()),
		)
		cleanupCmd.SysProcAttr = &syscall.SysProcAttr{
			CreationFlags: windows.CREATE_NEW_PROCESS_GROUP | windows.DETACHED_PROCESS,
		}
		if startErr := cleanupCmd.Start(); startErr != nil {
			// 仅当清理子进程启动失败时立即注册重启删除，避免正常场景向 PendingFileRenameOperations 写入冗余表项。
			scheduleDeleteOnReboot(bakPath)
		}
	}
	return nil
}

// cleanupBackupFiles 清理与当前可执行文件同目录的遗留 .bak 文件，并在 includeStaged 为 true 时清理 .new 暂存文件。
func cleanupBackupFiles(exePath string, bakTimeout time.Duration, includeStaged bool) {
	exePath = filepath.Clean(exePath)
	removeBackupIfSafe(exePath+".bak", bakTimeout)
	if includeStaged {
		removeBackupIfSafe(exePath+".new", 2*time.Second)
	}
}

// CleanupStaleBackup 在 Windows 正常启动时异步清理同目录遗留的 .bak 文件（不清理在途 .new 暂存文件）。
// 覆盖旧版本升级到当前版本时旧版未能自删 .bak 的场景。
func CleanupStaleBackup() {
	exePath, err := os.Executable()
	if err != nil {
		return
	}
	cleanupBackupFiles(exePath, 8*time.Second, false)
}

// runCleanupBackup 由 --cleanup-backup 子进程调用，等待主进程退出后同时清理遗留 .bak 与 .new 文件。
func runCleanupBackup(args CleanupBackupArgs) error {
	if args.WaitPID > 0 {
		_ = waitProcessExit(args.WaitPID, 15*time.Second)
	}
	exePath, err := os.Executable()
	if err != nil {
		return err
	}
	cleanupBackupFiles(exePath, 15*time.Second, true)
	bakPath := filepath.Clean(exePath) + ".bak"
	if exists, safe := isSafeToDeleteBackup(bakPath, os.Lstat, isReparsePoint); exists && safe {
		scheduleDeleteOnReboot(bakPath)
	}
	return nil
}

func rejectReparsePoints(checkFn func(string) (bool, error), paths ...string) error {
	for _, p := range paths {
		isRP, err := checkFn(p)
		if err != nil {
			return fmt.Errorf("check reparse point for %q: %w", p, err)
		}
		if isRP {
			return fmt.Errorf("refusing to update reparse point target: %q", p)
		}
	}
	return nil
}

// isSafeToDeleteBackup 检查备份路径是否存在且确认非重解析点（先查父目录再查目标）。
// 仅 os.IsNotExist(err) 返回 exists=false；任何其他 Lstat 错误或重解析点检查失败均 Fail-Safe 返回 safe=false。
func isSafeToDeleteBackup(
	path string,
	lstatFn func(string) (os.FileInfo, error),
	reparseFn func(string) (bool, error),
) (exists bool, safe bool) {
	if _, err := lstatFn(path); err != nil {
		if os.IsNotExist(err) {
			return false, false
		}
		return true, false
	}
	if isRP, err := reparseFn(filepath.Dir(path)); err != nil || isRP {
		return true, false
	}
	if isRP, err := reparseFn(path); err != nil || isRP {
		return true, false
	}
	return true, true
}

func removeBackupIfSafe(path string, timeout time.Duration) {
	removeBackupIfSafeWith(path, timeout, os.Lstat, isReparsePoint, os.Remove)
}

func removeBackupIfSafeWith(
	path string,
	timeout time.Duration,
	lstatFn func(string) (os.FileInfo, error),
	reparseFn func(string) (bool, error),
	removeFn func(string) error,
) {
	deadline := time.Now().Add(timeout)
	for {
		exists, safe := isSafeToDeleteBackup(path, lstatFn, reparseFn)
		if !exists || !safe {
			return
		}
		if err := removeFn(path); err == nil || os.IsNotExist(err) {
			return
		}
		if time.Now().After(deadline) {
			return
		}
		time.Sleep(200 * time.Millisecond)
	}
}

func scheduleDeleteOnReboot(path string) {
	ptr, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return
	}
	_ = windows.MoveFileEx(ptr, nil, moveFileDelayUntilReboot)
}

func runWatchdogRelaunch(args WatchdogRelaunchArgs) error {
	if strings.TrimSpace(args.DoneEvent) == "" {
		return errors.New("missing required --done-event")
	}
	if strings.TrimSpace(args.ExpectedHash) == "" {
		return errors.New("missing required --sha256")
	}

	h, err := openNamedEvent(args.DoneEvent)
	if err != nil {
		return fmt.Errorf("open update completion event: %w", err)
	}
	defer windows.CloseHandle(h)

	var startHandle windows.Handle
	var parentProc windows.Handle
	if strings.TrimSpace(args.StartEvent) != "" {
		startHandle, err = openNamedEvent(args.StartEvent)
		if err != nil {
			return fmt.Errorf("open update start event: %w", err)
		}
		defer windows.CloseHandle(startHandle)

		if args.OldPID > 0 {
			parentProc, err = windows.OpenProcess(windows.SYNCHRONIZE, false, uint32(args.OldPID))
			if err != nil {
				return fmt.Errorf("open parent process %d: %w", args.OldPID, err)
			}
			defer windows.CloseHandle(parentProc)
		}
	}

	// 打开 doneEvent/startEvent 后立即通知父进程已接管句柄，父进程随后才触发 UAC 与启动 helper。
	if strings.TrimSpace(args.ReadyEvent) != "" {
		if err := signalNamedEvent(args.ReadyEvent); err != nil {
			return fmt.Errorf("signal watchdog ready event: %w", err)
		}
	}

	// 阶段 1：等待父进程完成 UAC 提权并启动 helper（不计入 120s 替换超时）；
	// 同时监控父进程句柄，若父进程在发出 startEvent 前异常退出则立即结束，避免残留孤儿 watchdog。
	// startHandle 排在首位，确保父进程置位 startEvent 后瞬间退出时仍优先按 WAIT_OBJECT_0 放行。
	if startHandle != 0 {
		if parentProc != 0 {
			waitRes, waitErr := windows.WaitForMultipleObjects([]windows.Handle{startHandle, parentProc}, false, windows.INFINITE)
			if waitErr != nil || waitRes != windows.WAIT_OBJECT_0 {
				return fmt.Errorf("wait update start event aborted: res=%d err=%v", waitRes, waitErr)
			}
		} else {
			waitRes, waitErr := windows.WaitForSingleObject(startHandle, windows.INFINITE)
			if waitErr != nil || waitRes != windows.WAIT_OBJECT_0 {
				return fmt.Errorf("wait update start event failed: res=%d err=%v", waitRes, waitErr)
			}
		}
	}

	// 阶段 2：等待 apply-update 替换完成信号（此时 UAC 已通过且 helper 已启动，120s 仅覆盖旧进程退出与文件替换，超时或失败绝不盲目拉起旧版本）。
	res, err := windows.WaitForSingleObject(h, 120_000)
	if err != nil || res != windows.WAIT_OBJECT_0 {
		return fmt.Errorf("wait update completion event failed: res=%d err=%v", res, err)
	}

	// 仅在目标路径已验证为预期新版本 SHA-256 后，才在普通用户态 Medium IL 拉起新版本。
	targetPath := filepath.Clean(args.TargetPath)
	if err := VerifyFileSHA256(targetPath, args.ExpectedHash); err != nil {
		return fmt.Errorf("verify updated executable before relaunch: %w", err)
	}

	cmd := exec.Command(targetPath)
	cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: windows.CREATE_NEW_PROCESS_GROUP}
	return cmd.Start()
}

func shellExecuteElevated(filePath string, params string) (windows.Handle, error) {
	verbPtr, err := windows.UTF16PtrFromString("runas")
	if err != nil {
		return 0, err
	}
	filePtr, err := windows.UTF16PtrFromString(filePath)
	if err != nil {
		return 0, err
	}
	paramPtr, err := windows.UTF16PtrFromString(params)
	if err != nil {
		return 0, err
	}
	info := shellExecuteInfoW{
		cbSize:       uint32(unsafe.Sizeof(shellExecuteInfoW{})),
		fMask:        seeMaskNoCloseProcess,
		lpVerb:       verbPtr,
		lpFile:       filePtr,
		lpParameters: paramPtr,
		nShow:        swHide,
	}
	ret, _, callErr := procShellExecuteExW.Call(uintptr(unsafe.Pointer(&info)))
	if ret == 0 {
		if errno, ok := callErr.(syscall.Errno); ok && errno == errorCancelled {
			return 0, ErrAuthCanceled
		}
		return 0, fmt.Errorf("ShellExecuteExW(runas) failed: %w", callErr)
	}
	return info.hProcess, nil
}

func buildWindowsArgLine(args []string) string {
	quoted := make([]string, len(args))
	for i, a := range args {
		quoted[i] = syscall.EscapeArg(a)
	}
	return strings.Join(quoted, " ")
}

func waitProcessExit(pid int, timeout time.Duration) error {
	if pid <= 0 {
		return nil
	}
	h, err := windows.OpenProcess(windows.SYNCHRONIZE, false, uint32(pid))
	if err != nil {
		// 进程已退出时 OpenProcess 返回 ERROR_INVALID_PARAMETER，视为已退出。
		return nil
	}
	defer windows.CloseHandle(h)
	res, err := windows.WaitForSingleObject(h, uint32(timeout.Milliseconds()))
	if err != nil {
		return err
	}
	if res != windows.WAIT_OBJECT_0 {
		return fmt.Errorf("process %d did not exit within %s", pid, timeout)
	}
	return nil
}

func isReparsePoint(path string) (bool, error) {
	p, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return false, err
	}
	attrs, err := windows.GetFileAttributes(p)
	if err != nil {
		return false, err
	}
	return attrs&fileAttrReparsePoint != 0, nil
}

func copyFileExclusive(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(dst, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o700)
	if err != nil {
		return err
	}
	defer out.Close()
	if _, err := io.Copy(out, in); err != nil {
		return err
	}
	return out.Sync()
}

func renameWithRetry(oldPath, newPath string) error {
	delay := 100 * time.Millisecond
	var lastErr error
	for attempt := 0; attempt < 8; attempt++ {
		if err := os.Rename(oldPath, newPath); err == nil {
			return nil
		} else {
			lastErr = err
		}
		time.Sleep(delay)
		if delay < time.Second {
			delay *= 2
		}
	}
	return lastErr
}

func createNamedEvent(name string) (windows.Handle, error) {
	ptr, err := windows.UTF16PtrFromString(name)
	if err != nil {
		return 0, err
	}
	return windows.CreateEvent(nil, 1, 0, ptr)
}

func openNamedEvent(name string) (windows.Handle, error) {
	ptr, err := windows.UTF16PtrFromString(name)
	if err != nil {
		return 0, err
	}
	return windows.OpenEvent(windows.SYNCHRONIZE|windows.EVENT_MODIFY_STATE, false, ptr)
}

func signalNamedEvent(name string) error {
	h, err := openNamedEvent(name)
	if err != nil {
		return err
	}
	defer windows.CloseHandle(h)
	return windows.SetEvent(h)
}
