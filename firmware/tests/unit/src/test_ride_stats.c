#include <zephyr/ztest.h>

#include "ride_stats.h"

static struct ride_stats stats;

static void before(void *fixture)
{
    ride_stats_reset(&stats);
}

static void add(int seconds, struct ride_sample sample)
{
    for (int i = 0; i < seconds; i++) {
        ride_stats_add(&stats, &sample);
    }
}

ZTEST(ride_stats, test_no_samples)
{
    zassert_equal(ride_stats_average(&stats, RIDE_POWER), RIDE_NO_VALUE);
    zassert_equal(ride_stats_average(&stats, RIDE_SPEED), RIDE_NO_VALUE);
    zassert_equal(ride_stats_distance_m(&stats), 0);
}

ZTEST(ride_stats, test_averages_skip_missing_values)
{
    add(10, (struct ride_sample){{100, 80, RIDE_NO_VALUE, 3000, 0}});
    add(10, (struct ride_sample){{201, 90, 140, 2000, 0}});
    zassert_equal(ride_stats_average(&stats, RIDE_POWER), 151);
    zassert_equal(ride_stats_average(&stats, RIDE_CADENCE), 85);
    zassert_equal(ride_stats_average(&stats, RIDE_HEART_RATE), 140);
    zassert_equal(ride_stats_average(&stats, RIDE_SPEED), 2500);
}

ZTEST(ride_stats, test_distance_and_climb)
{
    /* 10 m/s for 100 s up 5 %, then 50 s down 2 % */
    add(100, (struct ride_sample){{200, 80, 120, 3600, 500}});
    add(50, (struct ride_sample){{50, 80, 120, 3600, -200}});
    zassert_equal(ride_stats_distance_m(&stats), 1500);
    zassert_equal(ride_stats_ascent_m(&stats), 50);
    zassert_equal(ride_stats_descent_m(&stats), 10);
}

ZTEST(ride_stats, test_drop_idle_keeps_the_pedaled_part)
{
    add(10, (struct ride_sample){{200, 80, 120, 3600, 0}});
    add(60, (struct ride_sample){{0, 0, 100, 0, 0}});
    ride_stats_drop_idle(&stats);
    zassert_equal(ride_stats_average(&stats, RIDE_POWER), 200);
    zassert_equal(ride_stats_average(&stats, RIDE_SPEED), 3600);
}

ZTEST(ride_stats, test_drop_idle_keeps_what_was_before_a_resume)
{
    add(10, (struct ride_sample){{200, 0, 120, 3600, 0}});
    ride_stats_resume(&stats);
    add(60, (struct ride_sample){{0, 0, 100, 0, 0}});
    ride_stats_drop_idle(&stats);
    zassert_equal(ride_stats_distance_m(&stats), 100);
}

ZTEST_SUITE(ride_stats, NULL, NULL, before, NULL, NULL);
