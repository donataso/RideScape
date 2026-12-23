#pragma once

#include <stdbool.h>
#include <stdint.h>

#define HR_ANT_PREFERRED_MS 1000

struct hr_pick
{
    bool has_ant;
    int64_t last_ant_ms;
};

void hr_pick_ant(struct hr_pick *pick, int64_t now_ms);
bool hr_pick_ble(const struct hr_pick *pick, int64_t now_ms);
