#include "hr_pick.h"

void hr_pick_ant(struct hr_pick *pick, int64_t now_ms)
{
    pick->has_ant = true;
    pick->last_ant_ms = now_ms;
}

bool hr_pick_ble(const struct hr_pick *pick, int64_t now_ms)
{
    return !pick->has_ant || now_ms - pick->last_ant_ms >= HR_ANT_PREFERRED_MS;
}
