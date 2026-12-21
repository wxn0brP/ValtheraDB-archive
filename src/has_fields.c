#include <ctype.h>
#include <string.h>
#include "has_fields.h"
#include "conditions.h"
#include "deep_check.h"

static int normalize_key(const char *src, char *dest, size_t capacity)
{
    size_t len = strlen(src);
    if (len >= capacity)
        return 0;

    for (size_t i = 0; i < len; i++)
        dest[i] = (char)tolower((unsigned char)src[i]);
    dest[len] = '\0';
    return 1;
}

int has_fields_advanced(json_t *obj, json_t *fields)
{
    if (!json_is_object(fields))
        return 0;

    if (json_object_size(fields) == 0)
        return 1;

    const char *key;
    json_t *value;

    json_object_foreach(fields, key, value)
    {
        if (key[0] != '$')
            continue;

        char normalized[256];
        if (!normalize_key(key, normalized, sizeof(normalized)))
            return 0;

        if (strcmp(normalized, "$and") == 0)
        {
            if (!json_is_array(value))
                return 0;

            size_t index;
            json_t *sub_fields;
            json_array_foreach(value, index, sub_fields)
            {
                if (!has_fields_advanced(obj, sub_fields))
                    return 0;
            }
            return 1;
        }

        if (strcmp(normalized, "$or") == 0)
        {
            if (!json_is_array(value))
                return 0;

            size_t index;
            json_t *sub_fields;
            json_array_foreach(value, index, sub_fields)
            {
                if (has_fields_advanced(obj, sub_fields))
                    return 1;
            }
            return 0;
        }
    }

    json_object_foreach(fields, key, value)
    {
        if (key[0] != '$')
            continue;

        char normalized[256];
        if (!normalize_key(key, normalized, sizeof(normalized)))
            return 0;

        if (strcmp(normalized, "$not") == 0)
        {
            if (has_fields_advanced(obj, value))
                return 0;
        }
        else if (strcmp(normalized, "$subset") == 0)
        {
            if (!has_fields_simple(obj, value))
                return 0;
        }
        else if (!check_condition(obj, normalized, value))
        {
            return 0;
        }
    }

    json_object_foreach(fields, key, value)
    {
        if (key[0] == '$')
            continue;
        if (!field_matches(obj, key, value))
            return 0;
    }

    return 1;
}
