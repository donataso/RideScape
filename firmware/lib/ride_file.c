#include <stdio.h>
#include <stdlib.h>

#include "ride_file.h"

#define ID_DIGITS 8
/* Not a hex digit. */
#define DOWNLOADED_SUFFIX 'x'

void ride_file_name(const struct ride_file *file, char out[RIDE_FILE_NAME_MAX])
{
    snprintf(out, RIDE_FILE_NAME_MAX, "%08x%s", (unsigned int)file->id,
             file->downloaded ? "x" : "");
}

bool ride_file_parse(const char *name, struct ride_file *file)
{
    char *end;

    file->id = strtoul(name, &end, 16);
    if (end - name != ID_DIGITS) {
        return false;
    }
    file->downloaded = *end == DOWNLOADED_SUFFIX;
    return end[file->downloaded ? 1 : 0] == '\0';
}

bool ride_file_evict_before(const struct ride_file *a, const struct ride_file *b)
{
    if (a->downloaded != b->downloaded) {
        return a->downloaded;
    }
    return a->id < b->id;
}
