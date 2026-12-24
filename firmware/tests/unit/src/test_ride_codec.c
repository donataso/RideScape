#include <zephyr/ztest.h>

#include "ride_codec.h"

static struct ride_encoder encoder;
static uint8_t out[RIDE_ITEM_MAX];

static void before(void *fixture)
{
    ride_encoder_init(&encoder);
}

ZTEST(ride_codec, test_header_round_trip)
{
    const struct ride_header header = {.boot_id = 0x12345678, .start_s = 3600};
    struct ride_header decoded;
    uint8_t bytes[RIDE_HEADER_LEN];

    ride_header_encode(&header, bytes);
    zassert_true(ride_header_decode(bytes, &decoded));
    zassert_equal(decoded.boot_id, header.boot_id);
    zassert_equal(decoded.start_s, header.start_s);
    bytes[0] = 'X';
    zassert_false(ride_header_decode(bytes, &decoded));
}

/* The web decoder test uses the same bytes. */
ZTEST(ride_codec, test_sample_has_only_changes)
{
    const struct ride_sample first = {{200, 90, RIDE_NO_VALUE, 3000, -250}};
    const struct ride_sample second = {{198, 90, 140, 3000, -250}};
    const uint8_t first_bytes[] = {0x1b, 0x92, 0x03, 0xb6, 0x01, 0xf2, 0x2e, 0xf3, 0x03};
    const uint8_t second_bytes[] = {0x05, 0x03, 0x9a, 0x02};

    zassert_equal(ride_encode_sample(&encoder, &first, out), sizeof(first_bytes));
    zassert_mem_equal(out, first_bytes, sizeof(first_bytes));
    zassert_equal(ride_encode_sample(&encoder, &second, out), sizeof(second_bytes));
    zassert_mem_equal(out, second_bytes, sizeof(second_bytes));
    zassert_equal(ride_encode_sample(&encoder, &second, out), 1);
    zassert_equal(out[0], 0);
}

ZTEST(ride_codec, test_largest_items_fit)
{
    const struct ride_sample low = {{RIDE_NO_VALUE, RIDE_NO_VALUE, RIDE_NO_VALUE, RIDE_NO_VALUE, INT16_MIN}};
    const struct ride_sample high = {{UINT16_MAX, UINT16_MAX, UINT8_MAX, UINT16_MAX, INT16_MAX}};

    ride_encode_sample(&encoder, &low, out);
    zassert_true(ride_encode_sample(&encoder, &high, out) <= RIDE_ITEM_MAX);
    zassert_equal(ride_encode_pause(UINT32_MAX, out), 6);
}

ZTEST(ride_codec, test_counter_in_single_bytes)
{
    const struct ride_sample sample = {{200, 90, 140, 3000, 100}};
    struct ride_counter counter = {0};
    uint8_t ride[64];
    size_t len = 0;

    for (int i = 0; i < 5; i++) {
        len += ride_encode_sample(&encoder, &sample, &ride[len]);
    }
    len += ride_encode_trim(2, &ride[len]);
    len += ride_encode_pause(70000, &ride[len]);
    len += ride_encode_sample(&encoder, &sample, &ride[len]);
    for (size_t i = 0; i < len; i++) {
        ride_counter_feed(&counter, &ride[i], 1);
    }
    zassert_equal(counter.samples, 4);
}

ZTEST_SUITE(ride_codec, NULL, NULL, before, NULL, NULL);
