#include <string.h>

#include <zephyr/sys/util.h>

#include "ride_recorder.h"

#define MS_PER_S 1000

void ride_recorder_init(struct ride_recorder *recorder, const struct ride_sink *sink)
{
    struct ride_encoder empty;

    ride_encoder_init(&empty);
    *recorder = (struct ride_recorder){.sink = sink};
    for (int i = 0; i < RIDE_PRE_ROLL; i++) {
        recorder->history[i] = empty.last;
    }
}

static void remember(struct ride_recorder *recorder, int64_t now_ms,
                     const struct ride_sample *sample)
{
    if (now_ms - recorder->history_ms < MS_PER_S) {
        return;
    }
    recorder->history_ms = now_ms;
    memmove(&recorder->history[1], &recorder->history[0],
            sizeof(recorder->history) - sizeof(recorder->history[0]));
    recorder->history[0] = *sample;
}

static void run(struct ride_recorder *recorder, const struct ride_timer *timer)
{
    if (recorder->state == RIDE_TIMER_IDLE) {
        ride_encoder_init(&recorder->encoder);
        recorder->start_ms = timer->running_since_ms;
        recorder->paused_ms = 0;
        recorder->samples = 0;
        ride_stats_reset(&recorder->stats);
        recorder->sink->begin(recorder->start_ms);
        return;
    }
    int64_t pause_ms = timer->running_since_ms - recorder->start_ms - timer->counted_ms -
                       recorder->paused_ms;
    uint8_t item[RIDE_ITEM_MAX];

    ride_stats_resume(&recorder->stats);
    if (pause_ms > 0) {
        recorder->paused_ms += pause_ms;
        recorder->sink->data(item, ride_encode_pause((uint32_t)pause_ms, item));
    }
}

static void follow(struct ride_recorder *recorder, uint32_t seconds,
                   const struct ride_sample *sample)
{
    uint8_t item[RIDE_ITEM_MAX];

    if (seconds < recorder->samples) {
        recorder->sink->data(item, ride_encode_trim(recorder->samples - seconds, item));
        recorder->samples = seconds;
        ride_stats_drop_idle(&recorder->stats);
    }
    while (recorder->samples < seconds) {
        uint32_t age = seconds - recorder->samples - 1;
        const struct ride_sample *source =
            age ? &recorder->history[MIN(age, RIDE_PRE_ROLL) - 1] : sample;

        recorder->sink->data(item, ride_encode_sample(&recorder->encoder, source, item));
        ride_stats_add(&recorder->stats, source);
        recorder->samples++;
    }
}

void ride_recorder_update(struct ride_recorder *recorder, const struct ride_timer *timer,
                          int64_t now_ms, const struct ride_sample *sample)
{
    if (timer->state == RIDE_TIMER_IDLE) {
        if (recorder->state != RIDE_TIMER_IDLE) {
            recorder->sink->end(timer->saved);
            ride_stats_reset(&recorder->stats);
        }
    } else {
        if (timer->state == RIDE_TIMER_RUNNING && recorder->state != RIDE_TIMER_RUNNING) {
            run(recorder, timer);
        }
        follow(recorder, (uint32_t)(ride_timer_elapsed_ms(timer, now_ms) / MS_PER_S), sample);
    }
    recorder->state = timer->state;
    remember(recorder, now_ms, sample);
}
