#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <jansson.h>

typedef struct
{
    char *data;
    size_t len;
} PrefilterToken;

typedef struct
{
    PrefilterToken *tokens;
    size_t count;
    size_t capacity;
} Prefilter;

void prefilter_init(Prefilter *pf, json_t *fields);
bool prefilter_matches(const Prefilter *pf, const char *line, size_t len);
void prefilter_free(Prefilter *pf);
