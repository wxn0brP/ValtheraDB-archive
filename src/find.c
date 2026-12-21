#define _POSIX_C_SOURCE 200809L

#include "find.h"

#include <jansson.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "conditions.h"
#include "has_fields.h"
#include "index.h"
#include "prefilter.h"
#include "utils.h"

typedef struct
{
    json_t *fields;
    bool one;
    bool match_all;
    long offset;
    long limit;
    Prefilter prefilter;
} FindOptions;

typedef struct
{
    ResultArray *results;
    bool ok;
    long matched;
    long emitted;
    json_error_t error;
} FindState;

typedef struct
{
    FindOptions opts;
    FindState state;
} FindContext;

static bool find_page_full(const FindContext *ctx)
{
    return !ctx->opts.one && ctx->opts.limit != -1 && ctx->state.emitted >= ctx->opts.limit;
}

static bool append_match(FindContext *ctx, const char *line, size_t line_len)
{
    ctx->state.matched++;
    if (ctx->state.matched <= ctx->opts.offset)
        return true;

    if (find_page_full(ctx))
        return true;

    if (!result_array_add(ctx->state.results, line, line_len))
        return false;

    ctx->state.emitted++;
    return true;
}

static bool process_line(FindContext *ctx, const char *line, size_t line_len)
{
    if (line_len == 0)
        return true;

    if (!ctx->opts.match_all)
    {
        if (!prefilter_matches(&ctx->opts.prefilter, line, line_len))
            return true;

        json_t *json = json_loadb(line, line_len, 0, &ctx->state.error);
        if (!json)
            return true;

        bool matched = has_fields_advanced(json, ctx->opts.fields) > 0;
        json_decref(json);
        if (!matched)
            return true;
    }

    if (!append_match(ctx, line, line_len))
    {
        ctx->state.ok = false;
        return false;
    }
    return true;
}

static bool find_on_file(const char *file, FindContext *ctx)
{
    MappedFile mf;
    if (!map_file(file, &mf))
        return true;

    const char *p = mf.data;
    const char *end = mf.data + mf.len;

    while (p < end)
    {
        const char *nl = memchr(p, '\n', (size_t)(end - p));
        const char *line = p;
        size_t line_len = nl ? (size_t)(nl - p) : (size_t)(end - p);

        p = nl ? nl + 1 : end;

        while (line_len > 0 &&
               (line[line_len - 1] == '\r' ||
                line[line_len - 1] == ' ' ||
                line[line_len - 1] == '\t'))
            line_len--;

        if (!process_line(ctx, line, line_len))
            break;

        if ((ctx->opts.one && ctx->state.results->count > 0) || find_page_full(ctx))
            break;
    }

    unmap_file(&mf);
    return true;
}

static bool exact_id_query(json_t *fields, const char **out_id)
{
    if (!json_is_object(fields) || json_object_size(fields) != 1)
        return false;

    const char *key;
    json_t *value;
    json_object_foreach(fields, key, value)
    {
        if (strcmp(key, "_id") == 0 && json_is_string(value))
        {
            *out_id = json_string_value(value);
            return true;
        }
    }
    return false;
}

static bool find_indexed(FindContext *ctx, const char *dir, const char *id)
{
    IndexLookup hit;
    if (!index_lookup(dir, id, &hit))
        return false;

    char path[4096];
    if (!build_path(path, sizeof(path), dir, hit.file))
        return false;

    FILE *f = fopen(path, "r");
    if (!f)
        return false;
    if (fseek(f, hit.offset, SEEK_SET) != 0)
    {
        fclose(f);
        return false;
    }

    Buffer buf;
    if (!buf_init_prealloc(&buf, hit.len + 1))
    {
        fclose(f);
        return false;
    }

    size_t n = fread(buf.data, 1, hit.len, f);
    fclose(f);
    if (n != hit.len)
    {
        free(buf.data);
        return false;
    }
    buf.data[n] = '\0';

    size_t before = ctx->state.results->count;
    bool ok = process_line(ctx, buf.data, n);
    free(buf.data);
    return ok && ctx->state.results->count > before;
}

static FindContext make_find_context(json_t *fields, bool one, long offset, long limit)
{
    FindContext ctx = {
        .opts = {
            .fields = fields,
            .one = one,
            .match_all = false,
            .offset = offset,
            .limit = limit,
            .prefilter = {0},
        },
        .state = {
            .results = NULL,
            .ok = true,
            .matched = 0,
            .emitted = 0,
        },
    };

    return ctx;
}

static void *find_internal(const char *dir, const char *fields_json, bool findOne, long offset, long limit)
{
    json_error_t error;
    conditions_reset();

    json_t *fields = json_loads(fields_json, 0, &error);
    if (!fields)
        return result_array_error(VDB_ERR_INVALID_FIELDS_JSON);

    FileList files;
    if (!get_sorted_db_files(dir, &files))
    {
        json_decref(fields);
        return result_array_error(VDB_ERR_DIRECTORY_NOT_FOUND);
    }

    FindContext ctx = make_find_context(fields, findOne, offset, limit);
    ctx.opts.match_all = json_object_size(fields) == 0;
    prefilter_init(&ctx.opts.prefilter, fields);

    ctx.state.results = result_array_new();
    if (!ctx.state.results)
    {
        prefilter_free(&ctx.opts.prefilter);
        file_list_free(&files);
        json_decref(fields);
        return NULL;
    }

    const char *id;
    bool indexed = false;
    if (offset == 0 && (findOne || limit == -1) && exact_id_query(fields, &id))
        indexed = find_indexed(&ctx, dir, id);

    if (!indexed)
    {
        for (size_t i = 0; ctx.state.ok && i < files.len; i++)
        {
            char filepath[4096];
            if (!build_path(filepath, sizeof(filepath), dir, files.items[i]))
                continue;

            find_on_file(filepath, &ctx);
            if (findOne && ctx.state.results->count > 0)
                break;
            if (find_page_full(&ctx))
                break;
        }
    }

    file_list_free(&files);
    json_decref(fields);
    prefilter_free(&ctx.opts.prefilter);

    if (!ctx.state.ok)
    {
        result_array_free(ctx.state.results);
        return NULL;
    }

    return ctx.state.results;
}

void *find(const char *dir, const char *fields_json, bool findOne)
{
    return find_internal(dir, fields_json, findOne, 0, -1);
}

void *find_paged(const char *dir, const char *fields_json, int32_t offset, int32_t limit)
{
    if (offset < 0)
        offset = 0;
    if (limit < -1)
        limit = -1;

    return find_internal(dir, fields_json, false, (long)offset, (long)limit);
}

void free_result(void *ptr)
{
    result_array_free((ResultArray *)ptr);
}

int32_t get_result_count(void *ptr)
{
    if (!ptr)
        return 0;
    return (int32_t)((ResultArray *)ptr)->count;
}

const char *get_result_item(void *ptr, int32_t index)
{
    if (!ptr)
        return NULL;

    ResultArray *arr = (ResultArray *)ptr;
    if (index < 0 || index >= (int32_t)arr->count)
        return NULL;

    return arr->data + arr->offsets[index];
}

const char *get_result_data(void *ptr)
{
    if (!ptr)
        return NULL;
    return ((ResultArray *)ptr)->data;
}

int32_t get_result_data_len(void *ptr)
{
    if (!ptr)
        return 0;
    return (int32_t)((ResultArray *)ptr)->len;
}

bool is_error(void *ptr)
{
    if (!ptr)
        return true;
    return ((ResultArray *)ptr)->is_error;
}
