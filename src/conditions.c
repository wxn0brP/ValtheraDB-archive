#include <regex.h>
#include <stdbool.h>
#include <stdlib.h>
#include <string.h>
#include "conditions.h"
#include "array_helpers.h"
#include "utils/id.h"

#define REGEX_CACHE_MAX 32

typedef struct
{
    char *pattern;
    regex_t regex;
    bool compiled;
} RegexEntry;

static _Thread_local RegexEntry regex_cache[REGEX_CACHE_MAX];
static _Thread_local size_t regex_cache_len = 0;

void conditions_reset(void)
{
    for (size_t i = 0; i < regex_cache_len; i++)
    {
        if (regex_cache[i].compiled)
            regfree(&regex_cache[i].regex);
        free(regex_cache[i].pattern);
    }
    regex_cache_len = 0;
}

static const regex_t *cached_regex(const char *pattern, regex_t *fallback)
{
    for (size_t i = 0; i < regex_cache_len; i++)
    {
        if (strcmp(regex_cache[i].pattern, pattern) == 0)
            return &regex_cache[i].regex;
    }

    if (regex_cache_len < REGEX_CACHE_MAX)
    {
        regex_t compiled;
        if (regcomp(&compiled, pattern, REG_EXTENDED | REG_NOSUB) == 0)
        {
            char *copy = (char *)malloc(strlen(pattern) + 1);
            if (copy)
            {
                strcpy(copy, pattern);
                RegexEntry *entry = &regex_cache[regex_cache_len++];
                entry->pattern = copy;
                entry->regex = compiled;
                entry->compiled = true;
                return &entry->regex;
            }
            regfree(&compiled);
        }
    }

    if (regcomp(fallback, pattern, REG_EXTENDED | REG_NOSUB) != 0)
        return NULL;
    return fallback;
}

typedef enum
{
    COND_UNKNOWN,
    COND_GT,
    COND_LT,
    COND_GTE,
    COND_LTE,
    COND_IN,
    COND_NIN,
    COND_EXISTS,
    COND_TYPE,
    COND_REGEX,
    COND_SIZE,
    COND_STARTSWITH,
    COND_ENDSWITH,
    COND_BETWEEN,
    COND_ARRINC,
    COND_ARRINCALL,
    COND_IDGT,
    COND_IDLT,
    COND_IDGTE,
    COND_IDLTE
} CondOp;

static CondOp resolve_op(const char *op)
{
    if (strcmp(op, "$gt") == 0)
        return COND_GT;
    if (strcmp(op, "$lt") == 0)
        return COND_LT;
    if (strcmp(op, "$gte") == 0)
        return COND_GTE;
    if (strcmp(op, "$lte") == 0)
        return COND_LTE;
    if (strcmp(op, "$in") == 0)
        return COND_IN;
    if (strcmp(op, "$nin") == 0)
        return COND_NIN;
    if (strcmp(op, "$exists") == 0)
        return COND_EXISTS;
    if (strcmp(op, "$type") == 0)
        return COND_TYPE;
    if (strcmp(op, "$regex") == 0)
        return COND_REGEX;
    if (strcmp(op, "$size") == 0)
        return COND_SIZE;
    if (strcmp(op, "$startswith") == 0)
        return COND_STARTSWITH;
    if (strcmp(op, "$endswith") == 0)
        return COND_ENDSWITH;
    if (strcmp(op, "$between") == 0)
        return COND_BETWEEN;
    if (strcmp(op, "$arrinc") == 0)
        return COND_ARRINC;
    if (strcmp(op, "$arrincall") == 0)
        return COND_ARRINCALL;
    if (strcmp(op, "$idgt") == 0)
        return COND_IDGT;
    if (strcmp(op, "$idlt") == 0)
        return COND_IDLT;
    if (strcmp(op, "$idgte") == 0)
        return COND_IDGTE;
    if (strcmp(op, "$idlte") == 0)
        return COND_IDLTE;
    return COND_UNKNOWN;
}

static int number_cmp(json_t *a, json_t *b)
{
    if (json_is_integer(a) && json_is_integer(b))
    {
        json_int_t x = json_integer_value(a);
        json_int_t y = json_integer_value(b);
        return (x > y) - (x < y);
    }

    double x = json_number_value(a);
    double y = json_number_value(b);
    return (x > y) - (x < y);
}

static int numeric_check(json_t *target, json_t *value, CondOp op)
{
    if (!json_is_number(target) || !json_is_number(value))
        return 0;

    int cmp = number_cmp(target, value);
    switch (op)
    {
    case COND_GT:
        return cmp > 0;
    case COND_LT:
        return cmp < 0;
    case COND_GTE:
        return cmp >= 0;
    case COND_LTE:
        return cmp <= 0;
    default:
        return 0;
    }
}

static const char *type_name(json_t *value)
{
    switch (json_typeof(value))
    {
    case JSON_OBJECT:
        return "object";
    case JSON_ARRAY:
        return "array";
    case JSON_STRING:
        return "string";
    case JSON_INTEGER:
        return "integer";
    case JSON_REAL:
        return "real";
    case JSON_TRUE:
    case JSON_FALSE:
        return "boolean";
    case JSON_NULL:
        return "null";
    default:
        return NULL;
    }
}

static int check_one(json_t *obj, CondOp op, const char *key, json_t *value)
{
    json_t *target = json_object_get(obj, key);

    switch (op)
    {
    case COND_GT:
    case COND_LT:
    case COND_GTE:
    case COND_LTE:
        return numeric_check(target, value, op);

    case COND_IN:
        return value_in_array(value, target);

    case COND_NIN:
        return !value_in_array(value, target);

    case COND_EXISTS:
        return json_boolean_value(value) == (target != NULL);

    case COND_TYPE:
    {
        const char *expected = json_string_value(value);
        const char *actual = type_name(target);
        if (!expected || !actual)
            return 0;
        if (strcmp(expected, "number") == 0)
            return strcmp(actual, "integer") == 0 || strcmp(actual, "real") == 0;
        return strcmp(actual, expected) == 0;
    }

    case COND_REGEX:
    {
        if (!json_is_string(target) || !json_is_string(value))
            return 0;

        regex_t fallback;
        const regex_t *regex = cached_regex(json_string_value(value), &fallback);
        if (!regex)
            return 0;

        int rc = regexec(regex, json_string_value(target), 0, NULL, 0);
        if (regex == &fallback)
            regfree(&fallback);
        return rc == 0;
    }

    case COND_SIZE:
    {
        if (!json_is_number(value))
            return 0;

        size_t expected = (size_t)json_integer_value(value);
        if (json_is_array(target))
            return json_array_size(target) == expected;
        if (json_is_string(target))
            return strlen(json_string_value(target)) == expected;
        return 0;
    }

    case COND_STARTSWITH:
    {
        if (!json_is_string(target) || !json_is_string(value))
            return 0;

        const char *prefix = json_string_value(value);
        return strncmp(json_string_value(target), prefix, strlen(prefix)) == 0;
    }

    case COND_ENDSWITH:
    {
        if (!json_is_string(target) || !json_is_string(value))
            return 0;

        const char *text = json_string_value(target);
        const char *suffix = json_string_value(value);
        size_t text_len = strlen(text);
        size_t suffix_len = strlen(suffix);
        return text_len >= suffix_len && strcmp(text + text_len - suffix_len, suffix) == 0;
    }

    case COND_BETWEEN:
    {
        if (!json_is_number(target) || !json_is_array(value) || json_array_size(value) < 2)
            return 0;

        json_t *min = json_array_get(value, 0);
        json_t *max = json_array_get(value, 1);
        if (!json_is_number(min) || !json_is_number(max))
            return 0;

        double current = json_number_value(target);
        return current >= json_number_value(min) && current <= json_number_value(max);
    }

    case COND_ARRINC:
        return json_is_array(target) && any_values_in_array(target, value);

    case COND_ARRINCALL:
        return json_is_array(target) && all_values_in_array(target, value);

    case COND_IDGT:
        return compare_ids(target, value) > 0;

    case COND_IDLT:
        return compare_ids(target, value) < 0;

    case COND_IDGTE:
        return compare_ids(target, value) >= 0;

    case COND_IDLTE:
        return compare_ids(target, value) <= 0;

    default:
        return 1;
    }
}

int check_condition(json_t *obj, const char *op, json_t *condition_obj)
{
    CondOp code = resolve_op(op);
    const char *key;
    json_t *value;

    json_object_foreach(condition_obj, key, value)
    {
        if (!check_one(obj, code, key, value))
            return 0;
    }
    return 1;
}
