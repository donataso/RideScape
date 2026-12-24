#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define ZWIFT_BRAKE_MAX 100
#define ZWIFT_BUTTON_LEFT (1U << 0)
#define ZWIFT_BUTTON_UP (1U << 1)
#define ZWIFT_BUTTON_RIGHT (1U << 2)
#define ZWIFT_BUTTON_DOWN (1U << 3)
#define ZWIFT_BUTTON_SHIFT_UP_LEFT (1U << 8)
#define ZWIFT_BUTTON_SHIFT_DOWN_LEFT (1U << 9)
#define ZWIFT_BUTTON_ON_OFF_LEFT (1U << 11)
#define ZWIFT_BUTTON_SHIFT_UP_RIGHT (1U << 12)
#define ZWIFT_BUTTON_SHIFT_DOWN_RIGHT (1U << 13)
#define ZWIFT_BUTTON_ON_OFF_RIGHT (1U << 15)

struct zwift_keypad
{
    uint32_t buttons;
    int8_t brakes[2];
};

/* Zwift Ride keypad message. Set bits in buttons are pressed. */
bool zwift_keypad_parse(const uint8_t *data, size_t len, struct zwift_keypad *keypad);
