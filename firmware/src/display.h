#pragma once

#include <stdbool.h>
#include <stdint.h>

#define DISPLAY_NO_VALUE (-1)
#define DISPLAY_BATTERY_USB 101

enum display_link
{
    DISPLAY_LINK_TRAINER,
    DISPLAY_LINK_LEFT_CONTROLLER,
    DISPLAY_LINK_RIGHT_CONTROLLER,
    DISPLAY_LINK_HR,
    DISPLAY_LINK_COUNT,
};

enum display_metric
{
    DISPLAY_POWER,
    DISPLAY_HR,
    DISPLAY_CADENCE,
    DISPLAY_RIDE_TIME,
    DISPLAY_SPEED,
    DISPLAY_DISTANCE,
    DISPLAY_ASCENT,
    DISPLAY_DESCENT,
    DISPLAY_AVG_POWER,
    DISPLAY_AVG_HR,
    DISPLAY_AVG_CADENCE,
    DISPLAY_AVG_SPEED,
    DISPLAY_METRIC_COUNT,
};

/* DISPLAY_NO_VALUE shows "--". */
struct display_battery
{
    /* In %, or DISPLAY_BATTERY_USB. DISPLAY_NO_VALUE hides the icon. */
    int level;
    int millivolts;
    int milliamps;
    int minutes_left;
};

enum display_bluetooth
{
    DISPLAY_BLUETOOTH_NAME,
    DISPLAY_BLUETOOTH_WEB,
    DISPLAY_BLUETOOTH_TRAINER,
    DISPLAY_BLUETOOTH_LEFT,
    DISPLAY_BLUETOOTH_RIGHT,
    DISPLAY_BLUETOOTH_HR,
    DISPLAY_BLUETOOTH_COUNT,
};

enum display_timer
{
    DISPLAY_TIMER_IDLE,
    DISPLAY_TIMER_RUNNING,
    DISPLAY_TIMER_STOPPED,
};

int display_init(void);
void display_set_link(enum display_link link, bool connected);
/* Blinks the icon until the link is connected. */
void display_set_connecting(enum display_link link, bool connecting);
/* Time in s, speed in 0.01 km/h, distance and climb in m. DISPLAY_NO_VALUE shows "--". */
void display_set_metric(enum display_metric metric, int32_t value);
/* One sample per second. DISPLAY_NO_VALUE leaves a gap. */
void display_add_chart(int power, int hr);
/* Moves through the screens and wraps around. */
void display_step_screen(int step);
/* Grade in 0.01 %. Gear counts from 1. */
void display_set_ride(int16_t grade, int gear, int gear_count);
void display_set_battery(const struct display_battery *value);
/* The detail is right-aligned. */
void display_set_bluetooth(enum display_bluetooth row, const char *text, const char *detail);
void display_set_timer(enum display_timer timer);
/* Covers the metrics with the save, discard or cancel choice. */
void display_set_choice(bool open, int option);
