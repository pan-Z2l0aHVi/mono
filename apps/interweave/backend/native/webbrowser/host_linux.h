#ifndef INTERWEAVE_WEBBROWSER_HOST_LINUX_H
#define INTERWEAVE_WEBBROWSER_HOST_LINUX_H

#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

void *iw_linux_host_create(
    uintptr_t host_id,
    void *preview_gtk_window,
    void *main_gtk_window,
    const char *data_dir,
    const char *cache_dir,
    int top_inset_dip,
    bool dark_appearance,
    bool dev_tools_enabled
);

void iw_linux_host_set_pinned(void *host_ptr, bool pinned, void *main_gtk_window);
void iw_linux_host_set_top_inset(void *host_ptr, int top_inset_dip);
void iw_linux_host_set_dark_appearance(void *host_ptr, bool dark);
void iw_linux_host_set_content_visible(void *host_ptr, bool visible);

bool iw_linux_host_create_tab(void *host_ptr, const char *tab_id, const char *initial_url);
void iw_linux_host_activate_tab(void *host_ptr, const char *tab_id);
void iw_linux_host_close_tab(void *host_ptr, const char *tab_id);
void iw_linux_host_close_all_tabs(void *host_ptr);

void iw_linux_host_navigate(void *host_ptr, const char *tab_id, const char *target_url);
void iw_linux_host_go_back(void *host_ptr, const char *tab_id);
void iw_linux_host_go_forward(void *host_ptr, const char *tab_id);
void iw_linux_host_reload(void *host_ptr, const char *tab_id);
void iw_linux_host_stop(void *host_ptr, const char *tab_id);
void iw_linux_host_adjust_zoom(void *host_ptr, const char *tab_id, int delta);

void iw_linux_host_destroy(void *host_ptr);

#ifdef __cplusplus
}
#endif

#endif
