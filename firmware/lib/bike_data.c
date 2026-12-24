#include <zephyr/sys/byteorder.h>
#include <zephyr/sys/util.h>

#include "bike_data.h"

#define FLAG_MORE_DATA 0
#define FLAG_CADENCE 2
#define FLAG_POWER 6

void bike_data_parse(const uint8_t *data, size_t len, struct bike_data *out)
{
    static const uint8_t field_len[] = {2, 2, 2, 2, 3, 2, 2, 2, 5, 1};
    size_t offset = 2;

    *out = (struct bike_data){0};
    if (len < 2) {
        return;
    }
    uint16_t flags = sys_get_le16(data);

    for (int bit = 0; bit < ARRAY_SIZE(field_len); bit++) {
        bool present = bit == FLAG_MORE_DATA ? !(flags & BIT(bit)) : (flags & BIT(bit));

        if (!present) {
            continue;
        }
        if (offset + field_len[bit] > len) {
            return;
        }
        if (bit == FLAG_MORE_DATA) {
            out->has_speed = true;
            out->speed = sys_get_le16(&data[offset]);
        } else if (bit == FLAG_CADENCE) {
            out->has_cadence = true;
            out->cadence_rpm = sys_get_le16(&data[offset]) / 2;
        } else if (bit == FLAG_POWER) {
            out->has_power = true;
            out->power_w = MAX((int16_t)sys_get_le16(&data[offset]), 0);
        }
        offset += field_len[bit];
    }
}
