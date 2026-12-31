//go:build darwin

// cspell:ignore IWSM oapp FILENO
package autostart

import (
	"errors"
	"fmt"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

/*
#cgo CFLAGS: -x objective-c -Wno-unguarded-availability-new
#cgo LDFLAGS: -framework Foundation -framework AppKit -framework ServiceManagement -framework CoreServices

#import <Foundation/Foundation.h>
#import <AppKit/AppKit.h>
#import <ServiceManagement/ServiceManagement.h>
#import <CoreServices/CoreServices.h>
#import <unistd.h>

// SMAppService 返回码，与 Go 侧常量保持一致。
enum {
	IWSM_OK                = 0,
	IWSM_UNAVAILABLE       = 1,
	IWSM_NOT_REGISTERED    = 2,
	IWSM_REQUIRES_APPROVAL = 3,
	IWSM_ERROR             = 4,
};

static int g_iw_launch_event = -1; // -1 未捕获，0 普通启动，1 登录项启动，2 无 oapp 启动事件

@interface IWLaunchEventObserver : NSObject
- (void)didFinishLaunching:(NSNotification *)note;
@end

@implementation IWLaunchEventObserver
- (void)didFinishLaunching:(NSNotification *)note {
	@autoreleasepool {
		NSAppleEventDescriptor *event = [[NSAppleEventManager sharedAppleEventManager] currentAppleEvent];
		if (event != nil && event.eventID == kAEOpenApplication) {
			NSAppleEventDescriptor *prop = [event paramDescriptorForKeyword:keyAEPropData];
			g_iw_launch_event = (prop != nil && prop.enumCodeValue == keyAELaunchedAsLogInItem) ? 1 : 0;
		} else {
			g_iw_launch_event = 2;
		}
	}
}
@end

static IWLaunchEventObserver *g_iw_launch_observer = nil;
static int g_iw_launch_observer_installed = 0;

// iw_install_launch_observer 必须在 NSApp 启动事件分发前注册：AppKit 只有在
// applicationDidFinishLaunching 通知回调期间才暴露 currentAppleEvent；
// 通知队列为 nil 时回调在发布线程（主线程）同步执行，能拿到 launch AppleEvent。
static void iw_install_launch_observer(void) {
	if (g_iw_launch_observer_installed) {
		return;
	}
	g_iw_launch_observer_installed = 1;
	g_iw_launch_observer = [[IWLaunchEventObserver alloc] init];
	[[NSNotificationCenter defaultCenter] addObserver:g_iw_launch_observer
	                                         selector:@selector(didFinishLaunching:)
	                                             name:NSApplicationDidFinishLaunchingNotification
	                                           object:nil];
}

static int iw_launch_event_result(void) {
	return g_iw_launch_event;
}

// iw_sm_status: 0 = unavailable (pre macOS 13), 1 = not registered / not found,
//               2 = enabled, 3 = requires approval.
static int iw_sm_status(void) {
	if (@available(macOS 13.0, *)) {
		@autoreleasepool {
			switch (SMAppService.mainAppService.status) {
				case SMAppServiceStatusEnabled:
					return 2;
				case SMAppServiceStatusRequiresApproval:
					return 3;
				default:
					return 1;
			}
		}
	}
	return 0;
}

static int iw_sm_register(char **outMsg) {
	if (@available(macOS 13.0, *)) {
		@autoreleasepool {
			SMAppService *svc = SMAppService.mainAppService;
			if (svc.status == SMAppServiceStatusEnabled) {
				return IWSM_OK;
			}
			NSError *err = nil;
			if ([svc registerAndReturnError:&err]) {
				return IWSM_OK;
			}
			// 某些 macOS 版本把「已注册 / 需要用户在系统设置批准」也作为错误返回；
			// 以注册后的真实状态为准，避免把成功注册误判成失败。
			if (svc.status == SMAppServiceStatusEnabled) {
				return IWSM_OK;
			}
			if (svc.status == SMAppServiceStatusRequiresApproval) {
				if (err != nil && outMsg != NULL) {
					*outMsg = strdup([[err localizedDescription] UTF8String]);
				}
				return IWSM_REQUIRES_APPROVAL;
			}
			if (err != nil && outMsg != NULL) {
				*outMsg = strdup([[err localizedDescription] UTF8String]);
			}
			return IWSM_ERROR;
		}
	}
	return IWSM_UNAVAILABLE;
}

static int iw_sm_unregister(char **outMsg) {
	if (@available(macOS 13.0, *)) {
		@autoreleasepool {
			SMAppService *svc = SMAppService.mainAppService;
			if (svc.status == SMAppServiceStatusNotRegistered ||
			    svc.status == SMAppServiceStatusNotFound) {
				return IWSM_OK;
			}
			NSError *err = nil;
			if ([svc unregisterAndReturnError:&err]) {
				return IWSM_OK;
			}
			if (err != nil && outMsg != NULL) {
				*outMsg = strdup([[err localizedDescription] UTF8String]);
			}
			return IWSM_ERROR;
		}
	}
	return IWSM_UNAVAILABLE;
}

static int iw_stdin_is_tty(void) {
	return isatty(STDIN_FILENO) ? 1 : 0;
}

static int iw_bundle_has_identifier(void) {
	@autoreleasepool {
		NSString *bundleID = [[NSBundle mainBundle] bundleIdentifier];
		return bundleID != nil && bundleID.length > 0 ? 1 : 0;
	}
}
*/
import "C"

import "unsafe"

const (
	smStatusUnavailable     = 0
	smStatusNotRegistered   = 1
	smStatusEnabled         = 2
	smStatusRequiresApprove = 3

	launchEventUnknown = -1
	launchEventNormal  = 0
	launchEventLogin   = 1
	launchEventNoOpen  = 2
)

// launchEventWaitTimeout 是 DidFinish 回调里等待主线程通知观测器写入结果的预算；
// 通知在启动主线程同步回调，正常几毫秒内完成，超时则回退为普通启动判定。
const launchEventWaitTimeout = 500 * time.Millisecond

// macOS 13+ 的主应用登录项通过 SMAppService 注册，不再依赖 ~/Library/LaunchAgents plist。
// 测试通过替换这些函数注入行为，避免在开发机上真的改系统登录项。
var (
	smStatusFn             = smServiceStatus
	smRegisterFn           = smServiceRegister
	smUnregisterFn         = smServiceUnregister
	launchEventFn          = waitCapturedLaunchEvent
	stdinIsTTYFn           = stdinIsTTY
	installLaunchObserver  = installLaunchEventObserverC
	bundleHasIDFn          = bundleHasIdentifier
	executableInBundleFn   = executableInAppBundle
	darwinMajorVersionFn   = darwinMajorVersion
	bootoutLaunchAgentFn   = bootoutLaunchAgent
	removeLegacyAgentFn    = removeLegacyLaunchAgent
	currentProcessIDFn     = os.Getpid
	launchAgentLoadedPIDFn = launchAgentLoadedPID
)

func installLaunchEventObserverC() {
	C.iw_install_launch_observer()
}

// InstallLaunchEventObserver 在 NSApp 启动前安装 DidFinish 通知观测器，
// 用于在主线程捕获 launch AppleEvent（Go 侧任何时刻读取 currentAppleEvent 都是 nil）。
func InstallLaunchEventObserver() {
	installLaunchObserver()
}

func waitCapturedLaunchEvent() int {
	deadline := time.Now().Add(launchEventWaitTimeout)
	for {
		value := int(C.iw_launch_event_result())
		if value >= 0 {
			return value
		}
		if !time.Now().Before(deadline) {
			return launchEventUnknown
		}
		time.Sleep(2 * time.Millisecond)
	}
}

func stdinIsTTY() bool {
	return C.iw_stdin_is_tty() != 0
}

func smServiceStatus() int {
	return int(C.iw_sm_status())
}

// mapSMRegisterResult 把 C 返回码映射成 Go 错误：
// 已处于「待用户在系统设置批准」也视为注册请求已落地，避免设置回滚而系统已注册的状态漂移。
func mapSMRegisterResult(rc int, msg string) error {
	switch rc {
	case 0:
		return nil
	case 1:
		return errors.New("SMAppService is unavailable on this macOS version")
	case 3:
		if msg != "" {
			log.Printf("interweave: login item requires approval in System Settings: %s", msg)
		} else {
			log.Printf("interweave: login item requires approval in System Settings")
		}
		return nil
	default:
		if msg != "" {
			return fmt.Errorf("register login item: %s", msg)
		}
		return errors.New("register login item failed")
	}
}

func smServiceRegister() error {
	var msg *C.char
	rc := int(C.iw_sm_register(&msg))
	message := ""
	if msg != nil {
		defer C.free(unsafe.Pointer(msg))
		message = C.GoString(msg)
	}
	return mapSMRegisterResult(rc, message)
}

func smServiceUnregister() error {
	var msg *C.char
	rc := int(C.iw_sm_unregister(&msg))
	if msg != nil {
		defer C.free(unsafe.Pointer(msg))
	}
	switch rc {
	case 0:
		return nil
	case 1:
		return errors.New("SMAppService is unavailable on this macOS version")
	default:
		if msg != nil {
			return fmt.Errorf("unregister login item: %s", C.GoString(msg))
		}
		return errors.New("unregister login item failed")
	}
}

func bundleHasIdentifier() bool {
	return C.iw_bundle_has_identifier() != 0
}

// executableInAppBundle 判断路径是否位于 .app/Contents/MacOS/<bin> 内；
// SMAppService.mainApp 仅对应用 bundle 生效。
func executableInAppBundle(execPath string) bool {
	clean := filepath.Clean(strings.TrimSpace(execPath))
	macOSDir := filepath.Dir(clean)
	contentsDir := filepath.Dir(macOSDir)
	appDir := filepath.Dir(contentsDir)
	return filepath.Base(macOSDir) == "MacOS" &&
		filepath.Base(contentsDir) == "Contents" &&
		strings.HasSuffix(appDir, ".app")
}

func darwinMajorVersion() int {
	out, err := exec.Command("sw_vers", "-productVersion").Output()
	if err != nil {
		return 0
	}
	ver := strings.TrimSpace(string(out))
	if i := strings.IndexByte(ver, '.'); i > 0 {
		ver = ver[:i]
	}
	major, err := strconv.Atoi(ver)
	if err != nil {
		return 0
	}
	return major
}

// supportsSMAppService 判定当前运行环境能否使用 SMAppService.mainApp：
// macOS 13+、可执行文件在 .app bundle 内且 bundle 带 CFBundleIdentifier。
func supportsSMAppService(execPath string) bool {
	if !executableInBundleFn(execPath) {
		return false
	}
	if !bundleHasIDFn() {
		return false
	}
	return darwinMajorVersionFn() >= 13
}

func launchAgentPlistPath(label string) (string, error) {
	label = strings.TrimSpace(label)
	if label == "" {
		return "", errors.New("launch agent label is required")
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", fmt.Errorf("resolve user home directory: %w", err)
	}
	return filepath.Join(home, "Library", "LaunchAgents", label+".plist"), nil
}

// removeLegacyLaunchAgent 卸载并删除旧版 LaunchAgent plist，避免升级到 SMAppService 后双启动。
func removeLegacyLaunchAgent(cfg AutoLaunchConfig) error {
	label := strings.TrimSpace(cfg.Label)
	plistPath, err := launchAgentPlistPath(label)
	if err != nil {
		return err
	}
	if !isCurrentProcessLaunchAgent(label) {
		bootoutLaunchAgentFn(plistPath, label)
	}
	return syncLaunchAgentFile(plistPath, label, "", false)
}

// isCurrentProcessLaunchAgent 判断指定 label 的旧 LaunchAgent 是否正承载当前进程。
func isCurrentProcessLaunchAgent(label string) bool {
	if label == "" {
		return false
	}
	pid, loaded := launchAgentLoadedPIDFn(label)
	return loaded && pid == currentProcessIDFn()
}

// parseLaunchAgentListOutput 解析 `launchctl list <label>` 的字典输出：
// 形如 { "Label" = "..."; "PID" = 123; ... }；已加载但未运行时没有 PID 行，返回 (0, true)。
func parseLaunchAgentListOutput(output string) (int, bool) {
	loaded := false
	pid := 0
	for _, rawLine := range strings.Split(output, "\n") {
		line := strings.TrimSpace(rawLine)
		if strings.HasPrefix(line, `"Label" =`) {
			loaded = true
			continue
		}
		if strings.HasPrefix(line, `"PID" =`) {
			loaded = true
			raw := strings.TrimSpace(strings.TrimPrefix(line, `"PID" =`))
			raw = strings.TrimSuffix(raw, ";")
			raw = strings.Trim(strings.TrimSpace(raw), `"`)
			if parsed, err := strconv.Atoi(raw); err == nil {
				pid = parsed
			}
		}
	}
	return pid, loaded
}

func launchAgentLoadedPID(label string) (int, bool) {
	out, err := exec.Command("launchctl", "list", label).Output()
	if err != nil {
		return 0, false
	}
	return parseLaunchAgentListOutput(string(out))
}

func bootoutLaunchAgent(plistPath, label string) {
	label = strings.TrimSpace(label)
	target := fmt.Sprintf("gui/%d", os.Getuid())
	if label != "" {
		if _, loaded := launchAgentLoadedPIDFn(label); !loaded {
			// job 未加载时无需 bootout，只需删除 plist，避免无意义 spawn launchctl。
			return
		}
		if isCurrentProcessLaunchAgent(label) {
			return
		}
		_ = exec.Command("launchctl", "bootout", target+"/"+label).Run()
		return
	}
	if strings.TrimSpace(plistPath) != "" {
		_ = exec.Command("launchctl", "bootout", target, plistPath).Run()
	}
}

func syncAutoLaunchPlatform(cfg AutoLaunchConfig, enabled bool) error {
	label := strings.TrimSpace(cfg.Label)
	if label == "" {
		return errors.New("launch agent label is required")
	}
	execPath, execErr := resolveAutoLaunchExecutable(cfg.ExecutablePath)
	supportsSM := execErr == nil && supportsSMAppService(execPath)

	if supportsSM {
		if enabled {
			if err := smRegisterFn(); err != nil {
				return fmt.Errorf("register login item: %w", err)
			}
			if err := removeLegacyAgentFn(cfg); err != nil {
				if rbErr := smUnregisterFn(); rbErr != nil {
					log.Printf("interweave: rollback SMAppService registration failed: %v", rbErr)
				}
				return err
			}
			return nil
		}
		// 先清理旧 plist 再注销 SM：清理失败时保留 SM 注册（系统仍启用），
		// 不会出现「SM 已注销但旧 plist 还在」的半状态。
		if err := removeLegacyAgentFn(cfg); err != nil {
			return err
		}
		if err := smUnregisterFn(); err != nil {
			return fmt.Errorf("unregister login item: %w", err)
		}
		return nil
	}

	// macOS 12 或未打包为 .app 的二进制：退回 LaunchAgent plist。
	plistPath, err := launchAgentPlistPath(label)
	if err != nil {
		return err
	}
	if !enabled {
		bootoutLaunchAgentFn(plistPath, label)
		return syncLaunchAgentFile(plistPath, label, "", false)
	}
	if execErr != nil {
		return execErr
	}
	return syncLaunchAgentFile(plistPath, label, execPath, true)
}

// launchedAtLoginPlatform 在 macOS 上兼容：
//   - 旧版 LaunchAgent 的 --autostart 参数（由 LaunchedAtLogin 外层先行判断）；
//   - SMAppService.mainApp 启动的 launch AppleEvent 登录项标记（主线程 DidFinish 观测器捕获）；
//   - 捕获不到 oapp 事件时：仅当 SMAppService 已启用且不是终端直接拉起（stdin 非 TTY）才按登录项处理。
func launchedAtLoginPlatform() bool {
	switch launchEventFn() {
	case launchEventLogin:
		return true
	case launchEventNormal:
		return false
	}
	if smStatusFn() != smStatusEnabled {
		return false
	}
	return !stdinIsTTYFn()
}
