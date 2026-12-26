#pragma once

#include <stdint.h>

#define FONT_HEART '\x03'
#define FONT_PLAY '\x10'
#define FONT_STOP '\x11'

struct glyph
{
    char c;
    uint8_t width;
        /* 4-bit alpha, two pixels per byte, high nibble first, rows padded to bytes. */
    uint16_t offset;
};

struct font
{
    uint8_t height;
    uint8_t count;
    const struct glyph *glyphs;
    const uint8_t *data;
};

extern const struct font font_large;
extern const struct font font_medium;
extern const struct font font_list;
extern const struct font font_small;

const struct glyph *font_glyph(const struct font *font, char c);
