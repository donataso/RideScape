#include <math.h>

#include <zephyr/sys/util.h>

#include "gearbox.h"

#define EASIEST_RATIO 0.75f
#define HARDEST_RATIO 5.5f
#define REAL_RATIO 2.0f
#define WHEEL_CIRCUMFERENCE_MM 2105.0f
#define TENTHS 10.0f

float gearbox_ratio(int gear)
{
    return EASIEST_RATIO *
           powf(HARDEST_RATIO / EASIEST_RATIO, (float)gear / (float)(GEARBOX_COUNT - 1));
}

uint16_t gearbox_wheel_circumference(int gear)
{
    float tenths = WHEEL_CIRCUMFERENCE_MM * gearbox_ratio(gear) / REAL_RATIO * TENTHS;

    return (uint16_t)CLAMP(lroundf(tenths), 0, UINT16_MAX);
}

int gearbox_nearest(uint16_t wheel_circumference)
{
    if (!wheel_circumference) {
        return 0;
    }
    float log_ratio = logf((float)wheel_circumference / TENTHS * REAL_RATIO / WHEEL_CIRCUMFERENCE_MM);
    int nearest = 0;
    float nearest_distance = INFINITY;

    for (int gear = 0; gear < GEARBOX_COUNT; gear++) {
        float distance = fabsf(log_ratio - logf(gearbox_ratio(gear)));

        if (distance < nearest_distance) {
            nearest = gear;
            nearest_distance = distance;
        }
    }
    return nearest;
}
