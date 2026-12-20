//go:build linux && cgo

package updater

/*
#cgo linux pkg-config: gtk4
#include <stdint.h>
#include <stdlib.h>

int iw_linux_updater_schedule_flush(void);
void iw_linux_updater_render_on_main(
	uint64_t session_id,
	const char *window_title,
	const char *title,
	const char *message,
	const char *notes,
	int show_progress,
	int indeterminate,
	int progress_percent,
	const char *primary_label,
	int primary_action,
	const char *secondary_label,
	int secondary_action,
	const char *tertiary_label,
	int tertiary_action
);
void iw_linux_updater_focus(void);
void iw_linux_updater_hide(void);
void iw_linux_updater_close(void);
*/
import "C"

import (
	"sync"
	"unsafe"
)

const (
	iwActionClose             = 1
	iwActionCancel            = 2
	iwActionLater             = 3
	iwActionInstallUpdate     = 4
	iwActionRestartAndInstall = 5
	iwActionOpenReleases      = 6
	iwActionSkipVersion       = 7
)

var (
	activeLinuxUIMu sync.Mutex
	activeLinuxUI   *linuxUIScheduler
)

type gtk4UpdaterSink struct{}

func (gtk4UpdaterSink) ScheduleRender(_ func()) bool {
	return C.iw_linux_updater_schedule_flush() != 0
}

func (gtk4UpdaterSink) RenderOnMain(snap UISnapshot) {
	showProgress := 0
	if snap.State == StateChecking || snap.State == StateDownloading || snap.State == StateInstalling {
		showProgress = 1
	}
	indeterminate := 0
	if snap.Indeterminate {
		indeterminate = 1
	}

	notes := ""
	if snap.State == StateAvailable {
		notes = snap.ReleaseNotes
	}

	primaryAction, secondaryAction, tertiaryAction := linuxActionsForSnapshot(snap)

	cWindowTitle := C.CString(snap.WindowTitle)
	cTitle := C.CString(snap.Title)
	cMessage := C.CString(snap.Message)
	cNotes := C.CString(notes)
	cPrimary := C.CString(snap.PrimaryButtonLabel)
	cSecondary := C.CString(snap.SecondaryButtonLabel)
	cTertiary := C.CString(snap.TertiaryButtonLabel)
	defer func() {
		C.free(unsafe.Pointer(cWindowTitle))
		C.free(unsafe.Pointer(cTitle))
		C.free(unsafe.Pointer(cMessage))
		C.free(unsafe.Pointer(cNotes))
		C.free(unsafe.Pointer(cPrimary))
		C.free(unsafe.Pointer(cSecondary))
		C.free(unsafe.Pointer(cTertiary))
	}()

	C.iw_linux_updater_render_on_main(
		C.uint64_t(snap.SessionID),
		cWindowTitle,
		cTitle,
		cMessage,
		cNotes,
		C.int(showProgress),
		C.int(indeterminate),
		C.int(snap.ProgressPercent),
		cPrimary,
		C.int(primaryAction),
		cSecondary,
		C.int(secondaryAction),
		cTertiary,
		C.int(tertiaryAction),
	)
}

func (gtk4UpdaterSink) Focus() { C.iw_linux_updater_focus() }
func (gtk4UpdaterSink) Hide()  { C.iw_linux_updater_hide() }
func (gtk4UpdaterSink) Close() { C.iw_linux_updater_close() }

func linuxActionsForSnapshot(snap UISnapshot) (primary int, secondary int, tertiary int) {
	switch snap.State {
	case StateChecking, StateDownloading, StateInstalling:
		return iwActionCancel, 0, 0
	case StateUpToDate, StateExternalPackageOpened:
		return iwActionClose, 0, 0
	case StateAvailable:
		return iwActionInstallUpdate, iwActionLater, iwActionSkipVersion
	case StateReadyToInstall:
		return iwActionRestartAndInstall, iwActionLater, 0
	case StateError:
		if snap.CanOpenDownloads {
			return iwActionClose, iwActionOpenReleases, 0
		}
		return iwActionClose, 0, 0
	default:
		return iwActionClose, 0, 0
	}
}

//export iwLinuxUpdaterFlushPending
func iwLinuxUpdaterFlushPending() {
	activeLinuxUIMu.Lock()
	ui := activeLinuxUI
	activeLinuxUIMu.Unlock()
	if ui != nil {
		ui.flushOnMain()
	}
}

//export iwLinuxUpdaterOnEvent
func iwLinuxUpdaterOnEvent(sessionID C.uint64_t, actionCode C.int) {
	activeLinuxUIMu.Lock()
	ui := activeLinuxUI
	activeLinuxUIMu.Unlock()
	if ui == nil {
		return
	}
	var kind UIEventKind
	switch int(actionCode) {
	case iwActionClose:
		kind = EventClose
	case iwActionCancel:
		kind = EventCancel
	case iwActionLater:
		kind = EventLater
	case iwActionInstallUpdate:
		kind = EventInstallUpdate
	case iwActionRestartAndInstall:
		kind = EventRestartAndInstall
	case iwActionOpenReleases:
		kind = EventOpenReleases
	case iwActionSkipVersion:
		kind = EventSkipVersion
	default:
		return
	}
	ui.Emit(UIEvent{SessionID: uint64(sessionID), Kind: kind})
}

// NewPlatformUI 返回 Linux GTK4 原生更新弹窗适配器。
func NewPlatformUI() UIAdapter {
	scheduler := newLinuxUIScheduler(gtk4UpdaterSink{})
	activeLinuxUIMu.Lock()
	activeLinuxUI = scheduler
	activeLinuxUIMu.Unlock()
	return scheduler
}
