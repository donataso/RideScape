#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define RIDE_HEADER_LEN 12
#define RIDE_ITEM_MAX 20
#define RIDE_NO_VALUE (-1)

enum ride_field
{
    RIDE_POWER,
    RIDE_CADENCE,
    RIDE_HEART_RATE,
    /* 0.01 km/h */
    RIDE_SPEED,
    /* 0.01 %, always has a value */
    RIDE_GRADE,
    RIDE_FIELD_COUNT,
};

struct ride_sample
{
    int32_t values[RIDE_FIELD_COUNT];
};

struct ride_header
{
    uint32_t boot_id;
    uint32_t start_s;
};

/* A ride is a header, then items: samples with the changed fields, trims and pauses. */
struct ride_encoder
{
    struct ride_sample last;
};

struct ride_counter
{
    uint32_t samples;
    uint8_t tag;
    uint8_t varints_left;
    uint32_t value;
    uint8_t shift;
};

void ride_header_encode(const struct ride_header *header, uint8_t out[RIDE_HEADER_LEN]);
bool ride_header_decode(const uint8_t in[RIDE_HEADER_LEN], struct ride_header *header);

void ride_encoder_init(struct ride_encoder *encoder);
/* These return the item length. */
size_t ride_encode_sample(struct ride_encoder *encoder, const struct ride_sample *sample,
                          uint8_t out[RIDE_ITEM_MAX]);
/* Drops the last `count` samples. */
size_t ride_encode_trim(uint32_t count, uint8_t out[RIDE_ITEM_MAX]);
size_t ride_encode_pause(uint32_t length_ms, uint8_t out[RIDE_ITEM_MAX]);

/* Counts the samples of a ride that is fed in pieces, without its header. */
void ride_counter_feed(struct ride_counter *counter, const uint8_t *data, size_t len);
