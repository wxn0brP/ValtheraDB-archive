#include "prefilter.h"

#include <stdlib.h>
#include <string.h>

#define PREFILTER_MAX_TOKENS 32

static bool token_push(Prefilter *pf, char *data, size_t len)
{
    if (pf->count == pf->capacity)
    {
        size_t cap = pf->capacity == 0 ? 8 : pf->capacity * 2;
        if (cap > PREFILTER_MAX_TOKENS || cap < pf->capacity)
            return false;

        PrefilterToken *tokens = (PrefilterToken *)realloc(pf->tokens, cap * sizeof(PrefilterToken));
        if (!tokens)
            return false;

        pf->tokens = tokens;
        pf->capacity = cap;
    }

    pf->tokens[pf->count].data = data;
    pf->tokens[pf->count].len = len;
    pf->count++;
    return true;
}

static char *make_string_token(json_t *value, size_t *out_len)
{
    const char *text = json_string_value(value);
    size_t len = json_string_length(value);

    for (size_t i = 0; i < len; i++)
    {
        unsigned char c = (unsigned char)text[i];
        if (c < 0x20 || c == '"' || c == '\\' || c >= 0x7f)
            return NULL;
    }

    char *token = (char *)malloc(len + 2);
    if (!token)
        return NULL;

    token[0] = '"';
    memcpy(token + 1, text, len);
    token[len + 1] = '"';
    *out_len = len + 2;
    return token;
}

static char *make_dump_token(json_t *value, size_t *out_len)
{
    char *dump = json_dumps(value, JSON_COMPACT);
    if (!dump)
        return NULL;

    *out_len = strlen(dump);
    return dump;
}

void prefilter_init(Prefilter *pf, json_t *fields)
{
    pf->tokens = NULL;
    pf->count = 0;
    pf->capacity = 0;

    if (!json_is_object(fields))
        return;

    const char *key;
    json_t *value;

    json_object_foreach(fields, key, value)
    {
        if (key[0] == '$')
        {
            prefilter_free(pf);
            return;
        }
    }

    json_object_foreach(fields, key, value)
    {
        (void)key;

        char *token = NULL;
        size_t len = 0;

        if (json_is_string(value))
            token = make_string_token(value, &len);
        else if (json_is_number(value) || json_is_boolean(value) || json_is_null(value))
            token = make_dump_token(value, &len);

        if (!token)
            continue;

        if (!token_push(pf, token, len))
        {
            free(token);
            prefilter_free(pf);
            return;
        }
    }
}

static bool contains_bytes(const char *line, size_t len, const char *needle, size_t needle_len)
{
    if (needle_len > len)
        return false;

    for (size_t i = 0; i + needle_len <= len; i++)
    {
        if (line[i] == needle[0] && memcmp(line + i, needle, needle_len) == 0)
            return true;
    }
    return false;
}

bool prefilter_matches(const Prefilter *pf, const char *line, size_t len)
{
    for (size_t i = 0; i < pf->count; i++)
    {
        if (!contains_bytes(line, len, pf->tokens[i].data, pf->tokens[i].len))
            return false;
    }
    return true;
}

void prefilter_free(Prefilter *pf)
{
    for (size_t i = 0; i < pf->count; i++)
        free(pf->tokens[i].data);
    free(pf->tokens);
    pf->tokens = NULL;
    pf->count = 0;
    pf->capacity = 0;
}
