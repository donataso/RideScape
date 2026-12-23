#include <zephyr/bluetooth/bluetooth.h>
#include <zephyr/bluetooth/conn.h>
#include <zephyr/bluetooth/gatt.h>
#include <zephyr/bluetooth/services/hrs.h>
#include <zephyr/bluetooth/uuid.h>
#include <zephyr/kernel.h>
#include <zephyr/logging/log.h>
#include <zephyr/sys/byteorder.h>

#include "display.h"
#include "ftms.h"
#include "proxy.h"

LOG_MODULE_REGISTER(proxy, LOG_LEVEL_INF);

#define PROXY_UUID(n) BT_UUID_128_ENCODE(0x85600000 + (n), 0x594e, 0x4c38, 0x812c, 0x69ca458fbf03)
#define KEYPAD_LEN 7

#define FEATURE_CADENCE BIT(1)
#define FEATURE_POWER BIT(14)
#define TARGET_SIMULATION BIT(13)
#define TARGET_WHEEL_CIRCUMFERENCE BIT(14)

static const struct bt_uuid_128 proxy_service = BT_UUID_INIT_128(PROXY_UUID(1));
static const struct bt_uuid_128 status_char = BT_UUID_INIT_128(PROXY_UUID(2));
static const struct bt_uuid_128 keypad_char = BT_UUID_INIT_128(PROXY_UUID(3));

static const uint8_t link_bits[DISPLAY_LINK_COUNT] = {
	[DISPLAY_LINK_TRAINER] = 0x01,
	[DISPLAY_LINK_HR] = 0x02,
	[DISPLAY_LINK_LEFT_CONTROLLER] = 0x04,
	[DISPLAY_LINK_RIGHT_CONTROLLER] = 0x08,
};

static struct bt_conn *web_conn;
static atomic_t status;

static const struct bt_data ad[] = {
	BT_DATA_BYTES(BT_DATA_FLAGS, BT_LE_AD_GENERAL | BT_LE_AD_NO_BREDR),
	BT_DATA_BYTES(BT_DATA_UUID128_ALL, PROXY_UUID(1)),
};

static const struct bt_data sd[] = {
	BT_DATA(BT_DATA_NAME_COMPLETE, CONFIG_BT_DEVICE_NAME, sizeof(CONFIG_BT_DEVICE_NAME) - 1),
};

static ssize_t read_features(struct bt_conn *conn, const struct bt_gatt_attr *attr, void *buf,
			     uint16_t len, uint16_t offset)
{
	uint8_t features[8];

	sys_put_le32(FEATURE_CADENCE | FEATURE_POWER, features);
	sys_put_le32(TARGET_SIMULATION | TARGET_WHEEL_CIRCUMFERENCE, &features[4]);
	return bt_gatt_attr_read(conn, attr, buf, len, offset, features, sizeof(features));
}

static uint8_t cp_response[3];
static struct bt_gatt_indicate_params cp_indicate_params;

static void send_cp_response(struct k_work *work);
static K_WORK_DEFINE(cp_response_work, send_cp_response);

static ssize_t write_cp(struct bt_conn *conn, const struct bt_gatt_attr *attr, const void *buf,
			uint16_t len, uint16_t offset, uint8_t flags)
{
	const uint8_t *bytes = buf;
	uint8_t result = FTMS_RESULT_SUCCESS;

	if (offset || !len) {
		return BT_GATT_ERR(BT_ATT_ERR_INVALID_ATTRIBUTE_LEN);
	}
	switch (bytes[0]) {
	case FTMS_OP_REQUEST_CONTROL:
	case FTMS_OP_START:
		break;
	case FTMS_OP_SET_SIMULATION:
		if (len != FTMS_SIMULATION_LEN) {
			return BT_GATT_ERR(BT_ATT_ERR_INVALID_ATTRIBUTE_LEN);
		}
		ftms_set_simulation(bytes);
		break;
	case FTMS_OP_SET_WHEEL_CIRCUMFERENCE:
		if (len != FTMS_WHEEL_CIRCUMFERENCE_LEN) {
			return BT_GATT_ERR(BT_ATT_ERR_INVALID_ATTRIBUTE_LEN);
		}
		ftms_set_wheel_circumference(bytes);
		break;
	default:
		result = FTMS_RESULT_NOT_SUPPORTED;
	}
	cp_response[0] = FTMS_OP_RESPONSE;
	cp_response[1] = bytes[0];
	cp_response[2] = result;
	k_work_submit(&cp_response_work);
	return len;
}

static ssize_t read_status(struct bt_conn *conn, const struct bt_gatt_attr *attr, void *buf,
			   uint16_t len, uint16_t offset)
{
	uint8_t bits = atomic_get(&status);

	return bt_gatt_attr_read(conn, attr, buf, len, offset, &bits, sizeof(bits));
}

BT_GATT_SERVICE_DEFINE(ftms_svc,
	BT_GATT_PRIMARY_SERVICE(BT_UUID_FMS),
	BT_GATT_CHARACTERISTIC(BT_UUID_GATT_FMF, BT_GATT_CHRC_READ, BT_GATT_PERM_READ,
			       read_features, NULL, NULL),
	BT_GATT_CHARACTERISTIC(BT_UUID_GATT_IBD, BT_GATT_CHRC_NOTIFY, BT_GATT_PERM_NONE, NULL,
			       NULL, NULL),
	BT_GATT_CCC(NULL, BT_GATT_PERM_READ | BT_GATT_PERM_WRITE),
	BT_GATT_CHARACTERISTIC(BT_UUID_GATT_FMCP, BT_GATT_CHRC_WRITE | BT_GATT_CHRC_INDICATE,
			       BT_GATT_PERM_WRITE, NULL, write_cp, NULL),
	BT_GATT_CCC(NULL, BT_GATT_PERM_READ | BT_GATT_PERM_WRITE),
);

#define IBD_ATTR (&ftms_svc.attrs[4])
#define CP_ATTR (&ftms_svc.attrs[7])

BT_GATT_SERVICE_DEFINE(proxy_svc,
	BT_GATT_PRIMARY_SERVICE(&proxy_service),
	BT_GATT_CHARACTERISTIC(&status_char.uuid, BT_GATT_CHRC_READ | BT_GATT_CHRC_NOTIFY,
			       BT_GATT_PERM_READ_AUTHEN, read_status, NULL, NULL),
	BT_GATT_CCC(NULL, BT_GATT_PERM_READ | BT_GATT_PERM_WRITE_AUTHEN),
	BT_GATT_CHARACTERISTIC(&keypad_char.uuid, BT_GATT_CHRC_NOTIFY, BT_GATT_PERM_NONE, NULL,
			       NULL, NULL),
	BT_GATT_CCC(NULL, BT_GATT_PERM_READ | BT_GATT_PERM_WRITE_AUTHEN),
);

#define STATUS_ATTR (&proxy_svc.attrs[2])
#define KEYPAD_ATTR (&proxy_svc.attrs[5])

static void notify(const struct bt_gatt_attr *attr, const void *data, uint16_t len)
{
	if (web_conn && bt_gatt_is_subscribed(web_conn, attr, BT_GATT_CCC_NOTIFY)) {
		bt_gatt_notify(web_conn, attr, data, len);
	}
}

static void send_cp_response(struct k_work *work)
{
	if (!web_conn || !bt_gatt_is_subscribed(web_conn, CP_ATTR, BT_GATT_CCC_INDICATE)) {
		return;
	}
	cp_indicate_params = (struct bt_gatt_indicate_params){
		.attr = CP_ATTR,
		.data = cp_response,
		.len = sizeof(cp_response),
	};
	bt_gatt_indicate(web_conn, &cp_indicate_params);
}

void proxy_set_link(enum display_link link, bool connected)
{
	uint8_t bit = link_bits[link];
	uint8_t old = connected ? atomic_or(&status, bit) : atomic_and(&status, ~bit);
	uint8_t bits = connected ? old | bit : old & ~bit;

	display_set_link(link, connected);
	if (bits != old) {
		notify(STATUS_ATTR, &bits, sizeof(bits));
	}
}

void proxy_bike_data(const uint8_t *data, uint16_t len)
{
	notify(IBD_ATTR, data, len);
}

void proxy_heart_rate(uint8_t bpm)
{
	bt_hrs_notify(bpm);
}

void proxy_keypad(int side, uint32_t buttons, int8_t left_brake, int8_t right_brake)
{
	uint8_t message[KEYPAD_LEN] = {side};

	sys_put_le32(buttons, &message[1]);
	message[5] = left_brake;
	message[6] = right_brake;
	notify(KEYPAD_ATTR, message, sizeof(message));
}

static void advertise(void)
{
	int err = bt_le_adv_start(BT_LE_ADV_CONN_FAST_1, ad, ARRAY_SIZE(ad), sd, ARRAY_SIZE(sd));

	if (err && err != -EALREADY) {
		LOG_ERR("advertise: %d", err);
	}
}

static bool is_peripheral(struct bt_conn *conn)
{
	struct bt_conn_info info;

	return !bt_conn_get_info(conn, &info) && info.role == BT_CONN_ROLE_PERIPHERAL;
}

static void connected(struct bt_conn *conn, uint8_t err)
{
	if (!err && !web_conn && is_peripheral(conn)) {
		web_conn = bt_conn_ref(conn);
	}
}

static void disconnected(struct bt_conn *conn, uint8_t reason)
{
	if (conn == web_conn) {
		bt_conn_unref(web_conn);
		web_conn = NULL;
		display_show_passkey(DISPLAY_NO_VALUE);
	}
}

static void recycled(void)
{
	if (!web_conn) {
		advertise();
	}
}

BT_CONN_CB_DEFINE(proxy_conn_cb) = {
	.connected = connected,
	.disconnected = disconnected,
	.recycled = recycled,
};

static void passkey_display(struct bt_conn *conn, unsigned int passkey)
{
	display_show_passkey(passkey);
}

static void auth_cancel(struct bt_conn *conn)
{
	display_show_passkey(DISPLAY_NO_VALUE);
}

static void pairing_complete(struct bt_conn *conn, bool bonded)
{
	display_show_passkey(DISPLAY_NO_VALUE);
}

static void pairing_failed(struct bt_conn *conn, enum bt_security_err reason)
{
	display_show_passkey(DISPLAY_NO_VALUE);
}

static struct bt_conn_auth_cb auth_cb = {
	.passkey_display = passkey_display,
	.cancel = auth_cancel,
};

static struct bt_conn_auth_info_cb auth_info_cb = {
	.pairing_complete = pairing_complete,
	.pairing_failed = pairing_failed,
};

int proxy_init(void)
{
	bt_conn_auth_cb_register(&auth_cb);
	bt_conn_auth_info_cb_register(&auth_info_cb);
	advertise();
	return 0;
}
