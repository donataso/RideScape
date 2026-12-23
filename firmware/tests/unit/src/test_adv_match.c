#include <zephyr/bluetooth/gap.h>
#include <zephyr/ztest.h>

#include "adv_match.h"

ZTEST(adv_match, test_ftms_uuid_list)
{
    const uint8_t uuids[] = {0x0d, 0x18, 0x26, 0x18};
    struct adv_info info = {0};

    adv_info_add(&info, BT_DATA_UUID16_ALL, uuids, sizeof(uuids));
    zassert_true(adv_matches(CENTRAL_TRAINER, &info));
    zassert_true(adv_matches(CENTRAL_HR, &info));
    zassert_false(adv_matches(CENTRAL_LEFT, &info));
}

ZTEST(adv_match, test_ftms_service_data)
{
    const uint8_t data[] = {0x26, 0x18, 0x01, 0x00};
    struct adv_info info = {0};

    adv_info_add(&info, BT_DATA_SVC_DATA16, data, sizeof(data));
    zassert_true(adv_matches(CENTRAL_TRAINER, &info));
    zassert_false(adv_matches(CENTRAL_HR, &info));
}

ZTEST(adv_match, test_zwift_sides)
{
    const uint8_t left[] = {0x4a, 0x09, 0x08};
    const uint8_t right[] = {0x4a, 0x09, 0x07};
    struct adv_info l = {0};
    struct adv_info r = {0};

    adv_info_add(&l, BT_DATA_MANUFACTURER_DATA, left, sizeof(left));
    adv_info_add(&r, BT_DATA_MANUFACTURER_DATA, right, sizeof(right));
    zassert_true(adv_matches(CENTRAL_LEFT, &l));
    zassert_false(adv_matches(CENTRAL_RIGHT, &l));
    zassert_true(adv_matches(CENTRAL_RIGHT, &r));
    zassert_false(adv_matches(CENTRAL_LEFT, &r));
}

ZTEST(adv_match, test_other_company_ignored)
{
    const uint8_t data[] = {0x59, 0x00, 0x08};
    struct adv_info info = {0};

    adv_info_add(&info, BT_DATA_MANUFACTURER_DATA, data, sizeof(data));
    zassert_false(adv_matches(CENTRAL_LEFT, &info));
}

ZTEST(adv_match, test_complete_name_wins)
{
    struct adv_info info = {0};

    adv_info_add(&info, BT_DATA_NAME_COMPLETE, (const uint8_t *)"KICKR CORE", 10);
    adv_info_add(&info, BT_DATA_NAME_SHORTENED, (const uint8_t *)"KICKR", 5);
    zassert_str_equal(info.name, "KICKR CORE");
}

ZTEST(adv_match, test_long_name_truncated)
{
    const char name[] = "0123456789012345678901234567890123456789";
    struct adv_info info = {0};

    adv_info_add(&info, BT_DATA_NAME_COMPLETE, (const uint8_t *)name, sizeof(name) - 1);
    zassert_equal(strlen(info.name), CENTRAL_NAME_MAX);
}

ZTEST_SUITE(adv_match, NULL, NULL, NULL, NULL, NULL);
