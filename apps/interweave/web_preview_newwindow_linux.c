//go:build linux && cgo

#include <gtk/gtk.h>
#include <webkit/webkit.h>
#include <stdint.h>
#include <stdlib.h>

extern void iwWebPreviewLinuxNewWindowRequested(uintptr_t handle, const char *url);

typedef struct {
    WebKitWebView *web_view;
    gulong create_handler_id;
    gulong destroy_handler_id;
    uintptr_t handle;
    int detached;
} IWLinuxWebPreviewHook;

static WebKitWebView *iw_find_webkit_web_view(GtkWidget *widget) {
    if (widget == NULL) {
        return NULL;
    }
    if (WEBKIT_IS_WEB_VIEW(widget)) {
        return WEBKIT_WEB_VIEW(widget);
    }
    for (GtkWidget *child = gtk_widget_get_first_child(widget);
         child != NULL;
         child = gtk_widget_get_next_sibling(child)) {
        WebKitWebView *found = iw_find_webkit_web_view(child);
        if (found != NULL) {
            return found;
        }
    }
    return NULL;
}

static GtkWidget *iw_webkit_on_create(
    WebKitWebView *web_view,
    WebKitNavigationAction *navigation_action,
    gpointer user_data
) {
    (void)web_view;
    IWLinuxWebPreviewHook *ctx = (IWLinuxWebPreviewHook *)user_data;
    if (ctx == NULL || ctx->detached || navigation_action == NULL) {
        return NULL;
    }
    WebKitURIRequest *req = webkit_navigation_action_get_request(navigation_action);
    if (req == NULL) {
        return NULL;
    }
    const char *uri = webkit_uri_request_get_uri(req);
    if (uri != NULL && uri[0] != '\0') {
        iwWebPreviewLinuxNewWindowRequested(ctx->handle, uri);
    }
    return NULL;
}

static void iw_webkit_on_destroy(GtkWidget *widget, gpointer user_data) {
    (void)widget;
    IWLinuxWebPreviewHook *ctx = (IWLinuxWebPreviewHook *)user_data;
    if (ctx == NULL) {
        return;
    }
    ctx->detached = 1;
    ctx->web_view = NULL;
    ctx->create_handler_id = 0;
    ctx->destroy_handler_id = 0;
}

void *iw_attach_linux_web_preview_new_window_hook(void *gtkWindowPtr, uintptr_t handle) {
    if (gtkWindowPtr == NULL) {
        return NULL;
    }
    GtkWidget *root = GTK_WIDGET(gtkWindowPtr);
    WebKitWebView *web_view = iw_find_webkit_web_view(root);
    if (web_view == NULL) {
        return NULL;
    }

    IWLinuxWebPreviewHook *ctx = (IWLinuxWebPreviewHook *)calloc(1, sizeof(IWLinuxWebPreviewHook));
    if (ctx == NULL) {
        return NULL;
    }
    ctx->web_view = web_view;
    ctx->handle = handle;
    ctx->detached = 0;
    ctx->create_handler_id = g_signal_connect(web_view, "create", G_CALLBACK(iw_webkit_on_create), ctx);
    ctx->destroy_handler_id = g_signal_connect(web_view, "destroy", G_CALLBACK(iw_webkit_on_destroy), ctx);
    return (void *)ctx;
}

void iw_detach_linux_web_preview_new_window_hook(void *token) {
    if (token == NULL) {
        return;
    }
    IWLinuxWebPreviewHook *ctx = (IWLinuxWebPreviewHook *)token;
    ctx->detached = 1;
    if (ctx->web_view != NULL) {
        if (ctx->create_handler_id != 0 &&
            g_signal_handler_is_connected(ctx->web_view, ctx->create_handler_id)) {
            g_signal_handler_disconnect(ctx->web_view, ctx->create_handler_id);
        }
        if (ctx->destroy_handler_id != 0 &&
            g_signal_handler_is_connected(ctx->web_view, ctx->destroy_handler_id)) {
            g_signal_handler_disconnect(ctx->web_view, ctx->destroy_handler_id);
        }
        ctx->web_view = NULL;
    }
    free(ctx);
}
