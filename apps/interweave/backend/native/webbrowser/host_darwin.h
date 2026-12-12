#ifndef INTERWEAVE_WEBBROWSER_HOST_DARWIN_H
#define INTERWEAVE_WEBBROWSER_HOST_DARWIN_H

#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

void *iw_wb_host_create(
    uintptr_t host_id,
    void *preview_ns_window,
    const char *data_store_uuid,
    int top_inset_dip,
    bool dark_appearance,
    bool dev_tools_enabled
);

bool iw_wb_host_get_parent_bounds(
    void *main_ns_window,
    int *px, int *py, int *pw, int *ph,
    int *vx, int *vy, int *vw, int *vh,
    bool *has_work_area
);
void iw_wb_host_set_frame(void *host_ptr, int x, int y, int w, int h);
void iw_wb_host_set_dark_appearance(void *host_ptr, bool dark);
void iw_wb_host_set_content_visible(void *host_ptr, bool visible);

bool iw_wb_host_create_tab(void *host_ptr, const char *tab_id, const char *initial_url);
void iw_wb_host_activate_tab(void *host_ptr, const char *tab_id);
void iw_wb_host_close_tab(void *host_ptr, const char *tab_id);
void iw_wb_host_close_all_tabs(void *host_ptr);

void iw_wb_host_navigate(void *host_ptr, const char *tab_id, const char *target_url);
void iw_wb_host_go_back(void *host_ptr, const char *tab_id);
void iw_wb_host_go_forward(void *host_ptr, const char *tab_id);
void iw_wb_host_reload(void *host_ptr, const char *tab_id);
void iw_wb_host_stop(void *host_ptr, const char *tab_id);
void iw_wb_host_adjust_zoom(void *host_ptr, const char *tab_id, int delta);

void iw_wb_host_destroy(void *host_ptr);

#ifdef __cplusplus
}
#endif

#endif
