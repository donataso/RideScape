#include <zephyr/ztest.h>

#include "ride_timer.h"
#include "zwift_keypad.h"

static struct ride_timer timer;

static void before(void *fixture)
{
    ride_timer_init(&timer);
}

static void press(int64_t at_ms, uint32_t button)
{
    ride_timer_keypad(&timer, at_ms, 0, button);
    ride_timer_keypad(&timer, at_ms + 100, 0, 0);
}

static void long_press(int64_t at_ms)
{
    ride_timer_keypad(&timer, at_ms, 1, ZWIFT_BUTTON_ON_OFF_RIGHT);
    ride_timer_tick(&timer, at_ms + RIDE_TIMER_LONG_PRESS_MS);
    ride_timer_keypad(&timer, at_ms + RIDE_TIMER_LONG_PRESS_MS + 100, 1, 0);
}

ZTEST(ride_timer, test_idle_is_zero)
{
    zassert_equal(timer.state, RIDE_TIMER_IDLE);
    zassert_equal(ride_timer_elapsed_ms(&timer, 10000), 0);
}

ZTEST(ride_timer, test_short_press_toggles)
{
    press(1000, ZWIFT_BUTTON_ON_OFF_LEFT);
    zassert_equal(timer.state, RIDE_TIMER_RUNNING);
    zassert_equal(ride_timer_elapsed_ms(&timer, 4100), 3000);
    press(5000, ZWIFT_BUTTON_ON_OFF_RIGHT);
    zassert_equal(timer.state, RIDE_TIMER_STOPPED);
    zassert_equal(ride_timer_elapsed_ms(&timer, 9000), 4000);
    press(10000, ZWIFT_BUTTON_ON_OFF_LEFT);
    zassert_equal(timer.state, RIDE_TIMER_RUNNING);
    zassert_equal(ride_timer_elapsed_ms(&timer, 11100), 5000);
}

ZTEST(ride_timer, test_pedaling_starts_after_window)
{
    ride_timer_cadence(&timer, 1000, true);
    ride_timer_tick(&timer, 1000 + RIDE_TIMER_PEDALING_MS - 1);
    zassert_equal(timer.state, RIDE_TIMER_IDLE);
    ride_timer_tick(&timer, 1000 + RIDE_TIMER_PEDALING_MS);
    zassert_equal(timer.state, RIDE_TIMER_RUNNING);
    zassert_equal(ride_timer_elapsed_ms(&timer, 1000 + RIDE_TIMER_PEDALING_MS),
                  RIDE_TIMER_PEDALING_MS);
}

ZTEST(ride_timer, test_short_pedaling_does_not_start)
{
    ride_timer_cadence(&timer, 1000, true);
    ride_timer_cadence(&timer, 3000, false);
    ride_timer_cadence(&timer, 4000, true);
    ride_timer_tick(&timer, 1000 + RIDE_TIMER_PEDALING_MS);
    zassert_equal(timer.state, RIDE_TIMER_IDLE);
}

ZTEST(ride_timer, test_auto_pause_drops_idle_time)
{
    press(0, ZWIFT_BUTTON_ON_OFF_LEFT);
    ride_timer_cadence(&timer, 200, true);
    ride_timer_cadence(&timer, 10000, false);
    ride_timer_tick(&timer, 10000 + RIDE_TIMER_AUTO_PAUSE_MS - 1);
    zassert_equal(timer.state, RIDE_TIMER_RUNNING);
    ride_timer_tick(&timer, 10000 + RIDE_TIMER_AUTO_PAUSE_MS);
    zassert_equal(timer.state, RIDE_TIMER_STOPPED);
    zassert_equal(ride_timer_elapsed_ms(&timer, 100000), 9900);
}

ZTEST(ride_timer, test_auto_pause_without_pedaling_after_start)
{
    press(0, ZWIFT_BUTTON_ON_OFF_LEFT);
    ride_timer_tick(&timer, 100 + RIDE_TIMER_AUTO_PAUSE_MS);
    zassert_equal(timer.state, RIDE_TIMER_STOPPED);
    zassert_equal(ride_timer_elapsed_ms(&timer, 200000), 0);
}

ZTEST(ride_timer, test_pedaling_resumes_after_window)
{
    press(0, ZWIFT_BUTTON_ON_OFF_LEFT);
    ride_timer_cadence(&timer, 1000, true);
    press(2000, ZWIFT_BUTTON_ON_OFF_LEFT);
    zassert_equal(timer.state, RIDE_TIMER_STOPPED);
    ride_timer_tick(&timer, 2100 + RIDE_TIMER_PEDALING_MS - 1);
    zassert_equal(timer.state, RIDE_TIMER_STOPPED);
    ride_timer_tick(&timer, 2100 + RIDE_TIMER_PEDALING_MS);
    zassert_equal(timer.state, RIDE_TIMER_RUNNING);
}

ZTEST(ride_timer, test_long_press_at_idle_does_nothing)
{
    long_press(0);
    zassert_false(timer.choosing);
    zassert_equal(timer.state, RIDE_TIMER_IDLE);
}

ZTEST(ride_timer, test_long_press_opens_choice_and_stops)
{
    press(0, ZWIFT_BUTTON_ON_OFF_LEFT);
    long_press(5000);
    zassert_true(timer.choosing);
    zassert_equal(timer.option, RIDE_TIMER_SAVE);
    zassert_equal(timer.state, RIDE_TIMER_STOPPED);
    zassert_equal(ride_timer_elapsed_ms(&timer, 9000), 6500);
}

ZTEST(ride_timer, test_choice_save_resets)
{
    press(0, ZWIFT_BUTTON_ON_OFF_LEFT);
    long_press(5000);
    press(8000, ZWIFT_BUTTON_RIGHT);
    zassert_false(timer.choosing);
    zassert_equal(timer.state, RIDE_TIMER_IDLE);
    zassert_equal(ride_timer_elapsed_ms(&timer, 9000), 0);
}

ZTEST(ride_timer, test_choice_navigation)
{
    press(0, ZWIFT_BUTTON_ON_OFF_LEFT);
    long_press(5000);
    press(8000, ZWIFT_BUTTON_UP);
    zassert_equal(timer.option, RIDE_TIMER_SAVE);
    press(8200, ZWIFT_BUTTON_DOWN);
    press(8400, ZWIFT_BUTTON_DOWN);
    press(8600, ZWIFT_BUTTON_DOWN);
    zassert_equal(timer.option, RIDE_TIMER_CANCEL);
    press(8800, ZWIFT_BUTTON_RIGHT);
    zassert_false(timer.choosing);
    zassert_equal(timer.state, RIDE_TIMER_STOPPED);
}

ZTEST(ride_timer, test_choice_discard_resets)
{
    press(0, ZWIFT_BUTTON_ON_OFF_LEFT);
    long_press(5000);
    press(8000, ZWIFT_BUTTON_DOWN);
    press(8200, ZWIFT_BUTTON_RIGHT);
    zassert_equal(timer.state, RIDE_TIMER_IDLE);
}

ZTEST(ride_timer, test_choice_cancel_with_left_or_on_off)
{
    press(0, ZWIFT_BUTTON_ON_OFF_LEFT);
    long_press(5000);
    press(8000, ZWIFT_BUTTON_LEFT);
    zassert_false(timer.choosing);
    long_press(9000);
    press(12000, ZWIFT_BUTTON_ON_OFF_LEFT);
    zassert_false(timer.choosing);
    zassert_equal(timer.state, RIDE_TIMER_STOPPED);
}

ZTEST(ride_timer, test_choice_blocks_auto_rules)
{
    press(0, ZWIFT_BUTTON_ON_OFF_LEFT);
    long_press(5000);
    ride_timer_cadence(&timer, 7000, true);
    ride_timer_tick(&timer, 7000 + RIDE_TIMER_PEDALING_MS);
    zassert_equal(timer.state, RIDE_TIMER_STOPPED);
}

ZTEST_SUITE(ride_timer, NULL, NULL, before, NULL, NULL);
