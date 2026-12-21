#pragma once

#include <stdbool.h>
#include "export.h"

VDB_API void *update_entries(const char *dir, const char *fields_json, const char *updater_json, bool one);
