#define _POSIX_C_SOURCE 200809L

#include "index.h"

#include <jansson.h>
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include "utils.h"

typedef struct
{
    char *name;
    dev_t dev;
    ino_t ino;
    time_t mtime;
    off_t size;
} IndexFile;

typedef struct
{
    char *id;
    char *file;
    off_t offset;
    size_t len;
} IndexEntry;

typedef struct CollectionIndex
{
    char *dir;
    IndexEntry *entries;
    size_t count;
    size_t cap;
    size_t *buckets;
    size_t bucket_count;
    IndexFile *files;
    size_t file_count;
    size_t file_cap;
    struct CollectionIndex *next;
} CollectionIndex;

static pthread_mutex_t index_lock = PTHREAD_MUTEX_INITIALIZER;
static CollectionIndex *collections = NULL;

static CollectionIndex *collection_find(const char *dir)
{
    for (CollectionIndex *ci = collections; ci; ci = ci->next)
    {
        if (strcmp(ci->dir, dir) == 0)
            return ci;
    }
    return NULL;
}

static CollectionIndex *collection_add(const char *dir)
{
    CollectionIndex *ci = (CollectionIndex *)calloc(1, sizeof(CollectionIndex));
    if (!ci)
        return NULL;

    ci->dir = (char *)malloc(strlen(dir) + 1);
    if (!ci->dir)
    {
        free(ci);
        return NULL;
    }
    strcpy(ci->dir, dir);
    ci->next = collections;
    collections = ci;
    return ci;
}

static bool entry_add(CollectionIndex *ci, const char *id, const char *file, off_t offset, size_t len)
{
    if (ci->count == ci->cap)
    {
        size_t cap = ci->cap == 0 ? 256 : ci->cap * 2;
        if (cap < ci->cap)
            return false;

        IndexEntry *entries = (IndexEntry *)realloc(ci->entries, cap * sizeof(IndexEntry));
        if (!entries)
            return false;

        ci->entries = entries;
        ci->cap = cap;
    }

    char *id_copy = (char *)malloc(strlen(id) + 1);
    char *file_copy = (char *)malloc(strlen(file) + 1);
    if (!id_copy || !file_copy)
    {
        free(id_copy);
        free(file_copy);
        return false;
    }

    strcpy(id_copy, id);
    strcpy(file_copy, file);

    IndexEntry *entry = &ci->entries[ci->count++];
    entry->id = id_copy;
    entry->file = file_copy;
    entry->offset = offset;
    entry->len = len;
    return true;
}

static void entry_remove_file(CollectionIndex *ci, const char *file)
{
    for (size_t i = 0; i < ci->count;)
    {
        if (strcmp(ci->entries[i].file, file) == 0)
        {
            free(ci->entries[i].id);
            free(ci->entries[i].file);
            ci->entries[i] = ci->entries[--ci->count];
        }
        else
        {
            i++;
        }
    }
}

static IndexFile *file_find(CollectionIndex *ci, const char *name)
{
    for (size_t i = 0; i < ci->file_count; i++)
    {
        if (strcmp(ci->files[i].name, name) == 0)
            return &ci->files[i];
    }
    return NULL;
}

static bool file_set(CollectionIndex *ci, const char *name, const struct stat *st)
{
    IndexFile *file = file_find(ci, name);
    if (!file)
    {
        if (ci->file_count == ci->file_cap)
        {
            size_t cap = ci->file_cap == 0 ? 16 : ci->file_cap * 2;
            IndexFile *files = (IndexFile *)realloc(ci->files, cap * sizeof(IndexFile));
            if (!files)
                return false;
            ci->files = files;
            ci->file_cap = cap;
        }

        char *name_copy = (char *)malloc(strlen(name) + 1);
        if (!name_copy)
            return false;
        strcpy(name_copy, name);
        file = &ci->files[ci->file_count++];
        memset(file, 0, sizeof(*file));
        file->name = name_copy;
    }

    file->dev = st->st_dev;
    file->ino = st->st_ino;
    file->mtime = st->st_mtime;
    file->size = st->st_size;
    return true;
}

static void file_remove(CollectionIndex *ci, size_t index)
{
    free(ci->files[index].name);
    ci->files[index] = ci->files[--ci->file_count];
}

static bool file_unchanged(const IndexFile *file, const struct stat *st)
{
    return file->dev == st->st_dev &&
           file->ino == st->st_ino &&
           file->mtime == st->st_mtime &&
           file->size == st->st_size;
}

static bool scan_file(CollectionIndex *ci, const char *path, const char *name)
{
    MappedFile mf;
    if (!map_file(path, &mf))
        return true;

    const char *p = mf.data;
    const char *end = mf.data + mf.len;

    while (p < end)
    {
        const char *nl = memchr(p, '\n', (size_t)(end - p));
        const char *line = p;
        size_t line_len = nl ? (size_t)(nl - p) : (size_t)(end - p);
        off_t offset = p - mf.data;

        p = nl ? nl + 1 : end;
        if (line_len == 0)
            continue;

        json_error_t error;
        json_t *obj = json_loadb(line, line_len, 0, &error);
        if (!obj)
            continue;

        json_t *id = json_object_get(obj, "_id");
        if (json_is_string(id) && !entry_add(ci, json_string_value(id), name, offset, line_len))
        {
            json_decref(obj);
            unmap_file(&mf);
            return false;
        }
        json_decref(obj);
    }

    unmap_file(&mf);
    return true;
}

static size_t hash_id(const char *id, size_t bucket_count)
{
    uint64_t hash = 1469598103934665603ULL;
    for (const unsigned char *p = (const unsigned char *)id; *p; p++)
    {
        hash ^= *p;
        hash *= 1099511628211ULL;
    }
    return (size_t)(hash & (bucket_count - 1));
}

static bool hash_rebuild(CollectionIndex *ci)
{
    size_t buckets = 16;
    while (buckets < ci->count * 2 && buckets < (1ULL << 30))
        buckets *= 2;

    size_t *table = (size_t *)calloc(buckets, sizeof(size_t));
    if (!table)
        return false;

    for (size_t i = 0; i < ci->count; i++)
    {
        size_t pos = hash_id(ci->entries[i].id, buckets);
        while (table[pos])
            pos = (pos + 1) & (buckets - 1);
        table[pos] = i + 1;
    }

    free(ci->buckets);
    ci->buckets = table;
    ci->bucket_count = buckets;
    return true;
}

static bool index_validate(CollectionIndex *ci, const char *dir)
{
    FileList files;
    if (!get_sorted_db_files(dir, &files))
        return false;

    bool dirty = false;

    for (size_t i = 0; i < ci->file_count;)
    {
        bool found = false;
        for (size_t j = 0; j < files.len; j++)
        {
            if (strcmp(ci->files[i].name, files.items[j]) == 0)
            {
                found = true;
                break;
            }
        }

        if (!found)
        {
            entry_remove_file(ci, ci->files[i].name);
            file_remove(ci, i);
            dirty = true;
        }
        else
        {
            i++;
        }
    }

    for (size_t j = 0; j < files.len; j++)
    {
        char path[4096];
        if (!build_path(path, sizeof(path), dir, files.items[j]))
            continue;

        struct stat st;
        if (stat(path, &st) != 0 || !S_ISREG(st.st_mode))
            continue;

        IndexFile *cached = file_find(ci, files.items[j]);
        if (cached && file_unchanged(cached, &st))
            continue;

        entry_remove_file(ci, files.items[j]);
        if (!file_set(ci, files.items[j], &st))
        {
            hash_rebuild(ci);
            file_list_free(&files);
            return false;
        }

        dirty = true;
        if (!scan_file(ci, path, files.items[j]))
        {
            hash_rebuild(ci);
            file_list_free(&files);
            return false;
        }
    }

    file_list_free(&files);

    if (dirty && !hash_rebuild(ci))
        return false;

    return true;
}

bool index_lookup(const char *dir, const char *id, IndexLookup *out)
{
    pthread_mutex_lock(&index_lock);

    CollectionIndex *ci = collection_find(dir);
    if (!ci)
        ci = collection_add(dir);

    if (!ci || !index_validate(ci, dir))
    {
        pthread_mutex_unlock(&index_lock);
        return false;
    }

    bool found = false;
    if (ci->buckets)
    {
        size_t pos = hash_id(id, ci->bucket_count);
        for (size_t probe = 0; probe < ci->bucket_count; probe++)
        {
            size_t slot = ci->buckets[pos];
            if (!slot)
                break;

            IndexEntry *entry = &ci->entries[slot - 1];
            if (strcmp(entry->id, id) == 0)
            {
                snprintf(out->file, sizeof(out->file), "%s", entry->file);
                out->offset = entry->offset;
                out->len = entry->len;
                found = true;
                break;
            }
            pos = (pos + 1) & (ci->bucket_count - 1);
        }
    }

    pthread_mutex_unlock(&index_lock);
    return found;
}
