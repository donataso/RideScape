#include <string.h>

#include <zephyr/sys/byteorder.h>
#include <zephyr/sys/util.h>

#include "ride_codec.h"

#define VERSION 1
#define TAG_TRIM 0x40
#define TAG_PAUSE 0x41
#define VARINT_MORE 0x80

static const uint8_t magic[] = {'R', 'S', 'R', VERSION};

void ride_header_encode(const struct ride_header *header, uint8_t out[RIDE_HEADER_LEN])
{
    memcpy(out, magic, sizeof(magic));
    sys_put_le32(header->boot_id, &out[4]);
    sys_put_le32(header->start_s, &out[8]);
}

bool ride_header_decode(const uint8_t in[RIDE_HEADER_LEN], struct ride_header *header)
{
    header->boot_id = sys_get_le32(&in[4]);
    header->start_s = sys_get_le32(&in[8]);
    return memcmp(in, magic, sizeof(magic)) == 0;
}

static size_t put_varint(uint32_t value, uint8_t *out)
{
    size_t len = 0;

    while (value >= VARINT_MORE) {
        out[len++] = (value & 0x7f) | VARINT_MORE;
        value >>= 7;
    }
    out[len++] = value;
    return len;
}

static uint32_t zigzag(int32_t value)
{
    return value < 0 ? ((uint32_t)(-(value + 1)) << 1) | 1 : (uint32_t)value << 1;
}

void ride_encoder_init(struct ride_encoder *encoder)
{
    for (int i = 0; i < RIDE_FIELD_COUNT; i++) {
        encoder->last.values[i] = i == RIDE_GRADE ? 0 : RIDE_NO_VALUE;
    }
}

size_t ride_encode_sample(struct ride_encoder *encoder, const struct ride_sample *sample,
                          uint8_t out[RIDE_ITEM_MAX])
{
    size_t len = 1;

    out[0] = 0;
    for (int i = 0; i < RIDE_FIELD_COUNT; i++) {
        int32_t delta = sample->values[i] - encoder->last.values[i];

        if (delta) {
            out[0] |= BIT(i);
            len += put_varint(zigzag(delta), &out[len]);
        }
    }
    encoder->last = *sample;
    return len;
}

size_t ride_encode_trim(uint32_t count, uint8_t out[RIDE_ITEM_MAX])
{
    out[0] = TAG_TRIM;
    return 1 + put_varint(count, &out[1]);
}

size_t ride_encode_pause(uint32_t length_ms, uint8_t out[RIDE_ITEM_MAX])
{
    out[0] = TAG_PAUSE;
    return 1 + put_varint(length_ms, &out[1]);
}

static void start_item(struct ride_counter *counter, uint8_t tag)
{
    counter->tag = tag;
    counter->value = 0;
    counter->shift = 0;
    if (tag >= TAG_TRIM) {
        counter->varints_left = 1;
        return;
    }
    counter->samples++;
    counter->varints_left = 0;
    for (int i = 0; i < RIDE_FIELD_COUNT; i++) {
        counter->varints_left += (tag >> i) & 1;
    }
}

void ride_counter_feed(struct ride_counter *counter, const uint8_t *data, size_t len)
{
    for (size_t i = 0; i < len; i++) {
        if (!counter->varints_left) {
            start_item(counter, data[i]);
            continue;
        }
        if (counter->shift < 32) {
            counter->value |= (uint32_t)(data[i] & 0x7f) << counter->shift;
        }
        counter->shift += 7;
        if (data[i] & VARINT_MORE) {
            continue;
        }
        counter->varints_left--;
        if (counter->tag == TAG_TRIM) {
            counter->samples -= MIN(counter->value, counter->samples);
        }
        counter->value = 0;
        counter->shift = 0;
    }
}
