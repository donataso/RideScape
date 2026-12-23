#pragma once

#include <stdbool.h>
#include <zephyr/bluetooth/conn.h>

enum central_slot {
	CENTRAL_TRAINER,
	CENTRAL_HR,
	CENTRAL_LEFT,
	CENTRAL_RIGHT,
	CENTRAL_SLOT_COUNT,
};

struct central_client {
	/* Start discovery, then call central_ready() or central_failed(). */
	void (*connected)(struct bt_conn *conn);
	void (*disconnected)(void);
};

void central_register(enum central_slot slot, const struct central_client *client);
void central_ready(enum central_slot slot);
void central_failed(enum central_slot slot);
void central_set_autoconnect(bool on);
int central_init(void);
