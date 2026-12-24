#include <math.h>

#include <zephyr/ztest.h>

#include "gearbox.h"

ZTEST(gearbox, test_ratio_range)
{
    zassert_within(gearbox_ratio(0), 0.75f, 0.0001f);
    zassert_within(gearbox_ratio(GEARBOX_COUNT - 1), 5.5f, 0.0001f);
    for (int gear = 1; gear < GEARBOX_COUNT; gear++) {
        zassert_true(gearbox_ratio(gear) > gearbox_ratio(gear - 1));
    }
}

ZTEST(gearbox, test_wheel_circumference_scales_with_ratio)
{
    /* 2105 mm × ratio ÷ real ratio 2, in 0.1 mm. */
    zassert_equal(gearbox_wheel_circumference(0), 7894);
    zassert_equal(gearbox_wheel_circumference(GEARBOX_COUNT - 1), 57888);
}

ZTEST(gearbox, test_nearest_round_trip)
{
    for (int gear = 0; gear < GEARBOX_COUNT; gear++) {
        zassert_equal(gearbox_nearest(gearbox_wheel_circumference(gear)), gear);
    }
}

ZTEST(gearbox, test_nearest_clamps)
{
    zassert_equal(gearbox_nearest(0), 0);
    zassert_equal(gearbox_nearest(1), 0);
    zassert_equal(gearbox_nearest(UINT16_MAX), GEARBOX_COUNT - 1);
}

ZTEST_SUITE(gearbox, NULL, NULL, NULL, NULL, NULL);
