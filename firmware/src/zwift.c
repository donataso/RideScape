#include <string.h>

#include <zephyr/bluetooth/gatt.h>
#include <zephyr/bluetooth/uuid.h>
#include <zephyr/kernel.h>
#include <zephyr/sys/byteorder.h>
#include <bluetooth/gatt_dm.h>

#include "central.h"
#include "display.h"
#include "proxy.h"
#include "zwift.h"

#define RIDE_SERVICE_VAL 0xfc82
#define ZWIFT_UUID(n) BT_UUID_128_ENCODE(n, 0x19ca, 0x4651, 0x86e5, 0xfa29dcdd09d1)
#define MSG_KEYPAD 0x23
#define ALL_BUTTONS 0xffff
#define BRAKE_MAX 100

static const struct bt_uuid_16 ride_service = BT_UUID_INIT_16(RIDE_SERVICE_VAL);
static const struct bt_uuid_128 legacy_service = BT_UUID_INIT_128(ZWIFT_UUID(1));
static const struct bt_uuid_128 async_char = BT_UUID_INIT_128(ZWIFT_UUID(2));
static const struct bt_uuid_128 sync_rx_char = BT_UUID_INIT_128(ZWIFT_UUID(3));
static const struct bt_uuid_128 sync_tx_char = BT_UUID_INIT_128(ZWIFT_UUID(4));
static const uint8_t handshake[] = {'R', 'i', 'd', 'e', 'O', 'n'};

struct keypad {
	uint32_t buttons;
	int8_t brakes[2];
};

struct ride {
	enum central_slot slot;
	enum display_link link;
	int side;
	struct bt_conn *conn;
	bool legacy;
	struct bt_gatt_subscribe_params async_sub;
	struct bt_gatt_subscribe_params tx_sub;
	struct bt_gatt_write_params write_params;
	struct k_work legacy_work;
	struct keypad keypad;
};

static struct ride rides[] = {
	{.slot = CENTRAL_LEFT, .link = DISPLAY_LINK_LEFT_CONTROLLER, .side = 0},
	{.slot = CENTRAL_RIGHT, .link = DISPLAY_LINK_RIGHT_CONTROLLER, .side = 1},
};

static bool read_varint(const uint8_t *data, size_t len, size_t *offset, uint32_t *out)
{
	uint64_t value = 0;

	for (int shift = 0; *offset < len && shift < 64; shift += 7) {
		uint8_t b = data[(*offset)++];

		value |= (uint64_t)(b & 0x7f) << shift;
		if (!(b & 0x80)) {
			*out = (uint32_t)value;
			return true;
		}
	}
	return false;
}

static void parse_analog(const uint8_t *data, size_t offset, size_t end, struct keypad *keypad)
{
	uint32_t location = 0;
	int32_t value = 0;

	while (offset < end) {
		uint32_t tag, n;

		if (!read_varint(data, end, &offset, &tag) || !read_varint(data, end, &offset, &n)) {
			return;
		}
		if (tag == 0x08) {
			location = n;
		} else if (tag == 0x10) {
			value = (int32_t)(n >> 1) ^ -(int32_t)(n & 1);
		}
	}
	if (location > 1) {
		return;
	}
	keypad->brakes[location] = CLAMP(location == 0 ? -value : value, -BRAKE_MAX, BRAKE_MAX);
}

/* Device sends 0 = pressed. */
static bool parse_keypad(const uint8_t *data, size_t len, struct keypad *keypad)
{
	bool has_buttons = false;
	size_t offset = 1;

	if (len < 1 || data[0] != MSG_KEYPAD) {
		return false;
	}
	*keypad = (struct keypad){0};
	while (offset < len) {
		uint32_t tag, value;

		if (!read_varint(data, len, &offset, &tag)) {
			return false;
		}
		uint32_t field = tag >> 3;

		switch (tag & 7) {
		case 0:
			if (!read_varint(data, len, &offset, &value)) {
				return false;
			}
			if (field == 1) {
				keypad->buttons = ~value & ALL_BUTTONS;
				has_buttons = true;
			}
			break;
		case 1:
			offset += 8;
			break;
		case 2:
			if (!read_varint(data, len, &offset, &value) || offset + value > len) {
				return false;
			}
			if (field == 3) {
				parse_analog(data, offset, offset + value, keypad);
			}
			offset += value;
			break;
		case 5:
			if (offset + 4 > len) {
				return false;
			}
			if (field == 1) {
				keypad->buttons = ~sys_get_le32(&data[offset]) & ALL_BUTTONS;
				has_buttons = true;
			}
			offset += 4;
			break;
		default:
			return false;
		}
	}
	return has_buttons;
}

static void update_keypad(struct ride *ride, const struct keypad *keypad)
{
	if (memcmp(&ride->keypad, keypad, sizeof(*keypad))) {
		ride->keypad = *keypad;
		proxy_keypad(ride->side, keypad->buttons, keypad->brakes[0], keypad->brakes[1]);
	}
}

static struct ride *ride_of_conn(struct bt_conn *conn)
{
	for (int i = 0; i < ARRAY_SIZE(rides); i++) {
		if (rides[i].conn == conn) {
			return &rides[i];
		}
	}
	return NULL;
}

static uint8_t async_notify(struct bt_conn *conn, struct bt_gatt_subscribe_params *params,
			    const void *data, uint16_t len)
{
	struct ride *ride = ride_of_conn(conn);
	struct keypad keypad;

	if (ride && data && parse_keypad(data, len, &keypad)) {
		update_keypad(ride, &keypad);
	}
	return BT_GATT_ITER_CONTINUE;
}

static uint8_t ignore_notify(struct bt_conn *conn, struct bt_gatt_subscribe_params *params,
			     const void *data, uint16_t len)
{
	return BT_GATT_ITER_CONTINUE;
}

static int subscribe(struct bt_gatt_dm *dm, const struct bt_uuid *uuid,
		     struct bt_gatt_subscribe_params *params, bt_gatt_notify_func_t func)
{
	const struct bt_gatt_dm_attr *chrc = bt_gatt_dm_char_by_uuid(dm, uuid);
	const struct bt_gatt_dm_attr *val = chrc ? bt_gatt_dm_desc_by_uuid(dm, chrc, uuid) : NULL;
	const struct bt_gatt_dm_attr *ccc =
		chrc ? bt_gatt_dm_desc_by_uuid(dm, chrc, BT_UUID_GATT_CCC) : NULL;

	if (!val || !ccc) {
		return -ENOENT;
	}
	uint8_t props = bt_gatt_dm_attr_chrc_val(chrc)->properties;

	*params = (struct bt_gatt_subscribe_params){
		.notify = func,
		.value = (props & BT_GATT_CHRC_NOTIFY) ? BT_GATT_CCC_NOTIFY : BT_GATT_CCC_INDICATE,
		.value_handle = val->handle,
		.ccc_handle = ccc->handle,
	};
	return bt_gatt_subscribe(bt_gatt_dm_conn_get(dm), params);
}

static void handshake_written(struct bt_conn *conn, uint8_t err,
			      struct bt_gatt_write_params *params)
{
	struct ride *ride = ride_of_conn(conn);

	if (!ride) {
		return;
	}
	if (err) {
		central_failed(ride->slot);
		return;
	}
	central_ready(ride->slot);
	proxy_set_link(ride->link, true);
}

static int send_handshake(struct ride *ride, struct bt_gatt_dm *dm)
{
	const struct bt_gatt_dm_attr *chrc = bt_gatt_dm_char_by_uuid(dm, &sync_rx_char.uuid);
	const struct bt_gatt_dm_attr *val =
		chrc ? bt_gatt_dm_desc_by_uuid(dm, chrc, &sync_rx_char.uuid) : NULL;

	if (!val) {
		return -ENOENT;
	}
	if (!(bt_gatt_dm_attr_chrc_val(chrc)->properties & BT_GATT_CHRC_WRITE)) {
		int err = bt_gatt_write_without_response(ride->conn, val->handle, handshake,
							 sizeof(handshake), false);

		if (!err) {
			handshake_written(ride->conn, 0, NULL);
		}
		return err;
	}
	ride->write_params = (struct bt_gatt_write_params){
		.func = handshake_written,
		.handle = val->handle,
		.data = handshake,
		.length = sizeof(handshake),
	};
	return bt_gatt_write(ride->conn, &ride->write_params);
}

static void discovery_completed(struct bt_gatt_dm *dm, void *context)
{
	struct ride *ride = context;
	int err = subscribe(dm, &async_char.uuid, &ride->async_sub, async_notify);

	if (!err) {
		err = subscribe(dm, &sync_tx_char.uuid, &ride->tx_sub, ignore_notify);
	}
	if (!err) {
		err = send_handshake(ride, dm);
	}
	bt_gatt_dm_data_release(dm);
	if (err) {
		central_failed(ride->slot);
	}
}

static void discovery_not_found(struct bt_conn *conn, void *context);

static void discovery_error(struct bt_conn *conn, int err, void *context)
{
	struct ride *ride = context;

	central_failed(ride->slot);
}

static const struct bt_gatt_dm_cb discovery_cb = {
	.completed = discovery_completed,
	.service_not_found = discovery_not_found,
	.error_found = discovery_error,
};

static void discovery_not_found(struct bt_conn *conn, void *context)
{
	struct ride *ride = context;

	if (ride->legacy) {
		central_failed(ride->slot);
		return;
	}
	ride->legacy = true;
	k_work_submit(&ride->legacy_work);
}

static void start_legacy_discovery(struct k_work *work)
{
	struct ride *ride = CONTAINER_OF(work, struct ride, legacy_work);

	if (ride->conn &&
	    bt_gatt_dm_start(ride->conn, &legacy_service.uuid, &discovery_cb, ride)) {
		central_failed(ride->slot);
	}
}

static void connected(struct ride *ride, struct bt_conn *conn)
{
	ride->conn = conn;
	ride->legacy = false;
	if (bt_gatt_dm_start(conn, &ride_service.uuid, &discovery_cb, ride)) {
		central_failed(ride->slot);
	}
}

static void disconnected(struct ride *ride)
{
	static const struct keypad released;

	ride->conn = NULL;
	update_keypad(ride, &released);
	proxy_set_link(ride->link, false);
}

static void left_connected(struct bt_conn *conn)
{
	connected(&rides[0], conn);
}

static void left_disconnected(void)
{
	disconnected(&rides[0]);
}

static void right_connected(struct bt_conn *conn)
{
	connected(&rides[1], conn);
}

static void right_disconnected(void)
{
	disconnected(&rides[1]);
}

static const struct central_client left_client = {
	.connected = left_connected,
	.disconnected = left_disconnected,
};

static const struct central_client right_client = {
	.connected = right_connected,
	.disconnected = right_disconnected,
};

int zwift_init(void)
{
	for (int i = 0; i < ARRAY_SIZE(rides); i++) {
		k_work_init(&rides[i].legacy_work, start_legacy_discovery);
	}
	central_register(CENTRAL_LEFT, &left_client);
	central_register(CENTRAL_RIGHT, &right_client);
	return 0;
}
