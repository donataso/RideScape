#pragma once

#include <stdbool.h>
#include <stdint.h>

#define DISPLAY_NO_VALUE (-1)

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
    DISPLAY_METRIC_COUNT,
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
/* Ride time in seconds. DISPLAY_NO_VALUE shows "--". */
void display_set_metric(enum display_metric metric, int32_t value);
/* Grade in 0.01 %. Gear counts from 1. */
void display_set_ride(int16_t grade, int gear, int gear_count);
void display_set_timer(enum display_timer timer);
/* Covers the metrics with the save, discard or cancel choice. */
void display_set_choice(bool open, int option);
