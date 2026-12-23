#include <zephyr/bluetooth/bluetooth.h>
#include <zephyr/bluetooth/conn.h>
#include <zephyr/bluetooth/uuid.h>
#include <zephyr/kernel.h>
#include <zephyr/logging/log.h>
#include <zephyr/sys/byteorder.h>
#include <bluetooth/gatt_dm.h>
#include <bluetooth/services/hrs_client.h>

#include "ble_hr.h"
#include "hr_source.h"

LOG_MODULE_REGISTER(ble_hr, LOG_LEVEL_INF);

#define SCAN_WINDOW K_SECONDS(2)

static struct bt_hrs_client hrs_client;
static struct bt_conn *hr_conn;
static bt_addr_le_t best_addr;
static int8_t best_rssi;
static bool found;

static void scan_start(void);

static bool ad_has_hrs(struct bt_data *data, void *user_data)
{
	bool *has_hrs = user_data;

	if (data->type != BT_DATA_UUID16_SOME && data->type != BT_DATA_UUID16_ALL) {
		return true;
	}
	for (size_t i = 0; i + 1 < data->data_len; i += 2) {
		if (sys_get_le16(&data->data[i]) == BT_UUID_HRS_VAL) {
			*has_hrs = true;
			return false;
		}
	}
	return true;
}

static void device_found(const bt_addr_le_t *addr, int8_t rssi, uint8_t type,
			 struct net_buf_simple *ad)
{
	bool has_hrs = false;

	if (type != BT_GAP_ADV_TYPE_ADV_IND && type != BT_GAP_ADV_TYPE_ADV_DIRECT_IND) {
		return;
	}
	bt_data_parse(ad, ad_has_hrs, &has_hrs);
	if (has_hrs && (!found || rssi > best_rssi)) {
		bt_addr_le_copy(&best_addr, addr);
		best_rssi = rssi;
		found = true;
	}
}

static void scan_window_end(struct k_work *work)
{
	bt_le_scan_stop();
	if (!found) {
		scan_start();
		return;
	}
	int err = bt_conn_le_create(&best_addr, BT_CONN_LE_CREATE_CONN, BT_LE_CONN_PARAM_DEFAULT,
				    &hr_conn);

	if (err) {
		LOG_ERR("connect: %d", err);
		scan_start();
	}
}

static K_WORK_DELAYABLE_DEFINE(scan_window_work, scan_window_end);

static void scan_start(void)
{
	found = false;
	int err = bt_le_scan_start(BT_LE_SCAN_PASSIVE, device_found);

	if (err && err != -EALREADY) {
		LOG_ERR("scan: %d", err);
	}
	k_work_reschedule(&scan_window_work, SCAN_WINDOW);
}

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
		LOG_ERR("subscribe: %d", err);
		bt_conn_disconnect(hr_conn, BT_HCI_ERR_REMOTE_USER_TERM_CONN);
	}
}

static void discovery_failed(struct bt_conn *conn, void *context)
{
	bt_conn_disconnect(conn, BT_HCI_ERR_REMOTE_USER_TERM_CONN);
}

static void discovery_error(struct bt_conn *conn, int err, void *context)
{
	discovery_failed(conn, context);
}

static const struct bt_gatt_dm_cb discovery_cb = {
	.completed = discovery_completed,
	.service_not_found = discovery_failed,
	.error_found = discovery_error,
};

static void connected(struct bt_conn *conn, uint8_t err)
{
	if (conn != hr_conn) {
		return;
	}
	if (err) {
		bt_conn_unref(hr_conn);
		hr_conn = NULL;
		scan_start();
		return;
	}
	if (bt_gatt_dm_start(conn, BT_UUID_HRS, &discovery_cb, NULL)) {
		bt_conn_disconnect(conn, BT_HCI_ERR_REMOTE_USER_TERM_CONN);
	}
}

static void disconnected(struct bt_conn *conn, uint8_t reason)
{
	if (conn != hr_conn) {
		return;
	}
	bt_conn_unref(hr_conn);
	hr_conn = NULL;
	scan_start();
}

BT_CONN_CB_DEFINE(ble_hr_conn_cb) = {
	.connected = connected,
	.disconnected = disconnected,
};

int ble_hr_init(void)
{
	int err = bt_hrs_client_init(&hrs_client);

	if (err) {
		return err;
	}
	scan_start();
	return 0;
}
