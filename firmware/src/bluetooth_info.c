#include <stdio.h>

#include <zephyr/kernel.h>

#include "bluetooth_info.h"
#include "central.h"
#include "display.h"

#define UPDATE_PERIOD K_SECONDS(2)

static const enum display_bluetooth rows[CENTRAL_SLOT_COUNT] = {
    [CENTRAL_TRAINER] = DISPLAY_BLUETOOTH_TRAINER,
    [CENTRAL_HR] = DISPLAY_BLUETOOTH_HR,
    [CENTRAL_LEFT] = DISPLAY_BLUETOOTH_LEFT,
    [CENTRAL_RIGHT] = DISPLAY_BLUETOOTH_RIGHT,
};

static void show(struct k_work *work)
{
    for (int slot = 0; slot < CENTRAL_SLOT_COUNT; slot++) {
        struct central_link link;
        char rssi[8] = "";

        switch (central_link(slot, &link)) {
        case CENTRAL_LINK_READY:
            if (link.rssi != CENTRAL_NO_RSSI) {
                snprintf(rssi, sizeof(rssi), "%d", link.rssi);
            }
            display_set_bluetooth(rows[slot], link.name[0] ? link.name : "Connected", rssi);
            break;
        case CENTRAL_LINK_CONNECTING:
            display_set_bluetooth(rows[slot], "Connecting", rssi);
            break;
        default:
            display_set_bluetooth(rows[slot], "--", rssi);
        }
    }
}

static K_WORK_DEFINE(show_work, show);

static void tick(struct k_work *work)
{
    central_submit(&show_work);
    k_work_schedule(k_work_delayable_from_work(work), UPDATE_PERIOD);
}

static K_WORK_DELAYABLE_DEFINE(tick_work, tick);

int bluetooth_info_init(void)
{
    k_work_schedule(&tick_work, K_NO_WAIT);
    return 0;
}
