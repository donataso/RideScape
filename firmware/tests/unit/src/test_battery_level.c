#include <zephyr/ztest.h>

#include "battery_level.h"

ZTEST_SUITE(battery_level, NULL, NULL, NULL, NULL, NULL);

ZTEST(battery_level, test_limits)
{
    zassert_equal(battery_level_percent(0), 0);
    zassert_equal(battery_level_percent(3300), 0);
    zassert_equal(battery_level_percent(4180), 100);
    zassert_equal(battery_level_percent(5000), 100);
}

ZTEST(battery_level, test_interpolates)
{
    zassert_equal(battery_level_percent(3800), 52);
    zassert_equal(battery_level_percent(3850), 60);
}

ZTEST(battery_level, test_never_falls_with_voltage)
{
    for (int mv = 3200; mv < 4300; mv++) {
        zassert_true(battery_level_percent(mv + 1) >= battery_level_percent(mv), "%d mV", mv);
    }
}
