#pragma once

#include <stddef.h>
#include <stdint.h>

#include "ftms_command.h"

int ftms_init(void);
/* Full Control Point commands, opcode included. The latest value is kept and sent again after a reconnect. */
void ftms_set_simulation(const uint8_t command[FTMS_SIMULATION_LEN]);
void ftms_set_wheel_circumference(const uint8_t command[FTMS_WHEEL_CIRCUMFERENCE_LEN]);
