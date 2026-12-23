#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include <zephyr/bluetooth/bluetooth.h>
#include <zephyr/bluetooth/uuid.h>
#include <zephyr/kernel.h>
#include <zephyr/logging/log.h>
#include <zephyr/settings/settings.h>
#include <zephyr/sys/byteorder.h>

#include "adv_match.h"
#include "central.h"

LOG_MODULE_REGISTER(central, LOG_LEVEL_INF);

#define SCAN_WINDOW K_SECONDS(2)
#define SELECT_TIMEOUT K_SECONDS(30)
#define SELECT_TICK K_MSEC(250)
#define SELECT_RESEND_MS 1000
#define SELECT_MAX 32

struct slot
{
    const struct central_client *client;
    struct bt_conn *conn;
    bt_addr_le_t saved;
    char saved_name[CENTRAL_NAME_MAX + 1];
    bool has_saved;
    bt_addr_le_t best;
    char best_name[CENTRAL_NAME_MAX + 1];
    int8_t best_rssi;
    bool has_best;
    bool saved_seen;
    char conn_name[CENTRAL_NAME_MAX + 1];
};

struct found
{
    bt_addr_le_t addr;
    char name[CENTRAL_NAME_MAX + 1];
    int8_t rssi;
    bool matched;
    bool sent;
    bool name_changed;
    bool fresh;
    int64_t sent_ms;
};

static struct slot slots[CENTRAL_SLOT_COUNT];
static const struct central_listener *listener;
static bool autoconnect = true;
static int busy_slot = -1;
static int select_slot = -1;
static struct found found[SELECT_MAX];
static size_t found_count;
static struct k_spinlock found_lock;

static bool parse_ad(struct bt_data *data, void *user_data)
{
    adv_info_add(user_data, data->type, data->data, data->data_len);
    return true;
}

static bool slot_wanted(int i)
{
    return slots[i].client && !slots[i].conn;
}

static struct found *found_slot(const bt_addr_le_t *addr)
{
    for (size_t i = 0; i < found_count; i++) {
        if (bt_addr_le_eq(addr, &found[i].addr)) {
            return &found[i];
        }
    }
    struct found *f = NULL;

    if (found_count < SELECT_MAX) {
        f = &found[found_count++];
    }
    for (size_t i = 0; !f && i < found_count; i++) {
        if (!found[i].matched) {
            f = &found[i];
        }
    }
    if (f) {
        *f = (struct found){0};
        bt_addr_le_copy(&f->addr, addr);
    }
    return f;
}

static void select_found(const bt_addr_le_t *addr, int8_t rssi, const struct adv_info *info)
{
    k_spinlock_key_t key = k_spin_lock(&found_lock);
    struct found *f = found_slot(addr);

    if (f) {
        f->rssi = rssi;
        f->fresh = true;
        f->matched |= adv_matches(select_slot, info);
        if (info->name[0] && strcmp(f->name, info->name) != 0) {
            strcpy(f->name, info->name);
            f->name_changed = true;
        }
    }
    k_spin_unlock(&found_lock, key);
}

static void device_found(const bt_addr_le_t *addr, int8_t rssi, uint8_t type,
                         struct net_buf_simple *ad)
{
    struct adv_info info = {0};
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

    if (select_slot >= 0) {
        select_found(addr, rssi, &info);
        return;
    }
    for (int i = 0; i < CENTRAL_SLOT_COUNT; i++) {
        struct slot *s = &slots[i];
        bool is_best = s->has_best && bt_addr_le_eq(addr, &s->best);

        if (!slot_wanted(i)) {
            continue;
        }
        if (is_best && info.name[0]) {
            strcpy(s->best_name, info.name);
        }
        if (s->saved_seen) {
            continue;
        }
        if (s->has_saved && bt_addr_le_eq(addr, &s->saved)) {
            s->saved_seen = true;
        } else if (!autoconnect || !adv_matches(i, &info) ||
                   (s->has_best && rssi <= s->best_rssi)) {
            continue;
        }
        if (!is_best) {
            strcpy(s->best_name, info.name);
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
        strcpy(s->conn_name, s->best_name);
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
    if (busy_slot >= 0) {
        return;
    }
    if (select_slot >= 0) {
        int err = bt_le_scan_start(BT_LE_SCAN_ACTIVE, device_found);

        if (err && err != -EALREADY) {
            LOG_ERR("select scan: %d", err);
        }
    } else if (!connect_next()) {
        scan_start();
    }
}

static void scan_window_end(struct k_work *work)
{
    if (select_slot >= 0) {
        return;
    }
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

static void save_slot(enum central_slot slot)
{
    struct slot *s = &slots[slot];
    char key[24];

    snprintf(key, sizeof(key), "central/%d", slot);
    settings_save_one(key, &s->saved, sizeof(s->saved));
    snprintf(key, sizeof(key), "central/%d/name", slot);
    settings_save_one(key, s->saved_name, strlen(s->saved_name));
    if (listener && listener->paired_changed) {
        listener->paired_changed(slot);
    }
}

void central_ready(enum central_slot slot)
{
    struct slot *s = &slots[slot];

    if (!s->conn) {
        return;
    }
    const bt_addr_le_t *dst = bt_conn_get_dst(s->conn);
    bool same = s->has_saved && bt_addr_le_eq(dst, &s->saved);

    if (!same || (s->conn_name[0] && strcmp(s->conn_name, s->saved_name) != 0)) {
        bt_addr_le_copy(&s->saved, dst);
        s->has_saved = true;
        if (!same || s->conn_name[0]) {
            strcpy(s->saved_name, s->conn_name);
        }
        save_slot(slot);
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

void central_set_listener(const struct central_listener *l)
{
    listener = l;
}

void central_set_autoconnect(bool on)
{
    autoconnect = on;
    settings_save_one("central/auto", &autoconnect, sizeof(autoconnect));
    k_work_submit(&advance_work);
}

bool central_autoconnect(void)
{
    return autoconnect;
}

bool central_paired(enum central_slot slot, bt_addr_le_t *addr, char *name)
{
    struct slot *s = &slots[slot];

    if (!s->has_saved) {
        return false;
    }
    bt_addr_le_copy(addr, &s->saved);
    strcpy(name, s->saved_name);
    return true;
}

static void select_tick(struct k_work *work);
static K_WORK_DELAYABLE_DEFINE(select_tick_work, select_tick);
static void select_timeout(struct k_work *work);
static K_WORK_DELAYABLE_DEFINE(select_timeout_work, select_timeout);

static void select_tick(struct k_work *work)
{
    int64_t now = k_uptime_get();

    for (size_t i = 0;; i++) {
        struct found copy;
        bool send = false;
        k_spinlock_key_t key = k_spin_lock(&found_lock);

        if (i >= found_count) {
            k_spin_unlock(&found_lock, key);
            break;
        }
        struct found *f = &found[i];

        if (f->matched && (!f->sent || f->name_changed ||
                           (f->fresh && now - f->sent_ms >= SELECT_RESEND_MS))) {
            f->sent = true;
            f->name_changed = false;
            f->fresh = false;
            f->sent_ms = now;
            copy = *f;
            send = true;
        }
        k_spin_unlock(&found_lock, key);
        if (send && listener && listener->scan_result) {
            listener->scan_result(select_slot, &copy.addr, copy.rssi, copy.name);
        }
    }
    if (select_slot >= 0) {
        k_work_reschedule(&select_tick_work, SELECT_TICK);
    }
}

static void select_timeout(struct k_work *work)
{
    central_scan_stop();
}

void central_scan_start(enum central_slot slot)
{
    k_spinlock_key_t key = k_spin_lock(&found_lock);

    found_count = 0;
    select_slot = slot;
    k_spin_unlock(&found_lock, key);
    k_work_cancel_delayable(&scan_window_work);
    k_work_reschedule(&select_timeout_work, SELECT_TIMEOUT);
    k_work_reschedule(&select_tick_work, SELECT_TICK);
    advance();
}

void central_scan_stop(void)
{
    if (select_slot < 0) {
        return;
    }
    select_slot = -1;
    k_work_cancel_delayable(&select_timeout_work);
    k_work_cancel_delayable(&select_tick_work);
    bt_le_scan_stop();
    if (listener && listener->scan_ended) {
        listener->scan_ended();
    }
    advance();
}

static void found_name(const bt_addr_le_t *addr, char *name)
{
    k_spinlock_key_t key = k_spin_lock(&found_lock);

    name[0] = '\0';
    for (size_t i = 0; i < found_count; i++) {
        if (bt_addr_le_eq(addr, &found[i].addr)) {
            strcpy(name, found[i].name);
        }
    }
    k_spin_unlock(&found_lock, key);
}

void central_select(enum central_slot slot, const bt_addr_le_t *addr)
{
    struct slot *s = &slots[slot];

    found_name(addr, s->saved_name);
    central_scan_stop();
    bt_addr_le_copy(&s->saved, addr);
    s->has_saved = true;
    save_slot(slot);
    if (s->conn && !bt_addr_le_eq(bt_conn_get_dst(s->conn), addr)) {
        bt_conn_disconnect(s->conn, BT_HCI_ERR_REMOTE_USER_TERM_CONN);
    } else {
        k_work_submit(&advance_work);
    }
}

void central_forget(enum central_slot slot)
{
    struct slot *s = &slots[slot];
    char key[24];

    s->has_saved = false;
    s->saved_name[0] = '\0';
    snprintf(key, sizeof(key), "central/%d", slot);
    settings_delete(key);
    snprintf(key, sizeof(key), "central/%d/name", slot);
    settings_delete(key);
    if (listener && listener->paired_changed) {
        listener->paired_changed(slot);
    }
    if (s->conn) {
        bt_conn_disconnect(s->conn, BT_HCI_ERR_REMOTE_USER_TERM_CONN);
    }
}

static int settings_set(const char *key, size_t len, settings_read_cb read_cb, void *cb_arg)
{
    const char *next;

    if (!strcmp(key, "auto")) {
        return read_cb(cb_arg, &autoconnect, sizeof(autoconnect)) < 0 ? -EINVAL : 0;
    }
    int slot = atoi(key);

    if (slot < 0 || slot >= CENTRAL_SLOT_COUNT) {
        return -ENOENT;
    }
    settings_name_next(key, &next);
    if (next && !strcmp(next, "name")) {
        ssize_t n = len <= CENTRAL_NAME_MAX ? read_cb(cb_arg, slots[slot].saved_name, len) : -1;

        if (n < 0) {
            return -EINVAL;
        }
        slots[slot].saved_name[n] = '\0';
        return 0;
    }
    if (next || len != sizeof(bt_addr_le_t)) {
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
