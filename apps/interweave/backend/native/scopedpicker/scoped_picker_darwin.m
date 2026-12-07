#import <AppKit/AppKit.h>
#import <Foundation/Foundation.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

extern void iwScopedOpenPanelDone(uintptr_t handle, const char **paths, int count);

static NSString *iw_normalized_file_path(NSURL *url) {
    if (url == nil || !url.isFileURL) {
        return nil;
    }
    NSURL *resolved = [url URLByResolvingSymlinksInPath];
    NSString *path = resolved.path ?: url.path;
    if (path.length == 0) {
        return nil;
    }
    while (path.length > 1 && [path hasSuffix:@"/"]) {
        path = [path substringToIndex:path.length - 1];
    }
    return [path precomposedStringWithCanonicalMapping];
}

static BOOL iw_path_strictly_inside(NSString *root, NSString *candidate) {
    if (root.length == 0 || candidate.length == 0) {
        return NO;
    }
    if ([candidate isEqualToString:root]) {
        return NO;
    }
    if ([root isEqualToString:@"/"]) {
        return [candidate hasPrefix:@"/"] && candidate.length > 1;
    }
    NSString *prefix = [root stringByAppendingString:@"/"];
    return [candidate hasPrefix:prefix];
}

static BOOL iw_path_same_or_inside(NSString *root, NSString *candidate) {
    if (root.length == 0 || candidate.length == 0) {
        return NO;
    }
    if ([candidate isEqualToString:root]) {
        return YES;
    }
    return iw_path_strictly_inside(root, candidate);
}

@interface IWScopedOpenPanelDelegate : NSObject <NSOpenSavePanelDelegate>
@property (nonatomic, copy) NSString *resolvedRoot;
@property (nonatomic, copy) NSURL *rootURL;
@property (nonatomic, copy) NSString *invalidMessage;
@property (nonatomic, assign) BOOL canChooseFiles;
@property (nonatomic, assign) BOOL canChooseDirs;
@property (nonatomic, assign) BOOL clampPending;
@end

@implementation IWScopedOpenPanelDelegate

- (void)dealloc {
    [_resolvedRoot release];
    [_rootURL release];
    [_invalidMessage release];
    [super dealloc];
}

- (BOOL)panel:(id)sender shouldEnableURL:(NSURL *)url {
    NSString *candidate = iw_normalized_file_path(url);
    if (!iw_path_strictly_inside(self.resolvedRoot, candidate)) {
        return NO;
    }

    BOOL isDir = NO;
    if (![[NSFileManager defaultManager] fileExistsAtPath:candidate isDirectory:&isDir]) {
        return NO;
    }
    // 选择纯文件模式时，子目录仍允许保持可用以便双击进入挑选下级文件；
    // NSOpenPanel 本身因 canChooseDirectories = NO 不会把目录当成最终选中文件。
    if (isDir) {
        return YES;
    }
    return self.canChooseFiles;
}

- (void)panel:(id)sender didChangeToDirectoryURL:(nullable NSURL *)url {
    if (url == nil || !url.isFileURL) {
        return;
    }
    NSString *candidate = iw_normalized_file_path(url);
    if (iw_path_same_or_inside(self.resolvedRoot, candidate)) {
        self.clampPending = NO;
        return;
    }
    if (self.clampPending) {
        return;
    }
    self.clampPending = YES;
    NSOpenPanel *panel = (NSOpenPanel *)sender;
    NSURL *targetURL = self.rootURL;
    dispatch_async(dispatch_get_main_queue(), ^{
        if (panel.visible) {
            [panel setDirectoryURL:targetURL];
        }
    });
}

- (BOOL)panel:(id)sender validateURL:(NSURL *)url error:(NSError **)outError {
    NSString *candidate = iw_normalized_file_path(url);
    BOOL valid = iw_path_strictly_inside(self.resolvedRoot, candidate);
    if (valid) {
        BOOL isDir = NO;
        if (![[NSFileManager defaultManager] fileExistsAtPath:candidate isDirectory:&isDir]) {
            valid = NO;
        } else if (isDir && !self.canChooseDirs) {
            valid = NO;
        } else if (!isDir && !self.canChooseFiles) {
            valid = NO;
        }
    }
    if (!valid && outError != NULL) {
        NSString *desc = self.invalidMessage.length > 0
            ? self.invalidMessage
            : @"Please choose an item inside the sync folder";
        *outError = [NSError errorWithDomain:@"com.greypan.interweave.picker"
                                        code:1
                                    userInfo:@{NSLocalizedDescriptionKey: desc}];
    }
    return valid;
}

@end

static void iw_deliver_panel_result(NSOpenPanel *panel, NSModalResponse response, uintptr_t handle) {
    if (response != NSModalResponseOK) {
        iwScopedOpenPanelDone(handle, NULL, 0);
        return;
    }
    NSArray<NSURL *> *urls = panel.URLs;
    int count = (int)urls.count;
    if (count == 0) {
        iwScopedOpenPanelDone(handle, NULL, 0);
        return;
    }
    const char **cPaths = (const char **)calloc((size_t)count, sizeof(const char *));
    if (!cPaths) {
        iwScopedOpenPanelDone(handle, NULL, 0);
        return;
    }
    int actual = 0;
    for (int i = 0; i < count; i++) {
        NSString *p = urls[(NSUInteger)i].path;
        if (p.length > 0) {
            cPaths[actual++] = strdup(p.UTF8String);
        }
    }
    iwScopedOpenPanelDone(handle, cPaths, actual);
    for (int i = 0; i < actual; i++) {
        free((void *)cPaths[i]);
    }
    free((void *)cPaths);
}

void iw_present_scoped_open_panel(
    void *parentWindow,
    const char *rootPath,
    const char *title,
    const char *message,
    const char *invalidMessage,
    int canChooseFiles,
    int canChooseDirs,
    uintptr_t handle
) {
    @autoreleasepool {
        NSString *nsRoot = rootPath ? [NSString stringWithUTF8String:rootPath] : nil;
        NSURL *rawRootURL = nsRoot.length > 0 ? [NSURL fileURLWithPath:nsRoot isDirectory:YES] : nil;
        NSString *resolvedRoot = iw_normalized_file_path(rawRootURL);
        if (rawRootURL == nil || resolvedRoot.length == 0) {
            iwScopedOpenPanelDone(handle, NULL, 0);
            return;
        }
        NSURL *rootURL = [NSURL fileURLWithPath:resolvedRoot isDirectory:YES];

        NSOpenPanel *panel = [NSOpenPanel openPanel];
        IWScopedOpenPanelDelegate *delegate = [[IWScopedOpenPanelDelegate alloc] init];
        delegate.resolvedRoot = resolvedRoot;
        delegate.rootURL = rootURL;
        delegate.canChooseFiles = canChooseFiles != 0;
        delegate.canChooseDirs = canChooseDirs != 0;
        delegate.invalidMessage = invalidMessage ? [NSString stringWithUTF8String:invalidMessage] : @"";

        [panel setDelegate:delegate];
        [panel setDirectoryURL:rootURL];
        [panel setCanChooseFiles:canChooseFiles != 0];
        [panel setCanChooseDirectories:canChooseDirs != 0];
        [panel setCanCreateDirectories:NO];
        [panel setAllowsMultipleSelection:YES];
        [panel setResolvesAliases:YES];
        [panel setTreatsFilePackagesAsDirectories:NO];
        if (title && title[0] != '\0') {
            [panel setTitle:[NSString stringWithUTF8String:title]];
        }
        if (message && message[0] != '\0') {
            [panel setMessage:[NSString stringWithUTF8String:message]];
        }

        void (^completion)(NSModalResponse) = ^(NSModalResponse response) {
            @autoreleasepool {
                [panel setDelegate:nil];
                [delegate release];
                iw_deliver_panel_result(panel, response, handle);
            }
        };

        NSWindow *nsWin = parentWindow ? (NSWindow *)parentWindow : nil;
        if (nsWin != nil) {
            [panel beginSheetModalForWindow:nsWin completionHandler:completion];
        } else {
            [panel beginWithCompletionHandler:completion];
        }
    }
}
