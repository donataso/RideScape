#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

struct bike_data
{
    bool has_speed;
    /* 0.01 km/h */
    uint16_t speed;
    bool has_cadence;
    uint16_t cadence_rpm;
    bool has_power;
    uint16_t power_w;
};

/* FTMS Indoor Bike Data. Fields before a truncated one are kept. */
void bike_data_parse(const uint8_t *data, size_t len, struct bike_data *out);
