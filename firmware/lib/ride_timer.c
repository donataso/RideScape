#include <zephyr/sys/util.h>

#include "ride_timer.h"
#include "zwift_keypad.h"

#define ON_OFF_BUTTONS (ZWIFT_BUTTON_ON_OFF_LEFT | ZWIFT_BUTTON_ON_OFF_RIGHT)

void ride_timer_init(struct ride_timer *timer)
{
    *timer = (struct ride_timer){0};
}

static void run(struct ride_timer *timer, int64_t since_ms, int64_t now_ms)
{
    timer->state = RIDE_TIMER_RUNNING;
    timer->running_since_ms = since_ms;
    if (!timer->pedaling) {
        timer->idle_since_ms = now_ms;
    }
}

static void halt(struct ride_timer *timer, int64_t at_ms)
{
    timer->counted_ms += at_ms - timer->running_since_ms;
    timer->state = RIDE_TIMER_STOPPED;
}

static void reset(struct ride_timer *timer)
{
    timer->state = RIDE_TIMER_IDLE;
    timer->counted_ms = 0;
}

static void close_choice(struct ride_timer *timer, int64_t now_ms)
{
    timer->choosing = false;
    timer->pedaling_since_ms = now_ms;
}

static void short_press(struct ride_timer *timer, int64_t now_ms)
{
    if (timer->choosing) {
        close_choice(timer, now_ms);
        return;
    }
    if (timer->state == RIDE_TIMER_RUNNING) {
        halt(timer, now_ms);
    } else {
        run(timer, now_ms, now_ms);
    }
    timer->pedaling_since_ms = now_ms;
}

static void long_press(struct ride_timer *timer, int64_t now_ms)
{
    if (timer->choosing || timer->state == RIDE_TIMER_IDLE) {
        return;
    }
    if (timer->state == RIDE_TIMER_RUNNING) {
        halt(timer, now_ms);
    }
    timer->choosing = true;
    timer->option = RIDE_TIMER_SAVE;
}

static void choose(struct ride_timer *timer, int64_t now_ms, uint32_t pressed)
{
    if (pressed & ZWIFT_BUTTON_UP) {
        timer->option = MAX(0, (int)timer->option - 1);
    }
    if (pressed & ZWIFT_BUTTON_DOWN) {
        timer->option = MIN(RIDE_TIMER_OPTION_COUNT - 1, timer->option + 1);
    }
    if (pressed & ZWIFT_BUTTON_LEFT) {
        close_choice(timer, now_ms);
    } else if (pressed & ZWIFT_BUTTON_RIGHT) {
        if (timer->option != RIDE_TIMER_CANCEL) {
            timer->saved = timer->option == RIDE_TIMER_SAVE;
            reset(timer);
        }
        close_choice(timer, now_ms);
    }
}

void ride_timer_cadence(struct ride_timer *timer, int64_t now_ms, bool pedaling)
{
    if (pedaling && !timer->pedaling) {
        timer->pedaling_since_ms = now_ms;
    } else if (!pedaling && timer->pedaling) {
        timer->idle_since_ms = now_ms;
    }
    timer->pedaling = pedaling;
    ride_timer_tick(timer, now_ms);
}

void ride_timer_keypad(struct ride_timer *timer, int64_t now_ms, int side, uint32_t buttons)
{
    if (side < 0 || side >= RIDE_TIMER_SIDES) {
        return;
    }
    uint32_t pressed = buttons & ~timer->buttons[side];
    uint32_t released = timer->buttons[side] & ~buttons;

    timer->buttons[side] = buttons;
    if (pressed & ON_OFF_BUTTONS) {
        timer->on_off_held = true;
        timer->long_press_done = false;
        timer->on_off_down_ms = now_ms;
    } else if ((released & ON_OFF_BUTTONS) && timer->on_off_held) {
        timer->on_off_held = false;
        if (!timer->long_press_done) {
            short_press(timer, now_ms);
        }
    }
    if (timer->choosing) {
        choose(timer, now_ms, pressed);
    }
    ride_timer_tick(timer, now_ms);
}

void ride_timer_tick(struct ride_timer *timer, int64_t now_ms)
{
    if (timer->on_off_held && !timer->long_press_done &&
        now_ms - timer->on_off_down_ms >= RIDE_TIMER_LONG_PRESS_MS) {
        timer->long_press_done = true;
        long_press(timer, now_ms);
    }
    if (timer->choosing) {
        return;
    }
    if (timer->state == RIDE_TIMER_RUNNING) {
        if (!timer->pedaling && now_ms - timer->idle_since_ms >= RIDE_TIMER_AUTO_PAUSE_MS) {
            halt(timer, timer->idle_since_ms);
        }
    } else if (timer->pedaling && now_ms - timer->pedaling_since_ms >= RIDE_TIMER_PEDALING_MS) {
        run(timer, timer->pedaling_since_ms, now_ms);
    }
}

int64_t ride_timer_elapsed_ms(const struct ride_timer *timer, int64_t now_ms)
{
    int64_t running_ms =
        timer->state == RIDE_TIMER_RUNNING ? now_ms - timer->running_since_ms : 0;

    return timer->counted_ms + running_ms;
}
