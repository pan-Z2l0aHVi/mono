//go:build darwin && cgo

#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>
#import <objc/runtime.h>
#include <stdint.h>

extern void iwWebPreviewDarwinNewWindowRequested(uintptr_t handle, const char *url);

static const void *kIWWebPreviewUIDelegateProxyKey = &kIWWebPreviewUIDelegateProxyKey;

@interface IWWebPreviewUIDelegateProxy : NSObject <WKUIDelegate>
@property (nonatomic, strong) id<WKUIDelegate> originalDelegate;
@property (nonatomic, weak) WKWebView *webView;
@property (nonatomic, assign) uintptr_t callbackHandle;
@property (nonatomic, assign) BOOL detached;
@end

@implementation IWWebPreviewUIDelegateProxy

- (WKWebView *)webView:(WKWebView *)webView
    createWebViewWithConfiguration:(WKWebViewConfiguration *)configuration
               forNavigationAction:(WKNavigationAction *)navigationAction
                    windowFeatures:(WKWindowFeatures *)windowFeatures {
    (void)webView;
    (void)configuration;
    (void)windowFeatures;
    if (!self.detached && navigationAction != nil && navigationAction.request.URL != nil) {
        NSString *abs = navigationAction.request.URL.absoluteString;
        if (abs != nil && abs.length > 0) {
            const char *utf8 = [abs UTF8String];
            if (utf8 != NULL && utf8[0] != '\0') {
                iwWebPreviewDarwinNewWindowRequested(self.callbackHandle, utf8);
            }
        }
    }
    return nil;
}

- (BOOL)respondsToSelector:(SEL)aSelector {
    if (aSelector == @selector(webView:createWebViewWithConfiguration:forNavigationAction:windowFeatures:)) {
        return YES;
    }
    if ([super respondsToSelector:aSelector]) {
        return YES;
    }
    return self.originalDelegate != nil && [self.originalDelegate respondsToSelector:aSelector];
}

- (id)forwardingTargetForSelector:(SEL)aSelector {
    if (self.originalDelegate != nil && [self.originalDelegate respondsToSelector:aSelector]) {
        return self.originalDelegate;
    }
    return [super forwardingTargetForSelector:aSelector];
}

@end

static WKWebView *iw_find_wkwebview_in_view(NSView *view) {
    if (view == nil) {
        return nil;
    }
    if ([view isKindOfClass:[WKWebView class]]) {
        return (WKWebView *)view;
    }
    for (NSView *sub in view.subviews) {
        WKWebView *found = iw_find_wkwebview_in_view(sub);
        if (found != nil) {
            return found;
        }
    }
    return nil;
}

static WKWebView *iw_resolve_wkwebview(void *nsWindowPtr) {
    if (nsWindowPtr == NULL) {
        return nil;
    }
    NSWindow *win = (__bridge NSWindow *)nsWindowPtr;
    if ([win respondsToSelector:@selector(webView)]) {
        id candidate = [win performSelector:@selector(webView)];
        if ([candidate isKindOfClass:[WKWebView class]]) {
            return (WKWebView *)candidate;
        }
    }
    return iw_find_wkwebview_in_view(win.contentView);
}

void *iw_attach_web_preview_new_window_hook(void *nsWindowPtr, uintptr_t handle) {
    @autoreleasepool {
        WKWebView *webView = iw_resolve_wkwebview(nsWindowPtr);
        if (webView == nil) {
            return NULL;
        }

        // 若此前已有未解绑代理，先还原原始 UIDelegate，避免代理链叠加。
        IWWebPreviewUIDelegateProxy *existing = objc_getAssociatedObject(webView, kIWWebPreviewUIDelegateProxyKey);
        id<WKUIDelegate> baseDelegate = webView.UIDelegate;
        if (existing != nil) {
            existing.detached = YES;
            baseDelegate = existing.originalDelegate;
            objc_setAssociatedObject(webView, kIWWebPreviewUIDelegateProxyKey, nil, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
        }

        IWWebPreviewUIDelegateProxy *proxy = [[IWWebPreviewUIDelegateProxy alloc] init];
        proxy.originalDelegate = baseDelegate;
        proxy.webView = webView;
        proxy.callbackHandle = handle;
        proxy.detached = NO;

        objc_setAssociatedObject(webView, kIWWebPreviewUIDelegateProxyKey, proxy, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
        webView.UIDelegate = proxy;
        return (__bridge_retained void *)proxy;
    }
}

void iw_detach_web_preview_new_window_hook(void *token) {
    if (token == NULL) {
        return;
    }
    @autoreleasepool {
        IWWebPreviewUIDelegateProxy *proxy = (__bridge_transfer IWWebPreviewUIDelegateProxy *)token;
        proxy.detached = YES;
        WKWebView *webView = proxy.webView;
        if (webView != nil) {
            if (webView.UIDelegate == proxy) {
                webView.UIDelegate = proxy.originalDelegate;
            }
            if (objc_getAssociatedObject(webView, kIWWebPreviewUIDelegateProxyKey) == proxy) {
                objc_setAssociatedObject(webView, kIWWebPreviewUIDelegateProxyKey, nil, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
            }
        }
        proxy.originalDelegate = nil;
        proxy.webView = nil;
    }
}

void iw_order_web_preview_window_above_source(void *childWindowPtr, void *sourceWindowPtr) {
    if (childWindowPtr == NULL || sourceWindowPtr == NULL || childWindowPtr == sourceWindowPtr) {
        return;
    }
    @autoreleasepool {
        NSWindow *childWin = (__bridge NSWindow *)childWindowPtr;
        NSWindow *sourceWin = (__bridge NSWindow *)sourceWindowPtr;
        if (![childWin isVisible] || childWin.windowNumber <= 0 || ![sourceWin isVisible]) {
            return;
        }
        // 保持两窗完全独立可拖动，同时将旧来源窗紧贴排在新子窗正下方，防止旧窗退到主窗口或后台之后。
        [sourceWin orderWindow:NSWindowBelow relativeTo:childWin.windowNumber];
    }
}
