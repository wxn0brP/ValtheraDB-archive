#pragma once

#include <stdbool.h>
#include <stdint.h>
#include "export.h"

VDB_API void *find(const char *file, const char *fields_s, bool findOne);
VDB_API void *find_paged(const char *dir, const char *fields_json, int32_t offset, int32_t limit);
VDB_API void free_result(void *ptr);
VDB_API int32_t get_result_count(void *ptr);
VDB_API const char *get_result_item(void *ptr, int32_t index);
VDB_API const char *get_result_data(void *ptr);
VDB_API int32_t get_result_data_len(void *ptr);
VDB_API bool is_error(void *ptr);
