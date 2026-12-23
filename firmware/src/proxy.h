#pragma once

#include <stdbool.h>
#include <stdint.h>

#include "display.h"

int proxy_init(void);
/* Updates the toolbar and the proxy status. */
void proxy_set_link(enum display_link link, bool connected);
void proxy_bike_data(const uint8_t *data, uint16_t len);
void proxy_heart_rate(uint8_t bpm);
void proxy_settings_changed(void);
void proxy_keypad(int side, uint32_t buttons, int8_t left_brake, int8_t right_brake);
