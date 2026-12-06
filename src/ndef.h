#ifndef GALAXY_NDEF_H
#define GALAXY_NDEF_H

#include <stddef.h>

#define NDEF_MAX_BYTES 128

enum ndef_type { NDEF_EMPTY, NDEF_INVALID, NDEF_UNSUPPORTED, NDEF_TEXT, NDEF_URI };

struct ndef_record {
    enum ndef_type type;
    char value[NDEF_MAX_BYTES + 16];
};

void ndef_read(struct ndef_record *record, const unsigned char *data, size_t size);

#endif
