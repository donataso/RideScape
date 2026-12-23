#pragma once

#include <stdint.h>

int hr_source_init(void);
void hr_source_ant_update(uint8_t bpm);
void hr_source_ble_update(uint8_t bpm);
