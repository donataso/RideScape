#include <stddef.h>
#include "font.h"

const struct glyph *font_glyph(const struct font *font, char c)
{
    for (size_t i = 0; i < font->count; i++) {
        if (font->glyphs[i].c == c) {
            return &font->glyphs[i];
        }
    }
    return NULL;
}
