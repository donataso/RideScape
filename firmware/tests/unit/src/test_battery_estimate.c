#include <zephyr/ztest.h>

#include "battery_estimate.h"

#define MIN_MS 60000LL

static struct battery_estimate estimate;

static void before(void *fixture)
{
    battery_estimate_reset(&estimate);
    battery_estimate_update(&estimate, 90, 0);
    battery_estimate_update(&estimate, 80, BATTERY_ESTIMATE_SETTLE_MS);
}

ZTEST_SUITE(battery_estimate, NULL, NULL, before, NULL, NULL);

ZTEST(battery_estimate, test_unknown_until_enough_drop)
{
    zassert_equal(battery_estimate_update(&estimate, 76, 31 * MIN_MS), BATTERY_ESTIMATE_NONE);
}

ZTEST(battery_estimate, test_uses_average_rate_after_settling)
{
    zassert_equal(battery_estimate_update(&estimate, 70, 61 * MIN_MS), 420);
    zassert_equal(battery_estimate_update(&estimate, 0, 481 * MIN_MS), 0);
}

ZTEST(battery_estimate, test_rising_level_gives_no_estimate)
{
    zassert_equal(battery_estimate_update(&estimate, 85, 61 * MIN_MS), BATTERY_ESTIMATE_NONE);
}

ZTEST(battery_estimate, test_reset_starts_again)
{
    battery_estimate_reset(&estimate);
    zassert_equal(battery_estimate_update(&estimate, 40, 100 * MIN_MS), BATTERY_ESTIMATE_NONE);
}

ZTEST(battery_estimate, test_current_from_capacity)
{
    zassert_equal(battery_estimate_current(&estimate, 70, 46 * MIN_MS, 150), 20);
    zassert_equal(battery_estimate_current(&estimate, 70, 901 * MIN_MS, 3000), 20);
}

ZTEST(battery_estimate, test_current_unknown)
{
    zassert_equal(battery_estimate_current(&estimate, 70, 46 * MIN_MS, 0), BATTERY_ESTIMATE_NONE);
    zassert_equal(battery_estimate_current(&estimate, 76, 46 * MIN_MS, 150), BATTERY_ESTIMATE_NONE);
    battery_estimate_reset(&estimate);
    zassert_equal(battery_estimate_current(&estimate, 0, 46 * MIN_MS, 150), BATTERY_ESTIMATE_NONE);
}
