#include <zephyr/ztest.h>

#include "retry_block.h"

static const uint8_t first[RETRY_BLOCK_ADDR_LEN] = {1, 1};
static const uint8_t second[RETRY_BLOCK_ADDR_LEN] = {1, 2};

ZTEST(retry_block, test_blocks_only_failed_device)
{
    struct retry_block block = {0};

    zassert_false(retry_block_has(&block, first, 0));
    retry_block_add(&block, first, 1000);
    zassert_true(retry_block_has(&block, first, 1000));
    zassert_false(retry_block_has(&block, second, 1000));
}

ZTEST(retry_block, test_expires)
{
    struct retry_block block = {0};

    retry_block_add(&block, first, 1000);
    zassert_true(retry_block_has(&block, first, 1000 + RETRY_BLOCK_MS - 1));
    zassert_false(retry_block_has(&block, first, 1000 + RETRY_BLOCK_MS));
}

ZTEST(retry_block, test_remove)
{
    struct retry_block block = {0};

    retry_block_add(&block, first, 1000);
    retry_block_add(&block, second, 1000);
    retry_block_remove(&block, first);
    zassert_false(retry_block_has(&block, first, 1000));
    zassert_true(retry_block_has(&block, second, 1000));
}

ZTEST(retry_block, test_full_drops_oldest)
{
    struct retry_block block = {0};
    uint8_t addr[RETRY_BLOCK_ADDR_LEN] = {0};

    for (int i = 0; i <= RETRY_BLOCK_MAX; i++) {
        addr[0] = i;
        retry_block_add(&block, addr, 1000 + i);
    }
    for (int i = 0; i <= RETRY_BLOCK_MAX; i++) {
        addr[0] = i;
        zassert_equal(retry_block_has(&block, addr, 2000), i > 0);
    }
}

ZTEST_SUITE(retry_block, NULL, NULL, NULL, NULL, NULL);
