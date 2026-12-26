#pragma once

#include <stdbool.h>
#include <stdint.h>
#include <zephyr/bluetooth/addr.h>
#include <zephyr/bluetooth/conn.h>

#include "central_slot.h"

struct central_client
{
        /* Start discovery, then call central_ready() or central_failed(). */
    void (*connected)(struct bt_conn *conn);
    void (*disconnected)(void);
};

/* scan_* are called from the system work queue. */
struct central_listener
{
    void (*connecting)(enum central_slot slot, bool active);
    void (*paired_changed)(enum central_slot slot);
    void (*scan_result)(enum central_slot slot, const bt_addr_le_t *addr, int8_t rssi,
                        const char *name);
    void (*scan_ended)(void);
};

enum central_link_state
{
    CENTRAL_LINK_NONE,
    CENTRAL_LINK_CONNECTING,
    CENTRAL_LINK_READY,
};

#define CENTRAL_NO_RSSI 127

struct central_link
{
    char name[CENTRAL_NAME_MAX + 1];
    int8_t rssi;
};

void central_register(enum central_slot slot, const struct central_client *client);
void central_set_listener(const struct central_listener *listener);
void central_submit(struct k_work *work);
void central_ready(enum central_slot slot);
void central_failed(enum central_slot slot);
void central_set_autoconnect(bool on);
bool central_autoconnect(void);
/* Returns false if nothing is saved. name gets CENTRAL_NAME_MAX + 1 bytes. */
bool central_paired(enum central_slot slot, bt_addr_le_t *addr, char *name);
/* Waits for the controller. Call it from the central work queue. */
enum central_link_state central_link(enum central_slot slot, struct central_link *link);
/* Call these from the system work queue. */
void central_scan_start(enum central_slot slot);
void central_scan_stop(void);
void central_select(enum central_slot slot, const bt_addr_le_t *addr);
void central_forget(enum central_slot slot);
int central_init(void);
