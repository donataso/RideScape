#include <string.h>

#include <zephyr/bluetooth/gap.h>
#include <zephyr/bluetooth/uuid.h>
#include <zephyr/sys/byteorder.h>
#include <zephyr/sys/util.h>

#include "adv_match.h"

#define ZWIFT_COMPANY_ID 0x094a
#define ZWIFT_RIDE_LEFT 0x08
#define ZWIFT_RIDE_RIGHT 0x07

static void add_uuid16(struct adv_info *info, uint16_t uuid)
{
    info->ftms |= uuid == BT_UUID_FMS_VAL;
    info->hrs |= uuid == BT_UUID_HRS_VAL;
}

void adv_info_add(struct adv_info *info, uint8_t type, const uint8_t *data, size_t len)
{
    switch (type) {
    case BT_DATA_UUID16_SOME:
    case BT_DATA_UUID16_ALL:
        for (size_t i = 0; i + 1 < len; i += 2) {
            add_uuid16(info, sys_get_le16(&data[i]));
        }
        break;
    case BT_DATA_SVC_DATA16:
        if (len >= 2) {
            add_uuid16(info, sys_get_le16(data));
        }
        break;
    case BT_DATA_MANUFACTURER_DATA:
        if (len >= 3 && sys_get_le16(data) == ZWIFT_COMPANY_ID) {
            info->zwift = true;
            info->zwift_type = data[2];
        }
        break;
    case BT_DATA_NAME_COMPLETE:
    case BT_DATA_NAME_SHORTENED:
        if (type == BT_DATA_NAME_COMPLETE || !info->name[0]) {
            size_t n = MIN(len, CENTRAL_NAME_MAX);

            memcpy(info->name, data, n);
            info->name[n] = '\0';
        }
        break;
    default:
        break;
    }
}

bool adv_matches(enum central_slot slot, const struct adv_info *info)
{
    switch (slot) {
    case CENTRAL_TRAINER:
        return info->ftms;
    case CENTRAL_HR:
        return info->hrs;
    case CENTRAL_LEFT:
        return info->zwift && info->zwift_type == ZWIFT_RIDE_LEFT;
    case CENTRAL_RIGHT:
        return info->zwift && info->zwift_type == ZWIFT_RIDE_RIGHT;
    default:
        return false;
    }
}
