#include <stdio.h>
#include <stdlib.h>

#include <zephyr/bluetooth/bluetooth.h>
#include <zephyr/bluetooth/uuid.h>
#include <zephyr/kernel.h>
#include <zephyr/logging/log.h>
#include <zephyr/settings/settings.h>
#include <zephyr/sys/byteorder.h>

#include "central.h"

LOG_MODULE_REGISTER(central, LOG_LEVEL_INF);

#define SCAN_WINDOW K_SECONDS(2)
#define ZWIFT_COMPANY_ID 0x094a
#define ZWIFT_RIDE_LEFT 0x08
#define ZWIFT_RIDE_RIGHT 0x07

struct slot {
	const struct central_client *client;
	struct bt_conn *conn;
	bt_addr_le_t saved;
	bool has_saved;
	bt_addr_le_t best;
	int8_t best_rssi;
	bool has_best;
	bool saved_seen;
};

struct adv_info {
	bool ftms;
	bool hrs;
	int zwift_type;
};

static struct slot slots[CENTRAL_SLOT_COUNT];
static bool autoconnect = true;
static int busy_slot = -1;

static void uuid16(struct adv_info *info, uint16_t uuid)
{
	info->ftms |= uuid == BT_UUID_FMS_VAL;
	info->hrs |= uuid == BT_UUID_HRS_VAL;
}

static bool parse_ad(struct bt_data *data, void *user_data)
{
	struct adv_info *info = user_data;

	switch (data->type) {
	case BT_DATA_UUID16_SOME:
	case BT_DATA_UUID16_ALL:
		for (size_t i = 0; i + 1 < data->data_len; i += 2) {
			uuid16(info, sys_get_le16(&data->data[i]));
		}
		break;
	case BT_DATA_SVC_DATA16:
		if (data->data_len >= 2) {
			uuid16(info, sys_get_le16(data->data));
		}
		break;
	case BT_DATA_MANUFACTURER_DATA:
		if (data->data_len >= 3 && sys_get_le16(data->data) == ZWIFT_COMPANY_ID) {
			info->zwift_type = data->data[2];
		}
		break;
	}
	return true;
}

static bool slot_matches(enum central_slot slot, const struct adv_info *info)
{
	switch (slot) {
	case CENTRAL_TRAINER:
		return info->ftms;
	case CENTRAL_HR:
		return info->hrs;
	case CENTRAL_LEFT:
		return info->zwift_type == ZWIFT_RIDE_LEFT;
	case CENTRAL_RIGHT:
		return info->zwift_type == ZWIFT_RIDE_RIGHT;
	default:
		return false;
	}
}

static bool slot_wanted(int i)
{
	return slots[i].client && !slots[i].conn;
}

static void device_found(const bt_addr_le_t *addr, int8_t rssi, uint8_t type,
			 struct net_buf_simple *ad)
{
	struct adv_info info = {.zwift_type = -1};
	struct bt_conn *existing;

	if (type != BT_GAP_ADV_TYPE_ADV_IND && type != BT_GAP_ADV_TYPE_ADV_DIRECT_IND &&
	    type != BT_GAP_ADV_TYPE_SCAN_RSP) {
		return;
	}
	existing = bt_conn_lookup_addr_le(BT_ID_DEFAULT, addr);
	if (existing) {
		bt_conn_unref(existing);
		return;
	}
	bt_data_parse(ad, parse_ad, &info);

	for (int i = 0; i < CENTRAL_SLOT_COUNT; i++) {
		struct slot *s = &slots[i];

		if (!slot_wanted(i) || s->saved_seen) {
			continue;
		}
		if (s->has_saved && bt_addr_le_eq(addr, &s->saved)) {
			s->saved_seen = true;
		} else if (!autoconnect || !slot_matches(i, &info) ||
			   (s->has_best && rssi <= s->best_rssi)) {
			continue;
		}
		bt_addr_le_copy(&s->best, addr);
		s->best_rssi = rssi;
		s->has_best = true;
	}
}

static bool connect_next(void)
{
	for (int i = 0; i < CENTRAL_SLOT_COUNT; i++) {
		struct slot *s = &slots[i];

		if (!slot_wanted(i) || !s->has_best) {
			continue;
		}
		s->has_best = false;
		int err = bt_conn_le_create(&s->best, BT_CONN_LE_CREATE_CONN,
					    BT_LE_CONN_PARAM_DEFAULT, &s->conn);
		if (err) {
			LOG_ERR("connect %d: %d", i, err);
			continue;
		}
		busy_slot = i;
		return true;
	}
	return false;
}

static void scan_window_end(struct k_work *work);
static K_WORK_DELAYABLE_DEFINE(scan_window_work, scan_window_end);

static void scan_start(void)
{
	bool wanted = false;

	for (int i = 0; i < CENTRAL_SLOT_COUNT; i++) {
		if (slot_wanted(i)) {
			wanted = true;
			slots[i].has_best = false;
			slots[i].saved_seen = false;
		}
	}
	if (!wanted) {
		return;
	}
	int err = bt_le_scan_start(BT_LE_SCAN_ACTIVE, device_found);

	if (err && err != -EALREADY) {
		LOG_ERR("scan: %d", err);
	}
	k_work_reschedule(&scan_window_work, SCAN_WINDOW);
}

static void advance(void)
{
	if (busy_slot < 0 && !connect_next()) {
		scan_start();
	}
}

static void scan_window_end(struct k_work *work)
{
	bt_le_scan_stop();
	advance();
}

static void advance_work_fn(struct k_work *work)
{
	advance();
}

static K_WORK_DEFINE(advance_work, advance_work_fn);

static int slot_of(struct bt_conn *conn)
{
	for (int i = 0; i < CENTRAL_SLOT_COUNT; i++) {
		if (slots[i].conn == conn) {
			return i;
		}
	}
	return -1;
}

static void release(int i)
{
	bt_conn_unref(slots[i].conn);
	slots[i].conn = NULL;
	if (busy_slot == i) {
		busy_slot = -1;
	}
	k_work_submit(&advance_work);
}

static void connected(struct bt_conn *conn, uint8_t err)
{
	int i = slot_of(conn);

	if (i < 0) {
		return;
	}
	if (err) {
		release(i);
		return;
	}
	slots[i].client->connected(conn);
}

static void disconnected(struct bt_conn *conn, uint8_t reason)
{
	int i = slot_of(conn);

	if (i < 0) {
		return;
	}
	release(i);
	if (slots[i].client->disconnected) {
		slots[i].client->disconnected();
	}
}

BT_CONN_CB_DEFINE(central_conn_cb) = {
	.connected = connected,
	.disconnected = disconnected,
};

void central_ready(enum central_slot slot)
{
	struct slot *s = &slots[slot];

	if (!s->conn) {
		return;
	}
	const bt_addr_le_t *dst = bt_conn_get_dst(s->conn);

	if (!s->has_saved || !bt_addr_le_eq(dst, &s->saved)) {
		char key[16];

		bt_addr_le_copy(&s->saved, dst);
		s->has_saved = true;
		snprintf(key, sizeof(key), "central/%d", slot);
		settings_save_one(key, &s->saved, sizeof(s->saved));
	}
	busy_slot = -1;
	k_work_submit(&advance_work);
}

void central_failed(enum central_slot slot)
{
	if (slots[slot].conn) {
		bt_conn_disconnect(slots[slot].conn, BT_HCI_ERR_REMOTE_USER_TERM_CONN);
	}
}

void central_register(enum central_slot slot, const struct central_client *client)
{
	slots[slot].client = client;
}

void central_set_autoconnect(bool on)
{
	autoconnect = on;
	settings_save_one("central/auto", &autoconnect, sizeof(autoconnect));
	k_work_submit(&advance_work);
}

static int settings_set(const char *key, size_t len, settings_read_cb read_cb, void *cb_arg)
{
	if (!strcmp(key, "auto")) {
		return read_cb(cb_arg, &autoconnect, sizeof(autoconnect)) < 0 ? -EINVAL : 0;
	}
	int slot = atoi(key);

	if (slot < 0 || slot >= CENTRAL_SLOT_COUNT || len != sizeof(bt_addr_le_t)) {
		return -ENOENT;
	}
	if (read_cb(cb_arg, &slots[slot].saved, len) < 0) {
		return -EINVAL;
	}
	slots[slot].has_saved = true;
	return 0;
}

SETTINGS_STATIC_HANDLER_DEFINE(central, "central", NULL, settings_set, NULL, NULL);

int central_init(void)
{
	k_work_submit(&advance_work);
	return 0;
}
