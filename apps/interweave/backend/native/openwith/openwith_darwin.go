//go:build darwin

package openwith

/*
#cgo CFLAGS: -x objective-c
#cgo LDFLAGS: -framework AppKit
#include <AppKit/AppKit.h>
#include <stdlib.h>

static char *copy_default_open_with(const char *target, int is_url) {
	@autoreleasepool {
		NSString *string = [NSString stringWithUTF8String:target];
		if (string == nil) {
			return NULL;
		}
		NSURL *url = is_url ? [NSURL URLWithString:string] : [NSURL fileURLWithPath:string];
		if (url == nil) {
			return NULL;
		}

		NSURL *application = [[NSWorkspace sharedWorkspace] URLForApplicationToOpenURL:url];
		if (application == nil) {
			return NULL;
		}
		NSString *name = [[NSFileManager defaultManager] displayNameAtPath:application.path];
		if ([name hasSuffix:@".app"]) {
			name = [name stringByDeletingPathExtension];
		}
		if (name.length == 0) {
			return NULL;
		}
		return strdup(name.UTF8String);
	}
}

// 菜单项前缀图标的渲染边长；128px 让 14–16px 的槽位在 Retina（2x/3x）下也能超采样出锐利边缘。
static const NSInteger copy_icon_edge = 128;

// 把一张 NSImage 重绘进 copy_icon_edge² 位图并编码为 PNG data URL；调用方负责 free。
// 离屏位图上下文不依赖主线程，Wails 服务调用线程即可安全执行。
// 未启用 ARC 的手动引用计数：bitmap rep 交给 autorelease（外层 autoreleasepool 负责回收），
// 绘制前记录并还原线程原有的 current context，避免把临时上下文留在调用线程上。
static char *copy_png_data_url_for_icon(NSImage *icon) {
	@autoreleasepool {
		if (icon == nil) {
			return NULL;
		}
		NSBitmapImageRep *rep = [[[NSBitmapImageRep alloc]
			initWithBitmapDataPlanes:nil
						  pixelsWide:(int)copy_icon_edge
						  pixelsHigh:(int)copy_icon_edge
					   bitsPerSample:8
					 samplesPerPixel:4
							hasAlpha:YES
							isPlanar:NO
					  colorSpaceName:NSCalibratedRGBColorSpace
						 bytesPerRow:0
						bitsPerPixel:0] autorelease];
		if (rep == nil) {
			return NULL;
		}
		NSGraphicsContext *context = [NSGraphicsContext graphicsContextWithBitmapImageRep:rep];
		if (context == nil) {
			return NULL;
		}
		NSGraphicsContext *previous = [NSGraphicsContext currentContext];
		[NSGraphicsContext setCurrentContext:context];
		// 高质量重采样：应用图标有 16→1024 的多档表示，超采样到 128 再缩到槽位才锐利。
		[context setImageInterpolation:NSImageInterpolationHigh];
		[icon drawInRect:NSMakeRect(0, 0, copy_icon_edge, copy_icon_edge)
				 fromRect:NSZeroRect
			   operation:NSCompositingOperationSourceOver
				fraction:1.0];
		[NSGraphicsContext setCurrentContext:previous];

		NSData *png = [rep representationUsingType:NSBitmapImageFileTypePNG properties:@{}];
		if (png == nil || png.length == 0) {
			return NULL;
		}
		NSString *dataURL = [NSString stringWithFormat:@"data:image/png;base64,%@",
														[png base64EncodedStringWithOptions:0]];
		if (dataURL.length == 0) {
			return NULL;
		}
		return strdup(dataURL.UTF8String);
	}
}

// 默认应用图标：与 copy_default_open_with 同一套系统关联解析，再取该应用的图标。
static char *copy_default_open_with_icon(const char *target, int is_url) {
	@autoreleasepool {
		NSString *string = [NSString stringWithUTF8String:target];
		if (string == nil) {
			return NULL;
		}
		NSURL *url = is_url ? [NSURL URLWithString:string] : [NSURL fileURLWithPath:string];
		if (url == nil) {
			return NULL;
		}
		NSURL *application = [[NSWorkspace sharedWorkspace] URLForApplicationToOpenURL:url];
		if (application == nil) {
			return NULL;
		}
		return copy_png_data_url_for_icon([[NSWorkspace sharedWorkspace] iconForFile:application.path]);
	}
}

// 访达图标：Finder 是固定系统路径，不依赖任何目标文件。
static char *copy_file_manager_icon() {
	@autoreleasepool {
		NSString *finder = @"/System/Library/CoreServices/Finder.app";
		if (![[NSFileManager defaultManager] fileExistsAtPath:finder]) {
			return NULL;
		}
		return copy_png_data_url_for_icon([[NSWorkspace sharedWorkspace] iconForFile:finder]);
	}
}
*/
import "C"

import (
	"context"
	"fmt"
	"unsafe"
)

func defaultOpenWithName(_ context.Context, target string, isURL bool) (string, error) {
	cTarget := C.CString(target)
	defer C.free(unsafe.Pointer(cTarget))

	isURLFlag := C.int(0)
	if isURL {
		isURLFlag = 1
	}
	result := C.copy_default_open_with(cTarget, isURLFlag)
	if result == nil {
		return "", fmt.Errorf("resolve the default application for %q", target)
	}
	defer C.free(unsafe.Pointer(result))
	return C.GoString(result), nil
}

func defaultOpenWithIcon(_ context.Context, target string, isURL bool) (string, error) {
	cTarget := C.CString(target)
	defer C.free(unsafe.Pointer(cTarget))

	isURLFlag := C.int(0)
	if isURL {
		isURLFlag = 1
	}
	result := C.copy_default_open_with_icon(cTarget, isURLFlag)
	if result == nil {
		return "", fmt.Errorf("resolve the default application icon for %q", target)
	}
	defer C.free(unsafe.Pointer(result))
	return C.GoString(result), nil
}

func fileManagerIcon(_ context.Context) (string, error) {
	result := C.copy_file_manager_icon()
	if result == nil {
		return "", fmt.Errorf("resolve the file manager icon")
	}
	defer C.free(unsafe.Pointer(result))
	return C.GoString(result), nil
}
