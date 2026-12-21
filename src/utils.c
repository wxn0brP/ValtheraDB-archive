#include "utils.h"

#include <dirent.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <unistd.h>

bool buf_init(Buffer *b)
{
    b->cap = 1024;
    b->len = 0;
    b->data = (char *)malloc(b->cap);
    if (!b->data)
        return false;

    b->data[0] = '\0';
    return true;
}

bool buf_init_prealloc(Buffer *b, size_t initial_cap)
{
    if (initial_cap < 1024)
        initial_cap = 1024;
    b->cap = initial_cap;
    b->len = 0;
    b->data = (char *)malloc(b->cap);
    if (!b->data)
        return false;

    b->data[0] = '\0';
    return true;
}

bool wb_init(WriteBuffer *wb, FILE *f)
{
    wb->pos = 0;
    wb->file = f;
    return true;
}

bool wb_flush(WriteBuffer *wb)
{
    if (wb->pos > 0)
    {
        if (fwrite(wb->data, 1, wb->pos, wb->file) != wb->pos)
            return false;
        wb->pos = 0;
    }
    return true;
}

bool wb_write(WriteBuffer *wb, const char *data, size_t len)
{
    if (wb->pos + len >= sizeof(wb->data))
    {
        if (!wb_flush(wb))
            return false;
        if (len >= sizeof(wb->data))
            return fwrite(data, 1, len, wb->file) == len;
    }
    memcpy(wb->data + wb->pos, data, len);
    wb->pos += len;
    return true;
}

bool wb_writeln(WriteBuffer *wb, const char *data, size_t len)
{
    if (wb->pos + len + 1 >= sizeof(wb->data))
    {
        if (!wb_flush(wb))
            return false;
        if (len + 1 >= sizeof(wb->data))
        {
            if (fwrite(data, 1, len, wb->file) != len)
                return false;
            return fputc('\n', wb->file) != EOF;
        }
    }
    memcpy(wb->data + wb->pos, data, len);
    wb->pos += len;
    wb->data[wb->pos++] = '\n';
    return true;
}

#define LR_LINE_INIT 8192

bool lr_init(LineReader *lr, FILE *f)
{
    lr->read_pos = 0;
    lr->read_len = 0;
    lr->line_pos = 0;
    lr->eof = false;
    lr->file = f;
    lr->line_cap = LR_LINE_INIT;
    lr->line = (char *)malloc(lr->line_cap);
    if (!lr->line)
        return false;

    lr->line[0] = '\0';
    return true;
}

void lr_free(LineReader *lr)
{
    free(lr->line);
    lr->line = NULL;
    lr->line_cap = 0;
}

static bool lr_reserve(LineReader *lr, size_t needed)
{
    if (needed <= lr->line_cap)
        return true;

    size_t cap = lr->line_cap;
    while (cap < needed)
    {
        if (cap > ((size_t)-1) / 2)
            return false;
        cap *= 2;
    }

    char *line = (char *)realloc(lr->line, cap);
    if (!line)
        return false;

    lr->line = line;
    lr->line_cap = cap;
    return true;
}

static void lr_trim(LineReader *lr)
{
    while (lr->line_pos > 0 &&
           (lr->line[lr->line_pos - 1] == '\r' ||
            lr->line[lr->line_pos - 1] == ' ' ||
            lr->line[lr->line_pos - 1] == '\t'))
        lr->line_pos--;
}

const char *lr_next(LineReader *lr, size_t *out_len)
{
    lr->line_pos = 0;

    while (1)
    {
        if (lr->read_pos < lr->read_len)
        {
            const char *start = lr->read_buf + lr->read_pos;
            size_t avail = lr->read_len - lr->read_pos;
            const char *nl = memchr(start, '\n', avail);
            size_t seg = nl ? (size_t)(nl - start) : avail;

            if (!lr_reserve(lr, lr->line_pos + seg + 1))
                return NULL;

            memcpy(lr->line + lr->line_pos, start, seg);
            lr->line_pos += seg;
            lr->read_pos += seg + (nl ? 1 : 0);

            if (nl)
            {
                lr_trim(lr);
                lr->line[lr->line_pos] = '\0';
                *out_len = lr->line_pos;
                return lr->line;
            }
        }

        if (lr->eof)
        {
            if (lr->line_pos > 0)
            {
                lr_trim(lr);
                lr->line[lr->line_pos] = '\0';
                *out_len = lr->line_pos;
                lr->eof = false;
                return lr->line;
            }
            return NULL;
        }

        size_t n = fread(lr->read_buf, 1, sizeof(lr->read_buf), lr->file);
        lr->read_pos = 0;
        lr->read_len = n;
        if (n == 0)
            lr->eof = true;
    }
}

static bool buf_reserve(Buffer *b, size_t needed)
{
    if (needed <= b->cap)
        return true;

    size_t new_cap = b->cap;
    while (needed > new_cap)
    {
        if (new_cap > ((size_t)-1) / 2)
            return false;
        new_cap *= 2;
    }

    char *new_data = (char *)realloc(b->data, new_cap);
    if (!new_data)
        return false;

    b->data = new_data;
    b->cap = new_cap;
    return true;
}

bool buf_append_len(Buffer *b, const char *s, size_t slen)
{
    if (b->len > ((size_t)-1) - 1 || slen > ((size_t)-1) - b->len - 1)
        return false;

    if (!buf_reserve(b, b->len + slen + 1))
        return false;

    memcpy(b->data + b->len, s, slen);
    b->len += slen;
    b->data[b->len] = '\0';
    return true;
}

bool buf_append(Buffer *b, const char *s)
{
    return buf_append_len(b, s, strlen(s));
}

char *copy_result(const char *s, size_t len)
{
    char *res = (char *)malloc(len + 1);
    if (!res)
        return NULL;

    memcpy(res, s, len);
    res[len] = '\0';
    return res;
}

ResultArray *result_array_new(void)
{
    ResultArray *arr = (ResultArray *)malloc(sizeof(ResultArray));
    if (!arr)
        return NULL;

    arr->cap = 4096;
    arr->len = 0;
    arr->capacity = 16;
    arr->count = 0;
    arr->data = (char *)malloc(arr->cap);
    if (!arr->data)
    {
        free(arr);
        return NULL;
    }

    arr->offsets = (size_t *)malloc(arr->capacity * sizeof(size_t));
    if (!arr->offsets)
    {
        free(arr->data);
        free(arr);
        return NULL;
    }

    arr->data[0] = '\0';
    arr->is_error = false;

    return arr;
}

ResultArray *result_array_error(const char *error_msg)
{
    ResultArray *arr = result_array_new();
    if (!arr)
        return NULL;

    arr->is_error = true;
    if (!result_array_add(arr, error_msg, strlen(error_msg)))
    {
        result_array_free(arr);
        return NULL;
    }

    return arr;
}

bool result_array_add(ResultArray *arr, const char *data, size_t len)
{
    if (arr->len > ((size_t)-1) - len - 1)
        return false;

    size_t needed = arr->len + len + 1;
    if (needed > arr->cap)
    {
        size_t new_cap = arr->cap;
        while (new_cap < needed)
        {
            if (new_cap > ((size_t)-1) / 2)
                return false;
            new_cap *= 2;
        }

        char *new_data = (char *)realloc(arr->data, new_cap);
        if (!new_data)
            return false;

        arr->data = new_data;
        arr->cap = new_cap;
    }

    if (arr->count >= arr->capacity)
    {
        size_t new_cap = arr->capacity * 2;
        if (new_cap < arr->capacity)
            return false;

        size_t *new_offsets = (size_t *)realloc(arr->offsets, new_cap * sizeof(size_t));
        if (!new_offsets)
            return false;

        arr->offsets = new_offsets;
        arr->capacity = new_cap;
    }

    arr->offsets[arr->count++] = arr->len;
    memcpy(arr->data + arr->len, data, len);
    arr->len += len;
    arr->data[arr->len++] = '\0';
    return true;
}

void result_array_free(ResultArray *arr)
{
    if (!arr)
        return;

    free(arr->data);
    free(arr->offsets);
    free(arr);
}

static bool has_db_suffix(const char *name)
{
    size_t len = strlen(name);
    return len >= 3 && strcmp(name + len - 3, ".db") == 0;
}

static bool is_numeric_db_name(const char *name)
{
    size_t len = strlen(name);
    if (len <= 3 || !has_db_suffix(name))
        return false;

    for (size_t i = 0; i < len - 3; i++)
    {
        if (name[i] < '0' || name[i] > '9')
            return false;
    }

    return true;
}

static const char *skip_leading_zeros(const char *s)
{
    while (s[0] == '0' && s[1] != '\0')
        s++;
    return s;
}

static int compare_db_names(const void *a, const void *b)
{
    const char *name_a = *(const char *const *)a;
    const char *name_b = *(const char *const *)b;
    const char *digits_a = skip_leading_zeros(name_a);
    const char *digits_b = skip_leading_zeros(name_b);
    size_t len_a = strcspn(digits_a, ".");
    size_t len_b = strcspn(digits_b, ".");

    if (len_a != len_b)
        return len_a < len_b ? -1 : 1;

    int cmp = strncmp(digits_a, digits_b, len_a);
    if (cmp != 0)
        return cmp;

    return strcmp(name_a, name_b);
}

void file_list_free(FileList *list)
{
    for (size_t i = 0; i < list->len; i++)
        free(list->items[i]);
    free(list->items);
    list->items = NULL;
    list->len = 0;
    list->cap = 0;
}

static bool file_list_push(FileList *list, const char *name)
{
    if (list->len == list->cap)
    {
        size_t new_cap = list->cap == 0 ? 16 : list->cap * 2;
        if (new_cap < list->cap)
            return false;

        char **new_items = (char **)realloc(list->items, new_cap * sizeof(char *));
        if (!new_items)
            return false;

        list->items = new_items;
        list->cap = new_cap;
    }

    char *copy = copy_result(name, strlen(name));
    if (!copy)
        return false;

    list->items[list->len++] = copy;
    return true;
}

bool build_path(char *out, size_t out_size, const char *dir, const char *name)
{
    int written = snprintf(out, out_size, "%s/%s", dir, name);
    return written >= 0 && written < (int)out_size;
}

bool get_sorted_db_files(const char *dir, FileList *list)
{
    list->items = NULL;
    list->len = 0;
    list->cap = 0;

    DIR *d = opendir(dir);
    if (!d)
        return false;

    struct dirent *entry;
    bool ok = true;

    while ((entry = readdir(d)) != NULL)
    {
        if (!is_numeric_db_name(entry->d_name))
            continue;

#ifdef DT_REG
        if (entry->d_type == DT_REG)
        {
            if (!file_list_push(list, entry->d_name))
            {
                ok = false;
                break;
            }
            continue;
        }
#endif

        char filepath[4096];
        if (!build_path(filepath, sizeof(filepath), dir, entry->d_name))
            continue;

        struct stat st;
        if (stat(filepath, &st) != 0 || !S_ISREG(st.st_mode))
            continue;

        if (!file_list_push(list, entry->d_name))
        {
            ok = false;
            break;
        }
    }

    closedir(d);

    if (!ok)
    {
        file_list_free(list);
        return false;
    }

    qsort(list->items, list->len, sizeof(char *), compare_db_names);
    return true;
}

bool map_file(const char *path, MappedFile *mf)
{
    mf->data = NULL;
    mf->len = 0;
    mf->map = NULL;
    mf->fd = -1;

    int fd = open(path, O_RDONLY);
    if (fd < 0)
        return false;

    struct stat st;
    if (fstat(fd, &st) != 0 || !S_ISREG(st.st_mode))
    {
        close(fd);
        return false;
    }

    if (st.st_size == 0)
    {
        close(fd);
        mf->data = "";
        return true;
    }

    void *map = mmap(NULL, (size_t)st.st_size, PROT_READ, MAP_PRIVATE, fd, 0);
    if (map == MAP_FAILED)
    {
        close(fd);
        return false;
    }

    mf->fd = fd;
    mf->map = map;
    mf->data = (const char *)map;
    mf->len = (size_t)st.st_size;
    return true;
}

void unmap_file(MappedFile *mf)
{
    if (mf->map)
        munmap(mf->map, mf->len);
    if (mf->fd >= 0)
        close(mf->fd);

    mf->map = NULL;
    mf->fd = -1;
    mf->data = NULL;
    mf->len = 0;
}
