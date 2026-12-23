#pragma once

#include <stddef.h>
#include <stdint.h>

#define FTMS_OP_REQUEST_CONTROL 0x00
#define FTMS_OP_START 0x07
#define FTMS_OP_SET_SIMULATION 0x11
#define FTMS_OP_SET_WHEEL_CIRCUMFERENCE 0x12
#define FTMS_OP_RESPONSE 0x80
#define FTMS_RESULT_SUCCESS 0x01
#define FTMS_RESULT_NOT_SUPPORTED 0x02
#define FTMS_SIMULATION_LEN 7
#define FTMS_WHEEL_CIRCUMFERENCE_LEN 3

int ftms_init(void);
/* Full Control Point commands, opcode included. The latest value is kept and sent again after a reconnect. */
void ftms_set_simulation(const uint8_t command[FTMS_SIMULATION_LEN]);
void ftms_set_wheel_circumference(const uint8_t command[FTMS_WHEEL_CIRCUMFERENCE_LEN]);
