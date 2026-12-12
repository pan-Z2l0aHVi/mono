//go:build linux && cgo && !purego

#include "host_linux.h"

#include <gtk/gtk.h>
#include <webkit/webkit.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>

extern bool goLinuxIsAllowedURL(uintptr_t hostID, const char *rawURL, bool allowAboutBlank);
extern void goLinuxOnNavigationChanged(uintptr_t hostID, const char *tabID, const char *rawURL, bool isSecure, bool canGoBack, bool canGoForward);
extern void goLinuxOnTitleChanged(uintptr_t hostID, const char *tabID, const char *title);
extern void goLinuxOnProgressChanged(uintptr_t hostID, const char *tabID, double progress, bool loading);
extern void goLinuxOnLoadError(uintptr_t hostID, const char *tabID, int code, const char *message, const char *failedURL, bool recoverable);
extern char *goLinuxAllocPopupTabID(uintptr_t hostID, const char *sourceTabID, const char *targetURL);
extern void goLinuxOnDownloadBlocked(uintptr_t hostID, const char *tabID, const char *targetURL, const char *filename);
extern void goLinuxOnShortcut(uintptr_t hostID, const char *action);

typedef struct {
    uintptr_t host_id;
    GtkWindow *preview_window;
    GtkWidget *stack;
    GtkEventController *key_controller;
    GtkEventController *esc_key_controller;
    WebKitNetworkSession *session;
    GHashTable *tabs; // char* tab_id -> WebKitWebView*
    char *active_tab_id;
    bool dark_appearance;
    bool dev_tools_enabled;
    int top_inset_dip;
} IWLinuxHost;

static bool iw_is_wayland_session(void) {
    const char *wl = getenv("WAYLAND_DISPLAY");
    return wl != NULL && wl[0] != '\0';
}

static void iw_apply_bg_color(WebKitWebView *wv, bool dark) {
    GdkRGBA rgba;
    if (dark) {
        rgba.red = 0.09f;
        rgba.green = 0.09f;
        rgba.blue = 0.10f;
        rgba.alpha = 1.0f;
    } else {
        rgba.red = 0.99f;
        rgba.green = 0.99f;
        rgba.blue = 0.99f;
        rgba.alpha = 1.0f;
    }
    webkit_web_view_set_background_color(wv, &rgba);
}

static void iw_emit_nav_state(IWLinuxHost *host, WebKitWebView *wv) {
    const char *tab_id = (const char *)g_object_get_data(G_OBJECT(wv), "iw-tab-id");
    if (tab_id == NULL) {
        return;
    }
    const char *uri = webkit_web_view_get_uri(wv);
    if (uri == NULL) {
        uri = "";
    }
    bool is_secure = g_str_has_prefix(uri, "https://");
    bool can_back = webkit_web_view_can_go_back(wv);
    bool can_fwd = webkit_web_view_can_go_forward(wv);
    goLinuxOnNavigationChanged(host->host_id, tab_id, uri, is_secure, can_back, can_fwd);
}

static void on_notify_progress(GObject *obj, GParamSpec *pspec, gpointer user_data) {
    (void)pspec;
    IWLinuxHost *host = (IWLinuxHost *)user_data;
    WebKitWebView *wv = WEBKIT_WEB_VIEW(obj);
    const char *tab_id = (const char *)g_object_get_data(obj, "iw-tab-id");
    if (tab_id == NULL) {
        return;
    }
    double progress = webkit_web_view_get_estimated_load_progress(wv);
    bool loading = webkit_web_view_is_loading(wv);
    goLinuxOnProgressChanged(host->host_id, tab_id, progress, loading);
}

static void on_notify_title(GObject *obj, GParamSpec *pspec, gpointer user_data) {
    (void)pspec;
    IWLinuxHost *host = (IWLinuxHost *)user_data;
    WebKitWebView *wv = WEBKIT_WEB_VIEW(obj);
    const char *tab_id = (const char *)g_object_get_data(obj, "iw-tab-id");
    if (tab_id == NULL) {
        return;
    }
    const char *title = webkit_web_view_get_title(wv);
    goLinuxOnTitleChanged(host->host_id, tab_id, title ? title : "");
}

static void on_notify_uri(GObject *obj, GParamSpec *pspec, gpointer user_data) {
    (void)pspec;
    iw_emit_nav_state((IWLinuxHost *)user_data, WEBKIT_WEB_VIEW(obj));
}

static void on_load_changed(WebKitWebView *wv, WebKitLoadEvent event, gpointer user_data) {
    IWLinuxHost *host = (IWLinuxHost *)user_data;
    const char *tab_id = (const char *)g_object_get_data(G_OBJECT(wv), "iw-tab-id");
    if (tab_id == NULL) {
        return;
    }
    if (event == WEBKIT_LOAD_FINISHED) {
        goLinuxOnProgressChanged(host->host_id, tab_id, 1.0, false);
    }
    iw_emit_nav_state(host, wv);
}

static gboolean on_load_failed(WebKitWebView *wv, WebKitLoadEvent event, gchar *failing_uri, GError *error, gpointer user_data) {
    (void)event;
    IWLinuxHost *host = (IWLinuxHost *)user_data;
    const char *tab_id = (const char *)g_object_get_data(G_OBJECT(wv), "iw-tab-id");
    if (tab_id == NULL || error == NULL) {
        return FALSE;
    }
    if (error->domain == WEBKIT_NETWORK_ERROR && error->code == WEBKIT_NETWORK_ERROR_CANCELLED) {
        return TRUE;
    }
    if (error->domain == WEBKIT_POLICY_ERROR && error->code == WEBKIT_POLICY_ERROR_FRAME_LOAD_INTERRUPTED_BY_POLICY_CHANGE) {
        return TRUE;
    }
    goLinuxOnLoadError(
        host->host_id,
        tab_id,
        error->code,
        error->message ? error->message : "Failed to load page",
        failing_uri ? failing_uri : "",
        true
    );
    return TRUE;
}

static void on_web_process_terminated(WebKitWebView *wv, WebKitWebProcessTerminationReason reason, gpointer user_data) {
    (void)reason;
    IWLinuxHost *host = (IWLinuxHost *)user_data;
    const char *tab_id = (const char *)g_object_get_data(G_OBJECT(wv), "iw-tab-id");
    if (tab_id == NULL) {
        return;
    }
    const char *uri = webkit_web_view_get_uri(wv);
    goLinuxOnLoadError(host->host_id, tab_id, -1, "Web content process terminated", uri ? uri : "", true);
}

static gboolean on_decide_policy(WebKitWebView *wv, WebKitPolicyDecision *decision, WebKitPolicyDecisionType type, gpointer user_data) {
    IWLinuxHost *host = (IWLinuxHost *)user_data;
    const char *tab_id = (const char *)g_object_get_data(G_OBJECT(wv), "iw-tab-id");

    if (type == WEBKIT_POLICY_DECISION_TYPE_NAVIGATION_ACTION ||
        type == WEBKIT_POLICY_DECISION_TYPE_NEW_WINDOW_ACTION) {
        WebKitNavigationPolicyDecision *nav_dec = WEBKIT_NAVIGATION_POLICY_DECISION(decision);
        WebKitNavigationAction *action = webkit_navigation_policy_decision_get_navigation_action(nav_dec);
        WebKitURIRequest *req = webkit_navigation_action_get_request(action);
        const char *uri = req ? webkit_uri_request_get_uri(req) : "";
        const char *frame_name = action ? webkit_navigation_action_get_frame_name(action) : NULL;
        bool is_main_frame = (type == WEBKIT_POLICY_DECISION_TYPE_NEW_WINDOW_ACTION) ||
                             (frame_name == NULL || frame_name[0] == '\0');
        if (!goLinuxIsAllowedURL(host->host_id, uri ? uri : "", is_main_frame)) {
            webkit_policy_decision_ignore(decision);
            return TRUE;
        }
        return FALSE;
    }

    if (type == WEBKIT_POLICY_DECISION_TYPE_RESPONSE) {
        WebKitResponsePolicyDecision *resp_dec = WEBKIT_RESPONSE_POLICY_DECISION(decision);
        WebKitURIResponse *resp = webkit_response_policy_decision_get_response(resp_dec);
        bool is_attachment = false;
        if (resp != NULL) {
            SoupMessageHeaders *headers = webkit_uri_response_get_http_headers(resp);
            if (headers != NULL) {
                const char *cd = soup_message_headers_get_one(headers, "Content-Disposition");
                if (cd != NULL && strncasecmp(cd, "attachment", 10) == 0) {
                    is_attachment = true;
                }
            }
        }
        if (!webkit_response_policy_decision_is_mime_type_supported(resp_dec) || is_attachment) {
            const char *uri = resp ? webkit_uri_response_get_uri(resp) : "";
            const char *filename = resp ? webkit_uri_response_get_suggested_filename(resp) : "";
            goLinuxOnDownloadBlocked(host->host_id, tab_id ? tab_id : "", uri ? uri : "", filename ? filename : "");
            webkit_policy_decision_ignore(decision);
            return TRUE;
        }
    }

    return FALSE;
}

static void on_download_started(WebKitNetworkSession *session, WebKitDownload *download, gpointer user_data) {
    (void)session;
    IWLinuxHost *host = (IWLinuxHost *)user_data;
    WebKitURIRequest *req = webkit_download_get_request(download);
    const char *uri = req ? webkit_uri_request_get_uri(req) : "";
    WebKitWebView *wv = webkit_download_get_web_view(download);
    const char *tab_id = wv ? (const char *)g_object_get_data(G_OBJECT(wv), "iw-tab-id") : "";
    webkit_download_cancel(download);
    goLinuxOnDownloadBlocked(host->host_id, tab_id ? tab_id : "", uri ? uri : "", "");
}

static void on_popup_ready_to_show(WebKitWebView *wv, gpointer user_data) {
    IWLinuxHost *host = (IWLinuxHost *)user_data;
    const char *tab_id = (const char *)g_object_get_data(G_OBJECT(wv), "iw-tab-id");
    if (tab_id != NULL) {
        iw_linux_host_activate_tab(host, tab_id);
    }
}

static void iw_wire_webview(IWLinuxHost *host, WebKitWebView *wv, const char *tab_id) {
    WebKitSettings *settings = webkit_web_view_get_settings(wv);
    if (settings != NULL) {
        webkit_settings_set_enable_developer_extras(settings, host->dev_tools_enabled);
        webkit_settings_set_javascript_can_open_windows_automatically(settings, TRUE);
    }
    iw_apply_bg_color(wv, host->dark_appearance);
    g_object_set_data_full(G_OBJECT(wv), "iw-tab-id", g_strdup(tab_id), g_free);

    g_signal_connect(wv, "notify::estimated-load-progress", G_CALLBACK(on_notify_progress), host);
    g_signal_connect(wv, "notify::is-loading", G_CALLBACK(on_notify_progress), host);
    g_signal_connect(wv, "notify::title", G_CALLBACK(on_notify_title), host);
    g_signal_connect(wv, "notify::uri", G_CALLBACK(on_notify_uri), host);
    g_signal_connect(wv, "load-changed", G_CALLBACK(on_load_changed), host);
    g_signal_connect(wv, "load-failed", G_CALLBACK(on_load_failed), host);
    g_signal_connect(wv, "web-process-terminated", G_CALLBACK(on_web_process_terminated), host);
    g_signal_connect(wv, "decide-policy", G_CALLBACK(on_decide_policy), host);
}

static GtkWidget *on_create_popup(WebKitWebView *wv, WebKitNavigationAction *action, gpointer user_data) {
    IWLinuxHost *host = (IWLinuxHost *)user_data;
    WebKitURIRequest *req = webkit_navigation_action_get_request(action);
    const char *uri = req ? webkit_uri_request_get_uri(req) : "";
    if (!goLinuxIsAllowedURL(host->host_id, uri ? uri : "", true)) {
        return NULL;
    }
    const char *src_tab_id = (const char *)g_object_get_data(G_OBJECT(wv), "iw-tab-id");
    char *allocated = goLinuxAllocPopupTabID(host->host_id, src_tab_id ? src_tab_id : "", uri ? uri : "");
    if (allocated == NULL) {
        return NULL;
    }

    WebKitWebView *popup = WEBKIT_WEB_VIEW(g_object_new(
        WEBKIT_TYPE_WEB_VIEW,
        "related-view", wv,
        "network-session", host->session,
        NULL
    ));
    iw_wire_webview(host, popup, allocated);
    g_signal_connect(popup, "create", G_CALLBACK(on_create_popup), host);
    g_signal_connect(popup, "ready-to-show", G_CALLBACK(on_popup_ready_to_show), host);

    gtk_stack_add_named(GTK_STACK(host->stack), GTK_WIDGET(popup), allocated);
    g_hash_table_insert(host->tabs, g_strdup(allocated), popup);
    free(allocated);
    return GTK_WIDGET(popup);
}

static gboolean on_key_pressed(GtkEventControllerKey *ctrl, guint keyval, guint keycode, GdkModifierType state, gpointer user_data) {
    (void)ctrl;
    (void)keycode;
    IWLinuxHost *host = (IWLinuxHost *)user_data;
    bool has_ctrl = (state & GDK_CONTROL_MASK) != 0;
    bool has_shift = (state & GDK_SHIFT_MASK) != 0;
    bool has_alt = (state & GDK_ALT_MASK) != 0;

    if (keyval == GDK_KEY_F5 && !has_ctrl && !has_alt) {
        goLinuxOnShortcut(host->host_id, "reload");
        return TRUE;
    }
    if (has_alt && !has_ctrl && !has_shift) {
        if (keyval == GDK_KEY_Left) {
            goLinuxOnShortcut(host->host_id, "go_back");
            return TRUE;
        }
        if (keyval == GDK_KEY_Right) {
            goLinuxOnShortcut(host->host_id, "go_forward");
            return TRUE;
        }
    }
    if (has_ctrl && !has_alt) {
        if (keyval == GDK_KEY_ISO_Left_Tab || (has_shift && keyval == GDK_KEY_Tab)) {
            goLinuxOnShortcut(host->host_id, "prev_tab");
            return TRUE;
        }
        if (!has_shift && keyval == GDK_KEY_Tab) {
            goLinuxOnShortcut(host->host_id, "next_tab");
            return TRUE;
        }
        if (keyval == GDK_KEY_plus || keyval == GDK_KEY_equal || keyval == GDK_KEY_KP_Add) {
            goLinuxOnShortcut(host->host_id, "zoom_in");
            return TRUE;
        }
        if (!has_shift) {
            switch (keyval) {
                case GDK_KEY_w:
                case GDK_KEY_W:
                    goLinuxOnShortcut(host->host_id, "close_tab");
                    return TRUE;
                case GDK_KEY_r:
                case GDK_KEY_R:
                    goLinuxOnShortcut(host->host_id, "reload");
                    return TRUE;
                case GDK_KEY_l:
                case GDK_KEY_L:
                    goLinuxOnShortcut(host->host_id, "copy_url");
                    return TRUE;
                case GDK_KEY_minus:
                case GDK_KEY_KP_Subtract:
                    goLinuxOnShortcut(host->host_id, "zoom_out");
                    return TRUE;
                case GDK_KEY_0:
                case GDK_KEY_KP_0:
                    goLinuxOnShortcut(host->host_id, "zoom_reset");
                    return TRUE;
            }
        }
    }
    return FALSE;
}

static gboolean on_escape_bubble(GtkEventControllerKey *ctrl, guint keyval, guint keycode, GdkModifierType state, gpointer user_data) {
    (void)ctrl;
    (void)keycode;
    IWLinuxHost *host = (IWLinuxHost *)user_data;
    bool has_mod = (state & (GDK_CONTROL_MASK | GDK_SHIFT_MASK | GDK_ALT_MASK)) != 0;
    if (keyval == GDK_KEY_Escape && !has_mod) {
        goLinuxOnShortcut(host->host_id, "close_window");
        return TRUE;
    }
    return FALSE;
}

void *iw_linux_host_create(
    uintptr_t host_id,
    void *preview_gtk_window,
    void *main_gtk_window,
    const char *data_dir,
    const char *cache_dir,
    int top_inset_dip,
    bool dark_appearance,
    bool dev_tools_enabled
) {
    if (preview_gtk_window == NULL) {
        return NULL;
    }
    GtkWindow *preview_win = GTK_WINDOW(preview_gtk_window);
    GtkWidget *vbox = gtk_window_get_child(preview_win);
    if (vbox == NULL || !GTK_IS_BOX(vbox)) {
        return NULL;
    }
    GtkWidget *chrome_wv = gtk_widget_get_first_child(vbox);
    if (chrome_wv == NULL) {
        return NULL;
    }

    // 保留 Wails 持有的 vbox，不替换 window child；仅在 vbox 内部以 GtkOverlay 包裹 Chrome WebKitWebView 与子 WebView 栈。
    g_object_ref(chrome_wv);
    gtk_box_remove(GTK_BOX(vbox), chrome_wv);

    GtkWidget *overlay = gtk_overlay_new();
    gtk_widget_set_hexpand(overlay, TRUE);
    gtk_widget_set_vexpand(overlay, TRUE);
    gtk_overlay_set_child(GTK_OVERLAY(overlay), chrome_wv);
    g_object_unref(chrome_wv);

    GtkWidget *stack = gtk_stack_new();
    gtk_widget_set_hexpand(stack, TRUE);
    gtk_widget_set_vexpand(stack, TRUE);
    gtk_widget_set_margin_top(stack, top_inset_dip);
    gtk_overlay_add_overlay(GTK_OVERLAY(overlay), stack);
    gtk_box_append(GTK_BOX(vbox), overlay);

    IWLinuxHost *host = g_new0(IWLinuxHost, 1);
    host->host_id = host_id;
    host->preview_window = preview_win;
    host->stack = stack;
    host->dark_appearance = dark_appearance;
    host->dev_tools_enabled = dev_tools_enabled;
    host->top_inset_dip = top_inset_dip;
    host->tabs = g_hash_table_new_full(g_str_hash, g_str_equal, g_free, NULL);
    host->session = webkit_network_session_new(data_dir, cache_dir);
    g_signal_connect(host->session, "download-started", G_CALLBACK(on_download_started), host);

    host->key_controller = gtk_event_controller_key_new();
    gtk_event_controller_set_propagation_phase(host->key_controller, GTK_PHASE_CAPTURE);
    g_signal_connect(host->key_controller, "key-pressed", G_CALLBACK(on_key_pressed), host);
    gtk_widget_add_controller(GTK_WIDGET(preview_win), host->key_controller);

    host->esc_key_controller = gtk_event_controller_key_new();
    gtk_event_controller_set_propagation_phase(host->esc_key_controller, GTK_PHASE_BUBBLE);
    g_signal_connect(host->esc_key_controller, "key-pressed", G_CALLBACK(on_escape_bubble), host);
    gtk_widget_add_controller(GTK_WIDGET(preview_win), host->esc_key_controller);

    if (iw_is_wayland_session() && main_gtk_window != NULL) {
        gtk_window_set_transient_for(preview_win, GTK_WINDOW(main_gtk_window));
    }

    return host;
}

void iw_linux_host_set_pinned(void *host_ptr, bool pinned, void *main_gtk_window) {
    if (host_ptr == NULL) {
        return;
    }
    IWLinuxHost *host = (IWLinuxHost *)host_ptr;
    if (!iw_is_wayland_session() || host->preview_window == NULL) {
        return;
    }
    if (pinned) {
        gtk_window_set_transient_for(host->preview_window, NULL);
    } else if (main_gtk_window != NULL) {
        gtk_window_set_transient_for(host->preview_window, GTK_WINDOW(main_gtk_window));
    }
}

static void update_tab_bg_cb(gpointer key, gpointer value, gpointer user_data) {
    (void)key;
    IWLinuxHost *host = (IWLinuxHost *)user_data;
    iw_apply_bg_color(WEBKIT_WEB_VIEW(value), host->dark_appearance);
}

void iw_linux_host_set_dark_appearance(void *host_ptr, bool dark) {
    if (host_ptr == NULL) {
        return;
    }
    IWLinuxHost *host = (IWLinuxHost *)host_ptr;
    host->dark_appearance = dark;
    if (host->tabs != NULL) {
        g_hash_table_foreach(host->tabs, update_tab_bg_cb, host);
    }
}

void iw_linux_host_set_content_visible(void *host_ptr, bool visible) {
    if (host_ptr == NULL) {
        return;
    }
    IWLinuxHost *host = (IWLinuxHost *)host_ptr;
    if (host->stack != NULL) {
        gtk_widget_set_visible(host->stack, visible);
    }
}

bool iw_linux_host_create_tab(void *host_ptr, const char *tab_id, const char *initial_url) {
    if (host_ptr == NULL || tab_id == NULL) {
        return false;
    }
    IWLinuxHost *host = (IWLinuxHost *)host_ptr;
    iw_linux_host_close_tab(host_ptr, tab_id);

    WebKitWebView *wv = WEBKIT_WEB_VIEW(g_object_new(
        WEBKIT_TYPE_WEB_VIEW,
        "network-session", host->session,
        NULL
    ));
    iw_wire_webview(host, wv, tab_id);
    g_signal_connect(wv, "create", G_CALLBACK(on_create_popup), host);

    gtk_stack_add_named(GTK_STACK(host->stack), GTK_WIDGET(wv), tab_id);
    g_hash_table_insert(host->tabs, g_strdup(tab_id), wv);

    if (initial_url != NULL && initial_url[0] != '\0') {
        webkit_web_view_load_uri(wv, initial_url);
    }
    return true;
}

void iw_linux_host_activate_tab(void *host_ptr, const char *tab_id) {
    if (host_ptr == NULL || tab_id == NULL) {
        return;
    }
    IWLinuxHost *host = (IWLinuxHost *)host_ptr;
    g_free(host->active_tab_id);
    host->active_tab_id = g_strdup(tab_id);
    gtk_stack_set_visible_child_name(GTK_STACK(host->stack), tab_id);
    WebKitWebView *wv = WEBKIT_WEB_VIEW(g_hash_table_lookup(host->tabs, tab_id));
    if (wv != NULL) {
        gtk_widget_grab_focus(GTK_WIDGET(wv));
    }
}

void iw_linux_host_close_tab(void *host_ptr, const char *tab_id) {
    if (host_ptr == NULL || tab_id == NULL) {
        return;
    }
    IWLinuxHost *host = (IWLinuxHost *)host_ptr;
    WebKitWebView *wv = WEBKIT_WEB_VIEW(g_hash_table_lookup(host->tabs, tab_id));
    if (wv == NULL) {
        return;
    }
    g_hash_table_remove(host->tabs, tab_id);
    webkit_web_view_stop_loading(wv);
    g_signal_handlers_disconnect_by_data(wv, host);
    gtk_stack_remove(GTK_STACK(host->stack), GTK_WIDGET(wv));
    if (host->active_tab_id != NULL && strcmp(host->active_tab_id, tab_id) == 0) {
        g_clear_pointer(&host->active_tab_id, g_free);
    }
}

void iw_linux_host_close_all_tabs(void *host_ptr) {
    if (host_ptr == NULL) {
        return;
    }
    IWLinuxHost *host = (IWLinuxHost *)host_ptr;
    GList *keys = g_hash_table_get_keys(host->tabs);
    for (GList *l = keys; l != NULL; l = l->next) {
        char *tid = g_strdup((const char *)l->data);
        iw_linux_host_close_tab(host_ptr, tid);
        g_free(tid);
    }
    g_list_free(keys);
}

void iw_linux_host_navigate(void *host_ptr, const char *tab_id, const char *target_url) {
    if (host_ptr == NULL || tab_id == NULL || target_url == NULL) {
        return;
    }
    IWLinuxHost *host = (IWLinuxHost *)host_ptr;
    WebKitWebView *wv = WEBKIT_WEB_VIEW(g_hash_table_lookup(host->tabs, tab_id));
    if (wv != NULL) {
        webkit_web_view_load_uri(wv, target_url);
    }
}

void iw_linux_host_go_back(void *host_ptr, const char *tab_id) {
    if (host_ptr == NULL || tab_id == NULL) {
        return;
    }
    IWLinuxHost *host = (IWLinuxHost *)host_ptr;
    WebKitWebView *wv = WEBKIT_WEB_VIEW(g_hash_table_lookup(host->tabs, tab_id));
    if (wv != NULL && webkit_web_view_can_go_back(wv)) {
        webkit_web_view_go_back(wv);
    }
}

void iw_linux_host_go_forward(void *host_ptr, const char *tab_id) {
    if (host_ptr == NULL || tab_id == NULL) {
        return;
    }
    IWLinuxHost *host = (IWLinuxHost *)host_ptr;
    WebKitWebView *wv = WEBKIT_WEB_VIEW(g_hash_table_lookup(host->tabs, tab_id));
    if (wv != NULL && webkit_web_view_can_go_forward(wv)) {
        webkit_web_view_go_forward(wv);
    }
}

void iw_linux_host_reload(void *host_ptr, const char *tab_id) {
    if (host_ptr == NULL || tab_id == NULL) {
        return;
    }
    IWLinuxHost *host = (IWLinuxHost *)host_ptr;
    WebKitWebView *wv = WEBKIT_WEB_VIEW(g_hash_table_lookup(host->tabs, tab_id));
    if (wv != NULL) {
        webkit_web_view_reload(wv);
    }
}

void iw_linux_host_stop(void *host_ptr, const char *tab_id) {
    if (host_ptr == NULL || tab_id == NULL) {
        return;
    }
    IWLinuxHost *host = (IWLinuxHost *)host_ptr;
    WebKitWebView *wv = WEBKIT_WEB_VIEW(g_hash_table_lookup(host->tabs, tab_id));
    if (wv != NULL) {
        webkit_web_view_stop_loading(wv);
    }
}

void iw_linux_host_adjust_zoom(void *host_ptr, const char *tab_id, int delta) {
    if (host_ptr == NULL || tab_id == NULL) {
        return;
    }
    IWLinuxHost *host = (IWLinuxHost *)host_ptr;
    WebKitWebView *wv = WEBKIT_WEB_VIEW(g_hash_table_lookup(host->tabs, tab_id));
    if (wv == NULL) {
        return;
    }
    double cur = webkit_web_view_get_zoom_level(wv);
    if (cur <= 0) {
        cur = 1.0;
    }
    double next = 1.0;
    if (delta > 0) {
        next = cur + 0.1;
        if (next > 3.0) {
            next = 3.0;
        }
    } else if (delta < 0) {
        next = cur - 0.1;
        if (next < 0.5) {
            next = 0.5;
        }
    }
    webkit_web_view_set_zoom_level(wv, next);
}

void iw_linux_host_destroy(void *host_ptr) {
    if (host_ptr == NULL) {
        return;
    }
    IWLinuxHost *host = (IWLinuxHost *)host_ptr;
    iw_linux_host_close_all_tabs(host_ptr);
    if (host->session != NULL) {
        g_signal_handlers_disconnect_by_data(host->session, host);
        g_clear_object(&host->session);
    }
    if (host->preview_window != NULL) {
        if (host->key_controller != NULL) {
            gtk_widget_remove_controller(GTK_WIDGET(host->preview_window), host->key_controller);
            host->key_controller = NULL;
        }
        if (host->esc_key_controller != NULL) {
            gtk_widget_remove_controller(GTK_WIDGET(host->preview_window), host->esc_key_controller);
            host->esc_key_controller = NULL;
        }
    }
    g_clear_pointer(&host->tabs, g_hash_table_destroy);
    g_clear_pointer(&host->active_tab_id, g_free);
    g_free(host);
}
