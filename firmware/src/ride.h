#pragma once

#include <stdbool.h>
#include <stdint.h>

#include "ftms_command.h"

int ride_init(void);
void ride_keypad(int side, uint32_t buttons);
/* While the web app is connected, it controls the trainer and the device only follows. */
void ride_set_web(bool connected);
void ride_web_simulation(const uint8_t command[FTMS_SIMULATION_LEN]);
void ride_web_wheel(const uint8_t command[FTMS_WHEEL_CIRCUMFERENCE_LEN]);
