#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

enum rides_op
{
    RIDES_LIST = 0x01,
    RIDES_READ = 0x02,
    RIDES_DELETE = 0x03,
    RIDES_SET_DOWNLOADED = 0x04,
    RIDES_DONE = 0x80,
};

/* Ride being recorded. All file access runs on the rides thread. */
void rides_begin(int64_t start_ms);
void rides_data(const uint8_t *item, size_t len);
void rides_end(bool save);

/* Runs a web app command. The replies go out through the proxy. */
int rides_command(enum rides_op op, uint32_t id);
