#include <zephyr/kernel.h>
#include "display.h"
#include "hr_pick.h"
#include "hr_source.h"
#include "proxy.h"
#include "recording.h"

#define NO_HR_MS 3000

static struct hr_pick pick;

static void no_hr(struct k_work *work)
{
    display_set_metric(DISPLAY_HR, DISPLAY_NO_VALUE);
    recording_heart_rate(0);
    proxy_set_link(DISPLAY_LINK_HR, false);
}

static K_WORK_DELAYABLE_DEFINE(no_hr_work, no_hr);

static void report(uint8_t bpm)
{
    display_set_metric(DISPLAY_HR, bpm);
    recording_heart_rate(bpm);
    proxy_set_link(DISPLAY_LINK_HR, true);
    proxy_heart_rate(bpm);
    k_work_reschedule(&no_hr_work, K_MSEC(NO_HR_MS));
}

void hr_source_ant_update(uint8_t bpm)
{
    hr_pick_ant(&pick, k_uptime_get());
    report(bpm);
}

void hr_source_ble_update(uint8_t bpm)
{
    if (hr_pick_ble(&pick, k_uptime_get())) {
        report(bpm);
    }
}

int hr_source_init(void)
{
    return 0;
}
