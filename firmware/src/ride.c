#include <zephyr/kernel.h>

#include "display.h"
#include "ftms.h"
#include "gearbox.h"
#include "recording.h"
#include "ride.h"
#include "ride_control.h"

static K_MUTEX_DEFINE(lock);
static struct ride_control control;
static bool web_connected;

static void show(void)
{
    display_set_ride(control.grade, control.gear + 1, GEARBOX_COUNT);
    recording_grade(control.grade);
}

static void send(unsigned int changes)
{
    if (changes & RIDE_CHANGE_GRADE) {
        uint8_t simulation[FTMS_SIMULATION_LEN];

        ride_control_simulation(&control, simulation);
        ftms_set_simulation(simulation);
    }
    if (changes & RIDE_CHANGE_GEAR) {
        uint8_t wheel[FTMS_WHEEL_CIRCUMFERENCE_LEN];

        ride_control_wheel(&control, wheel);
        ftms_set_wheel_circumference(wheel);
    }
}

void ride_keypad(int side, uint32_t buttons)
{
    k_mutex_lock(&lock, K_FOREVER);
    uint32_t pressed = ride_control_press(&control, side, buttons);

    bool choosing = recording_choosing();

    if (!choosing) {
        display_step_screen(ride_control_screen_step(pressed));
    }
    if (!web_connected && !choosing) {
        unsigned int changes = ride_control_apply(&control, pressed);

        send(changes);
        if (changes) {
            show();
        }
    }
    k_mutex_unlock(&lock);
}

void ride_set_web(bool connected)
{
    k_mutex_lock(&lock, K_FOREVER);
    web_connected = connected;
    if (!connected) {
        send(RIDE_CHANGE_ALL);
    }
    k_mutex_unlock(&lock);
}

void ride_web_simulation(const uint8_t command[FTMS_SIMULATION_LEN])
{
    k_mutex_lock(&lock, K_FOREVER);
    if (ride_control_take_simulation(&control, command)) {
        show();
    }
    k_mutex_unlock(&lock);
}

void ride_web_wheel(const uint8_t command[FTMS_WHEEL_CIRCUMFERENCE_LEN])
{
    k_mutex_lock(&lock, K_FOREVER);
    if (ride_control_take_wheel(&control, command)) {
        show();
    }
    k_mutex_unlock(&lock);
}

int ride_init(void)
{
    k_mutex_lock(&lock, K_FOREVER);
    ride_control_init(&control);
    send(RIDE_CHANGE_ALL);
    show();
    k_mutex_unlock(&lock);
    return 0;
}
