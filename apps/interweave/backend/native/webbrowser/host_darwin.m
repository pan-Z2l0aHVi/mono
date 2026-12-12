//go:build darwin && cgo

#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>
#import <math.h>
#import <stdlib.h>
#import <string.h>

#import "host_darwin.h"

extern bool goDarwinIsAllowedURL(uintptr_t hostID, const char *rawURL, bool allowAboutBlank);
extern void goDarwinOnNavigationChanged(uintptr_t hostID, const char *tabID, const char *rawURL, bool isSecure, bool canGoBack, bool canGoForward);
extern void goDarwinOnTitleChanged(uintptr_t hostID, const char *tabID, const char *title);
extern void goDarwinOnProgressChanged(uintptr_t hostID, const char *tabID, double progress, bool loading);
extern void goDarwinOnLoadError(uintptr_t hostID, const char *tabID, int code, const char *message, const char *failedURL, bool recoverable);
extern char *goDarwinAllocPopupTabID(uintptr_t hostID, const char *sourceTabID, const char *targetURL);
extern void goDarwinOnDownloadBlocked(uintptr_t hostID, const char *tabID, const char *targetURL, const char *filename);
extern void goDarwinOnShortcut(uintptr_t hostID, const char *action);

static WKProcessPool *iwSharedProcessPool(void) {
    static WKProcessPool *pool = nil;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        pool = [[WKProcessPool alloc] init];
    });
    return pool;
}

@interface IWChildWebView : WKWebView
@property (nonatomic, assign) uintptr_t hostID;
@property (nonatomic, copy) NSString *tabID;
@end

@implementation IWChildWebView

- (BOOL)performKeyEquivalent:(NSEvent *)event {
    if (event.type != NSEventTypeKeyDown) {
        return [super performKeyEquivalent:event];
    }

    NSEventModifierFlags flags = event.modifierFlags & NSEventModifierFlagDeviceIndependentFlagsMask;
    NSString *chars = event.charactersIgnoringModifiers ?: @"";
    NSString *lower = [chars lowercaseString];
    unsigned short keyCode = event.keyCode;

    BOOL cmdOnly = (flags & (NSEventModifierFlagCommand | NSEventModifierFlagControl | NSEventModifierFlagOption | NSEventModifierFlagShift)) == NSEventModifierFlagCommand;
    BOOL cmdShift = (flags & (NSEventModifierFlagCommand | NSEventModifierFlagControl | NSEventModifierFlagOption | NSEventModifierFlagShift)) == (NSEventModifierFlagCommand | NSEventModifierFlagShift);
    BOOL ctrlOnly = (flags & (NSEventModifierFlagCommand | NSEventModifierFlagControl | NSEventModifierFlagOption | NSEventModifierFlagShift)) == NSEventModifierFlagControl;
    BOOL ctrlShift = (flags & (NSEventModifierFlagCommand | NSEventModifierFlagControl | NSEventModifierFlagOption | NSEventModifierFlagShift)) == (NSEventModifierFlagControl | NSEventModifierFlagShift);

    if (cmdOnly) {
        if ([lower isEqualToString:@"w"]) {
            goDarwinOnShortcut(self.hostID, "close_tab");
            return YES;
        }
        if ([lower isEqualToString:@"r"]) {
            goDarwinOnShortcut(self.hostID, "reload");
            return YES;
        }
        if ([chars isEqualToString:@"["]) {
            goDarwinOnShortcut(self.hostID, "go_back");
            return YES;
        }
        if ([chars isEqualToString:@"]"]) {
            goDarwinOnShortcut(self.hostID, "go_forward");
            return YES;
        }
        if ([lower isEqualToString:@"l"]) {
            goDarwinOnShortcut(self.hostID, "copy_url");
            return YES;
        }
        if ([chars isEqualToString:@"="] || [chars isEqualToString:@"+"]) {
            goDarwinOnShortcut(self.hostID, "zoom_in");
            return YES;
        }
        if ([chars isEqualToString:@"-"]) {
            goDarwinOnShortcut(self.hostID, "zoom_out");
            return YES;
        }
        if ([chars isEqualToString:@"0"]) {
            goDarwinOnShortcut(self.hostID, "zoom_reset");
            return YES;
        }
    }

    if (cmdShift) {
        if ([chars isEqualToString:@"["] || [chars isEqualToString:@"{"]) {
            goDarwinOnShortcut(self.hostID, "prev_tab");
            return YES;
        }
        if ([chars isEqualToString:@"]"] || [chars isEqualToString:@"}"]) {
            goDarwinOnShortcut(self.hostID, "next_tab");
            return YES;
        }
        if ([chars isEqualToString:@"="] || [chars isEqualToString:@"+"]) {
            goDarwinOnShortcut(self.hostID, "zoom_in");
            return YES;
        }
    }

    if (keyCode == 48) { // Tab key
        if (ctrlOnly) {
            goDarwinOnShortcut(self.hostID, "next_tab");
            return YES;
        }
        if (ctrlShift) {
            goDarwinOnShortcut(self.hostID, "prev_tab");
            return YES;
        }
    }

    return [super performKeyEquivalent:event];
}

@end

@interface IWDarwinHost : NSObject <WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate>
@property (nonatomic, assign) uintptr_t hostID;
@property (nonatomic, weak) NSWindow *previewWindow;
@property (nonatomic, strong) NSView *childContainer;
@property (nonatomic, strong) NSLayoutConstraint *topConstraint;
@property (nonatomic, strong) WKWebsiteDataStore *dataStore;
@property (nonatomic, strong) NSMutableDictionary<NSString *, IWChildWebView *> *tabs;
@property (nonatomic, copy) NSString *activeTabID;
@property (nonatomic, assign) BOOL darkAppearance;
@property (nonatomic, assign) BOOL devToolsEnabled;
@end

static void *kIWKVOContext = &kIWKVOContext;

static NSArray<NSString *> *iwObservedKeyPaths(void) {
    return @[
        @"estimatedProgress",
        @"loading",
        @"title",
        @"URL",
        @"canGoBack",
        @"canGoForward",
        @"hasOnlySecureContent"
    ];
}

static NSColor *iwBackgroundColorForAppearance(BOOL dark) {
    if (dark) {
        return [NSColor colorWithSRGBRed:0.09 green:0.09 blue:0.10 alpha:1.0];
    }
    return [NSColor colorWithSRGBRed:0.99 green:0.99 blue:0.99 alpha:1.0];
}

static BOOL iwIsAttachmentDisposition(NSURLResponse *response) {
    if (![response isKindOfClass:[NSHTTPURLResponse class]]) {
        return NO;
    }
    NSHTTPURLResponse *httpResp = (NSHTTPURLResponse *)response;
    NSDictionary *headers = httpResp.allHeaderFields;
    for (id key in headers) {
        if ([key isKindOfClass:[NSString class]] && [(NSString *)key caseInsensitiveCompare:@"Content-Disposition"] == NSOrderedSame) {
            id val = headers[key];
            if ([val isKindOfClass:[NSString class]]) {
                NSString *lower = [[(NSString *)val stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]] lowercaseString];
                if ([lower hasPrefix:@"attachment"]) {
                    return YES;
                }
            }
        }
    }
    return NO;
}

@implementation IWDarwinHost

- (instancetype)initWithHostID:(uintptr_t)hostID
                 previewWindow:(NSWindow *)previewWindow
                 dataStoreUUID:(NSString *)uuidStr
                   topInsetDIP:(int)topInsetDIP
                darkAppearance:(BOOL)darkAppearance
               devToolsEnabled:(BOOL)devToolsEnabled {
    self = [super init];
    if (!self) {
        return nil;
    }
    _hostID = hostID;
    _previewWindow = previewWindow;
    _tabs = [NSMutableDictionary dictionary];
    _darkAppearance = darkAppearance;
    _devToolsEnabled = devToolsEnabled;

    // 独立持久化 WKWebsiteDataStore（macOS 14+ 支持固定 UUID 隔离目录）
    if (@available(macOS 14.0, *)) {
        if (uuidStr.length > 0) {
            NSUUID *nsUUID = [[NSUUID alloc] initWithUUIDString:uuidStr];
            if (nsUUID != nil) {
                _dataStore = [WKWebsiteDataStore dataStoreForIdentifier:nsUUID];
            }
        }
    }
    if (_dataStore == nil) {
        _dataStore = [WKWebsiteDataStore defaultDataStore];
    }

    NSView *contentView = previewWindow.contentView;
    if (contentView == nil) {
        return nil;
    }

    previewWindow.collectionBehavior |= NSWindowCollectionBehaviorMoveToActiveSpace;

    NSView *container = [[NSView alloc] initWithFrame:NSZeroRect];
    container.translatesAutoresizingMaskIntoConstraints = NO;
    container.wantsLayer = YES;
    container.layer.backgroundColor = iwBackgroundColorForAppearance(darkAppearance).CGColor;
    [contentView addSubview:container positioned:NSWindowAbove relativeTo:nil];

    NSLayoutConstraint *topC = [container.topAnchor constraintEqualToAnchor:contentView.topAnchor constant:(CGFloat)topInsetDIP];
    [NSLayoutConstraint activateConstraints:@[
        topC,
        [container.leadingAnchor constraintEqualToAnchor:contentView.leadingAnchor],
        [container.trailingAnchor constraintEqualToAnchor:contentView.trailingAnchor],
        [container.bottomAnchor constraintEqualToAnchor:contentView.bottomAnchor]
    ]];

    _childContainer = container;
    _topConstraint = topC;
    return self;
}

- (WKWebViewConfiguration *)makeConfiguration {
    WKWebViewConfiguration *cfg = [[WKWebViewConfiguration alloc] init];
    cfg.processPool = iwSharedProcessPool();
    cfg.websiteDataStore = self.dataStore;
    cfg.suppressesIncrementalRendering = NO;
    cfg.preferences.javaScriptCanOpenWindowsAutomatically = YES;
    if (self.devToolsEnabled) {
        @try {
            [cfg.preferences setValue:@YES forKey:@"developerExtrasEnabled"];
        } @catch (NSException *ignored) {
        }
    }
    return cfg;
}

- (IWChildWebView *)attachWebViewWithTabID:(NSString *)tabID config:(WKWebViewConfiguration *)cfg {
    IWChildWebView *wv = [[IWChildWebView alloc] initWithFrame:self.childContainer.bounds configuration:cfg];
    wv.hostID = self.hostID;
    wv.tabID = tabID;
    wv.translatesAutoresizingMaskIntoConstraints = NO;
    wv.navigationDelegate = self;
    wv.UIDelegate = self;
    wv.allowsBackForwardNavigationGestures = YES;
    if (@available(macOS 12.0, *)) {
        wv.underPageBackgroundColor = iwBackgroundColorForAppearance(self.darkAppearance);
    }
    wv.hidden = YES;

    [self.childContainer addSubview:wv];
    [NSLayoutConstraint activateConstraints:@[
        [wv.topAnchor constraintEqualToAnchor:self.childContainer.topAnchor],
        [wv.leadingAnchor constraintEqualToAnchor:self.childContainer.leadingAnchor],
        [wv.trailingAnchor constraintEqualToAnchor:self.childContainer.trailingAnchor],
        [wv.bottomAnchor constraintEqualToAnchor:self.childContainer.bottomAnchor]
    ]];

    for (NSString *kp in iwObservedKeyPaths()) {
        [wv addObserver:self forKeyPath:kp options:NSKeyValueObservingOptionNew context:kIWKVOContext];
    }

    self.tabs[tabID] = wv;
    return wv;
}

- (BOOL)createTab:(NSString *)tabID initialURL:(NSString *)urlStr {
    if (tabID.length == 0) {
        return NO;
    }
    [self closeTab:tabID];
    IWChildWebView *wv = [self attachWebViewWithTabID:tabID config:[self makeConfiguration]];
    if (urlStr.length > 0) {
        NSURL *url = [NSURL URLWithString:urlStr];
        if (url != nil) {
            [wv loadRequest:[NSURLRequest requestWithURL:url]];
        }
    }
    return YES;
}

- (void)activateTab:(NSString *)tabID {
    self.activeTabID = tabID;
    for (NSString *key in self.tabs) {
        IWChildWebView *wv = self.tabs[key];
        BOOL isActive = [key isEqualToString:tabID];
        wv.hidden = !isActive;
        if (isActive && self.previewWindow != nil) {
            [self.previewWindow makeFirstResponder:wv];
        }
    }
}

- (void)closeTab:(NSString *)tabID {
    IWChildWebView *wv = self.tabs[tabID];
    if (wv == nil) {
        return;
    }
    [self.tabs removeObjectForKey:tabID];
    [wv stopLoading];
    [wv loadHTMLString:@"" baseURL:nil];
    for (NSString *kp in iwObservedKeyPaths()) {
        @try {
            [wv removeObserver:self forKeyPath:kp context:kIWKVOContext];
        } @catch (NSException *ignored) {
        }
    }
    wv.navigationDelegate = nil;
    wv.UIDelegate = nil;
    [wv removeFromSuperview];
    if ([self.activeTabID isEqualToString:tabID]) {
        self.activeTabID = nil;
    }
}

- (void)closeAllTabs {
    NSArray<NSString *> *keys = [self.tabs.allKeys copy];
    for (NSString *tabID in keys) {
        [self closeTab:tabID];
    }
}

- (void)setDarkAppearance:(BOOL)dark {
    _darkAppearance = dark;
    NSColor *bg = iwBackgroundColorForAppearance(dark);
    self.childContainer.layer.backgroundColor = bg.CGColor;
    if (@available(macOS 12.0, *)) {
        for (IWChildWebView *wv in self.tabs.allValues) {
            wv.underPageBackgroundColor = bg;
        }
    }
}

- (void)adjustZoomForTab:(NSString *)tabID delta:(int)delta {
    IWChildWebView *wv = self.tabs[tabID];
    if (wv == nil) {
        return;
    }
    CGFloat current = wv.pageZoom;
    if (current <= 0) {
        current = 1.0;
    }
    CGFloat next = 1.0;
    if (delta > 0) {
        next = fmin(3.0, current + 0.1);
    } else if (delta < 0) {
        next = fmax(0.5, current - 0.1);
    }
    wv.pageZoom = next;
}

- (void)destroy {
    [self closeAllTabs];
    [self.childContainer removeFromSuperview];
    self.childContainer = nil;
    self.topConstraint = nil;
}

#pragma mark - KVO

- (void)observeValueForKeyPath:(NSString *)keyPath
                      ofObject:(id)object
                        change:(NSDictionary<NSKeyValueChangeKey, id> *)change
                       context:(void *)context {
    if (context != kIWKVOContext || ![object isKindOfClass:[IWChildWebView class]]) {
        [super observeValueForKeyPath:keyPath ofObject:object change:change context:context];
        return;
    }
    IWChildWebView *wv = (IWChildWebView *)object;
    const char *tabID = wv.tabID.UTF8String;
    if (tabID == NULL) {
        return;
    }
    if ([keyPath isEqualToString:@"estimatedProgress"] || [keyPath isEqualToString:@"loading"]) {
        goDarwinOnProgressChanged(self.hostID, tabID, wv.estimatedProgress, wv.isLoading);
    } else if ([keyPath isEqualToString:@"title"]) {
        const char *title = (wv.title ?: @"").UTF8String;
        goDarwinOnTitleChanged(self.hostID, tabID, title);
    } else if ([keyPath isEqualToString:@"URL"] ||
               [keyPath isEqualToString:@"canGoBack"] ||
               [keyPath isEqualToString:@"canGoForward"] ||
               [keyPath isEqualToString:@"hasOnlySecureContent"]) {
        const char *urlStr = (wv.URL.absoluteString ?: @"").UTF8String;
        goDarwinOnNavigationChanged(self.hostID, tabID, urlStr, wv.hasOnlySecureContent, wv.canGoBack, wv.canGoForward);
    }
}

#pragma mark - WKNavigationDelegate

- (void)webView:(WKWebView *)webView
decidePolicyForNavigationAction:(WKNavigationAction *)navigationAction
decisionHandler:(void (^)(WKNavigationActionPolicy))decisionHandler {
    IWChildWebView *wv = [webView isKindOfClass:[IWChildWebView class]] ? (IWChildWebView *)webView : nil;
    NSString *urlStr = navigationAction.request.URL.absoluteString ?: @"";

    if (@available(macOS 11.3, *)) {
        if (navigationAction.shouldPerformDownload) {
            if (wv != nil) {
                goDarwinOnDownloadBlocked(self.hostID, wv.tabID.UTF8String, urlStr.UTF8String, "");
            }
            decisionHandler(WKNavigationActionPolicyCancel);
            return;
        }
    }

    if (navigationAction.targetFrame == nil || navigationAction.targetFrame.isMainFrame) {
        if (!goDarwinIsAllowedURL(self.hostID, urlStr.UTF8String, true)) {
            decisionHandler(WKNavigationActionPolicyCancel);
            return;
        }
    }
    decisionHandler(WKNavigationActionPolicyAllow);
}

- (void)webView:(WKWebView *)webView
decidePolicyForNavigationResponse:(WKNavigationResponse *)navigationResponse
decisionHandler:(void (^)(WKNavigationResponsePolicy))decisionHandler {
    IWChildWebView *wv = [webView isKindOfClass:[IWChildWebView class]] ? (IWChildWebView *)webView : nil;
    if (navigationResponse.isForMainFrame) {
        if (!navigationResponse.canShowMIMEType || iwIsAttachmentDisposition(navigationResponse.response)) {
            NSString *urlStr = navigationResponse.response.URL.absoluteString ?: @"";
            NSString *filename = navigationResponse.response.suggestedFilename ?: @"";
            if (wv != nil) {
                goDarwinOnDownloadBlocked(self.hostID, wv.tabID.UTF8String, urlStr.UTF8String, filename.UTF8String);
            }
            decisionHandler(WKNavigationResponsePolicyCancel);
            return;
        }
    }
    decisionHandler(WKNavigationResponsePolicyAllow);
}

- (void)webView:(WKWebView *)webView
navigationAction:(WKNavigationAction *)navigationAction
didBecomeDownload:(WKDownload *)download API_AVAILABLE(macos(11.3)) {
    download.delegate = self;
    IWChildWebView *wv = [webView isKindOfClass:[IWChildWebView class]] ? (IWChildWebView *)webView : nil;
    NSString *urlStr = navigationAction.request.URL.absoluteString ?: @"";
    if (wv != nil) {
        goDarwinOnDownloadBlocked(self.hostID, wv.tabID.UTF8String, urlStr.UTF8String, "");
    }
    [download cancel:nil];
}

- (void)webView:(WKWebView *)webView
navigationResponse:(WKNavigationResponse *)navigationResponse
didBecomeDownload:(WKDownload *)download API_AVAILABLE(macos(11.3)) {
    download.delegate = self;
    IWChildWebView *wv = [webView isKindOfClass:[IWChildWebView class]] ? (IWChildWebView *)webView : nil;
    NSString *urlStr = navigationResponse.response.URL.absoluteString ?: @"";
    NSString *filename = navigationResponse.response.suggestedFilename ?: @"";
    if (wv != nil) {
        goDarwinOnDownloadBlocked(self.hostID, wv.tabID.UTF8String, urlStr.UTF8String, filename.UTF8String);
    }
    [download cancel:nil];
}

- (void)download:(WKDownload *)download
decideDestinationUsingResponse:(NSURLResponse *)response
suggestedFilename:(NSString *)suggestedFilename
completionHandler:(void (^)(NSURL * _Nullable))completionHandler API_AVAILABLE(macos(11.3)) {
    completionHandler(nil);
}

- (void)webView:(WKWebView *)webView didFailProvisionalNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    [self reportNavigationError:webView error:error];
}

- (void)webView:(WKWebView *)webView didFailNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    [self reportNavigationError:webView error:error];
}

- (void)reportNavigationError:(WKWebView *)webView error:(NSError *)error {
    if (error == nil) {
        return;
    }
    if ([error.domain isEqualToString:NSURLErrorDomain] && error.code == NSURLErrorCancelled) {
        return;
    }
    // WebKit frame load interrupted by policy change (e.g. download cancelled)
    if ([error.domain isEqualToString:@"WebKitErrorDomain"] && error.code == 102) {
        return;
    }
    IWChildWebView *wv = [webView isKindOfClass:[IWChildWebView class]] ? (IWChildWebView *)webView : nil;
    if (wv == nil) {
        return;
    }
    NSString *failedURL = error.userInfo[NSURLErrorFailingURLStringErrorKey] ?: (wv.URL.absoluteString ?: @"");
    NSString *msg = error.localizedDescription ?: @"Failed to load page";
    goDarwinOnLoadError(self.hostID, wv.tabID.UTF8String, (int)error.code, msg.UTF8String, failedURL.UTF8String, true);
}

- (void)webViewWebContentProcessDidTerminate:(WKWebView *)webView {
    IWChildWebView *wv = [webView isKindOfClass:[IWChildWebView class]] ? (IWChildWebView *)webView : nil;
    if (wv == nil) {
        return;
    }
    NSString *failedURL = wv.URL.absoluteString ?: @"";
    goDarwinOnLoadError(self.hostID, wv.tabID.UTF8String, -1, "Web content process terminated", failedURL.UTF8String, true);
}

#pragma mark - WKUIDelegate

- (WKWebView *)webView:(WKWebView *)webView
createWebViewWithConfiguration:(WKWebViewConfiguration *)configuration
   forNavigationAction:(WKNavigationAction *)navigationAction
        windowFeatures:(WKWindowFeatures *)windowFeatures {
    IWChildWebView *src = [webView isKindOfClass:[IWChildWebView class]] ? (IWChildWebView *)webView : nil;
    NSString *urlStr = navigationAction.request.URL.absoluteString ?: @"";
    if (!goDarwinIsAllowedURL(self.hostID, urlStr.UTF8String, true)) {
        return nil;
    }
    const char *srcID = src != nil ? src.tabID.UTF8String : "";
    char *allocatedTabID = goDarwinAllocPopupTabID(self.hostID, srcID, urlStr.UTF8String);
    if (allocatedTabID == NULL) {
        return nil;
    }
    NSString *newTabID = [NSString stringWithUTF8String:allocatedTabID];
    free(allocatedTabID);
    if (newTabID.length == 0) {
        return nil;
    }

    configuration.suppressesIncrementalRendering = NO;
    IWChildWebView *popup = [self attachWebViewWithTabID:newTabID config:configuration];
    [self activateTab:newTabID];
    return popup;
}

- (void)webView:(WKWebView *)webView
runJavaScriptAlertPanelWithMessage:(NSString *)message
initiatedByFrame:(WKFrameInfo *)frame
completionHandler:(void (^)(void))completionHandler {
    NSAlert *alert = [[NSAlert alloc] init];
    alert.messageText = frame.securityOrigin.host.length > 0 ? frame.securityOrigin.host : @"Interweave";
    alert.informativeText = message ?: @"";
    [alert addButtonWithTitle:@"OK"];
    if (self.previewWindow != nil) {
        [alert beginSheetModalForWindow:self.previewWindow completionHandler:^(NSModalResponse returnCode) {
            completionHandler();
        }];
    } else {
        [alert runModal];
        completionHandler();
    }
}

- (void)webView:(WKWebView *)webView
runJavaScriptConfirmPanelWithMessage:(NSString *)message
initiatedByFrame:(WKFrameInfo *)frame
completionHandler:(void (^)(BOOL))completionHandler {
    NSAlert *alert = [[NSAlert alloc] init];
    alert.messageText = frame.securityOrigin.host.length > 0 ? frame.securityOrigin.host : @"Interweave";
    alert.informativeText = message ?: @"";
    [alert addButtonWithTitle:@"OK"];
    [alert addButtonWithTitle:@"Cancel"];
    if (self.previewWindow != nil) {
        [alert beginSheetModalForWindow:self.previewWindow completionHandler:^(NSModalResponse returnCode) {
            completionHandler(returnCode == NSAlertFirstButtonReturn);
        }];
    } else {
        NSModalResponse resp = [alert runModal];
        completionHandler(resp == NSAlertFirstButtonReturn);
    }
}

- (void)webView:(WKWebView *)webView
runJavaScriptTextInputPanelWithPrompt:(NSString *)prompt
defaultText:(NSString *)defaultText
initiatedByFrame:(WKFrameInfo *)frame
completionHandler:(void (^)(NSString * _Nullable))completionHandler {
    NSAlert *alert = [[NSAlert alloc] init];
    alert.messageText = frame.securityOrigin.host.length > 0 ? frame.securityOrigin.host : @"Interweave";
    alert.informativeText = prompt ?: @"";
    [alert addButtonWithTitle:@"OK"];
    [alert addButtonWithTitle:@"Cancel"];

    NSTextField *input = [[NSTextField alloc] initWithFrame:NSMakeRect(0, 0, 260, 24)];
    input.stringValue = defaultText ?: @"";
    alert.accessoryView = input;

    if (self.previewWindow != nil) {
        [alert beginSheetModalForWindow:self.previewWindow completionHandler:^(NSModalResponse returnCode) {
            completionHandler(returnCode == NSAlertFirstButtonReturn ? input.stringValue : nil);
        }];
    } else {
        NSModalResponse resp = [alert runModal];
        completionHandler(resp == NSAlertFirstButtonReturn ? input.stringValue : nil);
    }
}

- (void)webView:(WKWebView *)webView
requestMediaCapturePermissionForOrigin:(WKSecurityOrigin *)origin
initiatedByFrame:(WKFrameInfo *)frame
type:(WKMediaCaptureType)type
decisionHandler:(void (^)(WKPermissionDecision))decisionHandler API_AVAILABLE(macos(12.0)) {
    NSDictionary *info = [[NSBundle mainBundle] infoDictionary];
    BOOL hasCameraDesc = [info[@"NSCameraUsageDescription"] isKindOfClass:[NSString class]] && [(NSString *)info[@"NSCameraUsageDescription"] length] > 0;
    BOOL hasMicDesc = [info[@"NSMicrophoneUsageDescription"] isKindOfClass:[NSString class]] && [(NSString *)info[@"NSMicrophoneUsageDescription"] length] > 0;

    if ((type == WKMediaCaptureTypeCamera && !hasCameraDesc) ||
        (type == WKMediaCaptureTypeMicrophone && !hasMicDesc) ||
        (type == WKMediaCaptureTypeCameraAndMicrophone && (!hasCameraDesc || !hasMicDesc))) {
        decisionHandler(WKPermissionDecisionDeny);
        return;
    }
    decisionHandler(WKPermissionDecisionPrompt);
}

@end

#pragma mark - C Bridge Entrypoints

void *iw_wb_host_create(
    uintptr_t host_id,
    void *preview_ns_window,
    const char *data_store_uuid,
    int top_inset_dip,
    bool dark_appearance,
    bool dev_tools_enabled
) {
    if (preview_ns_window == NULL) {
        return NULL;
    }
    NSWindow *previewWin = (__bridge NSWindow *)preview_ns_window;
    NSString *uuidStr = data_store_uuid != NULL ? [NSString stringWithUTF8String:data_store_uuid] : @"";
    IWDarwinHost *host = [[IWDarwinHost alloc] initWithHostID:host_id
                                                previewWindow:previewWin
                                                dataStoreUUID:uuidStr
                                                  topInsetDIP:top_inset_dip
                                               darkAppearance:dark_appearance
                                              devToolsEnabled:dev_tools_enabled];
    if (host == nil) {
        return NULL;
    }
    return (void *)CFBridgingRetain(host);
}

bool iw_wb_host_sync_bounds(
    void *host_ptr,
    void *main_ns_window,
    int inset_dip,
    int min_w,
    int min_h
) {
    if (host_ptr == NULL || main_ns_window == NULL) {
        return false;
    }
    IWDarwinHost *host = (__bridge IWDarwinHost *)host_ptr;
    NSWindow *previewWin = host.previewWindow;
    NSWindow *mainWin = (__bridge NSWindow *)main_ns_window;
    if (previewWin == nil || mainWin == nil) {
        return false;
    }

    NSRect parentFrame = mainWin.frame;
    if (parentFrame.size.width <= 0 || parentFrame.size.height <= 0) {
        return false;
    }

    CGFloat inset = (CGFloat)(inset_dip > 0 ? inset_dip : 0);
    CGFloat minWidth = (CGFloat)(min_w > 0 ? min_w : 360);
    CGFloat minHeight = (CGFloat)(min_h > 0 ? min_h : 320);

    CGFloat targetW = parentFrame.size.width - 2.0 * inset;
    if (targetW < minWidth) {
        targetW = fmin(parentFrame.size.width, minWidth);
    }
    CGFloat targetH = parentFrame.size.height - 2.0 * inset;
    if (targetH < minHeight) {
        targetH = fmin(parentFrame.size.height, minHeight);
    }

    CGFloat targetX = parentFrame.origin.x + floor((parentFrame.size.width - targetW) / 2.0);
    CGFloat targetY = parentFrame.origin.y + floor((parentFrame.size.height - targetH) / 2.0);

    NSScreen *screen = mainWin.screen ?: [NSScreen mainScreen];
    if (screen != nil) {
        NSRect visible = screen.visibleFrame;
        if (targetW > visible.size.width) {
            targetW = visible.size.width;
        }
        if (targetH > visible.size.height) {
            targetH = visible.size.height;
        }
        if (targetX < visible.origin.x) {
            targetX = visible.origin.x;
        } else if (targetX + targetW > visible.origin.x + visible.size.width) {
            targetX = visible.origin.x + visible.size.width - targetW;
        }
        if (targetY < visible.origin.y) {
            targetY = visible.origin.y;
        } else if (targetY + targetH > visible.origin.y + visible.size.height) {
            targetY = visible.origin.y + visible.size.height - targetH;
        }
    }

    NSRect targetRect = NSMakeRect(targetX, targetY, targetW, targetH);
    [previewWin setFrame:targetRect display:YES animate:NO];
    return true;
}

void iw_wb_host_set_top_inset(void *host_ptr, int top_inset_dip) {
    if (host_ptr == NULL) {
        return;
    }
    IWDarwinHost *host = (__bridge IWDarwinHost *)host_ptr;
    host.topConstraint.constant = (CGFloat)top_inset_dip;
}

void iw_wb_host_set_dark_appearance(void *host_ptr, bool dark) {
    if (host_ptr == NULL) {
        return;
    }
    IWDarwinHost *host = (__bridge IWDarwinHost *)host_ptr;
    [host setDarkAppearance:dark];
}

void iw_wb_host_set_content_visible(void *host_ptr, bool visible) {
    if (host_ptr == NULL) {
        return;
    }
    IWDarwinHost *host = (__bridge IWDarwinHost *)host_ptr;
    host.childContainer.hidden = !visible;
}

bool iw_wb_host_create_tab(void *host_ptr, const char *tab_id, const char *initial_url) {
    if (host_ptr == NULL || tab_id == NULL) {
        return false;
    }
    IWDarwinHost *host = (__bridge IWDarwinHost *)host_ptr;
    NSString *tid = [NSString stringWithUTF8String:tab_id];
    NSString *url = initial_url != NULL ? [NSString stringWithUTF8String:initial_url] : @"";
    return [host createTab:tid initialURL:url];
}

void iw_wb_host_activate_tab(void *host_ptr, const char *tab_id) {
    if (host_ptr == NULL || tab_id == NULL) {
        return;
    }
    IWDarwinHost *host = (__bridge IWDarwinHost *)host_ptr;
    [host activateTab:[NSString stringWithUTF8String:tab_id]];
}

void iw_wb_host_close_tab(void *host_ptr, const char *tab_id) {
    if (host_ptr == NULL || tab_id == NULL) {
        return;
    }
    IWDarwinHost *host = (__bridge IWDarwinHost *)host_ptr;
    [host closeTab:[NSString stringWithUTF8String:tab_id]];
}

void iw_wb_host_close_all_tabs(void *host_ptr) {
    if (host_ptr == NULL) {
        return;
    }
    IWDarwinHost *host = (__bridge IWDarwinHost *)host_ptr;
    [host closeAllTabs];
}

void iw_wb_host_navigate(void *host_ptr, const char *tab_id, const char *target_url) {
    if (host_ptr == NULL || tab_id == NULL || target_url == NULL) {
        return;
    }
    IWDarwinHost *host = (__bridge IWDarwinHost *)host_ptr;
    IWChildWebView *wv = host.tabs[[NSString stringWithUTF8String:tab_id]];
    if (wv == nil) {
        return;
    }
    NSURL *url = [NSURL URLWithString:[NSString stringWithUTF8String:target_url]];
    if (url != nil) {
        [wv loadRequest:[NSURLRequest requestWithURL:url]];
    }
}

void iw_wb_host_go_back(void *host_ptr, const char *tab_id) {
    if (host_ptr == NULL || tab_id == NULL) {
        return;
    }
    IWDarwinHost *host = (__bridge IWDarwinHost *)host_ptr;
    IWChildWebView *wv = host.tabs[[NSString stringWithUTF8String:tab_id]];
    if (wv != nil && wv.canGoBack) {
        [wv goBack];
    }
}

void iw_wb_host_go_forward(void *host_ptr, const char *tab_id) {
    if (host_ptr == NULL || tab_id == NULL) {
        return;
    }
    IWDarwinHost *host = (__bridge IWDarwinHost *)host_ptr;
    IWChildWebView *wv = host.tabs[[NSString stringWithUTF8String:tab_id]];
    if (wv != nil && wv.canGoForward) {
        [wv goForward];
    }
}

void iw_wb_host_reload(void *host_ptr, const char *tab_id) {
    if (host_ptr == NULL || tab_id == NULL) {
        return;
    }
    IWDarwinHost *host = (__bridge IWDarwinHost *)host_ptr;
    IWChildWebView *wv = host.tabs[[NSString stringWithUTF8String:tab_id]];
    if (wv != nil) {
        [wv reload];
    }
}

void iw_wb_host_stop(void *host_ptr, const char *tab_id) {
    if (host_ptr == NULL || tab_id == NULL) {
        return;
    }
    IWDarwinHost *host = (__bridge IWDarwinHost *)host_ptr;
    IWChildWebView *wv = host.tabs[[NSString stringWithUTF8String:tab_id]];
    if (wv != nil) {
        [wv stopLoading];
    }
}

void iw_wb_host_adjust_zoom(void *host_ptr, const char *tab_id, int delta) {
    if (host_ptr == NULL || tab_id == NULL) {
        return;
    }
    IWDarwinHost *host = (__bridge IWDarwinHost *)host_ptr;
    [host adjustZoomForTab:[NSString stringWithUTF8String:tab_id] delta:delta];
}

void iw_wb_host_destroy(void *host_ptr) {
    if (host_ptr == NULL) {
        return;
    }
    IWDarwinHost *host = (IWDarwinHost *)CFBridgingRelease(host_ptr);
    [host destroy];
}
