#pragma once

#include "ride_codec.h"
#include "ride_stats.h"
#include "ride_timer.h"

/* Seconds of samples kept before a start, for the pedaling that started the timer. */
#define RIDE_PRE_ROLL (RIDE_TIMER_PEDALING_MS / 1000)

struct ride_sink
{
    void (*begin)(int64_t start_ms);
    void (*data)(const uint8_t *item, size_t len);
    void (*end)(bool save);
};

/* Follows the ride timer and gives one sample for each second of ride time. */
struct ride_recorder
{
    const struct ride_sink *sink;
    struct ride_encoder encoder;
    enum ride_timer_state state;
    int64_t start_ms;
    int64_t paused_ms;
    uint32_t samples;
    struct ride_stats stats;
    /* Newest first. */
    struct ride_sample history[RIDE_PRE_ROLL];
    int64_t history_ms;
};

void ride_recorder_init(struct ride_recorder *recorder, const struct ride_sink *sink);
/* Call after each change of the timer. */
void ride_recorder_update(struct ride_recorder *recorder, const struct ride_timer *timer,
                          int64_t now_ms, const struct ride_sample *sample);
