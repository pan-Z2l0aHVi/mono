//go:build darwin

package i18n

/*
#cgo CFLAGS: -x objective-c
#cgo LDFLAGS: -framework Foundation
#include <Foundation/Foundation.h>
#include <stdlib.h>

static void set_app_language_override(const char *lang) {
	@autoreleasepool {
		NSUserDefaults *defaults = [NSUserDefaults standardUserDefaults];
		if (lang == NULL || lang[0] == '\0') {
			[defaults removeObjectForKey:@"AppleLanguages"];
		} else {
			NSString *code = [NSString stringWithUTF8String:lang];
			if (code != nil) {
				[defaults setObject:@[code] forKey:@"AppleLanguages"];
			}
		}
		[defaults synchronize];
	}
}
*/
import "C"

import "unsafe"

// syncPlatformAppLocale 将应用语言偏好同步到当前 App 域的 NSUserDefaults AppleLanguages，
// 使 macOS AppKit 自动注入的顶栏菜单项（如编辑菜单的自动填充/听写/表情、窗口菜单的填充/居中/平铺）
// 随应用语言切换，而不污染全局 -g 域的 AppleLanguages。
func syncPlatformAppLocale(pref Preference) {
	code := appleLanguageOverride(pref)
	if code == "" {
		C.set_app_language_override(nil)
		return
	}
	cCode := C.CString(code)
	defer C.free(unsafe.Pointer(cCode))
	C.set_app_language_override(cCode)
}
