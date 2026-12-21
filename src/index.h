#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <sys/types.h>

typedef struct
{
    char file[256];
    off_t offset;
    size_t len;
} IndexLookup;

bool index_lookup(const char *dir, const char *id, IndexLookup *out);
