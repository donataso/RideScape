#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "central_slot.h"

struct adv_info
{
    bool ftms;
    bool hrs;
    bool zwift;
    uint8_t zwift_type;
    char name[CENTRAL_NAME_MAX + 1];
};

/* Start from a zeroed adv_info and call once per AD structure. */
void adv_info_add(struct adv_info *info, uint8_t type, const uint8_t *data, size_t len);
bool adv_matches(enum central_slot slot, const struct adv_info *info);
