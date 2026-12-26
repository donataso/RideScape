#include <hal/nrf_power.h>
#include <zephyr/drivers/adc.h>
#include <zephyr/kernel.h>
#include <zephyr/logging/log.h>

#include "battery.h"
#include "battery_level.h"
#include "display.h"

LOG_MODULE_REGISTER(battery, LOG_LEVEL_INF);

#define UPDATE_PERIOD K_SECONDS(5)
#define VDDH_DIVIDER 5

static const struct adc_dt_spec vddh = ADC_DT_SPEC_GET(DT_PATH(zephyr_user));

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
    /* USB raises VDDH above the battery voltage. */
    if (nrf_power_usbregstatus_vbusdet_get(NRF_POWER)) {
        display_set_battery(DISPLAY_BATTERY_USB);
    } else {
        int millivolts;
        int err = read_millivolts(&millivolts);

        if (err) {
            LOG_ERR("read: %d", err);
            display_set_battery(DISPLAY_NO_VALUE);
        } else {
            display_set_battery(battery_level_percent(millivolts));
        }
    }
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
