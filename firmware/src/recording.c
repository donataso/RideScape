#include <zephyr/kernel.h>
#include <zephyr/logging/log.h>

#include "display.h"
#include "recording.h"
#include "ride_recorder.h"
#include "rides.h"

LOG_MODULE_REGISTER(recording, LOG_LEVEL_INF);

#define TICK K_MSEC(100)
#define MS_PER_S 1000

static K_MUTEX_DEFINE(lock);
static struct ride_timer timer;
static struct ride_recorder recorder;
static struct ride_sample sample = {
    .values = {RIDE_NO_VALUE, RIDE_NO_VALUE, RIDE_NO_VALUE, RIDE_NO_VALUE, 0},
};

static int64_t chart_ms;

static const struct ride_sink sink = {
    .begin = rides_begin,
    .data = rides_data,
    .end = rides_end,
};

static void show_stats(const struct ride_stats *stats)
{
    display_set_metric(DISPLAY_DISTANCE, ride_stats_distance_m(stats));
    display_set_metric(DISPLAY_ASCENT, ride_stats_ascent_m(stats));
    display_set_metric(DISPLAY_DESCENT, ride_stats_descent_m(stats));
    display_set_metric(DISPLAY_AVG_POWER, ride_stats_average(stats, RIDE_POWER));
    display_set_metric(DISPLAY_AVG_HR, ride_stats_average(stats, RIDE_HEART_RATE));
    display_set_metric(DISPLAY_AVG_CADENCE, ride_stats_average(stats, RIDE_CADENCE));
    display_set_metric(DISPLAY_AVG_SPEED, ride_stats_average(stats, RIDE_SPEED));
}

static void update(int64_t now_ms)
{
    static const enum display_timer timer_states[] = {
        [RIDE_TIMER_IDLE] = DISPLAY_TIMER_IDLE,
        [RIDE_TIMER_RUNNING] = DISPLAY_TIMER_RUNNING,
        [RIDE_TIMER_STOPPED] = DISPLAY_TIMER_STOPPED,
    };

    ride_recorder_update(&recorder, &timer, now_ms, &sample);
    show_stats(&recorder.stats);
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
    update(now_ms);
    if (now_ms - chart_ms >= MS_PER_S) {
        chart_ms = now_ms;
        display_add_chart(sample.values[RIDE_POWER], sample.values[RIDE_HEART_RATE]);
    }
    k_mutex_unlock(&lock);
    k_work_schedule(&tick_work, TICK);
}

void recording_keypad(int side, uint32_t buttons)
{
    k_mutex_lock(&lock, K_FOREVER);
    int64_t now_ms = k_uptime_get();

    ride_timer_keypad(&timer, now_ms, side, buttons);
    update(now_ms);
    k_mutex_unlock(&lock);
}

static void set_pedaling(bool pedaling)
{
    int64_t now_ms = k_uptime_get();

    ride_timer_cadence(&timer, now_ms, pedaling);
    update(now_ms);
}

void recording_bike(const struct bike_data *data)
{
    k_mutex_lock(&lock, K_FOREVER);
    if (data->has_speed) {
        sample.values[RIDE_SPEED] = data->speed;
    }
    if (data->has_power) {
        sample.values[RIDE_POWER] = data->power_w;
    }
    if (data->has_cadence) {
        sample.values[RIDE_CADENCE] = data->cadence_rpm;
        set_pedaling(data->cadence_rpm > 0);
    }
    k_mutex_unlock(&lock);
}

void recording_no_bike(void)
{
    k_mutex_lock(&lock, K_FOREVER);
    sample.values[RIDE_SPEED] = RIDE_NO_VALUE;
    sample.values[RIDE_POWER] = RIDE_NO_VALUE;
    sample.values[RIDE_CADENCE] = RIDE_NO_VALUE;
    set_pedaling(false);
    k_mutex_unlock(&lock);
}

void recording_heart_rate(uint8_t bpm)
{
    k_mutex_lock(&lock, K_FOREVER);
    sample.values[RIDE_HEART_RATE] = bpm ? bpm : RIDE_NO_VALUE;
    k_mutex_unlock(&lock);
}

void recording_grade(int16_t grade)
{
    k_mutex_lock(&lock, K_FOREVER);
    sample.values[RIDE_GRADE] = grade;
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
    ride_recorder_init(&recorder, &sink);
    k_work_schedule(&tick_work, K_NO_WAIT);
    return 0;
}
