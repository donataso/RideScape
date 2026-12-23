#include <zephyr/sys/byteorder.h>
#include <zephyr/sys/util.h>

#include "zwift_keypad.h"

#define MSG_KEYPAD 0x23
#define ALL_BUTTONS 0xffff

static bool read_varint(const uint8_t *data, size_t len, size_t *offset, uint32_t *out)
{
    uint64_t value = 0;

    for (int shift = 0; *offset < len && shift < 64; shift += 7) {
        uint8_t b = data[(*offset)++];

        value |= (uint64_t)(b & 0x7f) << shift;
        if (!(b & 0x80)) {
            *out = (uint32_t)value;
            return true;
        }
    }
    return false;
}

static void parse_analog(const uint8_t *data, size_t offset, size_t end, struct zwift_keypad *keypad)
{
    uint32_t location = 0;
    int32_t value = 0;

    while (offset < end) {
        uint32_t tag, n;

        if (!read_varint(data, end, &offset, &tag) || !read_varint(data, end, &offset, &n)) {
            return;
        }
        if (tag == 0x08) {
            location = n;
        } else if (tag == 0x10) {
            value = (int32_t)(n >> 1) ^ -(int32_t)(n & 1);
        }
    }
    if (location > 1) {
        return;
    }
    keypad->brakes[location] = CLAMP(location == 0 ? -value : value, -ZWIFT_BRAKE_MAX, ZWIFT_BRAKE_MAX);
}

/* Device sends 0 = pressed. */
bool zwift_keypad_parse(const uint8_t *data, size_t len, struct zwift_keypad *keypad)
{
    bool has_buttons = false;
    size_t offset = 1;

    if (len < 1 || data[0] != MSG_KEYPAD) {
        return false;
    }
    *keypad = (struct zwift_keypad){0};
    while (offset < len) {
        uint32_t tag, value;

        if (!read_varint(data, len, &offset, &tag)) {
            return false;
        }
        uint32_t field = tag >> 3;

        switch (tag & 7) {
        case 0:
            if (!read_varint(data, len, &offset, &value)) {
                return false;
            }
            if (field == 1) {
                keypad->buttons = ~value & ALL_BUTTONS;
                has_buttons = true;
            }
            break;
        case 1:
            offset += 8;
            break;
        case 2:
            if (!read_varint(data, len, &offset, &value) || offset + value > len) {
                return false;
            }
            if (field == 3) {
                parse_analog(data, offset, offset + value, keypad);
            }
            offset += value;
            break;
        case 5:
            if (offset + 4 > len) {
                return false;
            }
            if (field == 1) {
                keypad->buttons = ~sys_get_le32(&data[offset]) & ALL_BUTTONS;
                has_buttons = true;
            }
            offset += 4;
            break;
        default:
            return false;
        }
    }
    return has_buttons;
}
