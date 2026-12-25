#pragma once

#include <stdint.h>

#include "ftms_command.h"

/* Grade in 0.01 %, as FTMS sends it. */
#define RIDE_GRADE_MIN (-1000)
#define RIDE_GRADE_MAX 2000
#define RIDE_GRADE_STEP 100
#define RIDE_SHIFT_STEP_LEFT 1
#define RIDE_SHIFT_STEP_RIGHT 2
#define RIDE_SIDES 2

enum ride_change
{
    RIDE_CHANGE_GRADE = 1 << 0,
    RIDE_CHANGE_GEAR = 1 << 1,
    RIDE_CHANGE_ALL = RIDE_CHANGE_GRADE | RIDE_CHANGE_GEAR,
};

struct ride_control
{
    uint8_t simulation[FTMS_SIMULATION_LEN];
    int16_t grade;
    int gear;
    uint32_t buttons[RIDE_SIDES];
};

void ride_control_init(struct ride_control *control);
/* Returns the buttons that went down. */
uint32_t ride_control_press(struct ride_control *control, int side, uint32_t buttons);
/* 1 = next screen, -1 = previous. */
int ride_control_screen_step(uint32_t pressed);
/* Return enum ride_change bits. */
unsigned int ride_control_apply(struct ride_control *control, uint32_t pressed);
unsigned int ride_control_take_simulation(struct ride_control *control,
                                          const uint8_t command[FTMS_SIMULATION_LEN]);
unsigned int ride_control_take_wheel(struct ride_control *control,
                                     const uint8_t command[FTMS_WHEEL_CIRCUMFERENCE_LEN]);
void ride_control_simulation(const struct ride_control *control,
                             uint8_t command[FTMS_SIMULATION_LEN]);
void ride_control_wheel(const struct ride_control *control,
                        uint8_t command[FTMS_WHEEL_CIRCUMFERENCE_LEN]);
