#pragma once

#include <stdbool.h>
#include <stdint.h>

#define RIDE_FILE_NAME_MAX 10

struct ride_file
{
    uint32_t id;
    bool downloaded;
};

void ride_file_name(const struct ride_file *file, char out[RIDE_FILE_NAME_MAX]);
bool ride_file_parse(const char *name, struct ride_file *file);
/* Downloaded rides go first, then the oldest. */
bool ride_file_evict_before(const struct ride_file *a, const struct ride_file *b);
