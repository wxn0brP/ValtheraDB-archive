#pragma once

#include <stdbool.h>
#include "export.h"

VDB_API void *remove_entries(const char *dir, const char *fields_json, bool one);
