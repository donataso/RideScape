#include <zephyr/kernel.h>
#include <zephyr/logging/log.h>

#include "display.h"
#include "recording.h"
#include "ride_timer.h"

LOG_MODULE_REGISTER(recording, LOG_LEVEL_INF);

#define TICK K_MSEC(100)
#define MS_PER_S 1000

static K_MUTEX_DEFINE(lock);
static struct ride_timer timer;

static void show(int64_t now_ms)
{
    static const enum display_timer timer_states[] = {
        [RIDE_TIMER_IDLE] = DISPLAY_TIMER_IDLE,
        [RIDE_TIMER_RUNNING] = DISPLAY_TIMER_RUNNING,
        [RIDE_TIMER_STOPPED] = DISPLAY_TIMER_STOPPED,
    };

    display_set_metric(DISPLAY_RIDE_TIME,
                       (int32_t)(ride_timer_elapsed_ms(&timer, now_ms) / MS_PER_S));
    display_set_timer(timer_states[timer.state]);
    display_set_choice(timer.choosing, timer.option);
}

static void tick(struct k_work *work);
static K_WORK_DELAYABLE_DEFINE(tick_work, tick);

static void tick(struct k_work *work)
{
    k_mutex_lock(&lock, K_FOREVER);
    int64_t now_ms = k_uptime_get();

    ride_timer_tick(&timer, now_ms);
    show(now_ms);
    k_mutex_unlock(&lock);
    k_work_schedule(&tick_work, TICK);
}

void recording_keypad(int side, uint32_t buttons)
{
    k_mutex_lock(&lock, K_FOREVER);
    int64_t now_ms = k_uptime_get();

    ride_timer_keypad(&timer, now_ms, side, buttons);
    show(now_ms);
    k_mutex_unlock(&lock);
}

void recording_cadence(bool pedaling)
{
    k_mutex_lock(&lock, K_FOREVER);
    int64_t now_ms = k_uptime_get();

    ride_timer_cadence(&timer, now_ms, pedaling);
    show(now_ms);
    k_mutex_unlock(&lock);
}

bool recording_choosing(void)
{
    k_mutex_lock(&lock, K_FOREVER);
    bool choosing = timer.choosing;

    k_mutex_unlock(&lock);
    return choosing;
}

int recording_init(void)
{
    ride_timer_init(&timer);
    k_work_schedule(&tick_work, K_NO_WAIT);
    return 0;
}
