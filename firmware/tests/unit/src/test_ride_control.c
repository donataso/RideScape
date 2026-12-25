#include <zephyr/sys/byteorder.h>
#include <zephyr/ztest.h>

#include "gearbox.h"
#include "ride_control.h"
#include "zwift_keypad.h"

static struct ride_control control;

static void before(void *fixture)
{
    ride_control_init(&control);
}

static unsigned int press(int side, uint32_t buttons)
{
    unsigned int changes = ride_control_apply(&control, ride_control_press(&control, side, buttons));

    ride_control_apply(&control, ride_control_press(&control, side, 0));
    return changes;
}

ZTEST(ride_control, test_start)
{
    uint8_t simulation[FTMS_SIMULATION_LEN];
    const uint8_t expected[] = {FTMS_OP_SET_SIMULATION, 0, 0, 0, 0, 40, 51};

    zassert_equal(control.gear, GEARBOX_START);
    ride_control_simulation(&control, simulation);
    zassert_mem_equal(simulation, expected, sizeof(expected));
}

ZTEST(ride_control, test_grade_buttons)
{
    zassert_equal(press(0, ZWIFT_BUTTON_UP), RIDE_CHANGE_GRADE);
    zassert_equal(control.grade, RIDE_GRADE_STEP);
    press(1, ZWIFT_BUTTON_DOWN);
    press(1, ZWIFT_BUTTON_DOWN);
    zassert_equal(control.grade, -RIDE_GRADE_STEP);
}

ZTEST(ride_control, test_grade_limits)
{
    for (int i = 0; i < 40; i++) {
        press(0, ZWIFT_BUTTON_UP);
    }
    zassert_equal(control.grade, RIDE_GRADE_MAX);
    zassert_equal(press(0, ZWIFT_BUTTON_UP), 0);
    for (int i = 0; i < 40; i++) {
        press(0, ZWIFT_BUTTON_DOWN);
    }
    zassert_equal(control.grade, RIDE_GRADE_MIN);
}

ZTEST(ride_control, test_shift_buttons)
{
    zassert_equal(press(0, ZWIFT_BUTTON_SHIFT_UP_LEFT), RIDE_CHANGE_GEAR);
    zassert_equal(control.gear, GEARBOX_START + 1);
    press(1, ZWIFT_BUTTON_SHIFT_UP_RIGHT);
    zassert_equal(control.gear, GEARBOX_START + 3);
    press(0, ZWIFT_BUTTON_SHIFT_DOWN_LEFT);
    zassert_equal(control.gear, GEARBOX_START + 2);
    press(1, ZWIFT_BUTTON_SHIFT_DOWN_RIGHT);
    press(1, ZWIFT_BUTTON_SHIFT_DOWN_RIGHT);
    zassert_equal(control.gear, GEARBOX_START - 2);
}

ZTEST(ride_control, test_gear_limits)
{
    for (int i = 0; i < GEARBOX_COUNT; i++) {
        press(0, ZWIFT_BUTTON_SHIFT_DOWN_LEFT);
    }
    zassert_equal(control.gear, 0);
    zassert_equal(press(0, ZWIFT_BUTTON_SHIFT_DOWN_LEFT), 0);
}

ZTEST(ride_control, test_held_button_acts_once)
{
    ride_control_apply(&control, ride_control_press(&control, 0, ZWIFT_BUTTON_UP));
    zassert_equal(ride_control_apply(&control, ride_control_press(&control, 0, ZWIFT_BUTTON_UP)),
                  0);
    zassert_equal(control.grade, RIDE_GRADE_STEP);
}

ZTEST(ride_control, test_sides_are_separate)
{
    ride_control_press(&control, 0, ZWIFT_BUTTON_UP);
    zassert_equal(ride_control_press(&control, 1, ZWIFT_BUTTON_UP), ZWIFT_BUTTON_UP);
    zassert_equal(ride_control_press(&control, 2, ZWIFT_BUTTON_UP), 0);
}

ZTEST(ride_control, test_take_web_simulation)
{
    const uint8_t web[] = {FTMS_OP_SET_SIMULATION, 0x10, 0x00, 0x51, 0x01, 30, 60};
    uint8_t simulation[FTMS_SIMULATION_LEN];

    zassert_equal(ride_control_take_simulation(&control, web), RIDE_CHANGE_GRADE);
    zassert_equal(control.grade, 337);
    press(0, ZWIFT_BUTTON_UP);
    ride_control_simulation(&control, simulation);
    zassert_equal((int16_t)sys_get_le16(&simulation[3]), 437);
    zassert_equal(simulation[1], 0x10);
    zassert_equal(simulation[5], 30);
    zassert_equal(simulation[6], 60);
}

ZTEST(ride_control, test_take_web_negative_grade)
{
    const uint8_t web[] = {FTMS_OP_SET_SIMULATION, 0, 0, 0x0c, 0xfe, 40, 51};

    ride_control_take_simulation(&control, web);
    zassert_equal(control.grade, -500);
}

ZTEST(ride_control, test_take_web_wheel)
{
    uint8_t web[FTMS_WHEEL_CIRCUMFERENCE_LEN] = {FTMS_OP_SET_WHEEL_CIRCUMFERENCE};
    uint8_t wheel[FTMS_WHEEL_CIRCUMFERENCE_LEN];

    sys_put_le16(gearbox_wheel_circumference(5), &web[1]);
    zassert_equal(ride_control_take_wheel(&control, web), RIDE_CHANGE_GEAR);
    zassert_equal(control.gear, 5);
    ride_control_wheel(&control, wheel);
    zassert_mem_equal(wheel, web, sizeof(web));
}

ZTEST(ride_control, test_screen_step)
{
    zassert_equal(ride_control_screen_step(ZWIFT_BUTTON_RIGHT), 1);
    zassert_equal(ride_control_screen_step(ZWIFT_BUTTON_LEFT), -1);
    zassert_equal(ride_control_screen_step(ZWIFT_BUTTON_UP), 0);
}

ZTEST_SUITE(ride_control, NULL, NULL, before, NULL, NULL);
