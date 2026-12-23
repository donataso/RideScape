#include <string.h>

#include <zephyr/logging/log.h>
#include <zephyr/settings/settings.h>
#include <zephyr/sys/atomic.h>
#include <ant_interface.h>
#include <ant_key_manager.h>
#include <ant_parameters.h>
#include <ant_profiles/hrm/ant_hrm.h>

#include "ant_hr.h"
#include "hr_source.h"
#include "proxy.h"

LOG_MODULE_REGISTER(ant_hr, LOG_LEVEL_INF);

#define HRM_CHANNEL 0
#define ANT_PLUS_NETWORK 0
#define WILDCARD 0

HRM_DISP_CHANNEL_CONFIG_DEF(hrm, HRM_CHANNEL, WILDCARD, WILDCARD, ANT_PLUS_NETWORK,
                            HRM_MSG_PERIOD_4Hz);

static ant_hrm_profile_t hrm;
static uint16_t locked_number;
static atomic_t number_in_use;

static void set_number_in_use(uint16_t number)
{
    if (atomic_set(&number_in_use, number) != number) {
        proxy_settings_changed();
    }
}

static void update_number_in_use(void)
{
    uint16_t number;
    uint8_t type, trans;

    if (!ant_channel_id_get(HRM_CHANNEL, &number, &type, &trans)) {
        set_number_in_use(number);
    }
}

static void hrm_evt_handler(ant_hrm_profile_t *profile, ant_hrm_evt_t event)
{
    hr_source_ant_update(profile->page_0.computed_heart_rate);
}

static void ant_evt_handler(ant_evt_t *evt)
{
    ant_hrm_disp_evt_handler(evt, &hrm);

    if (evt->event == EVENT_RX) {
        update_number_in_use();
    } else if (evt->event == EVENT_CHANNEL_CLOSED) {
        set_number_in_use(0);
        int err = ant_channel_id_set(HRM_CHANNEL, locked_number, HRM_DEVICE_TYPE, WILDCARD);

        if (!err) {
            err = ant_hrm_disp_open(&hrm);
        }

        if (err) {
            LOG_ERR("reopen: %d", err);
        }
    }
}

int ant_hr_init(void)
{
    int err = ant_init();

    if (!err) {
        err = ant_cb_register(ant_evt_handler);
    }
    if (!err) {
        err = ant_plus_key_set(ANT_PLUS_NETWORK);
    }
    if (!err) {
        err = ant_hrm_disp_init(&hrm, HRM_DISP_CHANNEL_CONFIG(hrm), hrm_evt_handler);
    }
    if (!err) {
        err = ant_hrm_disp_open(&hrm);
    }
    if (err) {
        LOG_ERR("init: %d", err);
    }
    return err;
}

uint16_t ant_hr_device_number(void)
{
    return locked_number;
}

uint16_t ant_hr_number_in_use(void)
{
    return atomic_get(&number_in_use);
}

void ant_hr_set_device_number(uint16_t number)
{
    if (number == locked_number) {
        return;
    }
    locked_number = number;
    settings_save_one("ant_hr/dev", &locked_number, sizeof(locked_number));
    ant_channel_close(HRM_CHANNEL);
    proxy_settings_changed();
}

static int load_setting(const char *key, size_t len, settings_read_cb read_cb, void *cb_arg)
{
    if (strcmp(key, "dev") != 0 || len != sizeof(locked_number)) {
        return -ENOENT;
    }
    return read_cb(cb_arg, &locked_number, len) < 0 ? -EINVAL : 0;
}

static int commit_settings(void)
{
    if (locked_number) {
        ant_channel_close(HRM_CHANNEL);
    }
    return 0;
}

SETTINGS_STATIC_HANDLER_DEFINE(ant_hr, "ant_hr", NULL, load_setting, commit_settings, NULL);
