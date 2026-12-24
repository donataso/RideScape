#include <errno.h>
#include <stdio.h>
#include <string.h>

#include <zephyr/fs/fs.h>
#include <zephyr/kernel.h>
#include <zephyr/logging/log.h>
#include <zephyr/random/random.h>
#include <zephyr/sys/byteorder.h>

#include "proxy.h"
#include "ride_codec.h"
#include "ride_file.h"
#include "rides.h"

LOG_MODULE_REGISTER(rides, LOG_LEVEL_INF);

#define RIDES_DIR "/lfs/rides"
#define PATH_MAX_LEN (sizeof(RIDES_DIR) + RIDE_FILE_NAME_MAX)
#define FLUSH_MS 10000
#define RESERVED_BLOCKS 8
#define MS_PER_S 1000

#define LIST_RECORD_LEN 18
#define LIST_DOWNLOADED BIT(0)
#define LIST_START_KNOWN BIT(1)

enum record_type
{
    RECORD_BEGIN,
    RECORD_DATA,
    RECORD_SAVE,
    RECORD_DISCARD,
};

struct record
{
    uint8_t type;
    uint8_t len;
    union
    {
        uint8_t data[RIDE_ITEM_MAX];
        uint32_t start_s;
    };
};

struct command
{
    uint8_t op;
    uint32_t id;
};

enum status
{
    STATUS_OK,
    STATUS_NOT_FOUND,
    STATUS_FAILED,
};

K_MSGQ_DEFINE(records, sizeof(struct record), 64, 4);
K_MSGQ_DEFINE(commands, sizeof(struct command), 4, 4);
static K_SEM_DEFINE(kick, 0, 1);

static uint32_t boot_id;
static uint32_t next_id = 1;

static struct fs_file_t file;
static struct ride_file current;
static bool recording;
static bool writable;
static uint8_t buffer[256];
static size_t buffered;
static int64_t flushed_ms;

static uint32_t reading_id;

static void path_of(const struct ride_file *ride, char path[PATH_MAX_LEN])
{
    char name[RIDE_FILE_NAME_MAX];

    ride_file_name(ride, name);
    snprintf(path, PATH_MAX_LEN, "%s/%s", RIDES_DIR, name);
}

typedef bool (*visit_fn)(const struct ride_file *ride, size_t size, void *context);

/* Skips the ride being recorded. Stops when the visitor returns false. */
static int for_each_ride(visit_fn visit, void *context)
{
    struct fs_dir_t dir;
    struct fs_dirent entry;

    fs_dir_t_init(&dir);
    int err = fs_opendir(&dir, RIDES_DIR);

    if (err) {
        return err;
    }
    while (!(err = fs_readdir(&dir, &entry)) && entry.name[0]) {
        struct ride_file ride;

        if (entry.type != FS_DIR_ENTRY_FILE || !ride_file_parse(entry.name, &ride) ||
            (recording && ride.id == current.id)) {
            continue;
        }
        if (!visit(&ride, entry.size, context)) {
            break;
        }
    }
    fs_closedir(&dir);
    return err;
}

static bool visit_eviction(const struct ride_file *ride, size_t size, void *context)
{
    struct ride_file *victim = context;

    if (ride->id != reading_id && (!victim->id || ride_file_evict_before(ride, victim))) {
        *victim = *ride;
    }
    return true;
}

static bool make_space(void)
{
    for (;;) {
        struct fs_statvfs stat;
        struct ride_file victim = {0};
        char path[PATH_MAX_LEN];

        if (fs_statvfs(RIDES_DIR, &stat)) {
            return false;
        }
        if (stat.f_bfree >= RESERVED_BLOCKS) {
            return true;
        }
        for_each_ride(visit_eviction, &victim);
        if (!victim.id) {
            return false;
        }
        path_of(&victim, path);
        LOG_INF("storage full, delete %s", path);
        if (fs_unlink(path)) {
            return false;
        }
    }
}

static void stop_writing(const char *reason, int err)
{
    LOG_ERR("%s: %d", reason, err);
    fs_close(&file);
    writable = false;
    buffered = 0;
}

static void flush(void)
{
    flushed_ms = k_uptime_get();
    if (!writable || !buffered) {
        return;
    }
    if (!make_space()) {
        stop_writing("no space", -ENOSPC);
        return;
    }
    ssize_t written = fs_write(&file, buffer, buffered);

    if (written != (ssize_t)buffered) {
        stop_writing("write", (int)written);
        return;
    }
    buffered = 0;
    int err = fs_sync(&file);

    if (err) {
        stop_writing("sync", err);
    }
}

static void append(const uint8_t *data, size_t len)
{
    if (buffered + len > sizeof(buffer)) {
        flush();
    }
    if (writable) {
        memcpy(&buffer[buffered], data, len);
        buffered += len;
    }
}

static void begin(uint32_t start_s)
{
    struct ride_header header = {.boot_id = boot_id, .start_s = start_s};
    uint8_t bytes[RIDE_HEADER_LEN];
    char path[PATH_MAX_LEN];

    current = (struct ride_file){.id = next_id++};
    recording = true;
    buffered = 0;
    path_of(&current, path);
    make_space();
    fs_file_t_init(&file);
    int err = fs_open(&file, path, FS_O_CREATE | FS_O_WRITE);

    writable = !err;
    if (err) {
        LOG_ERR("open %s: %d", path, err);
        return;
    }
    ride_header_encode(&header, bytes);
    append(bytes, sizeof(bytes));
    flush();
}

static void end(bool save)
{
    if (!recording) {
        return;
    }
    flush();
    if (writable) {
        fs_close(&file);
    }
    writable = false;
    recording = false;
    if (!save) {
        char path[PATH_MAX_LEN];

        path_of(&current, path);
        fs_unlink(path);
    }
}

static void drain_records(void)
{
    struct record record;

    while (!k_msgq_get(&records, &record, K_NO_WAIT)) {
        switch (record.type) {
        case RECORD_BEGIN:
            begin(record.start_s);
            break;
        case RECORD_DATA:
            append(record.data, record.len);
            break;
        default:
            end(record.type == RECORD_SAVE);
        }
    }
    if (k_uptime_get() - flushed_ms >= FLUSH_MS) {
        flush();
    }
}

static bool visit_find(const struct ride_file *ride, size_t size, void *context)
{
    struct ride_file *wanted = context;

    if (ride->id != wanted->id) {
        return true;
    }
    *wanted = *ride;
    wanted->id = 0;
    return false;
}

static bool find(uint32_t id, struct ride_file *ride)
{
    *ride = (struct ride_file){.id = id};
    if (!id) {
        return false;
    }
    for_each_ride(visit_find, ride);
    bool found = !ride->id;

    ride->id = id;
    return found;
}

static int read_summary(const struct ride_file *ride, struct ride_header *header,
                        uint32_t *samples)
{
    struct ride_counter counter = {0};
    struct fs_file_t in;
    uint8_t bytes[128];
    char path[PATH_MAX_LEN];

    path_of(ride, path);
    fs_file_t_init(&in);
    int err = fs_open(&in, path, FS_O_READ);

    if (err) {
        return err;
    }
    ssize_t len = fs_read(&in, bytes, RIDE_HEADER_LEN);

    if (len != RIDE_HEADER_LEN || !ride_header_decode(bytes, header)) {
        fs_close(&in);
        return -EINVAL;
    }
    while ((len = fs_read(&in, bytes, sizeof(bytes))) > 0) {
        ride_counter_feed(&counter, bytes, len);
    }
    fs_close(&in);
    *samples = counter.samples;
    return (int)len;
}

static bool visit_list(const struct ride_file *ride, size_t size, void *context)
{
    int *err = context;
    struct ride_header header;
    uint32_t samples;
    uint8_t out[LIST_RECORD_LEN] = {RIDES_LIST};

    drain_records();
    if (read_summary(ride, &header, &samples)) {
        return true;
    }
    bool start_known = header.boot_id == boot_id;
    uint32_t age_s =
        start_known ? (uint32_t)(k_uptime_get() / MS_PER_S) - header.start_s : 0;

    sys_put_le32(ride->id, &out[1]);
    out[5] = (ride->downloaded ? LIST_DOWNLOADED : 0) | (start_known ? LIST_START_KNOWN : 0);
    sys_put_le32(age_s, &out[6]);
    sys_put_le32(samples, &out[10]);
    sys_put_le32(size, &out[14]);
    *err = proxy_rides_notify(out, sizeof(out));
    return !*err;
}

static enum status list(void)
{
    int notify_err = 0;
    int err = for_each_ride(visit_list, &notify_err);

    return err || notify_err ? STATUS_FAILED : STATUS_OK;
}

static enum status send_ride(const struct ride_file *ride)
{
    static uint8_t out[PROXY_RIDES_MAX];
    struct fs_file_t in;
    char path[PATH_MAX_LEN];
    ssize_t len = 0;
    int err;

    path_of(ride, path);
    fs_file_t_init(&in);
    err = fs_open(&in, path, FS_O_READ);
    if (err) {
        return STATUS_FAILED;
    }
    reading_id = ride->id;
    out[0] = RIDES_READ;
    while (!err && (len = fs_read(&in, &out[1], proxy_rides_payload() - 1)) > 0) {
        err = proxy_rides_notify(out, 1 + len);
        drain_records();
    }
    reading_id = 0;
    fs_close(&in);
    return err || len < 0 ? STATUS_FAILED : STATUS_OK;
}

static enum status set_downloaded(const struct ride_file *ride)
{
    struct ride_file downloaded = {.id = ride->id, .downloaded = true};
    char from[PATH_MAX_LEN];
    char to[PATH_MAX_LEN];

    if (ride->downloaded) {
        return STATUS_OK;
    }
    path_of(ride, from);
    path_of(&downloaded, to);
    return fs_rename(from, to) ? STATUS_FAILED : STATUS_OK;
}

static enum status delete_ride(const struct ride_file *ride)
{
    char path[PATH_MAX_LEN];

    path_of(ride, path);
    return fs_unlink(path) ? STATUS_FAILED : STATUS_OK;
}

static enum status run_command(const struct command *command)
{
    struct ride_file ride;

    if (command->op == RIDES_LIST) {
        return list();
    }
    if (!find(command->id, &ride)) {
        return STATUS_NOT_FOUND;
    }
    switch (command->op) {
    case RIDES_READ:
        return send_ride(&ride);
    case RIDES_DELETE:
        return delete_ride(&ride);
    case RIDES_SET_DOWNLOADED:
        return set_downloaded(&ride);
    default:
        return STATUS_FAILED;
    }
}

static bool visit_boot(const struct ride_file *ride, size_t size, void *context)
{
    struct ride_file *empty = context;

    next_id = MAX(next_id, ride->id + 1);
    if (size <= RIDE_HEADER_LEN) {
        *empty = *ride;
    }
    return true;
}

static void prepare(void)
{
    struct ride_file empty = {0};
    int err = fs_mkdir(RIDES_DIR);

    if (err && err != -EEXIST) {
        LOG_ERR("mkdir: %d", err);
    }
    boot_id = sys_rand32_get();
    for_each_ride(visit_boot, &empty);
    if (empty.id) {
        delete_ride(&empty);
    }
}

static void rides_thread_fn(void)
{
    struct command command;

    prepare();
    for (;;) {
        k_sem_take(&kick, buffered ? K_MSEC(FLUSH_MS) : K_FOREVER);
        drain_records();
        while (!k_msgq_get(&commands, &command, K_NO_WAIT)) {
            uint8_t done[] = {RIDES_DONE, command.op, run_command(&command)};

            proxy_rides_notify(done, sizeof(done));
            drain_records();
        }
    }
}

K_THREAD_DEFINE(rides_thread, 4096, rides_thread_fn, NULL, NULL, NULL, 8, 0, 0); // NOLINT(bugprone-branch-clone)

static void put_record(const struct record *record)
{
    if (k_msgq_put(&records, record, K_NO_WAIT)) {
        LOG_ERR("record queue full");
    }
    k_sem_give(&kick);
}

void rides_begin(int64_t start_ms)
{
    put_record(&(struct record){
        .type = RECORD_BEGIN,
        .start_s = (uint32_t)(start_ms / MS_PER_S),
    });
}

void rides_data(const uint8_t *item, size_t len)
{
    struct record record = {.type = RECORD_DATA, .len = len};

    memcpy(record.data, item, len);
    put_record(&record);
}

void rides_end(bool save)
{
    put_record(&(struct record){.type = save ? RECORD_SAVE : RECORD_DISCARD});
}

int rides_command(enum rides_op op, uint32_t id)
{
    struct command command = {.op = op, .id = id};
    int err = k_msgq_put(&commands, &command, K_NO_WAIT);

    k_sem_give(&kick);
    return err;
}
