//go:build linux && cgo

#include <gtk/gtk.h>
#include <glib.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

extern void iwLinuxUpdaterOnEvent(uint64_t sessionID, int actionCode);
extern void iwLinuxUpdaterFlushPending(void);

enum {
	IW_ACTION_CLOSE = 1,
	IW_ACTION_CANCEL = 2,
	IW_ACTION_LATER = 3,
	IW_ACTION_INSTALL_UPDATE = 4,
	IW_ACTION_RESTART_AND_INSTALL = 5,
	IW_ACTION_OPEN_RELEASES = 6,
	IW_ACTION_SKIP_VERSION = 7
};

typedef struct {
	GtkWidget *window;
	GtkWidget *title_label;
	GtkWidget *message_label;
	GtkWidget *progress_bar;
	GtkWidget *notes_scroll;
	GtkWidget *notes_view;
	GtkWidget *primary_btn;
	GtkWidget *secondary_btn;
	GtkWidget *tertiary_btn;
	uint64_t session_id;
	int primary_action;
	int secondary_action;
	int tertiary_action;
	guint pulse_timer_id;
} IWUpdaterPanel;

static IWUpdaterPanel g_panel = {0};

static gboolean iw_gtk_ready(void) {
	return gtk_is_initialized() != FALSE &&
	       g_application_get_default() != NULL &&
	       gdk_display_get_default() != NULL;
}

static void iw_stop_pulse(void) {
	if (g_panel.pulse_timer_id != 0) {
		g_source_remove(g_panel.pulse_timer_id);
		g_panel.pulse_timer_id = 0;
	}
}

static gboolean iw_pulse_cb(gpointer user_data) {
	(void)user_data;
	if (g_panel.progress_bar == NULL || !gtk_widget_get_visible(g_panel.progress_bar)) {
		g_panel.pulse_timer_id = 0;
		return G_SOURCE_REMOVE;
	}
	gtk_progress_bar_pulse(GTK_PROGRESS_BAR(g_panel.progress_bar));
	return G_SOURCE_CONTINUE;
}

static gboolean iw_on_close_request(GtkWindow *win, gpointer user_data) {
	(void)user_data;
	iw_stop_pulse();
	gtk_widget_set_visible(GTK_WIDGET(win), FALSE);
	iwLinuxUpdaterOnEvent(g_panel.session_id, IW_ACTION_CLOSE);
	return TRUE;
}

static void iw_on_primary_clicked(GtkButton *btn, gpointer user_data) {
	(void)btn;
	(void)user_data;
	if (g_panel.primary_action != 0) {
		iwLinuxUpdaterOnEvent(g_panel.session_id, g_panel.primary_action);
	}
}

static void iw_on_secondary_clicked(GtkButton *btn, gpointer user_data) {
	(void)btn;
	(void)user_data;
	if (g_panel.secondary_action != 0) {
		iwLinuxUpdaterOnEvent(g_panel.session_id, g_panel.secondary_action);
	}
}

static void iw_on_tertiary_clicked(GtkButton *btn, gpointer user_data) {
	(void)btn;
	(void)user_data;
	if (g_panel.tertiary_action != 0) {
		iwLinuxUpdaterOnEvent(g_panel.session_id, g_panel.tertiary_action);
	}
}

static void iw_ensure_panel_on_main(void) {
	if (g_panel.window != NULL) {
		return;
	}
	GtkWidget *win = gtk_window_new();
	gtk_window_set_default_size(GTK_WINDOW(win), 520, 170);
	gtk_window_set_resizable(GTK_WINDOW(win), FALSE);
	g_signal_connect(win, "close-request", G_CALLBACK(iw_on_close_request), NULL);

	GtkWidget *root = gtk_box_new(GTK_ORIENTATION_VERTICAL, 12);
	gtk_widget_set_margin_top(root, 18);
	gtk_widget_set_margin_bottom(root, 16);
	gtk_widget_set_margin_start(root, 20);
	gtk_widget_set_margin_end(root, 20);

	GtkWidget *title = gtk_label_new("");
	gtk_label_set_xalign(GTK_LABEL(title), 0.0f);
	gtk_label_set_wrap(GTK_LABEL(title), TRUE);

	GtkWidget *message = gtk_label_new("");
	gtk_label_set_xalign(GTK_LABEL(message), 0.0f);
	gtk_label_set_wrap(GTK_LABEL(message), TRUE);

	GtkWidget *progress = gtk_progress_bar_new();
	gtk_widget_set_visible(progress, FALSE);

	GtkWidget *notes_view = gtk_text_view_new();
	gtk_text_view_set_editable(GTK_TEXT_VIEW(notes_view), FALSE);
	gtk_text_view_set_cursor_visible(GTK_TEXT_VIEW(notes_view), FALSE);
	gtk_text_view_set_wrap_mode(GTK_TEXT_VIEW(notes_view), GTK_WRAP_WORD_CHAR);

	GtkWidget *notes_scroll = gtk_scrolled_window_new();
	gtk_widget_set_size_request(notes_scroll, 480, 140);
	gtk_scrolled_window_set_child(GTK_SCROLLED_WINDOW(notes_scroll), notes_view);
	gtk_widget_set_visible(notes_scroll, FALSE);

	GtkWidget *btn_box = gtk_box_new(GTK_ORIENTATION_HORIZONTAL, 8);
	gtk_widget_set_halign(btn_box, GTK_ALIGN_END);

	GtkWidget *secondary_btn = gtk_button_new_with_label("");
	gtk_widget_set_visible(secondary_btn, FALSE);
	g_signal_connect(secondary_btn, "clicked", G_CALLBACK(iw_on_secondary_clicked), NULL);

	GtkWidget *tertiary_btn = gtk_button_new_with_label("");
	gtk_widget_set_visible(tertiary_btn, FALSE);
	g_signal_connect(tertiary_btn, "clicked", G_CALLBACK(iw_on_tertiary_clicked), NULL);

	GtkWidget *primary_btn = gtk_button_new_with_label("");
	gtk_widget_add_css_class(primary_btn, "suggested-action");
	g_signal_connect(primary_btn, "clicked", G_CALLBACK(iw_on_primary_clicked), NULL);

	gtk_box_append(GTK_BOX(btn_box), secondary_btn);
	gtk_box_append(GTK_BOX(btn_box), tertiary_btn);
	gtk_box_append(GTK_BOX(btn_box), primary_btn);

	gtk_box_append(GTK_BOX(root), title);
	gtk_box_append(GTK_BOX(root), message);
	gtk_box_append(GTK_BOX(root), progress);
	gtk_box_append(GTK_BOX(root), notes_scroll);
	gtk_box_append(GTK_BOX(root), btn_box);

	gtk_window_set_child(GTK_WINDOW(win), root);

	g_panel.window = win;
	g_panel.title_label = title;
	g_panel.message_label = message;
	g_panel.progress_bar = progress;
	g_panel.notes_scroll = notes_scroll;
	g_panel.notes_view = notes_view;
	g_panel.primary_btn = primary_btn;
	g_panel.secondary_btn = secondary_btn;
	g_panel.tertiary_btn = tertiary_btn;
}

static gboolean iw_flush_idle_cb(gpointer user_data) {
	(void)user_data;
	/* 始终在 GTK 主线程调用 flush 以复位 Go 侧 scheduled 标志；GTK 就绪态在 render_on_main 内安全校验。 */
	iwLinuxUpdaterFlushPending();
	return G_SOURCE_REMOVE;
}

int iw_linux_updater_schedule_flush(void) {
	if (g_application_get_default() == NULL) {
		return 0;
	}
	g_idle_add(iw_flush_idle_cb, NULL);
	return 1;
}

void iw_linux_updater_render_on_main(
	uint64_t session_id,
	const char *window_title,
	const char *title,
	const char *message,
	const char *notes,
	int show_progress,
	int indeterminate,
	int progress_percent,
	const char *primary_label,
	int primary_action,
	const char *secondary_label,
	int secondary_action,
	const char *tertiary_label,
	int tertiary_action
) {
	if (!iw_gtk_ready()) {
		return;
	}
	iw_ensure_panel_on_main();
	g_panel.session_id = session_id;
	g_panel.primary_action = primary_action;
	g_panel.secondary_action = secondary_action;
	g_panel.tertiary_action = tertiary_action;

	gtk_window_set_title(GTK_WINDOW(g_panel.window), window_title != NULL ? window_title : "Software Update");

	char *escaped_title = g_markup_printf_escaped("<b>%s</b>", title != NULL ? title : "");
	gtk_label_set_markup(GTK_LABEL(g_panel.title_label), escaped_title);
	g_free(escaped_title);

	gtk_label_set_text(GTK_LABEL(g_panel.message_label), message != NULL ? message : "");

	if (show_progress) {
		gtk_widget_set_visible(g_panel.progress_bar, TRUE);
		if (indeterminate) {
			if (g_panel.pulse_timer_id == 0) {
				g_panel.pulse_timer_id = g_timeout_add(120, iw_pulse_cb, NULL);
			}
		} else {
			iw_stop_pulse();
			double frac = (double)progress_percent / 100.0;
			if (frac < 0.0) frac = 0.0;
			if (frac > 1.0) frac = 1.0;
			gtk_progress_bar_set_fraction(GTK_PROGRESS_BAR(g_panel.progress_bar), frac);
		}
	} else {
		iw_stop_pulse();
		gtk_widget_set_visible(g_panel.progress_bar, FALSE);
	}

	if (notes != NULL && notes[0] != '\0') {
		GtkTextBuffer *buf = gtk_text_view_get_buffer(GTK_TEXT_VIEW(g_panel.notes_view));
		gtk_text_buffer_set_text(buf, notes, -1);
		gtk_widget_set_visible(g_panel.notes_scroll, TRUE);
	} else {
		gtk_widget_set_visible(g_panel.notes_scroll, FALSE);
	}

	if (primary_label != NULL && primary_label[0] != '\0') {
		gtk_button_set_label(GTK_BUTTON(g_panel.primary_btn), primary_label);
		gtk_widget_set_visible(g_panel.primary_btn, TRUE);
	} else {
		gtk_widget_set_visible(g_panel.primary_btn, FALSE);
	}

	if (secondary_label != NULL && secondary_label[0] != '\0' && secondary_action != 0) {
		gtk_button_set_label(GTK_BUTTON(g_panel.secondary_btn), secondary_label);
		gtk_widget_set_visible(g_panel.secondary_btn, TRUE);
	} else {
		gtk_widget_set_visible(g_panel.secondary_btn, FALSE);
	}

	if (tertiary_label != NULL && tertiary_label[0] != '\0' && tertiary_action != 0) {
		gtk_button_set_label(GTK_BUTTON(g_panel.tertiary_btn), tertiary_label);
		gtk_widget_set_visible(g_panel.tertiary_btn, TRUE);
	} else {
		gtk_widget_set_visible(g_panel.tertiary_btn, FALSE);
	}

	gtk_window_present(GTK_WINDOW(g_panel.window));
}

static gboolean iw_focus_idle_cb(gpointer user_data) {
	(void)user_data;
	if (iw_gtk_ready() && g_panel.window != NULL) {
		gtk_window_present(GTK_WINDOW(g_panel.window));
	}
	return G_SOURCE_REMOVE;
}

void iw_linux_updater_focus(void) {
	if (!iw_gtk_ready()) {
		return;
	}
	g_idle_add(iw_focus_idle_cb, NULL);
}

static gboolean iw_hide_idle_cb(gpointer user_data) {
	(void)user_data;
	if (iw_gtk_ready() && g_panel.window != NULL) {
		iw_stop_pulse();
		gtk_widget_set_visible(g_panel.window, FALSE);
	}
	return G_SOURCE_REMOVE;
}

void iw_linux_updater_hide(void) {
	if (!iw_gtk_ready()) {
		return;
	}
	g_idle_add(iw_hide_idle_cb, NULL);
}

static void iw_destroy_panel_on_main(void) {
	iw_stop_pulse();
	if (g_panel.window != NULL) {
		GtkWidget *win = g_panel.window;
		memset(&g_panel, 0, sizeof(g_panel));
		gtk_window_destroy(GTK_WINDOW(win));
	}
}

static gboolean iw_close_idle_cb(gpointer user_data) {
	(void)user_data;
	if (iw_gtk_ready()) {
		iw_destroy_panel_on_main();
	}
	return G_SOURCE_REMOVE;
}

void iw_linux_updater_close(void) {
	if (!iw_gtk_ready()) {
		return;
	}
	GMainContext *ctx = g_main_context_default();
	if (ctx != NULL && g_main_context_is_owner(ctx)) {
		iw_destroy_panel_on_main();
		return;
	}
	g_idle_add(iw_close_idle_cb, NULL);
}
