#define _GNU_SOURCE

#include <ctype.h>
#include <errno.h>
#include <fcntl.h>
#include <glob.h>
#include <stdbool.h>
#include <stdio.h>
#include <string.h>
#include <sys/mount.h>
#include <sys/utsname.h>
#include <unistd.h>

static void setup_console(void)
{
    mount("devtmpfs", "/dev", "devtmpfs", MS_NOSUID | MS_NOEXEC, NULL);
    if (fcntl(STDOUT_FILENO, F_GETFD) != -1)
        return;

    int console = open("/dev/console", O_WRONLY | O_NOCTTY);
    if (console < 0)
        return;
    dup2(console, STDOUT_FILENO);
    dup2(console, STDERR_FILENO);
    if (console != STDOUT_FILENO && console != STDERR_FILENO)
        close(console);
}

static bool mount_virtual(const char *type, const char *path)
{
    if (mount(type, path, type, MS_NOSUID | MS_NODEV | MS_NOEXEC, NULL) == 0 || errno == EBUSY)
        return true;

    perror(path);
    return false;
}

static bool read_value(const char *path, char *value, size_t capacity)
{
    FILE *file = fopen(path, "r");
    if (!file)
        return false;

    size_t length = fread(value, 1, capacity - 1, file);
    fclose(file);
    value[length] = '\0';
    for (size_t i = 0; i < length && value[i]; i++) {
        if (!isprint((unsigned char)value[i])) {
            value[i] = '\0';
            break;
        }
    }
    return value[0] != '\0';
}

static size_t count_entries(const char *pattern)
{
    glob_t entries = {0};
    size_t count = 0;
    if (glob(pattern, GLOB_NOSORT, NULL, &entries) == 0)
        count = entries.gl_pathc;
    globfree(&entries);
    return count;
}

static void report_battery(void)
{
    glob_t supplies = {0};
    if (glob("/sys/class/power_supply/*/type", GLOB_NOSORT, NULL, &supplies) == 0) {
        for (size_t i = 0; i < supplies.gl_pathc; i++) {
            char value[32];
            const char *type = supplies.gl_pathv[i];
            if (!read_value(type, value, sizeof(value)))
                continue;
            if (strcmp(value, "Battery") == 0) {
                puts("battery=exposed");
                globfree(&supplies);
                return;
            }
        }
    }
    globfree(&supplies);
    puts("battery=unavailable");
}

int main(void)
{
    if (getpid() != 1) {
        fputs("Run this program as the initramfs init process.\n", stderr);
        return 1;
    }

    setup_console();
    puts("BobOS native bring-up target=SM-L315U");
    mount_virtual("proc", "/proc");
    const bool sysfs = mount_virtual("sysfs", "/sys");

    struct utsname kernel;
    if (uname(&kernel) == 0)
        printf("kernel=%s architecture=%s\n", kernel.release, kernel.machine);

    char model[128];
    printf("board=%s\n", read_value("/proc/device-tree/model", model, sizeof(model)) ? model : "unknown");
    if (sysfs) {
        printf("drm_connectors=%zu\n", count_entries("/sys/class/drm/card*-*"));
        printf("framebuffers=%zu\n", count_entries("/sys/class/graphics/fb[0-9]*"));
        printf("input_devices=%zu\n", count_entries("/sys/class/input/event[0-9]*"));
        report_battery();
    }

    puts("BobOS native probe complete");
    fflush(stdout);
    for (;;)
        pause();
}
