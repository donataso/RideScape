#pragma once

#include <stdint.h>

int ant_hr_init(void);
/* 0 = any strap. */
uint16_t ant_hr_device_number(void);
void ant_hr_set_device_number(uint16_t number);
/* 0 = none. */
uint16_t ant_hr_number_in_use(void);
