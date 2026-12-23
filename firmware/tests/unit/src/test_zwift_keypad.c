#include <zephyr/ztest.h>

#include "zwift_keypad.h"

ZTEST(zwift_keypad, test_released_buttons_varint)
{
    const uint8_t msg[] = {0x23, 0x08, 0xff, 0xff, 0x03};
    struct zwift_keypad keypad;

    zassert_true(zwift_keypad_parse(msg, sizeof(msg), &keypad));
    zassert_equal(keypad.buttons, 0);
}

ZTEST(zwift_keypad, test_pressed_bit_is_set)
{
    const uint8_t msg[] = {0x23, 0x08, 0xfe, 0xff, 0x03};
    struct zwift_keypad keypad;

    zassert_true(zwift_keypad_parse(msg, sizeof(msg), &keypad));
    zassert_equal(keypad.buttons, 0x0001);
}

ZTEST(zwift_keypad, test_buttons_fixed32)
{
    const uint8_t msg[] = {0x23, 0x0d, 0xfd, 0xff, 0x00, 0x00};
    struct zwift_keypad keypad;

    zassert_true(zwift_keypad_parse(msg, sizeof(msg), &keypad));
    zassert_equal(keypad.buttons, 0x0002);
}

ZTEST(zwift_keypad, test_left_brake_negated)
{
    const uint8_t msg[] = {0x23, 0x08, 0xff, 0xff, 0x03, 0x1a, 0x04, 0x08, 0x00, 0x10, 0x64};
    struct zwift_keypad keypad;

    zassert_true(zwift_keypad_parse(msg, sizeof(msg), &keypad));
    zassert_equal(keypad.brakes[0], -50);
    zassert_equal(keypad.brakes[1], 0);
}

ZTEST(zwift_keypad, test_right_brake_clamped)
{
    const uint8_t msg[] = {0x23, 0x08, 0xff, 0xff, 0x03, 0x1a, 0x05, 0x08, 0x01, 0x10, 0xd0, 0x0f};
    struct zwift_keypad keypad;

    zassert_true(zwift_keypad_parse(msg, sizeof(msg), &keypad));
    zassert_equal(keypad.brakes[1], ZWIFT_BRAKE_MAX);
}

ZTEST(zwift_keypad, test_rejects_other_message)
{
    const uint8_t msg[] = {0x2a, 0x08, 0x00};
    struct zwift_keypad keypad;

    zassert_false(zwift_keypad_parse(msg, sizeof(msg), &keypad));
}

ZTEST(zwift_keypad, test_rejects_truncated)
{
    const uint8_t msg[] = {0x23, 0x08, 0xff};
    struct zwift_keypad keypad;

    zassert_false(zwift_keypad_parse(msg, sizeof(msg), &keypad));
}

ZTEST(zwift_keypad, test_rejects_without_buttons)
{
    const uint8_t msg[] = {0x23, 0x1a, 0x02, 0x08, 0x01};
    struct zwift_keypad keypad;

    zassert_false(zwift_keypad_parse(msg, sizeof(msg), &keypad));
}

ZTEST_SUITE(zwift_keypad, NULL, NULL, NULL, NULL, NULL);
