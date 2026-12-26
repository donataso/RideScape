#include <zephyr/bluetooth/bluetooth.h>
#include <zephyr/logging/log.h>
#include <zephyr/settings/settings.h>

#include "ant_hr.h"
#include "battery.h"
#include "bluetooth_info.h"
#include "central.h"
#include "ble_hr.h"
#include "display.h"
#include "ftms.h"
#include "hr_source.h"
#include "proxy.h"
#include "recording.h"
#include "ride.h"
#include "zwift.h"

LOG_MODULE_REGISTER(main, LOG_LEVEL_INF);

int main(void)
{
    display_init();
    battery_init();
    ant_hr_init();

    int err = bt_enable(NULL);

    if (err) {
        LOG_ERR("bt_enable: %d", err);
        return err;
    }
    settings_load();

    recording_init();
    hr_source_init();
    ble_hr_init();
    ftms_init();
    ride_init();
    zwift_init();
    proxy_init();
    central_init();
    bluetooth_info_init();

    return 0;
}
