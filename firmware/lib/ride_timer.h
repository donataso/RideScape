#pragma once

#include <stdbool.h>
#include <stdint.h>

#define RIDE_TIMER_LONG_PRESS_MS 1600
#define RIDE_TIMER_PEDALING_MS 5000
#define RIDE_TIMER_AUTO_PAUSE_MS 60000
#define RIDE_TIMER_SIDES 2

enum ride_timer_state
{
    RIDE_TIMER_IDLE,
    RIDE_TIMER_RUNNING,
    RIDE_TIMER_STOPPED,
};

enum ride_timer_option
{
    RIDE_TIMER_SAVE,
    RIDE_TIMER_DISCARD,
    RIDE_TIMER_CANCEL,
    RIDE_TIMER_OPTION_COUNT,
};

struct ride_timer
{
    enum ride_timer_state state;
    int64_t counted_ms;
    int64_t running_since_ms;
    bool pedaling;
    int64_t pedaling_since_ms;
    int64_t idle_since_ms;
    bool on_off_held;
    bool long_press_done;
    int64_t on_off_down_ms;
    bool choosing;
    enum ride_timer_option option;
    /* Whether the last ride was saved, not discarded. */
    bool saved;
    uint32_t buttons[RIDE_TIMER_SIDES];
};

void ride_timer_init(struct ride_timer *timer);
void ride_timer_cadence(struct ride_timer *timer, int64_t now_ms, bool pedaling);
void ride_timer_keypad(struct ride_timer *timer, int64_t now_ms, int side, uint32_t buttons);
void ride_timer_tick(struct ride_timer *timer, int64_t now_ms);
int64_t ride_timer_elapsed_ms(const struct ride_timer *timer, int64_t now_ms);
