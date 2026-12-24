#include <zephyr/ztest.h>

#include "bike_data.h"

ZTEST(bike_data, test_speed_cadence_power)
{
        /* flags: speed present (bit 0 clear), cadence, power. */
    const uint8_t msg[] = {0x44, 0x00, 0x10, 0x27, 0xb4, 0x00, 0xfa, 0x00};
    struct bike_data data;

    bike_data_parse(msg, sizeof(msg), &data);
    zassert_true(data.has_speed);
    zassert_equal(data.speed, 10000);
    zassert_true(data.has_cadence);
    zassert_equal(data.cadence_rpm, 90);
    zassert_true(data.has_power);
    zassert_equal(data.power_w, 250);
}

ZTEST(bike_data, test_skips_fields_before_power)
{
        /* more data set: no speed; distance (3) and resistance (2) before power. */
    const uint8_t msg[] = {0x71, 0x00, 0x01, 0x02, 0x03, 0x05, 0x00, 0x64, 0x00};
    struct bike_data data;

    bike_data_parse(msg, sizeof(msg), &data);
    zassert_false(data.has_speed);
    zassert_false(data.has_cadence);
    zassert_true(data.has_power);
    zassert_equal(data.power_w, 100);
}

ZTEST(bike_data, test_negative_power_is_zero)
{
    const uint8_t msg[] = {0x41, 0x00, 0xf6, 0xff};
    struct bike_data data;

    bike_data_parse(msg, sizeof(msg), &data);
    zassert_true(data.has_power);
    zassert_equal(data.power_w, 0);
}

ZTEST(bike_data, test_truncated_keeps_earlier_fields)
{
    const uint8_t msg[] = {0x44, 0x00, 0x10, 0x27, 0xb4, 0x00, 0xfa};
    struct bike_data data;

    bike_data_parse(msg, sizeof(msg), &data);
    zassert_true(data.has_cadence);
    zassert_false(data.has_power);
}

ZTEST(bike_data, test_too_short)
{
    const uint8_t msg[] = {0x44};
    struct bike_data data;

    bike_data_parse(msg, sizeof(msg), &data);
    zassert_false(data.has_cadence);
    zassert_false(data.has_power);
}

ZTEST_SUITE(bike_data, NULL, NULL, NULL, NULL, NULL);
