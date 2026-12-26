#include "battery_estimate.h"

#define MS_PER_MIN 60000
#define MS_PER_HOUR 3600000LL

void battery_estimate_reset(struct battery_estimate *estimate)
{
    *estimate = (struct battery_estimate){0};
}

int battery_estimate_update(struct battery_estimate *estimate, int percent, int64_t now_ms)
{
    if (!estimate->running) {
        estimate->running = true;
        estimate->begin_ms = now_ms;
    }
    if (!estimate->has_start) {
        if (now_ms - estimate->begin_ms >= BATTERY_ESTIMATE_SETTLE_MS) {
            estimate->has_start = true;
            estimate->start_ms = now_ms;
            estimate->start_percent = percent;
        }
        return BATTERY_ESTIMATE_NONE;
    }
    int drop = estimate->start_percent - percent;

    if (drop < BATTERY_ESTIMATE_MIN_DROP) {
        return BATTERY_ESTIMATE_NONE;
    }
    return (int)((now_ms - estimate->start_ms) * percent / drop / MS_PER_MIN);
}

int battery_estimate_current(const struct battery_estimate *estimate, int percent, int64_t now_ms,
                             int capacity_mah)
{
    int drop = estimate->start_percent - percent;

    if (!capacity_mah || !estimate->has_start || drop < BATTERY_ESTIMATE_MIN_DROP) {
        return BATTERY_ESTIMATE_NONE;
    }
    int64_t span = (now_ms - estimate->start_ms) * 100;

    return (int)((MS_PER_HOUR * capacity_mah * drop + span / 2) / span);
}
