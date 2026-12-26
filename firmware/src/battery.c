#include <string.h>

#include <hal/nrf_power.h>
#include <zephyr/drivers/adc.h>
#include <zephyr/kernel.h>
#include <zephyr/logging/log.h>
#include <zephyr/settings/settings.h>

#include "battery.h"
#include "battery_estimate.h"
#include "battery_level.h"
#include "display.h"

LOG_MODULE_REGISTER(battery, LOG_LEVEL_INF);

#define UPDATE_PERIOD K_SECONDS(5)
#define VDDH_DIVIDER 5
#define SMOOTHING 8

static const struct adc_dt_spec vddh = ADC_DT_SPEC_GET(DT_PATH(zephyr_user));

static struct battery_estimate estimate;
static int smoothed;
static uint16_t capacity;

static int smooth(int millivolts)
{
    if (!smoothed) {
        smoothed = millivolts * SMOOTHING;
    }
    smoothed += millivolts - smoothed / SMOOTHING;
    return smoothed / SMOOTHING;
}

static int read_millivolts(int *millivolts)
{
    int16_t sample;
    struct adc_sequence sequence = {
        .buffer = &sample,
        .buffer_size = sizeof(sample),
    };
    int32_t value;
    int err = adc_sequence_init_dt(&vddh, &sequence);

    if (!err) {
        err = adc_read_dt(&vddh, &sequence);
    }
    if (err) {
        return err;
    }
    value = sample;
    err = adc_raw_to_millivolts_dt(&vddh, &value);
    *millivolts = value * VDDH_DIVIDER;
    return err;
}

static void update(struct k_work *work)
{
    struct display_battery shown = {
        .level = DISPLAY_NO_VALUE,
        .millivolts = DISPLAY_NO_VALUE,
        .milliamps = DISPLAY_NO_VALUE,
        .minutes_left = DISPLAY_NO_VALUE,
    };
    int millivolts;

    /* USB raises VDDH above the battery voltage. */
    if (nrf_power_usbregstatus_vbusdet_get(NRF_POWER)) {
        smoothed = 0;
        battery_estimate_reset(&estimate);
        shown.level = DISPLAY_BATTERY_USB;
    } else if (read_millivolts(&millivolts)) {
        LOG_ERR("read failed");
    } else {
        int64_t now = k_uptime_get();

        shown.millivolts = smooth(millivolts);
        shown.level = battery_level_percent(shown.millivolts);
        shown.minutes_left = battery_estimate_update(&estimate, shown.level, now);
        shown.milliamps = battery_estimate_current(&estimate, shown.level, now, capacity);
    }
    display_set_battery(&shown);
    k_work_schedule(k_work_delayable_from_work(work), UPDATE_PERIOD);
}

static K_WORK_DELAYABLE_DEFINE(update_work, update);

int battery_init(void)
{
    if (!adc_is_ready_dt(&vddh)) {
        LOG_ERR("ADC not ready");
        return -ENODEV;
    }
    int err = adc_channel_setup_dt(&vddh);

    if (err) {
        LOG_ERR("channel setup: %d", err);
        return err;
    }
    k_work_schedule(&update_work, K_NO_WAIT);
    return 0;
}

uint16_t battery_capacity(void)
{
    return capacity;
}

void battery_set_capacity(uint16_t mah)
{
    if (capacity != mah) {
        capacity = mah;
        settings_save_one("battery/mah", &capacity, sizeof(capacity));
    }
}

static int load_setting(const char *key, size_t len, settings_read_cb read_cb, void *cb_arg)
{
    if (strcmp(key, "mah") != 0 || len != sizeof(capacity)) {
        return -ENOENT;
    }
    return read_cb(cb_arg, &capacity, len) < 0 ? -EINVAL : 0;
}

SETTINGS_STATIC_HANDLER_DEFINE(battery, "battery", NULL, load_setting, NULL, NULL);
