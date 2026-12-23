#include <zephyr/bluetooth/conn.h>
#include <zephyr/bluetooth/uuid.h>
#include <bluetooth/gatt_dm.h>
#include <bluetooth/services/hrs_client.h>

#include "ble_hr.h"
#include "central.h"
#include "hr_source.h"

static struct bt_hrs_client hrs_client;

static void measurement(struct bt_hrs_client *client,
                        const struct bt_hrs_client_measurement *meas, int err)
{
    if (!err) {
        hr_source_ble_update(MIN(meas->hr_value, UINT8_MAX));
    }
}

static void discovery_completed(struct bt_gatt_dm *dm, void *context)
{
    int err = bt_hrs_client_handles_assign(dm, &hrs_client);

    if (!err) {
        err = bt_hrs_client_measurement_subscribe(&hrs_client, measurement);
    }
    bt_gatt_dm_data_release(dm);
    if (err) {
        central_failed(CENTRAL_HR);
    } else {
        central_ready(CENTRAL_HR);
    }
}

static void discovery_failed(struct bt_conn *conn, void *context)
{
    central_failed(CENTRAL_HR);
}

static void discovery_error(struct bt_conn *conn, int err, void *context)
{
    central_failed(CENTRAL_HR);
}

static const struct bt_gatt_dm_cb discovery_cb = {
    .completed = discovery_completed,
    .service_not_found = discovery_failed,
    .error_found = discovery_error,
};

static void connected(struct bt_conn *conn)
{
    if (bt_gatt_dm_start(conn, BT_UUID_HRS, &discovery_cb, NULL)) {
        central_failed(CENTRAL_HR);
    }
}

static const struct central_client client = {
    .connected = connected,
};

int ble_hr_init(void)
{
    central_register(CENTRAL_HR, &client);
    return bt_hrs_client_init(&hrs_client);
}
