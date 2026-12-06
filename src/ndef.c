#include "ndef.h"

#include <string.h>

void ndef_read(struct ndef_record *record, const unsigned char *data, size_t size)
{
    static const char *const prefixes[] = {"", "http://www.", "https://www.", "http://", "https://", "tel:", "mailto:"};
    *record = (struct ndef_record){.type = NDEF_INVALID};
    if (size < 4 || size > NDEF_MAX_BYTES)
        return;
    /* Single short record with MB, ME and well-known TNF. */
    if (data[0] != 0xd1 || data[1] != 1) {
        record->type = NDEF_UNSUPPORTED;
        return;
    }
    if (data[2] == 0 || size != 4u + data[2])
        return;

    const unsigned char status = data[4];
    size_t start = 5;
    const char *prefix = "";
    enum ndef_type type;

    if (data[3] == 'T') {
        if (status & 0xc0) {
            record->type = NDEF_UNSUPPORTED;
            return;
        }
        start += status & 0x3f;
        type = NDEF_TEXT;
    } else if (data[3] == 'U' && status < sizeof(prefixes) / sizeof(prefixes[0])) {
        prefix = prefixes[status];
        type = NDEF_URI;
    } else {
        record->type = NDEF_UNSUPPORTED;
        return;
    }
    if (start >= size)
        return;

    size_t end = strlen(prefix);
    memcpy(record->value, prefix, end);
    while (start < size) {
        const unsigned char byte = data[start++];
        record->value[end++] = byte < 32 || byte == 127 ? ' ' : byte;
    }
    record->type = type;
}
