#pragma once

#include <stdint.h>

#define LIVE_CHART_SAMPLES 160
#define LIVE_CHART_NO_VALUE (-1)

enum live_chart_series
{
    LIVE_CHART_POWER,
    LIVE_CHART_HR,
    LIVE_CHART_SERIES_COUNT,
};

/* The newest samples of power and heart rate. */
struct live_chart
{
    int16_t values[LIVE_CHART_SERIES_COUNT][LIVE_CHART_SAMPLES];
    int next;
};

struct live_chart_scale
{
    int min;
    int max;
};

void live_chart_init(struct live_chart *chart);
void live_chart_add(struct live_chart *chart, int power, int hr);
/* Index 0 is the oldest. */
int live_chart_value(const struct live_chart *chart, enum live_chart_series series, int index);
struct live_chart_scale live_chart_scale(const struct live_chart *chart,
                                         enum live_chart_series series);
/* 0 = top. */
int live_chart_row(const struct live_chart_scale *scale, int value, int height);
/* 1..5; 0 below zone 1. */
int live_chart_hr_zone(int hr);
