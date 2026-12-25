#include <string.h>

#include <zephyr/bluetooth/gatt.h>
#include <zephyr/bluetooth/uuid.h>
#include <zephyr/kernel.h>
#include <zephyr/logging/log.h>
#include <zephyr/sys/byteorder.h>
#include <bluetooth/gatt_dm.h>

#include "central.h"
#include "display.h"
#include "bike_data.h"
#include "ftms.h"
#include "proxy.h"
#include "recording.h"

LOG_MODULE_REGISTER(ftms, LOG_LEVEL_INF);

#define RESPONSE_TIMEOUT K_SECONDS(3)

enum pending
{
    PENDING_SIMULATION = BIT(0),
    PENDING_WHEEL = BIT(1),
};

static struct bt_conn *conn;
static uint16_t cp_handle;
static struct bt_gatt_subscribe_params bike_data_sub;
static struct bt_gatt_subscribe_params cp_sub;
static struct bt_gatt_write_params write_params;

static K_MUTEX_DEFINE(lock);
static K_SEM_DEFINE(kick, 0, 1);
static K_SEM_DEFINE(write_done, 0, 1);
static K_SEM_DEFINE(response, 0, 1);
static uint8_t write_err;
static uint8_t expected_op;
static uint8_t response_result;

static bool controlled;
static uint8_t pending;
static uint8_t simulation[FTMS_SIMULATION_LEN] = {
    FTMS_OP_SET_SIMULATION,
    0,
    0,
    0,
    0,
    40,
    51,
};
static uint8_t wheel[FTMS_WHEEL_CIRCUMFERENCE_LEN];

static void show_bike_data(const uint8_t *data, uint16_t len)
{
    struct bike_data parsed;

    bike_data_parse(data, len, &parsed);
    if (parsed.has_speed) {
        display_set_metric(DISPLAY_SPEED, parsed.speed);
    }
    if (parsed.has_cadence) {
        display_set_metric(DISPLAY_CADENCE, parsed.cadence_rpm);
    }
    if (parsed.has_power) {
        display_set_metric(DISPLAY_POWER, parsed.power_w);
    }
    recording_bike(&parsed);
}

static uint8_t bike_data_notify(struct bt_conn *c, struct bt_gatt_subscribe_params *params,
                                const void *data, uint16_t len)
{
    if (data) {
        show_bike_data(data, len);
        proxy_bike_data(data, len);
    }
    return BT_GATT_ITER_CONTINUE;
}

static uint8_t cp_indicate(struct bt_conn *c, struct bt_gatt_subscribe_params *params,
                           const void *data, uint16_t len)
{
    const uint8_t *bytes = data;

    if (data && len >= 3 && bytes[0] == FTMS_OP_RESPONSE && bytes[1] == expected_op) {
        response_result = bytes[2];
        k_sem_give(&response);
    }
    return BT_GATT_ITER_CONTINUE;
}

static void write_cb(struct bt_conn *c, uint8_t err, struct bt_gatt_write_params *params)
{
    write_err = err;
    k_sem_give(&write_done);
}

static int command(const uint8_t *bytes, size_t len)
{
    static uint8_t buf[FTMS_SIMULATION_LEN];

    memcpy(buf, bytes, len);
    expected_op = buf[0];
    k_sem_reset(&write_done);
    k_sem_reset(&response);
    write_params = (struct bt_gatt_write_params){
        .func = write_cb,
        .handle = cp_handle,
        .data = buf,
        .length = len,
    };
    int err = bt_gatt_write(conn, &write_params);

    if (err) {
        return err;
    }
    k_sem_take(&write_done, K_FOREVER);
    if (write_err) {
        return -EIO;
    }
    if (k_sem_take(&response, RESPONSE_TIMEOUT)) {
        return -ETIMEDOUT;
    }
    return response_result == FTMS_RESULT_SUCCESS ? 0 : -EPROTO;
}

static bool next_command(uint8_t *out, size_t *len)
{
    bool found = true;

    k_mutex_lock(&lock, K_FOREVER);
    if (conn && (pending & PENDING_WHEEL)) {
        pending &= ~PENDING_WHEEL;
        memcpy(out, wheel, sizeof(wheel));
        *len = sizeof(wheel);
    } else if (conn && (pending & PENDING_SIMULATION)) {
        pending &= ~PENDING_SIMULATION;
        memcpy(out, simulation, sizeof(simulation));
        *len = sizeof(simulation);
    } else {
        found = false;
    }
    k_mutex_unlock(&lock);
    return found;
}

static void command_thread(void)
{
    uint8_t buf[FTMS_SIMULATION_LEN];
    size_t len;

    for (;;) {
        k_sem_take(&kick, K_FOREVER);
        if (conn && !controlled) {
            static const uint8_t control[] = {FTMS_OP_REQUEST_CONTROL};
            static const uint8_t start[] = {FTMS_OP_START};

            if (command(control, 1) || command(start, 1)) {
                LOG_ERR("control failed");
                central_failed(CENTRAL_TRAINER);
                continue;
            }
            controlled = true;
            central_ready(CENTRAL_TRAINER);
            proxy_set_link(DISPLAY_LINK_TRAINER, true);
        }
        while (controlled && next_command(buf, &len)) {
            int err = command(buf, len);

            if (err) {
                LOG_ERR("command 0x%02x: %d", buf[0], err);
            }
        }
    }
}

K_THREAD_DEFINE(ftms_thread, 1024, command_thread, NULL, NULL, NULL, 7, 0, 0); // NOLINT(bugprone-branch-clone)

static int subscribe(struct bt_gatt_dm *dm, const struct bt_uuid *uuid,
                     struct bt_gatt_subscribe_params *params, bt_gatt_notify_func_t func,
                     uint16_t value, uint16_t *handle)
{
    const struct bt_gatt_dm_attr *chrc = bt_gatt_dm_char_by_uuid(dm, uuid);
    const struct bt_gatt_dm_attr *val = chrc ? bt_gatt_dm_desc_by_uuid(dm, chrc, uuid) : NULL;
    const struct bt_gatt_dm_attr *ccc =
        chrc ? bt_gatt_dm_desc_by_uuid(dm, chrc, BT_UUID_GATT_CCC) : NULL;

    if (!val || !ccc) {
        return -ENOENT;
    }
    if (handle) {
        *handle = val->handle;
    }
    *params = (struct bt_gatt_subscribe_params){
        .notify = func,
        .value = value,
        .value_handle = val->handle,
        .ccc_handle = ccc->handle,
    };
    return bt_gatt_subscribe(bt_gatt_dm_conn_get(dm), params);
}

static void discovery_completed(struct bt_gatt_dm *dm, void *context)
{
    int err = subscribe(dm, BT_UUID_GATT_IBD, &bike_data_sub, bike_data_notify,
                        BT_GATT_CCC_NOTIFY, NULL);

    if (!err) {
        err = subscribe(dm, BT_UUID_GATT_FMCP, &cp_sub, cp_indicate, BT_GATT_CCC_INDICATE,
                        &cp_handle);
    }
    bt_gatt_dm_data_release(dm);
    if (err) {
        central_failed(CENTRAL_TRAINER);
        return;
    }
    k_sem_give(&kick);
}

static void discovery_failed(struct bt_conn *c, void *context)
{
    central_failed(CENTRAL_TRAINER);
}

static void discovery_error(struct bt_conn *c, int err, void *context)
{
    central_failed(CENTRAL_TRAINER);
}

static const struct bt_gatt_dm_cb discovery_cb = {
    .completed = discovery_completed,
    .service_not_found = discovery_failed,
    .error_found = discovery_error,
};

static void connected(struct bt_conn *c)
{
    k_mutex_lock(&lock, K_FOREVER);
    conn = c;
    controlled = false;
    pending |= PENDING_SIMULATION | (wheel[0] ? PENDING_WHEEL : 0);
    k_mutex_unlock(&lock);
    if (bt_gatt_dm_start(c, BT_UUID_FMS, &discovery_cb, NULL)) {
        central_failed(CENTRAL_TRAINER);
    }
}

static void disconnected(void)
{
    k_mutex_lock(&lock, K_FOREVER);
    conn = NULL;
    controlled = false;
    k_mutex_unlock(&lock);
    k_sem_give(&write_done);
    k_sem_give(&response);
    proxy_set_link(DISPLAY_LINK_TRAINER, false);
    display_set_metric(DISPLAY_POWER, DISPLAY_NO_VALUE);
    display_set_metric(DISPLAY_CADENCE, DISPLAY_NO_VALUE);
    display_set_metric(DISPLAY_SPEED, DISPLAY_NO_VALUE);
    recording_no_bike();
}

static const struct central_client client = {
    .connected = connected,
    .disconnected = disconnected,
};

static void set(uint8_t *dst, const uint8_t *src, size_t len, uint8_t bit)
{
    k_mutex_lock(&lock, K_FOREVER);
    memcpy(dst, src, len);
    pending |= bit;
    k_mutex_unlock(&lock);
    k_sem_give(&kick);
}

void ftms_set_simulation(const uint8_t command[FTMS_SIMULATION_LEN])
{
    set(simulation, command, FTMS_SIMULATION_LEN, PENDING_SIMULATION);
}

void ftms_set_wheel_circumference(const uint8_t command[FTMS_WHEEL_CIRCUMFERENCE_LEN])
{
    set(wheel, command, FTMS_WHEEL_CIRCUMFERENCE_LEN, PENDING_WHEEL);
}

int ftms_init(void)
{
    central_register(CENTRAL_TRAINER, &client);
    return 0;
}
