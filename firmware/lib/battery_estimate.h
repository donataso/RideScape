#pragma once

#include <stdbool.h>
#include <stdint.h>

#define BATTERY_ESTIMATE_NONE (-1)
/* The voltage drops at first when the load starts. */
#define BATTERY_ESTIMATE_SETTLE_MS 60000
#define BATTERY_ESTIMATE_MIN_DROP 5

struct battery_estimate
{
    bool running;
    int64_t begin_ms;
    bool has_start;
    int64_t start_ms;
    int start_percent;
};

void battery_estimate_reset(struct battery_estimate *estimate);
/* Minutes left at the average discharge rate, or BATTERY_ESTIMATE_NONE until it is known. */
int battery_estimate_update(struct battery_estimate *estimate, int percent, int64_t now_ms);
/* Average current in mA, or BATTERY_ESTIMATE_NONE until it is known. Capacity 0 = unknown. */
int battery_estimate_current(const struct battery_estimate *estimate, int percent, int64_t now_ms,
                             int capacity_mah);
