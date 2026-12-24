#include <zephyr/ztest.h>

#include "ride_file.h"

ZTEST(ride_file, test_name_round_trip)
{
    const struct ride_file files[] = {{.id = 0x1f}, {.id = UINT32_MAX, .downloaded = true}};
    char name[RIDE_FILE_NAME_MAX];
    struct ride_file parsed;

    for (int i = 0; i < ARRAY_SIZE(files); i++) {
        ride_file_name(&files[i], name);
        zassert_true(ride_file_parse(name, &parsed));
        zassert_equal(parsed.id, files[i].id);
        zassert_equal(parsed.downloaded, files[i].downloaded);
    }
}

ZTEST(ride_file, test_rejects_other_names)
{
    struct ride_file parsed;

    zassert_false(ride_file_parse("settings", &parsed));
    zassert_false(ride_file_parse("0000001", &parsed));
    zassert_false(ride_file_parse("00000001d", &parsed));
    zassert_false(ride_file_parse("00000001xx", &parsed));
}

ZTEST(ride_file, test_evicts_downloaded_then_oldest)
{
    const struct ride_file old = {.id = 1};
    const struct ride_file new = {.id = 2};
    const struct ride_file downloaded = {.id = 3, .downloaded = true};

    zassert_true(ride_file_evict_before(&old, &new));
    zassert_true(ride_file_evict_before(&downloaded, &old));
    zassert_false(ride_file_evict_before(&old, &downloaded));
}

ZTEST_SUITE(ride_file, NULL, NULL, NULL, NULL, NULL);
