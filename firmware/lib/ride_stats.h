#pragma once

#include "ride_codec.h"

struct ride_totals
{
    uint32_t samples;
    /* RIDE_POWER, RIDE_CADENCE and RIDE_HEART_RATE */
    uint32_t sums[RIDE_SPEED];
    uint32_t counts[RIDE_SPEED];
    uint32_t speed_sum;
    int64_t ascent;
    int64_t descent;
};

/* Totals of a ride with one sample per second. */
struct ride_stats
{
    struct ride_totals totals;
    /* Without the samples since the pedaling stopped. */
    struct ride_totals pedaled;
};

void ride_stats_reset(struct ride_stats *stats);
void ride_stats_add(struct ride_stats *stats, const struct ride_sample *sample);
/* Call when the timer resumes. */
void ride_stats_resume(struct ride_stats *stats);
/* Drops the samples since the last pedaling or resume. */
void ride_stats_drop_idle(struct ride_stats *stats);

/* RIDE_NO_VALUE without samples. Speed is in 0.01 km/h. */
int32_t ride_stats_average(const struct ride_stats *stats, enum ride_field field);
int32_t ride_stats_distance_m(const struct ride_stats *stats);
int32_t ride_stats_ascent_m(const struct ride_stats *stats);
int32_t ride_stats_descent_m(const struct ride_stats *stats);
