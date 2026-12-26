#include "battery_level.h"

#include <stddef.h>

static const struct
{
    int millivolts;
    int percent;
} curve[] = {
    {3300, 0},
    {3500, 5},
    {3600, 10},
    {3700, 22},
    {3750, 38},
    {3800, 52},
    {3900, 68},
    {4000, 81},
    {4100, 92},
    {4180, 100},
};

#define CURVE_POINTS (sizeof(curve) / sizeof(curve[0]))

int battery_level_percent(int millivolts)
{
    if (millivolts <= curve[0].millivolts) {
        return 0;
    }
    for (size_t i = 1; i < CURVE_POINTS; i++) {
        if (millivolts < curve[i].millivolts) {
            int span = curve[i].millivolts - curve[i - 1].millivolts;
            int rise = curve[i].percent - curve[i - 1].percent;

            return curve[i - 1].percent + (millivolts - curve[i - 1].millivolts) * rise / span;
        }
    }
    return 100;
}
