#include <zephyr/logging/log.h>
#include <ant_interface.h>
#include <ant_key_manager.h>
#include <ant_parameters.h>
#include <ant_profiles/hrm/ant_hrm.h>

#include "ant_hr.h"
#include "hr_source.h"

LOG_MODULE_REGISTER(ant_hr, LOG_LEVEL_INF);

#define HRM_CHANNEL 0
#define ANT_PLUS_NETWORK 0
#define WILDCARD 0

HRM_DISP_CHANNEL_CONFIG_DEF(hrm, HRM_CHANNEL, WILDCARD, WILDCARD, ANT_PLUS_NETWORK,
			    HRM_MSG_PERIOD_4Hz);

static ant_hrm_profile_t hrm;

static void hrm_evt_handler(ant_hrm_profile_t *profile, ant_hrm_evt_t event)
{
	hr_source_ant_update(profile->page_0.computed_heart_rate);
}

static void ant_evt_handler(ant_evt_t *evt)
{
	ant_hrm_disp_evt_handler(evt, &hrm);

	if (evt->event == EVENT_CHANNEL_CLOSED) {
		int err = ant_hrm_disp_open(&hrm);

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
