#include <string.h>

#include "retry_block.h"

void retry_block_add(struct retry_block *block, const void *addr, int64_t now_ms)
{
    int target = 0;

    retry_block_remove(block, addr);
    for (int i = 1; i < RETRY_BLOCK_MAX; i++) {
        if (block->entries[i].until_ms < block->entries[target].until_ms) {
            target = i;
        }
    }
    memcpy(block->entries[target].addr, addr, RETRY_BLOCK_ADDR_LEN);
    block->entries[target].until_ms = now_ms + RETRY_BLOCK_MS;
}

void retry_block_remove(struct retry_block *block, const void *addr)
{
    for (int i = 0; i < RETRY_BLOCK_MAX; i++) {
        if (memcmp(block->entries[i].addr, addr, RETRY_BLOCK_ADDR_LEN) == 0) {
            block->entries[i].until_ms = 0;
        }
    }
}

bool retry_block_has(const struct retry_block *block, const void *addr, int64_t now_ms)
{
    for (int i = 0; i < RETRY_BLOCK_MAX; i++) {
        if (now_ms < block->entries[i].until_ms &&
            memcmp(block->entries[i].addr, addr, RETRY_BLOCK_ADDR_LEN) == 0) {
            return true;
        }
    }
    return false;
}
