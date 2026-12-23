#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define ZWIFT_BRAKE_MAX 100

struct zwift_keypad
{
    uint32_t buttons;
    int8_t brakes[2];
};

/* Zwift Ride keypad message. Set bits in buttons are pressed. */
bool zwift_keypad_parse(const uint8_t *data, size_t len, struct zwift_keypad *keypad);
