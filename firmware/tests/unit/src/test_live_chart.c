#include <zephyr/ztest.h>

#include "live_chart.h"

static struct live_chart chart;

static void before(void *fixture)
{
    live_chart_init(&chart);
}

ZTEST(live_chart, test_newest_is_last)
{
    for (int i = 0; i < LIVE_CHART_SAMPLES + 5; i++) {
        live_chart_add(&chart, i, 100);
    }
    zassert_equal(live_chart_value(&chart, LIVE_CHART_POWER, 0), 5);
    zassert_equal(live_chart_value(&chart, LIVE_CHART_POWER, LIVE_CHART_SAMPLES - 1),
                  LIVE_CHART_SAMPLES + 4);
}

ZTEST(live_chart, test_scales)
{
    struct live_chart_scale power = live_chart_scale(&chart, LIVE_CHART_POWER);

    zassert_equal(power.min, 0);
    zassert_equal(power.max, 100);
    live_chart_add(&chart, 210, 128);
    live_chart_add(&chart, 180, 141);
    live_chart_add(&chart, LIVE_CHART_NO_VALUE, LIVE_CHART_NO_VALUE);
    power = live_chart_scale(&chart, LIVE_CHART_POWER);
    zassert_equal(power.max, 250);

    struct live_chart_scale hr = live_chart_scale(&chart, LIVE_CHART_HR);

    zassert_equal(hr.min, 120);
    zassert_equal(hr.max, 150);
    zassert_equal(live_chart_row(&hr, 150, 100), 0);
    zassert_equal(live_chart_row(&hr, 120, 100), 99);
}

ZTEST(live_chart, test_hr_zones)
{
    zassert_equal(live_chart_hr_zone(LIVE_CHART_NO_VALUE), 0);
    zassert_equal(live_chart_hr_zone(124), 0);
    zassert_equal(live_chart_hr_zone(125), 1);
    zassert_equal(live_chart_hr_zone(163), 3);
    zassert_equal(live_chart_hr_zone(200), 5);
}

ZTEST_SUITE(live_chart, NULL, NULL, before, NULL, NULL);
