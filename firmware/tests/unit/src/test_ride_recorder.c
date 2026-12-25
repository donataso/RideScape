#include <string.h>

#include <zephyr/ztest.h>

#include "ride_recorder.h"
#include "zwift_keypad.h"

static struct ride_timer timer;
static struct ride_recorder recorder;
static struct ride_sample sample;

static uint8_t ride[512];
static size_t ride_len;
static int begun;
static int64_t begin_ms;
static int saved;
static int discarded;

static void on_begin(int64_t start_ms)
{
    begun++;
    begin_ms = start_ms;
    ride_len = 0;
}

static void on_data(const uint8_t *item, size_t len)
{
    zassert_true(ride_len + len <= sizeof(ride));
    memcpy(&ride[ride_len], item, len);
    ride_len += len;
}

static void on_end(bool save)
{
    if (save) {
        saved++;
    } else {
        discarded++;
    }
}

static const struct ride_sink sink = {.begin = on_begin, .data = on_data, .end = on_end};

static void before(void *fixture)
{
    ride_timer_init(&timer);
    ride_recorder_init(&recorder, &sink);
    sample = (struct ride_sample){{100, 80, 120, 2500, 0}};
    ride_len = 0;
    begun = saved = discarded = 0;
}

static void update(int64_t now_ms)
{
    ride_recorder_update(&recorder, &timer, now_ms, &sample);
}

static void run_until(int64_t from_ms, int64_t to_ms)
{
    for (int64_t now_ms = from_ms; now_ms <= to_ms; now_ms += 100) {
        ride_timer_tick(&timer, now_ms);
        update(now_ms);
    }
}

static void press(int64_t at_ms, uint32_t button)
{
    ride_timer_keypad(&timer, at_ms, 0, button);
    update(at_ms);
    ride_timer_keypad(&timer, at_ms, 0, 0);
    update(at_ms);
}

static uint32_t samples(void)
{
    struct ride_counter counter = {0};

    ride_counter_feed(&counter, ride, ride_len);
    return counter.samples;
}

static void open_choice(int64_t at_ms)
{
    ride_timer_keypad(&timer, at_ms, 0, ZWIFT_BUTTON_ON_OFF_LEFT);
    ride_timer_tick(&timer, at_ms + RIDE_TIMER_LONG_PRESS_MS);
    update(at_ms + RIDE_TIMER_LONG_PRESS_MS);
    ride_timer_keypad(&timer, at_ms + RIDE_TIMER_LONG_PRESS_MS, 0, 0);
}

ZTEST(ride_recorder, test_one_sample_per_second)
{
    press(10000, ZWIFT_BUTTON_ON_OFF_LEFT);
    zassert_equal(begun, 1);
    zassert_equal(begin_ms, 10000);
    run_until(10100, 20000);
    zassert_equal(samples(), 10);
}

ZTEST(ride_recorder, test_pedaling_start_has_the_earlier_samples)
{
    run_until(5000, 9900);
    ride_timer_cadence(&timer, 10000, true);
    sample.values[RIDE_POWER] = 200;
    run_until(10000, 15000);
    zassert_equal(begun, 1);
    zassert_equal(begin_ms, 10000);
    zassert_equal(samples(), 5);
    /* The first sample has the power from the pedaling, not from before it. */
    zassert_equal(ride[1], (201 << 1 & 0x7f) | 0x80);
}

ZTEST(ride_recorder, test_manual_pause)
{
    uint8_t pause[RIDE_ITEM_MAX];

    press(1000, ZWIFT_BUTTON_ON_OFF_LEFT);
    run_until(1100, 4000);
    press(4000, ZWIFT_BUTTON_ON_OFF_LEFT);
    size_t at = ride_len;

    run_until(4100, 34000);
    zassert_equal(ride_len, at);
    press(34000, ZWIFT_BUTTON_ON_OFF_LEFT);
    size_t len = ride_encode_pause(30000, pause);

    zassert_equal(ride_len, at + len);
    zassert_mem_equal(&ride[at], pause, len);
    run_until(34100, 36000);
    zassert_equal(samples(), 5);
}

ZTEST(ride_recorder, test_auto_pause_drops_the_idle_samples)
{
    ride_timer_cadence(&timer, 0, true);
    press(1000, ZWIFT_BUTTON_ON_OFF_LEFT);
    run_until(1100, 11000);
    ride_timer_cadence(&timer, 11000, false);
    run_until(11100, 11000 + RIDE_TIMER_AUTO_PAUSE_MS + 1000);
    zassert_equal(timer.state, RIDE_TIMER_STOPPED);
    zassert_equal(samples(), 10);
}

ZTEST(ride_recorder, test_stats_follow_the_ride)
{
    ride_timer_cadence(&timer, 0, true);
    press(1000, ZWIFT_BUTTON_ON_OFF_LEFT);
    run_until(1100, 11000);
    ride_timer_cadence(&timer, 11000, false);
    sample = (struct ride_sample){{0, 0, 90, 0, 0}};
    run_until(11100, 20000);
    zassert_equal(ride_stats_average(&recorder.stats, RIDE_POWER), 53);
    run_until(20100, 11000 + RIDE_TIMER_AUTO_PAUSE_MS + 1000);
    zassert_equal(ride_stats_average(&recorder.stats, RIDE_POWER), 100);
    open_choice(80000);
    press(82000, ZWIFT_BUTTON_RIGHT);
    zassert_equal(ride_stats_average(&recorder.stats, RIDE_POWER), RIDE_NO_VALUE);
}

ZTEST(ride_recorder, test_save_and_discard)
{
    press(1000, ZWIFT_BUTTON_ON_OFF_LEFT);
    open_choice(5000);
    press(7000, ZWIFT_BUTTON_RIGHT);
    zassert_equal(saved, 1);
    zassert_equal(discarded, 0);

    press(10000, ZWIFT_BUTTON_ON_OFF_LEFT);
    zassert_equal(begun, 2);
    open_choice(15000);
    press(17000, ZWIFT_BUTTON_DOWN);
    press(17100, ZWIFT_BUTTON_RIGHT);
    zassert_equal(saved, 1);
    zassert_equal(discarded, 1);
}

ZTEST_SUITE(ride_recorder, NULL, NULL, before, NULL, NULL);
