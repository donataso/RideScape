#pragma once

#include <stdbool.h>
#include <stdint.h>

#include "bike_data.h"

int recording_init(void);
void recording_keypad(int side, uint32_t buttons);
/* Keeps the values of fields that the message does not have. */
void recording_bike(const struct bike_data *data);
void recording_no_bike(void);
/* 0 = no heart rate. */
void recording_heart_rate(uint8_t bpm);
/* 0.01 % */
void recording_grade(int16_t grade);
/* While the save, discard or cancel choice is open, the buttons only drive it. */
bool recording_choosing(void);
