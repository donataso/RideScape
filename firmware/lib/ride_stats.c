#include "ride_stats.h"

/* 0.01 km/h for one second */
#define SPEED_PER_M 360
/* The same, times 0.01 % grade */
#define CLIMB_PER_M (SPEED_PER_M * 10000LL)

void ride_stats_reset(struct ride_stats *stats)
{
    *stats = (struct ride_stats){0};
}

void ride_stats_add(struct ride_stats *stats, const struct ride_sample *sample)
{
    struct ride_totals *totals = &stats->totals;

    totals->samples++;
    for (int field = 0; field < RIDE_SPEED; field++) {
        if (sample->values[field] != RIDE_NO_VALUE) {
            totals->sums[field] += sample->values[field];
            totals->counts[field]++;
        }
    }
    if (sample->values[RIDE_SPEED] != RIDE_NO_VALUE) {
        int64_t climb = (int64_t)sample->values[RIDE_SPEED] * sample->values[RIDE_GRADE];

        totals->speed_sum += sample->values[RIDE_SPEED];
        if (climb > 0) {
            totals->ascent += climb;
        } else {
            totals->descent -= climb;
        }
    }
    if (sample->values[RIDE_CADENCE] > 0) {
        stats->pedaled = *totals;
    }
}

void ride_stats_resume(struct ride_stats *stats)
{
    stats->pedaled = stats->totals;
}

void ride_stats_drop_idle(struct ride_stats *stats)
{
    stats->totals = stats->pedaled;
}

static int32_t divide(uint32_t sum, uint32_t count)
{
    return count ? (int32_t)((sum + count / 2) / count) : RIDE_NO_VALUE;
}

int32_t ride_stats_average(const struct ride_stats *stats, enum ride_field field)
{
    const struct ride_totals *totals = &stats->totals;

    if (field == RIDE_SPEED) {
        return divide(totals->speed_sum, totals->samples);
    }
    return field < RIDE_SPEED ? divide(totals->sums[field], totals->counts[field])
                              : RIDE_NO_VALUE;
}

int32_t ride_stats_distance_m(const struct ride_stats *stats)
{
    return (int32_t)(stats->totals.speed_sum / SPEED_PER_M);
}

int32_t ride_stats_ascent_m(const struct ride_stats *stats)
{
    return (int32_t)((stats->totals.ascent + CLIMB_PER_M / 2) / CLIMB_PER_M);
}

int32_t ride_stats_descent_m(const struct ride_stats *stats)
{
    return (int32_t)((stats->totals.descent + CLIMB_PER_M / 2) / CLIMB_PER_M);
}
