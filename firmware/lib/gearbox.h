#pragma once

#include <stdint.h>

#define GEARBOX_COUNT 24
#define GEARBOX_START (GEARBOX_COUNT / 2)

/* Gears run easiest first. Wheel circumference is in 0.1 mm, as FTMS sends it. */
float gearbox_ratio(int gear);
uint16_t gearbox_wheel_circumference(int gear);
int gearbox_nearest(uint16_t wheel_circumference);
