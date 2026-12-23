#include <string.h>

#include <zephyr/device.h>
#include <zephyr/drivers/display.h>
#include <zephyr/kernel.h>
#include <zephyr/logging/log.h>
#include <zephyr/sys/atomic.h>
#include <zephyr/sys/byteorder.h>
#include <zephyr/sys/util.h>

#include "display.h"
#include "font.h"

LOG_MODULE_REGISTER(display, LOG_LEVEL_INF);

#define DISPLAY_NODE DT_CHOSEN(zephyr_display)
#define SCREEN_W DT_PROP(DISPLAY_NODE, width)
#define SCREEN_H DT_PROP(DISPLAY_NODE, height)
#define TOOLBAR_H 11
#define CELL_W (SCREEN_W / 2)
#define CELL_H ((SCREEN_H - TOOLBAR_H) / 2)
#define LABEL_H 12
#define ICON_PITCH 14
#define TEXT_MAX 12

#define COLOR_BG 0x0000
#define COLOR_TEXT 0xffff
#define COLOR_LABEL 0x8410
#define COLOR_TOOLBAR 0xc618
#define COLOR_OFF 0xc000
#define COLOR_ON 0x0400

#define DIRTY_TOOLBAR BIT(DISPLAY_METRIC_COUNT)
#define DIRTY_METRICS BIT_MASK(DISPLAY_METRIC_COUNT)
#define PASSKEY_DIGITS 6

static const struct device *const display_dev = DEVICE_DT_GET(DISPLAY_NODE);

static uint16_t canvas[CELL_W * CELL_H];
BUILD_ASSERT(SCREEN_W * TOOLBAR_H <= ARRAY_SIZE(canvas));
static uint16_t canvas_w, canvas_h;
static uint16_t canvas_bg;

static const struct {
	const char *label;
	const struct font *font;
} metric_layout[DISPLAY_METRIC_COUNT] = {
	[DISPLAY_POWER] = {"W", &font_large},
	[DISPLAY_HR] = {"BPM", &font_large},
	[DISPLAY_CADENCE] = {"RPM", &font_large},
	[DISPLAY_RIDE_TIME] = {"TIME", &font_medium},
};

static const char link_icons[DISPLAY_LINK_COUNT] = {'K', 'Z', 'Z', FONT_HEART};

static int32_t metric_values[DISPLAY_METRIC_COUNT] = {
	[0 ... DISPLAY_METRIC_COUNT - 1] = DISPLAY_NO_VALUE,
};
static bool link_connected[DISPLAY_LINK_COUNT];
static int32_t passkey = DISPLAY_NO_VALUE;
static atomic_t dirty;
static bool ready;

static void canvas_begin(uint16_t w, uint16_t h, uint16_t bg)
{
	canvas_w = w;
	canvas_h = h;
	canvas_bg = bg;
	for (size_t i = 0; i < (size_t)w * h; i++) {
		canvas[i] = sys_cpu_to_be16(bg);
	}
}

static uint16_t blend(uint16_t bg, uint16_t fg, unsigned int alpha)
{
	unsigned int r = ((fg >> 11) * alpha + (bg >> 11) * (15 - alpha)) / 15;
	unsigned int g = ((fg >> 5 & 0x3f) * alpha + (bg >> 5 & 0x3f) * (15 - alpha)) / 15;
	unsigned int b = ((fg & 0x1f) * alpha + (bg & 0x1f) * (15 - alpha)) / 15;

	return r << 11 | g << 5 | b;
}

static void canvas_flush(uint16_t x, uint16_t y)
{
	struct display_buffer_descriptor desc = {
		.buf_size = canvas_w * canvas_h * sizeof(canvas[0]),
		.width = canvas_w,
		.height = canvas_h,
		.pitch = canvas_w,
	};

	display_write(display_dev, x, y, &desc, canvas);
}

static int text_width(const char *text, const struct font *font)
{
	int width = 0;

	for (; *text; text++) {
		const struct glyph *g = font_glyph(font, *text);

		if (g) {
			width += g->width;
		}
	}
	return width;
}

static void draw_text(int x, int y, const char *text, const struct font *font, uint16_t color)
{
	for (; *text; text++) {
		const struct glyph *g = font_glyph(font, *text);

		if (!g) {
			continue;
		}
		const uint8_t *row = font->data + g->offset;
		int row_bytes = (g->width + 1) / 2;

		for (int py = 0; py < font->height; py++, row += row_bytes) {
			int cy = y + py;

			for (int px = 0; px < g->width; px++) {
				int cx = x + px;
				unsigned int alpha = px % 2 ? row[px / 2] & 0xf : row[px / 2] >> 4;

				if (alpha && cx >= 0 && cx < canvas_w && cy >= 0 && cy < canvas_h) {
					canvas[cy * canvas_w + cx] =
						sys_cpu_to_be16(blend(canvas_bg, color, alpha));
				}
			}
		}
		x += g->width;
	}
}

static char *append_uint(char *out, uint32_t value, int min_digits)
{
	char digits[10];
	int n = 0;

	do {
		digits[n++] = '0' + value % 10;
		value /= 10;
	} while (value || n < min_digits);
	while (n) {
		*out++ = digits[--n];
	}
	*out = '\0';
	return out;
}

static void format_metric(enum display_metric metric, int32_t value, char *out)
{
	if (value < 0) {
		strcpy(out, "--");
	} else if (metric == DISPLAY_RIDE_TIME) {
		uint32_t hours = value / 3600;
		uint32_t minutes = value / 60 % 60;

		if (hours) {
			out = append_uint(out, hours, 1);
			*out++ = ':';
			out = append_uint(out, minutes, 2);
		} else {
			out = append_uint(out, minutes, 1);
		}
		*out++ = ':';
		append_uint(out, value % 60, 2);
	} else {
		append_uint(out, value, 1);
	}
}

static void draw_metric(enum display_metric metric)
{
	char text[TEXT_MAX];
	const struct font *font = metric_layout[metric].font;

	format_metric(metric, metric_values[metric], text);
	canvas_begin(CELL_W, CELL_H, COLOR_BG);
	draw_text(3, 2, metric_layout[metric].label, &font_small, COLOR_LABEL);
	draw_text((CELL_W - text_width(text, font)) / 2,
		  LABEL_H + (CELL_H - LABEL_H - font->height) / 2, text, font, COLOR_TEXT);
	canvas_flush((metric % 2) * CELL_W, TOOLBAR_H + (metric / 2) * CELL_H);
}

static void draw_toolbar(void)
{
	canvas_begin(SCREEN_W, TOOLBAR_H, COLOR_TOOLBAR);
	for (int i = 0; i < DISPLAY_LINK_COUNT; i++) {
		char icon[] = {link_icons[i], '\0'};

		draw_text(4 + i * ICON_PITCH, (TOOLBAR_H - font_small.height) / 2, icon, &font_small,
			  link_connected[i] ? COLOR_ON : COLOR_OFF);
	}
	canvas_flush(0, 0);
}

static void draw_passkey(void)
{
	char text[TEXT_MAX];

	append_uint(text, passkey, PASSKEY_DIGITS);
	int x = (SCREEN_W - text_width(text, &font_large)) / 2;

	for (int row = 0; row < 2; row++) {
		for (int col = 0; col < 2; col++) {
			canvas_begin(CELL_W, CELL_H, COLOR_BG);
			if (row == 0) {
				draw_text(3 - col * CELL_W, 2, "PIN", &font_small, COLOR_LABEL);
				draw_text(x - col * CELL_W,
					  LABEL_H + (CELL_H - LABEL_H - font_large.height) / 2, text,
					  &font_large, COLOR_TEXT);
			}
			canvas_flush(col * CELL_W, TOOLBAR_H + row * CELL_H);
		}
	}
}

static void redraw(struct k_work *work)
{
	atomic_val_t pending = atomic_clear(&dirty);

	if (pending & DIRTY_TOOLBAR) {
		draw_toolbar();
	}
	if (passkey >= 0) {
		if (pending & DIRTY_METRICS) {
			draw_passkey();
		}
		return;
	}
	for (int m = 0; m < DISPLAY_METRIC_COUNT; m++) {
		if (pending & BIT(m)) {
			draw_metric(m);
		}
	}
}

static K_WORK_DEFINE(redraw_work, redraw);

static void mark_dirty(atomic_val_t bits)
{
	atomic_or(&dirty, bits);
	if (ready) {
		k_work_submit(&redraw_work);
	}
}

void display_set_link(enum display_link link, bool connected)
{
	if (link < DISPLAY_LINK_COUNT && link_connected[link] != connected) {
		link_connected[link] = connected;
		mark_dirty(DIRTY_TOOLBAR);
	}
}

void display_set_metric(enum display_metric metric, int32_t value)
{
	if (metric < DISPLAY_METRIC_COUNT && metric_values[metric] != value) {
		metric_values[metric] = value;
		mark_dirty(BIT(metric));
	}
}

void display_show_passkey(int32_t value)
{
	if (passkey != value) {
		passkey = value;
		mark_dirty(DIRTY_METRICS);
	}
}

int display_init(void)
{
	struct k_work_sync sync;

	if (!device_is_ready(display_dev)) {
		LOG_ERR("display not ready");
		return -ENODEV;
	}
	ready = true;
	mark_dirty(DIRTY_TOOLBAR | DIRTY_METRICS);
	k_work_flush(&redraw_work, &sync);
	return display_blanking_off(display_dev);
}
