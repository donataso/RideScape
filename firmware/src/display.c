#include <stdlib.h>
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
#include "live_chart.h"
#include "ride_timer.h"

LOG_MODULE_REGISTER(display, LOG_LEVEL_INF);

#define DISPLAY_NODE DT_CHOSEN(zephyr_display)
#define SCREEN_W DT_PROP(DISPLAY_NODE, width)
#define SCREEN_H DT_PROP(DISPLAY_NODE, height)
#define TOOLBAR_H 11
#define CELL_W (SCREEN_W / 2)
#define CELL_H ((SCREEN_H - TOOLBAR_H) / 2)
#define LABEL_H 12
#define ICON_PITCH 14
#define BATTERY_X 64
#define BATTERY_W 15
#define BATTERY_H 7
#define BATTERY_LOW_PERCENT 20
#define BLINK_PERIOD K_MSEC(300)
#define TEXT_MAX 32
#define ALPHA_MAX 15
#define GRID_CELLS 4
#define CELL_X(i) (((i) % 2) * CELL_W)
#define CELL_Y(i) (TOOLBAR_H + ((i) / 2) * CELL_H)
#define GRID_BOTTOM (TOOLBAR_H + 2 * CELL_H)
#define CHART_Y (TOOLBAR_H + LABEL_H)
#define CHART_H (GRID_BOTTOM - CHART_Y)
#define CHART_FILL_ALPHA 5
#define RIDE_TEXT_MAX 16

#define COLOR_BG 0x0000
#define COLOR_TEXT 0xffff
#define COLOR_LABEL 0x8410
#define COLOR_TOOLBAR 0xc618
#define COLOR_TOOLBAR_TEXT 0x0000
#define COLOR_OFF 0xc000
#define COLOR_ON 0x0400
#define COLOR_POWER 0x257a
#define COLOR_HR 0xf2ce

#define DIRTY_TOOLBAR BIT(DISPLAY_METRIC_COUNT)
#define DIRTY_CHOICE BIT(DISPLAY_METRIC_COUNT + 1)
#define CHOICE_ROW_H ((SCREEN_H - TOOLBAR_H) / RIDE_TIMER_OPTION_COUNT)
#define DIRTY_SCREEN BIT(DISPLAY_METRIC_COUNT + 2)
#define DIRTY_CHART BIT(DISPLAY_METRIC_COUNT + 3)
#define DIRTY_DEVICE BIT(DISPLAY_METRIC_COUNT + 4)
#define DIRTY_BLUETOOTH BIT(DISPLAY_METRIC_COUNT + 5)
#define LIST_ROWS 6
#define LIST_ROW_H ((GRID_BOTTOM - TOOLBAR_H) / LIST_ROWS)
#define LIST_TEXT_X 57
#define DETAIL_MAX 8

static const struct device *const display_dev = DEVICE_DT_GET(DISPLAY_NODE);

static uint16_t canvas[CELL_W * CELL_H];
BUILD_ASSERT(SCREEN_W *TOOLBAR_H <= ARRAY_SIZE(canvas));
static uint16_t canvas_x, canvas_y;
static uint16_t canvas_w, canvas_h;
BUILD_ASSERT(LIVE_CHART_SAMPLES == SCREEN_W);

struct screen
{
    void (*draw)(const struct screen *screen, atomic_val_t pending);
    /* For draw_grid */
    enum display_metric cells[GRID_CELLS];
};

static const struct
{
    const char *label;
    const struct font *font;
    /* The value is in units of 1 / 10^scale. */
    uint8_t scale;
    uint8_t decimals;
} metric_layout[DISPLAY_METRIC_COUNT] = {
    [DISPLAY_POWER] = {"W", &font_large},
    [DISPLAY_HR] = {"BPM", &font_large},
    [DISPLAY_CADENCE] = {"RPM", &font_large},
    [DISPLAY_RIDE_TIME] = {"TIME", &font_medium},
    [DISPLAY_SPEED] = {"KM/H", &font_large, 2, 1},
    [DISPLAY_DISTANCE] = {"KM", &font_medium, 3, 2},
    [DISPLAY_ASCENT] = {"ASCENT M", &font_large},
    [DISPLAY_DESCENT] = {"DESCENT M", &font_large},
    [DISPLAY_AVG_POWER] = {"AVG W", &font_large},
    [DISPLAY_AVG_HR] = {"AVG BPM", &font_large},
    [DISPLAY_AVG_CADENCE] = {"AVG RPM", &font_large},
    [DISPLAY_AVG_SPEED] = {"AVG KM/H", &font_large, 2, 1},
};

/* HR_ZONE_COLORS of src/core/hr-zones.ts */
static const uint16_t zone_colors[] = {0x9d15, 0x3c1e, 0x262b, 0xfb82, 0xea28};

static const char *const choice_labels[RIDE_TIMER_OPTION_COUNT] = {
    [RIDE_TIMER_SAVE] = "SAVE",
    [RIDE_TIMER_DISCARD] = "DISCARD",
    [RIDE_TIMER_CANCEL] = "CANCEL",
};

static const char link_icons[DISPLAY_LINK_COUNT] = {'K', 'Z', 'Z', FONT_HEART};

static int32_t metric_values[DISPLAY_METRIC_COUNT] = {
    [0 ... DISPLAY_METRIC_COUNT - 1] = DISPLAY_NO_VALUE,
};
static bool link_connected[DISPLAY_LINK_COUNT];
static atomic_t links_connecting;
static bool blink_hidden;
static int16_t ride_grade;
static int ride_gear;
static int ride_gear_count;
static struct display_battery battery = {
    .level = DISPLAY_NO_VALUE,
    .millivolts = DISPLAY_NO_VALUE,
    .milliamps = DISPLAY_NO_VALUE,
    .minutes_left = DISPLAY_NO_VALUE,
};
static struct bluetooth_row
{
    char text[TEXT_MAX];
    char detail[DETAIL_MAX];
} bluetooth_rows[DISPLAY_BLUETOOTH_COUNT] = {
    [0 ... DISPLAY_BLUETOOTH_COUNT - 1] = {.text = "--"},
    [DISPLAY_BLUETOOTH_NAME] = {.text = CONFIG_BT_DEVICE_NAME},
};
static struct k_spinlock bluetooth_lock;
BUILD_ASSERT(DISPLAY_BLUETOOTH_COUNT <= LIST_ROWS);
static enum display_timer timer_state;
static struct live_chart chart;
static int current_screen;
static bool choice_open;
static int choice_option;
static atomic_t dirty;
static bool ready;

/* Drawing uses screen coordinates and is clipped to the canvas. */
static void canvas_begin(uint16_t x, uint16_t y, uint16_t w, uint16_t h, uint16_t bg)
{
    canvas_x = x;
    canvas_y = y;
    canvas_w = w;
    canvas_h = h;
    for (size_t i = 0; i < (size_t)w * h; i++) {
        canvas[i] = sys_cpu_to_be16(bg);
    }
}

static uint16_t blend(uint16_t bg, uint16_t fg, unsigned int alpha)
{
    unsigned int r = ((fg >> 11) * alpha + (bg >> 11) * (ALPHA_MAX - alpha)) / ALPHA_MAX;
    unsigned int g = ((fg >> 5 & 0x3f) * alpha + (bg >> 5 & 0x3f) * (ALPHA_MAX - alpha)) / ALPHA_MAX;
    unsigned int b = ((fg & 0x1f) * alpha + (bg & 0x1f) * (ALPHA_MAX - alpha)) / ALPHA_MAX;

    return r << 11 | g << 5 | b;
}

static void draw_pixel(int x, int y, uint16_t color, unsigned int alpha)
{
    x -= canvas_x;
    y -= canvas_y;
    if (alpha && x >= 0 && x < canvas_w && y >= 0 && y < canvas_h) {
        uint16_t *pixel = &canvas[y * canvas_w + x];

        *pixel = sys_cpu_to_be16(blend(sys_be16_to_cpu(*pixel), color, alpha));
    }
}

static void draw_column(int x, int top, int bottom, uint16_t color, unsigned int alpha)
{
    for (int y = top; y <= bottom; y++) {
        draw_pixel(x, y, color, alpha);
    }
}

static void canvas_flush(void)
{
    struct display_buffer_descriptor desc = {
        .buf_size = canvas_w * canvas_h * sizeof(canvas[0]),
        .width = canvas_w,
        .height = canvas_h,
        .pitch = canvas_w,
    };

    display_write(display_dev, canvas_x, canvas_y, &desc, canvas);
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
            for (int px = 0; px < g->width; px++) {
                draw_pixel(x + px, y + py, color,
                           px % 2 ? row[px / 2] & 0xf : row[px / 2] >> 4);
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

static void append_decimal(char *out, uint32_t value, int scale, int decimals)
{
    uint32_t dropped = 1;
    uint32_t unit = 1;

    for (int i = decimals; i < scale; i++) {
        dropped *= 10;
    }
    for (int i = 0; i < decimals; i++) {
        unit *= 10;
    }
    value = (value + dropped / 2) / dropped;
    out = append_uint(out, value / unit, 1);
    if (decimals) {
        *out++ = '.';
        append_uint(out, value % unit, decimals);
    }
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
        }
        out = append_uint(out, minutes, 2);
        *out++ = ':';
        append_uint(out, value % 60, 2);
    } else {
        append_decimal(out, value, metric_layout[metric].scale, metric_layout[metric].decimals);
    }
}

static void format_ride(char *out)
{
    int tenths = (abs(ride_grade) + 5) / 10;

    if (ride_grade < 0 && tenths) {
        *out++ = '-';
    }
    out = append_uint(out, tenths / 10, 1);
    *out++ = '.';
    out = append_uint(out, tenths % 10, 1);
    *out++ = '%';
    *out++ = ' ';
    out = append_uint(out, ride_gear, 1);
    *out++ = '/';
    append_uint(out, ride_gear_count, 1);
}

static void draw_metric(enum display_metric metric, uint16_t x, uint16_t y)
{
    char text[TEXT_MAX];
    const char *label = metric_layout[metric].label;
    const struct font *font = metric_layout[metric].font;

    format_metric(metric, metric_values[metric], text);
    canvas_begin(x, y, CELL_W, CELL_H, COLOR_BG);
    draw_text(x + 3, y + 2, label, &font_small, COLOR_LABEL);
    if (metric == DISPLAY_RIDE_TIME && timer_state != DISPLAY_TIMER_IDLE) {
        bool running = timer_state == DISPLAY_TIMER_RUNNING;
        char icon[] = {running ? FONT_PLAY : FONT_STOP, '\0'};

        draw_text(x + 6 + text_width(label, &font_small), y + 2, icon, &font_small,
                  running ? COLOR_ON : COLOR_OFF);
    }
    draw_text(x + (CELL_W - text_width(text, font)) / 2,
              y + LABEL_H + (CELL_H - LABEL_H - font->height) / 2, text, font, COLOR_TEXT);
    canvas_flush();
}

static void draw_grid(const struct screen *screen, atomic_val_t pending)
{
    for (int i = 0; i < GRID_CELLS; i++) {
        if (pending & (BIT(screen->cells[i]) | DIRTY_SCREEN)) {
            draw_metric(screen->cells[i], CELL_X(i), CELL_Y(i));
        }
    }
}

static void draw_chart_area(const struct live_chart_scale *scale)
{
    for (int x = canvas_x; x < canvas_x + canvas_w; x++) {
        int hr = live_chart_value(&chart, LIVE_CHART_HR, x);
        int zone = live_chart_hr_zone(hr);

        if (zone) {
            int top = CHART_Y + live_chart_row(scale, hr, CHART_H);

            draw_column(x, top, CHART_Y + CHART_H - 1, zone_colors[zone - 1], CHART_FILL_ALPHA);
        }
    }
}

static void draw_chart_line(enum live_chart_series series, const struct live_chart_scale *scale,
                            uint16_t color)
{
    for (int x = canvas_x; x < canvas_x + canvas_w; x++) {
        int value = live_chart_value(&chart, series, x);
        int previous = x ? live_chart_value(&chart, series, x - 1) : value;

        if (value == LIVE_CHART_NO_VALUE) {
            continue;
        }
        int y = live_chart_row(scale, value, CHART_H);
        int from = previous == LIVE_CHART_NO_VALUE ? y : live_chart_row(scale, previous, CHART_H);

        draw_column(x, CHART_Y + MIN(y, from), CHART_Y + MIN(MAX(y, from) + 1, CHART_H - 1),
                    color, ALPHA_MAX);
    }
}

static void draw_text_right(int right, int y, const char *text, uint16_t color)
{
    draw_text(right - text_width(text, &font_small), y, text, &font_small, color);
}

static void draw_chart_labels(const struct live_chart_scale *power,
                              const struct live_chart_scale *hr)
{
    int y = TOOLBAR_H + 2;
    char text[TEXT_MAX];

    format_metric(DISPLAY_POWER, live_chart_value(&chart, LIVE_CHART_POWER, SCREEN_W - 1), text);
    strcat(text, " W");
    draw_text(3, y, text, &font_small, COLOR_POWER);
    format_metric(DISPLAY_HR, live_chart_value(&chart, LIVE_CHART_HR, SCREEN_W - 1), text);
    strcat(text, " BPM");
    draw_text_right(SCREEN_W - 3, y, text, COLOR_HR);

    append_uint(text, power->max, 1);
    draw_text(3, CHART_Y + 1, text, &font_small, COLOR_LABEL);
    append_uint(text, hr->max, 1);
    draw_text_right(SCREEN_W - 3, CHART_Y + 1, text, COLOR_LABEL);
    append_uint(text, hr->min, 1);
    draw_text_right(SCREEN_W - 3, CHART_Y + CHART_H - 1 - font_small.height, text, COLOR_LABEL);
}

static void draw_chart(const struct screen *screen, atomic_val_t pending)
{
    if (!(pending & (DIRTY_CHART | DIRTY_SCREEN))) {
        return;
    }
    struct live_chart_scale power = live_chart_scale(&chart, LIVE_CHART_POWER);
    struct live_chart_scale hr = live_chart_scale(&chart, LIVE_CHART_HR);

    for (int i = 0; i < GRID_CELLS; i++) {
        canvas_begin(CELL_X(i), CELL_Y(i), CELL_W, CELL_H, COLOR_BG);
        draw_chart_area(&hr);
        draw_chart_line(LIVE_CHART_HR, &hr, COLOR_HR);
        draw_chart_line(LIVE_CHART_POWER, &power, COLOR_POWER);
        draw_chart_labels(&power, &hr);
        canvas_flush();
    }
}

static void format_battery_level(char *out)
{
    if (battery.level == DISPLAY_BATTERY_USB) {
        strcpy(out, "USB");
    } else if (battery.level == DISPLAY_NO_VALUE) {
        strcpy(out, "--");
    } else {
        strcpy(append_uint(out, battery.level, 1), "%");
    }
}

static void format_battery_voltage(char *out)
{
    if (battery.millivolts == DISPLAY_NO_VALUE) {
        strcpy(out, "--");
    } else {
        append_decimal(out, battery.millivolts, 3, 2);
        strcat(out, " V");
    }
}

static void format_battery_current(char *out)
{
    if (battery.milliamps == DISPLAY_NO_VALUE) {
        strcpy(out, "--");
    } else {
        strcpy(append_uint(out, battery.milliamps, 1), " mA average");
    }
}

static void format_battery_time(char *out)
{
    if (battery.minutes_left == DISPLAY_NO_VALUE) {
        strcpy(out, "--");
        return;
    }
    if (battery.minutes_left >= 60) {
        out = append_uint(out, battery.minutes_left / 60, 1);
        strcpy(out, " h ");
        out += strlen(out);
    }
    strcpy(append_uint(out, battery.minutes_left % 60, 1), " min left");
}

static const struct
{
    const char *label;
    void (*format)(char *out);
} device_rows[] = {
    {"BATTERY", format_battery_level},
    {"VOLTAGE", format_battery_voltage},
    {"CURRENT", format_battery_current},
    {"TIME", format_battery_time},
};

static void clear_below_row(int row)
{
    int y = TOOLBAR_H + row * LIST_ROW_H;

    if (y < GRID_BOTTOM) {
        for (int i = 0; i < GRID_CELLS; i++) {
            int top = MAX(y, CELL_Y(i));

            if (top < CELL_Y(i) + CELL_H) {
                canvas_begin(CELL_X(i), top, CELL_W, CELL_Y(i) + CELL_H - top, COLOR_BG);
                canvas_flush();
            }
        }
    }
}

static void shorten(char *text, const struct font *font, int width)
{
    for (size_t len = strlen(text); len && text_width(text, font) > width; len--) {
        text[len - 1] = '\0';
    }
}

/* Shortens the text to fit before the detail. */
static void draw_list_row(int row, const char *label, char *text, const char *detail)
{
    int y = TOOLBAR_H + row * LIST_ROW_H;
    int text_y = y + (LIST_ROW_H - font_list.height) / 2;
    int detail_x = SCREEN_W - 3 - text_width(detail, &font_list);

    shorten(text, &font_list, detail_x - 3 - LIST_TEXT_X);
    canvas_begin(0, y, SCREEN_W, LIST_ROW_H, COLOR_BG);
    draw_text(3, y + (LIST_ROW_H - font_small.height) / 2, label, &font_small, COLOR_LABEL);
    draw_text(LIST_TEXT_X, text_y, text, &font_list, COLOR_TEXT);
    draw_text(detail_x, text_y, detail, &font_list, COLOR_LABEL);
    canvas_flush();
}

static void draw_device(const struct screen *screen, atomic_val_t pending)
{
    if (pending & DIRTY_SCREEN) {
        clear_below_row(ARRAY_SIZE(device_rows));
    }
    if (pending & (DIRTY_DEVICE | DIRTY_SCREEN)) {
        for (int i = 0; i < ARRAY_SIZE(device_rows); i++) {
            char text[TEXT_MAX];

            device_rows[i].format(text);
            draw_list_row(i, device_rows[i].label, text, "");
        }
    }
}

static const char *const bluetooth_labels[DISPLAY_BLUETOOTH_COUNT] = {
    [DISPLAY_BLUETOOTH_NAME] = "NAME",
    [DISPLAY_BLUETOOTH_WEB] = "WEB",
    [DISPLAY_BLUETOOTH_TRAINER] = "TRAINER",
    [DISPLAY_BLUETOOTH_LEFT] = "LEFT",
    [DISPLAY_BLUETOOTH_RIGHT] = "RIGHT",
    [DISPLAY_BLUETOOTH_HR] = "HR",
};

static void draw_bluetooth(const struct screen *screen, atomic_val_t pending)
{
    if (pending & DIRTY_SCREEN) {
        clear_below_row(DISPLAY_BLUETOOTH_COUNT);
    }
    if (pending & (DIRTY_BLUETOOTH | DIRTY_SCREEN)) {
        for (int i = 0; i < DISPLAY_BLUETOOTH_COUNT; i++) {
            k_spinlock_key_t key = k_spin_lock(&bluetooth_lock);
            struct bluetooth_row row = bluetooth_rows[i];

            k_spin_unlock(&bluetooth_lock, key);
            draw_list_row(i, bluetooth_labels[i], row.text, row.detail);
        }
    }
}

static const struct screen screens[] = {
    {draw_grid, {DISPLAY_POWER, DISPLAY_HR, DISPLAY_CADENCE, DISPLAY_RIDE_TIME}},
    {draw_grid, {DISPLAY_SPEED, DISPLAY_DISTANCE, DISPLAY_ASCENT, DISPLAY_DESCENT}},
    {draw_grid, {DISPLAY_AVG_POWER, DISPLAY_AVG_HR, DISPLAY_AVG_CADENCE, DISPLAY_AVG_SPEED}},
    {.draw = draw_chart},
    {.draw = draw_device},
    {.draw = draw_bluetooth},
};

static void draw_battery(void)
{
    int top = (TOOLBAR_H - BATTERY_H) / 2;
    int bottom = top + BATTERY_H - 1;
    int right = BATTERY_X + BATTERY_W - 1;
    int inner_w = BATTERY_W - 2;
    int filled = DIV_ROUND_UP(MIN(battery.level, 100) * inner_w, 100);
    uint16_t color = COLOR_TOOLBAR_TEXT;

    if (battery.level == DISPLAY_BATTERY_USB) {
        color = COLOR_ON;
    } else if (battery.level <= BATTERY_LOW_PERCENT) {
        color = COLOR_OFF;
    }
    draw_column(BATTERY_X, top, bottom, color, ALPHA_MAX);
    draw_column(right, top, bottom, color, ALPHA_MAX);
    draw_column(right + 1, top + 2, bottom - 2, color, ALPHA_MAX);
    for (int i = 0; i < inner_w; i++) {
        int x = BATTERY_X + 1 + i;

        draw_pixel(x, top, color, ALPHA_MAX);
        draw_pixel(x, bottom, color, ALPHA_MAX);
        if (i < filled) {
            draw_column(x, top + 1, bottom - 1, color, ALPHA_MAX);
        }
    }
}

static void draw_toolbar(void)
{
    canvas_begin(0, 0, SCREEN_W, TOOLBAR_H, COLOR_TOOLBAR);
    for (int i = 0; i < DISPLAY_LINK_COUNT; i++) {
        char icon[] = {link_icons[i], '\0'};

        if (blink_hidden && !link_connected[i] && atomic_test_bit(&links_connecting, i)) {
            continue;
        }
        draw_text(4 + i * ICON_PITCH, (TOOLBAR_H - font_small.height) / 2, icon, &font_small,
                  link_connected[i] ? COLOR_ON : COLOR_OFF);
    }
    if (battery.level != DISPLAY_NO_VALUE) {
        draw_battery();
    }
    if (ride_gear_count) {
        char text[RIDE_TEXT_MAX];

        format_ride(text);
        draw_text(SCREEN_W - 3 - text_width(text, &font_small),
                  (TOOLBAR_H - font_small.height) / 2, text, &font_small, COLOR_TOOLBAR_TEXT);
    }
    canvas_flush();
}

static void draw_choice_row(int option)
{
    const char *label = choice_labels[option];
    bool selected = option == choice_option;
    int x = (SCREEN_W - text_width(label, &font_medium)) / 2;
    int y = TOOLBAR_H + option * CHOICE_ROW_H;

    for (int half = 0; half < 2; half++) {
        canvas_begin(half * CELL_W, y, CELL_W, CHOICE_ROW_H, selected ? COLOR_TEXT : COLOR_BG);
        draw_text(x, y + (CHOICE_ROW_H - font_medium.height) / 2, label,
                  &font_medium, selected ? COLOR_BG : COLOR_TEXT);
        canvas_flush();
    }
}

static void redraw(struct k_work *work)
{
    atomic_val_t pending = atomic_clear(&dirty);

    if (pending & DIRTY_TOOLBAR) {
        draw_toolbar();
    }
    if (choice_open) {
        if (pending & DIRTY_CHOICE) {
            for (int option = 0; option < RIDE_TIMER_OPTION_COUNT; option++) {
                draw_choice_row(option);
            }
        }
        return;
    }
    if (pending & DIRTY_SCREEN) {
        canvas_begin(0, GRID_BOTTOM, SCREEN_W, SCREEN_H - GRID_BOTTOM, COLOR_BG);
        canvas_flush();
    }
    const struct screen *screen = &screens[current_screen];

    screen->draw(screen, pending);
}

static K_WORK_DEFINE(redraw_work, redraw);

static void mark_dirty(atomic_val_t bits)
{
    atomic_or(&dirty, bits);
    if (ready) {
        k_work_submit(&redraw_work);
    }
}

static void blink(struct k_work *work)
{
    bool active = atomic_get(&links_connecting) != 0;

    blink_hidden = active && !blink_hidden;
    mark_dirty(DIRTY_TOOLBAR);
    if (active) {
        k_work_schedule(k_work_delayable_from_work(work), BLINK_PERIOD);
    }
}

static K_WORK_DELAYABLE_DEFINE(blink_work, blink);

void display_set_connecting(enum display_link link, bool connecting)
{
    atomic_set_bit_to(&links_connecting, link, connecting);
    if (connecting) {
        k_work_schedule(&blink_work, K_NO_WAIT);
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

void display_add_chart(int power, int hr)
{
    live_chart_add(&chart, power, hr);
    mark_dirty(DIRTY_CHART);
}

void display_step_screen(int step)
{
    int count = ARRAY_SIZE(screens);

    if (step) {
        current_screen = (current_screen + step + count) % count;
        mark_dirty(DIRTY_SCREEN);
    }
}

void display_set_ride(int16_t grade, int gear, int gear_count)
{
    if (ride_grade != grade || ride_gear != gear || ride_gear_count != gear_count) {
        ride_grade = grade;
        ride_gear = gear;
        ride_gear_count = gear_count;
        mark_dirty(DIRTY_TOOLBAR);
    }
}

void display_set_bluetooth(enum display_bluetooth row, const char *text, const char *detail)
{
    struct bluetooth_row value = {0};

    strncpy(value.text, text, sizeof(value.text) - 1);
    strncpy(value.detail, detail, sizeof(value.detail) - 1);
    k_spinlock_key_t key = k_spin_lock(&bluetooth_lock);
    bool changed = memcmp(&bluetooth_rows[row], &value, sizeof(value)) != 0;

    bluetooth_rows[row] = value;
    k_spin_unlock(&bluetooth_lock, key);
    if (changed) {
        mark_dirty(DIRTY_BLUETOOTH);
    }
}

void display_set_battery(const struct display_battery *value)
{
    if (battery.level != value->level || battery.millivolts != value->millivolts ||
        battery.milliamps != value->milliamps || battery.minutes_left != value->minutes_left) {
        battery = *value;
        mark_dirty(DIRTY_TOOLBAR | DIRTY_DEVICE);
    }
}

void display_set_timer(enum display_timer timer)
{
    if (timer_state != timer) {
        timer_state = timer;
        mark_dirty(BIT(DISPLAY_RIDE_TIME));
    }
}

void display_set_choice(bool open, int option)
{
    if (choice_open != open || (open && choice_option != option)) {
        choice_open = open;
        choice_option = option;
        mark_dirty(open ? DIRTY_CHOICE : DIRTY_SCREEN);
    }
}

int display_init(void)
{
    struct k_work_sync sync;

    if (!device_is_ready(display_dev)) {
        LOG_ERR("display not ready");
        return -ENODEV;
    }
    live_chart_init(&chart);
    ready = true;
    mark_dirty(DIRTY_TOOLBAR | DIRTY_SCREEN);
    k_work_flush(&redraw_work, &sync);
    return display_blanking_off(display_dev);
}
