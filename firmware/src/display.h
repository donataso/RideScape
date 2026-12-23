#pragma once

#include <stdbool.h>
#include <stdint.h>

#define DISPLAY_NO_VALUE (-1)

enum display_link {
	DISPLAY_LINK_TRAINER,
	DISPLAY_LINK_LEFT_CONTROLLER,
	DISPLAY_LINK_RIGHT_CONTROLLER,
	DISPLAY_LINK_HR,
	DISPLAY_LINK_COUNT,
};

enum display_metric {
	DISPLAY_POWER,
	DISPLAY_HR,
	DISPLAY_CADENCE,
	DISPLAY_RIDE_TIME,
	DISPLAY_METRIC_COUNT,
};

int display_init(void);
void display_set_link(enum display_link link, bool connected);
/* Ride time in seconds. DISPLAY_NO_VALUE shows "--". */
void display_set_metric(enum display_metric metric, int32_t value);
/* DISPLAY_NO_VALUE hides it. */
void display_show_passkey(int32_t passkey);
