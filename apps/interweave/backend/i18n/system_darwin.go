//go:build darwin

package i18n

/*
#cgo CFLAGS: -x objective-c
#cgo LDFLAGS: -framework CoreFoundation -framework Foundation
#include <CoreFoundation/CoreFoundation.h>
#include <Foundation/Foundation.h>
#include <stdlib.h>
#include <string.h>

static char *copy_global_apple_language(void) {
	@autoreleasepool {
		CFPreferencesSynchronize(
			kCFPreferencesAnyApplication,
			kCFPreferencesCurrentUser,
			kCFPreferencesAnyHost
		);
		CFPropertyListRef value = CFPreferencesCopyValue(
			CFSTR("AppleLanguages"),
			kCFPreferencesAnyApplication,
			kCFPreferencesCurrentUser,
			kCFPreferencesAnyHost
		);
		if (value == NULL) {
			return NULL;
		}
		char *result = NULL;
		if (CFGetTypeID(value) == CFArrayGetTypeID()) {
			CFArrayRef langs = (CFArrayRef)value;
			if (CFArrayGetCount(langs) > 0) {
				CFTypeRef first = CFArrayGetValueAtIndex(langs, 0);
				if (first != NULL && CFGetTypeID(first) == CFStringGetTypeID()) {
					const char *utf8 = [(NSString *)first UTF8String];
					if (utf8 != NULL && utf8[0] != '\0') {
						result = strdup(utf8);
					}
				}
			}
		}
		CFRelease(value);
		return result;
	}
}
*/
import "C"

import (
	"os"
	"unsafe"
)

func readGlobalAppleLanguage() string {
	cStr := C.copy_global_apple_language()
	if cStr == nil {
		return ""
	}
	defer C.free(unsafe.Pointer(cStr))
	return C.GoString(cStr)
}

func detectSystemLocale() string {
	return detectDarwinLocale(readGlobalAppleLanguage, os.Getenv)
}
