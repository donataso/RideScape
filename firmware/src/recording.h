#pragma once

#include <stdbool.h>
#include <stdint.h>

int recording_init(void);
void recording_keypad(int side, uint32_t buttons);
void recording_cadence(bool pedaling);
/* While the save, discard or cancel choice is open, the buttons only drive it. */
bool recording_choosing(void);
