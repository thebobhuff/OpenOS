#define _DEFAULT_SOURCE

#include <ctype.h>
#include <errno.h>
#include <poll.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <sys/reboot.h>
#include <sys/sysinfo.h>
#include <sys/utsname.h>
#include <termios.h>
#include <time.h>
#include <unistd.h>

#include "ndef.h"

enum screen { CLOCK, MENU, TIMER, STOPWATCH, DISPLAY, SYSTEM, FACES, CONNECTIVITY, BLUETOOTH, NFC, MUSE, WIFI, WEATHER, UPDATES, HARDWARE, HARDWARE_DETAIL };
enum timer_status { READY, RUNNING, PAUSED, DONE };
enum ble_link { BLE_IDLE, BLE_SIMULATED, BLE_HOST };
enum wifi_status { WIFI_OFF, WIFI_SCANNING, WIFI_AVAILABLE, WIFI_JOINING, WIFI_CONNECTED };
enum { DISPLAY_TIMEOUT = 15000, HARDWARE_PAGES = 8 };
enum motion_kind { STILL, JOSTLE, RAISE };
struct motion_sample {
    int x, y, z;
    int gx, gy, gz;
};

struct watch {
    enum screen screen;
    enum screen app_back;
    int brightness;
    bool clock12;
    unsigned face;
    enum timer_status timer;
    unsigned preset;
    int64_t remaining;
    int64_t deadline;
    bool stopwatch_running;
    int64_t elapsed;
    int64_t stopwatch_started;
    bool bluetooth;
    enum ble_link link;
    bool nfc;
    struct ndef_record tag;
    enum wifi_status wifi;
    int wifi_network;
    int64_t wifi_deadline;
    int64_t display_until;
    bool wrist_wake;
    const char *wake_reason;
    unsigned raises;
    struct motion_sample motion;
    int64_t motion_at;
    enum motion_kind movement;
    unsigned hardware_page;
    unsigned inputs;
    bool gps_fix;
    bool bright_room;
    bool health_sample;
    bool charging;
    bool panel_test;
};

static const int timer_minutes[] = {1, 5, 10};
static const char *const timer_names[] = {"Ready", "Running", "Paused", "Done"};
static const char face_keys[] = "1234567890-=";
static const char *const face_ids[] = {
    "meridian", "observatory", "relay", "paper", "caliber", "regulator", "pace", "altitude",
    "pipboy", "starraid", "blockdrop", "jumpbit",
};
_Static_assert(sizeof(face_keys) - 1 == sizeof(face_ids) / sizeof(face_ids[0]), "Provide a key for each watch face");
static const char *const wifi_names[] = {"Workshop", "Trackside", "Guest Lab"};
static const char *const hardware_pages[] = {
    "Motion", "Location", "Environment", "Health sensors", "Display and input",
    "Audio and haptics", "Radios", "Power and system",
};
static const unsigned char text_tag[] = {
    0xd1, 1, 12, 'T', 2, 'e', 'n', 'G', 'a', 'l', 'a', 'x', 'y', ' ', 'O', 'S',
};
static const unsigned char uri_tag[] = {
    0xd1, 1, 12, 'U', 4, 'e', 'x', 'a', 'm', 'p', 'l', 'e', '.', 'c', 'o', 'm',
};

static int64_t boot_ms(void)
{
    struct timespec uptime = {0};
    clock_gettime(CLOCK_BOOTTIME, &uptime);
    return (int64_t)uptime.tv_sec * 1000 + uptime.tv_nsec / 1000000;
}

static void reset_timer(struct watch *watch)
{
    watch->timer = READY;
    watch->remaining = timer_minutes[watch->preset] * 60000;
}

static void wake_display(struct watch *watch, int64_t now, const char *reason)
{
    if (now >= watch->display_until)
        watch->wake_reason = reason;
    watch->display_until = now + DISPLAY_TIMEOUT;
}

static void sample_motion(struct watch *watch, struct motion_sample sample, int64_t now)
{
    const int64_t gravity = (int64_t)sample.x * sample.x + (int64_t)sample.y * sample.y + (int64_t)sample.z * sample.z;
    const int64_t rotation = (int64_t)sample.gx * sample.gx + (int64_t)sample.gy * sample.gy + (int64_t)sample.gz * sample.gz;
    if (now >= watch->motion_at && now - watch->motion_at <= 1500 &&
        watch->motion.z < 450 && sample.z >= 700 && gravity >= 750 * 750 && gravity <= 1250 * 1250 &&
        rotation >= 25 * 25 && rotation <= 220 * 220) {
        watch->raises++;
        if (watch->wrist_wake && now >= watch->display_until)
            wake_display(watch, now, "wrist");
    }
    watch->motion = sample;
    watch->motion_at = now;
}

static void simulate_motion(struct watch *watch, enum motion_kind kind, int64_t now)
{
    watch->movement = kind;
    sample_motion(watch, (struct motion_sample){40, -970, 180, 0, 0, 0}, now - 260);
    if (kind == RAISE)
        sample_motion(watch, (struct motion_sample){90, -310, 945, 25, 78, 18}, now);
    else
        sample_motion(watch, (struct motion_sample){740, -620, 260, 12, 9, 6}, now);
}

static int battery_level(const struct watch *watch)
{
    return watch->charging ? 84 : 68;
}

static void draw_hardware(const struct watch *watch, int64_t uptime)
{
    static const char *const movement_names[] = {"still", "jostle", "raise"};
    struct sysinfo system = {0};
    sysinfo(&system);
    unsigned long long ram = (unsigned long long)system.totalram * system.mem_unit / (1024 * 1024);
    const struct motion_sample sample = watch->motion;
    printf("@hardware\t%u\t%d\t%d\t%d\t%d\t%d\t%d\t%s\t%u\t%d\t%d\t%d\t%d\t%d\t%d\t%u\t%d\t%d\t%d\t%d\t%llu\t%lld\n",
           watch->hardware_page, sample.x, sample.y, sample.z, sample.gx, sample.gy, sample.gz,
           movement_names[watch->movement], watch->raises, watch->gps_fix, watch->bright_room ? 460 : 6,
           watch->bright_room ? 1014 : 1008, watch->health_sample ? 83 : 72, battery_level(watch),
           watch->charging, watch->inputs, watch->panel_test, watch->wifi != WIFI_OFF, watch->bluetooth, watch->nfc,
           ram, (long long)(uptime / 1000));
}

static void draw_screen(struct watch *watch, bool preview)
{
    static const char *const screens[] = {
        "clock", "menu", "timer", "stopwatch", "display", "system", "faces", "connectivity", "bluetooth", "nfc", "muse", "wifi", "weather", "updates",
        "hardware", "hardware-detail",
    };
    const int64_t uptime = boot_ms();
    if (watch->timer == RUNNING && watch->deadline <= uptime) {
        watch->timer = DONE;
        watch->remaining = 0;
    }
    if (watch->wifi == WIFI_SCANNING && watch->wifi_deadline <= uptime)
        watch->wifi = watch->wifi_network < 0 ? WIFI_AVAILABLE : WIFI_CONNECTED;
    else if (watch->wifi == WIFI_JOINING && watch->wifi_deadline <= uptime)
        watch->wifi = WIFI_CONNECTED;

    const int64_t left = watch->display_until > uptime ? watch->display_until - uptime : 0;
    if (preview) {
        printf("@display\t%lld\t%d\t%s\t%d\t%d\n", (long long)left, watch->wrist_wake, watch->wake_reason,
               battery_level(watch), watch->charging);
        if (watch->screen == HARDWARE || watch->screen == HARDWARE_DETAIL)
            draw_hardware(watch, uptime);
        printf("@watch\t%s\t%d\t%d", screens[watch->screen], watch->brightness, watch->clock12);
    } else {
        printf("\033[2J\033[HBobOS\n\n");
        if (!left) {
            puts("Display asleep  [W] Wake  [~] Raise wrist");
            fflush(stdout);
            return;
        }
    }

    switch (watch->screen) {
    case CLOCK:
    case FACES: {
        time_t now = time(NULL);
        struct tm utc;
        char value[16] = "";
        char date[32] = "";
        char meridiem[8] = "";
        if (gmtime_r(&now, &utc)) {
            strftime(value, sizeof(value), watch->clock12 ? "%I:%M:%S" : "%H:%M:%S", &utc);
            strftime(date, sizeof(date), "%a, %d %b %Y", &utc);
            if (watch->clock12)
                strftime(meridiem, sizeof(meridiem), "%p", &utc);
        }
        if (preview) {
            printf("\t%s\t%s\t%s\t%s", value, date, meridiem, face_ids[watch->face]);
        } else if (watch->screen == FACES) {
            printf("Watch faces\nSelected: %s\n\n", face_ids[watch->face]);
            for (unsigned i = 0; i < sizeof(face_keys) - 1; i++)
                printf("[%c] %s\n", face_keys[i], face_ids[i]);
        } else if (*value) {
            printf("Clock\n%s%s%s UTC\n%s\n\n[M] Menu    [V] Faces    [S] System\n",
                   value, *meridiem ? " " : "", meridiem, date);
        } else {
            puts("Clock\nTime unavailable\n\n[M] Menu    [S] System");
        }
        break;
    }
    case MENU:
        if (!preview)
            puts("Menu\n\n[1] Clock\n[2] Timer\n[3] Stopwatch\n[4] Display\n[5] System\n[6] Faces\n[7] Connectivity\n[8] Muse\n[9] Weather\n[0] Updates\n[-] Diagnostics");
        break;
    case TIMER: {
        const int64_t remaining = watch->timer == RUNNING ? watch->deadline - uptime : watch->remaining;
        const long long seconds = (remaining + 999) / 1000;
        if (preview)
            printf("\t%lld\t%s\t%u", seconds, timer_names[watch->timer], watch->preset);
        else
            printf("Timer\n%02lld:%02lld  %s\n\n[1] 1 min  [2] 5 min  [3] 10 min\n[X] Start/Pause    [R] Reset\n",
                   seconds / 60, seconds % 60, timer_names[watch->timer]);
        break;
    }
    case STOPWATCH: {
        const int64_t elapsed = watch->elapsed + (watch->stopwatch_running ? uptime - watch->stopwatch_started : 0);
        const long long tenths = elapsed / 100;
        if (preview)
            printf("\t%lld\t%d", tenths, watch->stopwatch_running);
        else
            printf("Stopwatch\n%02lld:%02lld.%lld\n\n[X] Start/Pause    [R] Reset\n",
                   tenths / 600, tenths / 10 % 60, tenths % 10);
        break;
    }
    case DISPLAY:
        if (!preview) {
            static const char *const levels[] = {"Low", "Medium", "High"};
            printf("Display\nBrightness: %s\nClock: %s-hour\n\n[1] Low  [2] Medium  [3] High\n[F] Toggle clock format\n",
                   levels[watch->brightness], watch->clock12 ? "12" : "24");
            printf("Screen timeout: 15 s\n[T] Wrist wake: %s\n", watch->wrist_wake ? "On" : "Off");
        }
        break;
    case SYSTEM: {
        struct utsname kernel;
        const bool has_kernel = uname(&kernel) == 0;
        if (preview)
            printf("\t%s\t%s\t%lld", has_kernel ? kernel.release : "",
                   has_kernel ? kernel.machine : "", (long long)(uptime / 1000));
        else {
            puts("System");
            if (has_kernel)
                printf("Linux %s (%s)\n", kernel.release, kernel.machine);
            printf("Uptime: %lld s\n", (long long)(uptime / 1000));
        }
        break;
    }
    case CONNECTIVITY:
        if (preview)
            printf("\t%d\t%d\t%d", watch->bluetooth, watch->nfc, watch->wifi != WIFI_OFF);
        else
            printf("Connectivity\n\n[1] Bluetooth LE  %s\n[2] NFC  %s\n[3] Wi-Fi  %s\n",
                   watch->bluetooth ? "On" : "Off", watch->nfc ? "On" : "Off",
                   watch->wifi != WIFI_OFF ? "On" : "Off");
        break;
    case BLUETOOTH: {
        static const char *const links[] = {"disconnected", "simulated", "host"};
        if (preview)
            printf("\t%d\t%s", watch->bluetooth, links[watch->link]);
        else
            printf("Bluetooth LE  %s\n%s\n\n[X] Turn on/off    [Y] Toggle simulated link\n",
                   watch->bluetooth ? "On" : "Off", links[watch->link]);
        break;
    }
    case NFC: {
        static const char *const tags[] = {"empty", "invalid", "unsupported", "text", "uri"};
        if (preview)
            printf("\t%d\t%s\t%s", watch->nfc, tags[watch->tag.type], watch->tag.value);
        else
            printf("NFC  %s\nTag: %s %s\n\n[X] Turn on/off    [1] Sample text    [2] Sample URL\n",
                   watch->nfc ? "On" : "Off", tags[watch->tag.type], watch->tag.value);
        break;
    }
    case MUSE:
        if (!preview)
            puts("Muse\nOpen the browser preview to use Muse.");
        break;
    case WEATHER:
        if (!preview)
            puts("Weather\nOpen the browser preview for current conditions.");
        break;
    case UPDATES:
        if (!preview)
            puts("Updates\nOpen the browser preview to check signed updates.");
        break;
    case WIFI: {
        static const char *const names[] = {"off", "scanning", "available", "joining", "connected"};
        if (preview) {
            printf("\t%s\t%d", names[watch->wifi], watch->wifi_network);
            for (unsigned i = 0; i < sizeof(wifi_names) / sizeof(wifi_names[0]); i++)
                printf("\t%s", wifi_names[i]);
        } else {
            printf("Wi-Fi (simulated)\n%s\n\n[X] On/off  [Y] Scan  [R] Disconnect\n", names[watch->wifi]);
            for (unsigned i = 0; i < sizeof(wifi_names) / sizeof(wifi_names[0]); i++)
                printf("[%u] %s%s\n", i + 1, wifi_names[i], watch->wifi_network == (int)i ? " *" : "");
        }
        break;
    }
    case HARDWARE:
        if (!preview) {
            puts("Hardware diagnostics");
            for (unsigned i = 0; i < HARDWARE_PAGES; i++)
                printf("[%u] %s\n", i + 1, hardware_pages[i]);
        }
        break;
    case HARDWARE_DETAIL:
        if (!preview) {
            puts(hardware_pages[watch->hardware_page]);
            draw_hardware(watch, uptime);
            puts("[X] Run sample test  [~] Raise wrist  [*] Jostle");
        }
        break;
    }

    if (preview)
        putchar('\n');
    else
        puts("[B] Back    [Q] Power off");
    fflush(stdout);
}

static void handle_key(struct watch *watch, int key)
{
    const int64_t now = boot_ms();
    if (key == '~' || key == '*') {
        simulate_motion(watch, key == '~' ? RAISE : JOSTLE, now);
        return;
    }
    if (key == '!' && watch->link == BLE_HOST) {
        watch->link = BLE_IDLE;
        return;
    }
    if (key == '+' && watch->screen == BLUETOOTH && watch->bluetooth) {
        watch->link = BLE_HOST;
        return;
    }
    if (now >= watch->display_until || key == 'w') {
        wake_display(watch, now, "button");
        watch->inputs++;
        return;
    }
    wake_display(watch, now, "button");
    watch->inputs++;
    if (key == 'm') {
        watch->screen = MENU;
        return;
    }
    if (key == 'b') {
        if (watch->screen == SYSTEM || watch->screen == FACES)
            watch->screen = watch->app_back;
        else if (watch->screen == BLUETOOTH || watch->screen == NFC || watch->screen == WIFI)
            watch->screen = CONNECTIVITY;
        else if (watch->screen == HARDWARE_DETAIL)
            watch->screen = HARDWARE;
        else if (watch->screen != CLOCK)
            watch->screen = watch->screen == MENU ? CLOCK : MENU;
        return;
    }

    switch (watch->screen) {
    case CLOCK:
        if (key == 'v') {
            watch->app_back = CLOCK;
            watch->screen = FACES;
        } else if (key == 's') {
            watch->app_back = CLOCK;
            watch->screen = SYSTEM;
        }
        break;
    case MENU: {
        static const enum screen apps[] = {CLOCK, TIMER, STOPWATCH, DISPLAY, SYSTEM, FACES, CONNECTIVITY, MUSE, WEATHER, UPDATES};
        if (key == '-') {
            watch->screen = HARDWARE;
        } else if (key >= '0' && key <= '9') {
            watch->app_back = MENU;
            watch->screen = apps[key == '0' ? 9 : key - '1'];
        }
        break;
    }
    case TIMER:
        if (key == 'x') {
            const int64_t now = boot_ms();
            if (watch->timer == RUNNING && now < watch->deadline) {
                watch->remaining = watch->deadline - now;
                watch->timer = PAUSED;
            } else {
                if (watch->timer != PAUSED)
                    reset_timer(watch);
                watch->deadline = now + watch->remaining;
                watch->timer = RUNNING;
            }
        } else if (key == 'r') {
            reset_timer(watch);
        } else if (key >= '1' && key <= '3' && watch->timer != RUNNING) {
            watch->preset = key - '1';
            reset_timer(watch);
        }
        break;
    case STOPWATCH:
        if (key == 'x') {
            const int64_t now = boot_ms();
            if (watch->stopwatch_running)
                watch->elapsed += now - watch->stopwatch_started;
            else
                watch->stopwatch_started = now;
            watch->stopwatch_running = !watch->stopwatch_running;
        } else if (key == 'r') {
            watch->stopwatch_running = false;
            watch->elapsed = 0;
        }
        break;
    case DISPLAY:
        if (key >= '1' && key <= '3')
            watch->brightness = key - '1';
        if (key == 'f')
            watch->clock12 = !watch->clock12;
        if (key == 't')
            watch->wrist_wake = !watch->wrist_wake;
        break;
    case SYSTEM:
        break;
    case FACES: {
        const char *selected = key ? strchr(face_keys, key) : NULL;
        if (selected) {
            watch->face = selected - face_keys;
            watch->screen = CLOCK;
        }
        break;
    }
    case CONNECTIVITY:
        if (key == '1')
            watch->screen = BLUETOOTH;
        else if (key == '2')
            watch->screen = NFC;
        else if (key == '3')
            watch->screen = WIFI;
        break;
    case BLUETOOTH:
        if (key == 'x') {
            watch->bluetooth = !watch->bluetooth;
            if (!watch->bluetooth)
                watch->link = BLE_IDLE;
        } else if (key == 'y' && watch->bluetooth && watch->link != BLE_HOST) {
            watch->link = watch->link == BLE_SIMULATED ? BLE_IDLE : BLE_SIMULATED;
        }
        break;
    case NFC:
        if (key == 'x') {
            watch->nfc = !watch->nfc;
            if (!watch->nfc)
                watch->tag = (struct ndef_record){0};
        } else if (watch->nfc && key == '1') {
            ndef_read(&watch->tag, text_tag, sizeof(text_tag));
        } else if (watch->nfc && key == '2') {
            ndef_read(&watch->tag, uri_tag, sizeof(uri_tag));
        }
        break;
    case MUSE:
    case WEATHER:
    case UPDATES:
        break;
    case WIFI:
        if (key == 'x') {
            watch->wifi_network = -1;
            watch->wifi = watch->wifi == WIFI_OFF ? WIFI_SCANNING : WIFI_OFF;
            watch->wifi_deadline = boot_ms() + 650;
        } else if (key == 'y' && (watch->wifi == WIFI_AVAILABLE || watch->wifi == WIFI_CONNECTED)) {
            watch->wifi = WIFI_SCANNING;
            watch->wifi_deadline = boot_ms() + 650;
        } else if (key == 'r' && (watch->wifi == WIFI_JOINING || watch->wifi == WIFI_CONNECTED)) {
            watch->wifi_network = -1;
            watch->wifi = WIFI_AVAILABLE;
        } else if (key >= '1' && key <= '3' &&
                   (watch->wifi == WIFI_AVAILABLE || watch->wifi == WIFI_CONNECTED) &&
                   watch->wifi_network != key - '1') {
            watch->wifi_network = key - '1';
            watch->wifi = WIFI_JOINING;
            watch->wifi_deadline = boot_ms() + 650;
        }
        break;
    case HARDWARE:
        if (key >= '1' && key < '1' + HARDWARE_PAGES) {
            watch->hardware_page = key - '1';
            watch->screen = HARDWARE_DETAIL;
        }
        break;
    case HARDWARE_DETAIL:
        if (key != 'x')
            break;
        switch (watch->hardware_page) {
        case 1: watch->gps_fix = !watch->gps_fix; break;
        case 2: watch->bright_room = !watch->bright_room; break;
        case 3: watch->health_sample = !watch->health_sample; break;
        case 4: watch->panel_test = !watch->panel_test; break;
        case 7: watch->charging = !watch->charging; break;
        }
        break;
    }
}

static int hex_digit(unsigned char digit)
{
    if (digit >= '0' && digit <= '9')
        return digit - '0';
    if (digit >= 'a' && digit <= 'f')
        return digit - 'a' + 10;
    return -1;
}

int main(int argc, char **argv)
{
    const bool preview = argc >= 2 && strcmp(argv[1], "--preview") == 0;
    struct termios original;
    bool has_terminal = tcgetattr(STDIN_FILENO, &original) == 0;
    if (has_terminal) {
        struct termios input = original;
        input.c_lflag &= ~(ICANON | ECHO | ISIG);
        input.c_cc[VMIN] = 1;
        input.c_cc[VTIME] = 0;
        has_terminal = tcsetattr(STDIN_FILENO, TCSANOW, &input) == 0;
    }

    struct watch watch = {
        .screen = CLOCK, .brightness = 2, .wifi_network = -1,
        .display_until = boot_ms() + DISPLAY_TIMEOUT, .wrist_wake = true,
        .wake_reason = "boot", .motion = {40, -970, 180, 0, 0, 0},
    };
    if (preview && argc >= 3 && strncmp(argv[2], "--face=", 7) == 0) {
        for (unsigned face = 0; face < sizeof(face_ids) / sizeof(face_ids[0]); face++)
            if (strcmp(argv[2] + 7, face_ids[face]) == 0)
                watch.face = face;
    }
    reset_timer(&watch);
    puts(preview ? "@boot\tBobOS" : "\033[2J\033[HBobOS");
    fflush(stdout);
    struct pollfd input = {.fd = STDIN_FILENO, .events = POLLIN};
    unsigned char ndef[NDEF_MAX_BYTES];
    size_t ndef_size = 0;
    int high_digit = -1;
    bool receiving_ndef = false;
    for (;;) {
        if (!receiving_ndef)
            draw_screen(&watch, preview);
        const bool refreshing = (watch.screen == STOPWATCH && watch.stopwatch_running) ||
            (watch.screen == WIFI && (watch.wifi == WIFI_SCANNING || watch.wifi == WIFI_JOINING));
        int delay = refreshing ? 100 : 1000;
        const int64_t left = watch.display_until - boot_ms();
        if (left > 0 && left < delay)
            delay = (int)left;
        int ready = poll(&input, 1, delay);
        if (ready < 0 && errno == EINTR)
            continue;
        if (ready < 0 || (input.revents & (POLLERR | POLLHUP | POLLNVAL))) {
            fputs("Serial input unavailable.\n", stderr);
            break;
        }
        if (!(input.revents & POLLIN)) {
            receiving_ndef = false;
            continue;
        }

        unsigned char key;
        if (read(STDIN_FILENO, &key, 1) != 1)
            break;
        if (receiving_ndef) {
            const int digit = hex_digit(key);
            if (key == '\n' && high_digit < 0 && watch.screen == NFC && watch.nfc)
                ndef_read(&watch.tag, ndef, ndef_size);
            if (digit < 0 || ndef_size >= sizeof(ndef)) {
                receiving_ndef = false;
            } else if (high_digit < 0) {
                high_digit = digit;
            } else {
                ndef[ndef_size++] = (unsigned char)(high_digit * 16 + digit);
                high_digit = -1;
            }
        } else if (key == '@' && preview) {
            receiving_ndef = true;
            ndef_size = 0;
            high_digit = -1;
        } else if (tolower(key) == 'q') {
            break;
        } else {
            handle_key(&watch, tolower(key));
        }
    }

    if (has_terminal)
        tcsetattr(STDIN_FILENO, TCSANOW, &original);
    puts("\nPowering off");
    fflush(stdout);
    sync();
    if (reboot(RB_POWER_OFF) != 0)
        fprintf(stderr, "Power off failed: %s\n", strerror(errno));
    for (;;)
        pause();
}
