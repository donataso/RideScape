#include <string.h>

#include <zephyr/sys/byteorder.h>
#include <zephyr/sys/util.h>

#include "gearbox.h"
#include "ride_control.h"
#include "zwift_keypad.h"

#define GRADE_OFFSET 3
#define DEFAULT_CRR 40
#define DEFAULT_CW 51

void ride_control_init(struct ride_control *control)
{
    *control = (struct ride_control){
        .simulation = {FTMS_OP_SET_SIMULATION, 0, 0, 0, 0, DEFAULT_CRR, DEFAULT_CW},
        .gear = GEARBOX_START,
    };
}

uint32_t ride_control_press(struct ride_control *control, int side, uint32_t buttons)
{
    if (side < 0 || side >= RIDE_SIDES) {
        return 0;
    }
    uint32_t pressed = buttons & ~control->buttons[side];

    control->buttons[side] = buttons;
    return pressed;
}

static int shift(uint32_t pressed, uint32_t up, uint32_t down, int step)
{
    return ((pressed & up) ? step : 0) - ((pressed & down) ? step : 0);
}

int ride_control_screen_step(uint32_t pressed)
{
    return shift(pressed, ZWIFT_BUTTON_RIGHT, ZWIFT_BUTTON_LEFT, 1);
}

unsigned int ride_control_apply(struct ride_control *control, uint32_t pressed)
{
    unsigned int changes = 0;
    int16_t grade = control->grade;
    int gear = control->gear;

    if (pressed & ZWIFT_BUTTON_UP) {
        grade = MIN(RIDE_GRADE_MAX, grade + RIDE_GRADE_STEP);
    }
    if (pressed & ZWIFT_BUTTON_DOWN) {
        grade = MAX(RIDE_GRADE_MIN, grade - RIDE_GRADE_STEP);
    }
    gear += shift(pressed, ZWIFT_BUTTON_SHIFT_UP_LEFT, ZWIFT_BUTTON_SHIFT_DOWN_LEFT,
                  RIDE_SHIFT_STEP_LEFT);
    gear += shift(pressed, ZWIFT_BUTTON_SHIFT_UP_RIGHT, ZWIFT_BUTTON_SHIFT_DOWN_RIGHT,
                  RIDE_SHIFT_STEP_RIGHT);
    gear = CLAMP(gear, 0, GEARBOX_COUNT - 1);
    if (grade != control->grade) {
        control->grade = grade;
        changes |= RIDE_CHANGE_GRADE;
    }
    if (gear != control->gear) {
        control->gear = gear;
        changes |= RIDE_CHANGE_GEAR;
    }
    return changes;
}

unsigned int ride_control_take_simulation(struct ride_control *control,
                                          const uint8_t command[FTMS_SIMULATION_LEN])
{
    int16_t grade = (int16_t)sys_get_le16(&command[GRADE_OFFSET]);
    unsigned int changes = grade != control->grade ? RIDE_CHANGE_GRADE : 0;

    memcpy(control->simulation, command, FTMS_SIMULATION_LEN);
    control->grade = grade;
    return changes;
}

unsigned int ride_control_take_wheel(struct ride_control *control,
                                     const uint8_t command[FTMS_WHEEL_CIRCUMFERENCE_LEN])
{
    int gear = gearbox_nearest(sys_get_le16(&command[1]));
    unsigned int changes = gear != control->gear ? RIDE_CHANGE_GEAR : 0;

    control->gear = gear;
    return changes;
}

void ride_control_simulation(const struct ride_control *control,
                             uint8_t command[FTMS_SIMULATION_LEN])
{
    memcpy(command, control->simulation, FTMS_SIMULATION_LEN);
    sys_put_le16((uint16_t)control->grade, &command[GRADE_OFFSET]);
}

void ride_control_wheel(const struct ride_control *control,
                        uint8_t command[FTMS_WHEEL_CIRCUMFERENCE_LEN])
{
    command[0] = FTMS_OP_SET_WHEEL_CIRCUMFERENCE;
    sys_put_le16(gearbox_wheel_circumference(control->gear), &command[1]);
}
