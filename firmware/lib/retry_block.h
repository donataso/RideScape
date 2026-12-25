#pragma once

#include <stdbool.h>
#include <stdint.h>

#define RETRY_BLOCK_MS 30000
#define RETRY_BLOCK_MAX 8
#define RETRY_BLOCK_ADDR_LEN 7

struct retry_block
{
    struct
    {
        uint8_t addr[RETRY_BLOCK_ADDR_LEN];
        int64_t until_ms;
    } entries[RETRY_BLOCK_MAX];
};

void retry_block_add(struct retry_block *block, const void *addr, int64_t now_ms);
void retry_block_remove(struct retry_block *block, const void *addr);
bool retry_block_has(const struct retry_block *block, const void *addr, int64_t now_ms);
