#include <zephyr/sys/util.h>

#include "live_chart.h"

#define POWER_STEP 50
#define POWER_TOP_MIN 100
#define HR_STEP 10
#define HR_MARGIN 5

/* The default zones of src/core/hr-zones.ts. */
static const uint8_t zone_floors[] = {125, 138, 151, 164, 177};

void live_chart_init(struct live_chart *chart)
{
    chart->next = 0;
    for (int series = 0; series < LIVE_CHART_SERIES_COUNT; series++) {
        for (int i = 0; i < LIVE_CHART_SAMPLES; i++) {
            chart->values[series][i] = LIVE_CHART_NO_VALUE;
        }
    }
}

void live_chart_add(struct live_chart *chart, int power, int hr)
{
    chart->values[LIVE_CHART_POWER][chart->next] = (int16_t)CLAMP(power, -1, INT16_MAX);
    chart->values[LIVE_CHART_HR][chart->next] = (int16_t)hr;
    chart->next = (chart->next + 1) % LIVE_CHART_SAMPLES;
}

int live_chart_value(const struct live_chart *chart, enum live_chart_series series, int index)
{
    return chart->values[series][(chart->next + index) % LIVE_CHART_SAMPLES];
}

struct live_chart_scale live_chart_scale(const struct live_chart *chart,
                                         enum live_chart_series series)
{
    int min = INT16_MAX;
    int max = LIVE_CHART_NO_VALUE;

    for (int i = 0; i < LIVE_CHART_SAMPLES; i++) {
        int value = chart->values[series][i];

        if (value != LIVE_CHART_NO_VALUE) {
            min = MIN(min, value);
            max = MAX(max, value);
        }
    }
    if (series == LIVE_CHART_POWER) {
        return (struct live_chart_scale){
            0, MAX(POWER_TOP_MIN, DIV_ROUND_UP(MAX(max, 0), POWER_STEP) * POWER_STEP)};
    }
    if (max == LIVE_CHART_NO_VALUE) {
        return (struct live_chart_scale){0, HR_STEP};
    }
    return (struct live_chart_scale){MAX(0, min - HR_MARGIN) / HR_STEP * HR_STEP,
                                     DIV_ROUND_UP(max + HR_MARGIN, HR_STEP) * HR_STEP};
}

int live_chart_row(const struct live_chart_scale *scale, int value, int height)
{
    int span = scale->max - scale->min;

    return (height - 1) * (scale->max - CLAMP(value, scale->min, scale->max)) / span;
}

int live_chart_hr_zone(int hr)
{
    int zone = 0;

    while (zone < (int)ARRAY_SIZE(zone_floors) && hr >= zone_floors[zone]) {
        zone++;
    }
    return zone;
}
