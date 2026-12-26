#pragma once

#include <stdint.h>

/* Shows the battery level on the display and keeps it updated. */
int battery_init(void);
/* In mAh, 0 = unknown. */
uint16_t battery_capacity(void);
void battery_set_capacity(uint16_t mah);
