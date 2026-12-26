#include <errno.h>
#include <string.h>

#include <zephyr/bluetooth/bluetooth.h>
#include <zephyr/bluetooth/conn.h>
#include <zephyr/bluetooth/gatt.h>
#include <zephyr/bluetooth/services/hrs.h>
#include <zephyr/bluetooth/uuid.h>
#include <zephyr/kernel.h>
#include <zephyr/logging/log.h>
#include <zephyr/sys/byteorder.h>

#include "ant_hr.h"
#include "battery.h"
#include "central.h"
#include "display.h"
#include "ftms.h"
#include "proxy.h"
#include "ride.h"
#include "rides.h"

LOG_MODULE_REGISTER(proxy, LOG_LEVEL_INF);

#define PROXY_UUID(n) BT_UUID_128_ENCODE(0x85600000 + (n), 0x594e, 0x4c38, 0x812c, 0x69ca458fbf03)
#define KEYPAD_LEN 7

#define SETTINGS_LEN 7
#define ADVERTISE_RETRY K_MSEC(500)
#define SETTINGS_AUTOCONNECT BIT(0)

#define ADDR_LEN (1 + BT_ADDR_SIZE)
#define PAIRED_RECORD_MAX (1 + ADDR_LEN + 1 + CENTRAL_NAME_MAX)
#define SCAN_RESULT_MAX (2 + ADDR_LEN + CENTRAL_NAME_MAX)
#define PAIRING_CMD_MAX (2 + ADDR_LEN)
#define RIDES_CMD_LEN 5

enum pairing_op
{
    PAIRING_SCAN = 0x01,
    PAIRING_STOP = 0x02,
    PAIRING_SELECT = 0x03,
    PAIRING_FORGET = 0x04,
    PAIRING_SCAN_ENDED = 0xff,
};

#define FEATURE_CADENCE BIT(1)
#define FEATURE_POWER BIT(14)
#define TARGET_SIMULATION BIT(13)
#define TARGET_WHEEL_CIRCUMFERENCE BIT(14)

static const struct bt_uuid_128 proxy_service = BT_UUID_INIT_128(PROXY_UUID(1));
static const struct bt_uuid_128 status_char = BT_UUID_INIT_128(PROXY_UUID(2));
static const struct bt_uuid_128 keypad_char = BT_UUID_INIT_128(PROXY_UUID(3));
static const struct bt_uuid_128 settings_char = BT_UUID_INIT_128(PROXY_UUID(4));
static const struct bt_uuid_128 paired_char = BT_UUID_INIT_128(PROXY_UUID(5));
static const struct bt_uuid_128 pairing_char = BT_UUID_INIT_128(PROXY_UUID(6));

static const struct bt_uuid_128 rides_char = BT_UUID_INIT_128(PROXY_UUID(7));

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
        ride_web_simulation(bytes);
        break;
    case FTMS_OP_SET_WHEEL_CIRCUMFERENCE:
        if (len != FTMS_WHEEL_CIRCUMFERENCE_LEN) {
            return BT_GATT_ERR(BT_ATT_ERR_INVALID_ATTRIBUTE_LEN);
        }
        ftms_set_wheel_circumference(bytes);
        ride_web_wheel(bytes);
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
                       BT_GATT_CCC(NULL, BT_GATT_PERM_READ | BT_GATT_PERM_WRITE), );

#define IBD_ATTR (&ftms_svc.attrs[4])
#define CP_ATTR (&ftms_svc.attrs[7])

static void encode_settings(uint8_t *out)
{
    out[0] = central_autoconnect() ? SETTINGS_AUTOCONNECT : 0;
    sys_put_le16(ant_hr_device_number(), &out[1]);
    sys_put_le16(ant_hr_number_in_use(), &out[3]);
    sys_put_le16(battery_capacity(), &out[5]);
}

static ssize_t read_settings(struct bt_conn *conn, const struct bt_gatt_attr *attr, void *buf,
                             uint16_t len, uint16_t offset)
{
    uint8_t value[SETTINGS_LEN];

    encode_settings(value);
    return bt_gatt_attr_read(conn, attr, buf, len, offset, value, sizeof(value));
}

static uint8_t pending_settings[SETTINGS_LEN];

static void apply_settings(struct k_work *work)
{
    bool autoconnect = pending_settings[0] & SETTINGS_AUTOCONNECT;

    if (autoconnect != central_autoconnect()) {
        central_set_autoconnect(autoconnect);
    }
    ant_hr_set_device_number(sys_get_le16(&pending_settings[1]));
    battery_set_capacity(sys_get_le16(&pending_settings[5]));
    proxy_settings_changed();
}

static K_WORK_DEFINE(apply_settings_work, apply_settings);

static ssize_t write_settings(struct bt_conn *conn, const struct bt_gatt_attr *attr,
                              const void *buf, uint16_t len, uint16_t offset, uint8_t flags)
{
    if (offset || len != SETTINGS_LEN) {
        return BT_GATT_ERR(BT_ATT_ERR_INVALID_ATTRIBUTE_LEN);
    }
    memcpy(pending_settings, buf, SETTINGS_LEN);
    central_submit(&apply_settings_work);
    return len;
}

static void put_addr(uint8_t *out, const bt_addr_le_t *addr)
{
    out[0] = addr->type;
    memcpy(&out[1], addr->a.val, BT_ADDR_SIZE);
}

static size_t encode_paired(enum central_slot slot, uint8_t *out)
{
    bt_addr_le_t addr = {0};
    char name[CENTRAL_NAME_MAX + 1] = "";
    size_t name_len;

    central_paired(slot, &addr, name);
    name_len = strlen(name);
    out[0] = slot;
    put_addr(&out[1], &addr);
    out[1 + ADDR_LEN] = name_len;
    memcpy(&out[2 + ADDR_LEN], name, name_len);
    return 2 + ADDR_LEN + name_len;
}

static ssize_t read_paired(struct bt_conn *conn, const struct bt_gatt_attr *attr, void *buf,
                           uint16_t len, uint16_t offset)
{
    uint8_t value[CENTRAL_SLOT_COUNT * PAIRED_RECORD_MAX];
    size_t size = 0;

    for (int i = 0; i < CENTRAL_SLOT_COUNT; i++) {
        size += encode_paired(i, &value[size]);
    }
    return bt_gatt_attr_read(conn, attr, buf, len, offset, value, size);
}

K_MSGQ_DEFINE(pairing_cmds, PAIRING_CMD_MAX, 4, 1);

static void run_pairing_cmds(struct k_work *work)
{
    uint8_t cmd[PAIRING_CMD_MAX];

    while (!k_msgq_get(&pairing_cmds, cmd, K_NO_WAIT)) {
        switch (cmd[0]) {
        case PAIRING_SCAN:
            central_scan_start(cmd[1]);
            break;
        case PAIRING_STOP:
            central_scan_stop();
            break;
        case PAIRING_SELECT:
        {
            bt_addr_le_t addr = {.type = cmd[2]};

            memcpy(addr.a.val, &cmd[3], BT_ADDR_SIZE);
            central_select(cmd[1], &addr);
            break;
        }
        case PAIRING_FORGET:
            central_forget(cmd[1]);
            break;
        default:
            break;
        }
    }
}

static K_WORK_DEFINE(pairing_work, run_pairing_cmds);

static size_t pairing_cmd_len(uint8_t op)
{
    switch (op) {
    case PAIRING_STOP:
        return 1;
    case PAIRING_SCAN:
    case PAIRING_FORGET:
        return 2;
    case PAIRING_SELECT:
        return 2 + ADDR_LEN;
    default:
        return 0;
    }
}

static ssize_t write_pairing(struct bt_conn *conn, const struct bt_gatt_attr *attr,
                             const void *buf, uint16_t len, uint16_t offset, uint8_t flags)
{
    const uint8_t *bytes = buf;
    uint8_t cmd[PAIRING_CMD_MAX] = {0};

    if (offset || !len) {
        return BT_GATT_ERR(BT_ATT_ERR_INVALID_ATTRIBUTE_LEN);
    }
    size_t expected = pairing_cmd_len(bytes[0]);

    if (!expected) {
        return BT_GATT_ERR(BT_ATT_ERR_NOT_SUPPORTED);
    }
    if (len != expected) {
        return BT_GATT_ERR(BT_ATT_ERR_INVALID_ATTRIBUTE_LEN);
    }
    if (len > 1 && bytes[1] >= CENTRAL_SLOT_COUNT) {
        return BT_GATT_ERR(BT_ATT_ERR_VALUE_NOT_ALLOWED);
    }
    memcpy(cmd, bytes, len);
    if (k_msgq_put(&pairing_cmds, cmd, K_NO_WAIT)) {
        return BT_GATT_ERR(BT_ATT_ERR_UNLIKELY);
    }
    central_submit(&pairing_work);
    return len;
}

static ssize_t write_rides(struct bt_conn *conn, const struct bt_gatt_attr *attr,
                           const void *buf, uint16_t len, uint16_t offset, uint8_t flags)
{
    const uint8_t *bytes = buf;

    if (offset || !len || len != (bytes[0] == RIDES_LIST ? 1 : RIDES_CMD_LEN)) {
        return BT_GATT_ERR(BT_ATT_ERR_INVALID_ATTRIBUTE_LEN);
    }
    if (bytes[0] < RIDES_LIST || bytes[0] > RIDES_SET_DOWNLOADED) {
        return BT_GATT_ERR(BT_ATT_ERR_NOT_SUPPORTED);
    }
    if (rides_command(bytes[0], len > 1 ? sys_get_le32(&bytes[1]) : 0)) {
        return BT_GATT_ERR(BT_ATT_ERR_UNLIKELY);
    }
    return len;
}

BT_GATT_SERVICE_DEFINE(proxy_svc,
                       BT_GATT_PRIMARY_SERVICE(&proxy_service),
                       BT_GATT_CHARACTERISTIC(&status_char.uuid, BT_GATT_CHRC_READ | BT_GATT_CHRC_NOTIFY,
                                              BT_GATT_PERM_READ, read_status, NULL, NULL),
                       BT_GATT_CCC(NULL, BT_GATT_PERM_READ | BT_GATT_PERM_WRITE),
                       BT_GATT_CHARACTERISTIC(&keypad_char.uuid, BT_GATT_CHRC_NOTIFY, BT_GATT_PERM_NONE, NULL,
                                              NULL, NULL),
                       BT_GATT_CCC(NULL, BT_GATT_PERM_READ | BT_GATT_PERM_WRITE),
                       BT_GATT_CHARACTERISTIC(&settings_char.uuid,
                                              BT_GATT_CHRC_READ | BT_GATT_CHRC_WRITE | BT_GATT_CHRC_NOTIFY,
                                              BT_GATT_PERM_READ | BT_GATT_PERM_WRITE,
                                              read_settings, write_settings, NULL),
                       BT_GATT_CCC(NULL, BT_GATT_PERM_READ | BT_GATT_PERM_WRITE),
                       BT_GATT_CHARACTERISTIC(&paired_char.uuid, BT_GATT_CHRC_READ | BT_GATT_CHRC_NOTIFY,
                                              BT_GATT_PERM_READ, read_paired, NULL, NULL),
                       BT_GATT_CCC(NULL, BT_GATT_PERM_READ | BT_GATT_PERM_WRITE),
                       BT_GATT_CHARACTERISTIC(&pairing_char.uuid, BT_GATT_CHRC_WRITE | BT_GATT_CHRC_NOTIFY,
                                              BT_GATT_PERM_WRITE, NULL, write_pairing, NULL),
                       BT_GATT_CCC(NULL, BT_GATT_PERM_READ | BT_GATT_PERM_WRITE),
                       BT_GATT_CHARACTERISTIC(&rides_char.uuid, BT_GATT_CHRC_WRITE | BT_GATT_CHRC_NOTIFY,
                                              BT_GATT_PERM_WRITE, NULL, write_rides, NULL),
                       BT_GATT_CCC(NULL, BT_GATT_PERM_READ | BT_GATT_PERM_WRITE), );

#define STATUS_ATTR (&proxy_svc.attrs[2])
#define KEYPAD_ATTR (&proxy_svc.attrs[5])
#define SETTINGS_ATTR (&proxy_svc.attrs[8])
#define PAIRED_ATTR (&proxy_svc.attrs[11])
#define PAIRING_ATTR (&proxy_svc.attrs[14])
#define RIDES_ATTR (&proxy_svc.attrs[17])

static void notify(const struct bt_gatt_attr *attr, const void *data, uint16_t len)
{
    if (web_conn && bt_gatt_is_subscribed(web_conn, attr, BT_GATT_CCC_NOTIFY)) {
        bt_gatt_notify(web_conn, attr, data, len);
    }
}

static uint16_t fit_mtu(uint16_t len)
{
    return web_conn ? MIN(len, bt_gatt_get_mtu(web_conn) - 3) : len;
}

uint16_t proxy_rides_payload(void)
{
    return fit_mtu(PROXY_RIDES_MAX);
}

int proxy_rides_notify(const uint8_t *data, uint16_t len)
{
    struct bt_conn *conn = web_conn ? bt_conn_ref(web_conn) : NULL;

    if (!conn) {
        return -ENOTCONN;
    }
    int err = bt_gatt_is_subscribed(conn, RIDES_ATTR, BT_GATT_CCC_NOTIFY)
                  ? bt_gatt_notify(conn, RIDES_ATTR, data, len)
                  : -ENOTCONN;

    bt_conn_unref(conn);
    return err;
}

static void notify_settings(struct k_work *work)
{
    uint8_t value[SETTINGS_LEN];

    encode_settings(value);
    notify(SETTINGS_ATTR, value, sizeof(value));
}

static K_WORK_DEFINE(settings_notify_work, notify_settings);

void proxy_settings_changed(void)
{
    k_work_submit(&settings_notify_work);
}

static atomic_t paired_dirty;

static void notify_paired(struct k_work *work)
{
    atomic_val_t dirty = atomic_clear(&paired_dirty);

    for (int i = 0; i < CENTRAL_SLOT_COUNT; i++) {
        if (dirty & BIT(i)) {
            uint8_t value[PAIRED_RECORD_MAX];
            size_t len = encode_paired(i, value);

            notify(PAIRED_ATTR, value, fit_mtu(len));
        }
    }
}

static K_WORK_DEFINE(paired_notify_work, notify_paired);

static void paired_changed(enum central_slot slot)
{
    atomic_or(&paired_dirty, BIT(slot));
    k_work_submit(&paired_notify_work);
}

static void scan_result(enum central_slot slot, const bt_addr_le_t *addr, int8_t rssi,
                        const char *name)
{
    uint8_t value[SCAN_RESULT_MAX];
    size_t name_len = strlen(name);

    value[0] = slot;
    value[1] = rssi;
    put_addr(&value[2], addr);
    memcpy(&value[2 + ADDR_LEN], name, name_len); // NOLINT(bugprone-not-null-terminated-result)
    notify(PAIRING_ATTR, value, fit_mtu(2 + ADDR_LEN + name_len));
}

static void scan_ended(void)
{
    uint8_t value = PAIRING_SCAN_ENDED;

    notify(PAIRING_ATTR, &value, sizeof(value));
}

static void connecting(enum central_slot slot, bool active)
{
    static const enum display_link links[CENTRAL_SLOT_COUNT] = {
        [CENTRAL_TRAINER] = DISPLAY_LINK_TRAINER,
        [CENTRAL_HR] = DISPLAY_LINK_HR,
        [CENTRAL_LEFT] = DISPLAY_LINK_LEFT_CONTROLLER,
        [CENTRAL_RIGHT] = DISPLAY_LINK_RIGHT_CONTROLLER,
    };

    display_set_connecting(links[slot], active);
}

static const struct central_listener central_listener = {
    .connecting = connecting,
    .paired_changed = paired_changed,
    .scan_result = scan_result,
    .scan_ended = scan_ended,
};

static void stop_scan(struct k_work *work)
{
    central_scan_stop();
}

static K_WORK_DEFINE(stop_scan_work, stop_scan);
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

static void advertise(struct k_work *work)
{
    int err = bt_le_adv_start(BT_LE_ADV_CONN_FAST_1, ad, ARRAY_SIZE(ad), sd, ARRAY_SIZE(sd));

    if (err && err != -EALREADY) {
        LOG_ERR("advertise: %d", err);
        k_work_schedule(k_work_delayable_from_work(work), ADVERTISE_RETRY);
    }
}

static K_WORK_DELAYABLE_DEFINE(advertise_work, advertise);

static bool is_peripheral(struct bt_conn *conn)
{
    struct bt_conn_info info;

    return !bt_conn_get_info(conn, &info) && info.role == BT_CONN_ROLE_PERIPHERAL;
}

static void connected(struct bt_conn *conn, uint8_t err)
{
    if (err || !is_peripheral(conn)) {
        return;
    }
    if (web_conn) {
        struct bt_conn *old = web_conn;

        web_conn = NULL;
        bt_conn_disconnect(old, BT_HCI_ERR_REMOTE_USER_TERM_CONN);
        bt_conn_unref(old);
    }
    web_conn = bt_conn_ref(conn);
    ride_set_web(true);
    display_set_bluetooth(DISPLAY_BLUETOOTH_WEB, "Connected", "");
    central_submit(&stop_scan_work);
    k_work_schedule(&advertise_work, K_NO_WAIT);
}

static void disconnected(struct bt_conn *conn, uint8_t reason)
{
    if (conn == web_conn) {
        bt_conn_unref(web_conn);
        web_conn = NULL;
        ride_set_web(false);
        display_set_bluetooth(DISPLAY_BLUETOOTH_WEB, "--", "");
        central_submit(&stop_scan_work);
    }
}

static void recycled(void)
{
    k_work_schedule(&advertise_work, K_NO_WAIT);
}

BT_CONN_CB_DEFINE(proxy_conn_cb) = {
    .connected = connected,
    .disconnected = disconnected,
    .recycled = recycled,
};

int proxy_init(void)
{
    central_set_listener(&central_listener);
    k_work_schedule(&advertise_work, K_NO_WAIT);
    return 0;
}
