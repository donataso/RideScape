#include <zephyr/ztest.h>

#include "hr_pick.h"

ZTEST(hr_pick, test_ble_without_ant)
{
    struct hr_pick pick = {0};

    zassert_true(hr_pick_ble(&pick, 0));
}

ZTEST(hr_pick, test_ant_blocks_ble)
{
    struct hr_pick pick = {0};

    hr_pick_ant(&pick, 5000);
    zassert_false(hr_pick_ble(&pick, 5000));
    zassert_false(hr_pick_ble(&pick, 5000 + HR_ANT_PREFERRED_MS - 1));
}

ZTEST(hr_pick, test_ble_after_ant_gap)
{
    struct hr_pick pick = {0};

    hr_pick_ant(&pick, 5000);
    zassert_true(hr_pick_ble(&pick, 5000 + HR_ANT_PREFERRED_MS));
}

ZTEST_SUITE(hr_pick, NULL, NULL, NULL, NULL, NULL);
