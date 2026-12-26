/* Standalone Linux diagnostic. Run from the repository root with assertions:
 * mkdir -p build
 * gcc -pthread -ffunction-sections -fdata-sections -Wl,--gc-sections,--wrap=pthread_create \
 *   '-D__builtin_assume(x)=((void)0)' tests/status_retention.c -lm -o build/status_retention
 * timeout 15s build/status_retention
 * Report counts without requiring future runtimes to retain consumed items. */
#if defined(NDEBUG) || defined(TOMATO_RELEASE)
#error This diagnostic needs assertions and live object counts
#endif
#define TOMATO_THREADED 1
#include "../runtime/tomato_rt.c"
#include <assert.h>
#include <stddef.h>
#include <poll.h>

enum { FRAME = 2, STRINGS, TYPES, SIZE = sizeof(WorkerFrame) + 8, BATCH = 32, TOTAL = 4 * BATCH };
static const int32_t fields[] = {offsetof(WorkerFrame, statuses), -1, -1};
const int32_t tomato_kinds[TYPES] = {[FRAME] = 1025, [STRINGS] = 2 | 256};
const int32_t *const tomato_offsets[TYPES] = {[FRAME] = fields};
const int32_t tomato_frame_layouts[TYPES][4] = {[FRAME] = {SIZE, 8, 0, 8}};
const int32_t *const tomato_error_layouts[TYPES] = {NULL};
int64_t tomato_parents[TYPES];
const char *tomato_class_names[TYPES];
_Atomic int32_t tomato_exc_seen;

static int force_failure, failures;
int __real_pthread_create(pthread_t *, const pthread_attr_t *, void *(*)(void *), void *);
int __wrap_pthread_create(pthread_t *id, const pthread_attr_t *attr, void *(*fn)(void *), void *arg) {
    if (force_failure && fn == worker_run) {
        failures++;
        return EAGAIN;
    }
    return __real_pthread_create(id, attr, fn, arg);
}

/* The reactor schedules the next turn immediately after a yield. Gate that
 * turn at each boundary so the live count excludes speculative production. */
static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t ready = PTHREAD_COND_INITIALIZER;
static int allowed;
static pthread_t starter;

static WorkerFrame *generator(void) {
    WorkerFrame *h = tomato_alloc(SIZE, FRAME);
    h->statuses = tomato_list_new(STRINGS);
    return h;
}

static void append_status(WorkerFrame *h) {
    char text[32];
    snprintf(text, sizeof text, "item-%d", (int)h->state++);
    *(Str **)tomato_list_push(h->statuses, 8) = tomato_str_from_cstr(text);
}

static void produce(void *frame) {
    WorkerFrame *h = frame;
    if (running_island()->job) {
        assert(!pthread_equal(starter, pthread_self()));
        pthread_mutex_lock(&lock);
        while (h->state >= allowed) pthread_cond_wait(&ready, &lock);
        pthread_mutex_unlock(&lock);
    }
    if (h->state == TOTAL) {
        h->status = 1;
        tomato_task_drop_starter(h);
        return;
    }
    append_status(h);
    tomato_task_yield(h, 8);
}

static void consume(WorkerFrame *h, int index, int shared) {
    Str *s;
    char text[32];
    snprintf(text, sizeof text, "item-%d", index);
    assert(tomato_task_next_status(h, &s) == 1);
    assert(s->bytes == (int64_t)strlen(text) && !memcmp(s->data, text, strlen(text)));
    assert(!!is_shared(&s->h) == shared);
    tomato_release(s);
}

static void drain(const char *name, int enabled, int fail) {
    worker_limit = enabled;
    force_failure = fail;
    allowed = failures = 0;
    WorkerFrame *h = generator();
    h->resume = produce;
    h->starter = (intptr_t)tomato_alloc(SIZE, FRAME);
    tomato_task_direct_start(h);
    tomato_q_push(h);
    assert(tomato_q_pop() == h);
    int remote = tomato_worker_try(h, SIZE, 8);
    force_failure = 0;
    assert(remote == (enabled && !fail) && failures == fail);
    int64_t base = live_objects;
    printf("%s base=%lld", name, (long long)base);
    for (int i = 0; i <= TOTAL; i++) {
        if (remote) {
            if (i % BATCH == 0) {
                pthread_mutex_lock(&lock);
                allowed = i + BATCH;
                pthread_cond_signal(&ready);
                pthread_mutex_unlock(&lock);
            }
            struct pollfd p = {worker_events[0], POLLIN, 0};
            assert(poll(&p, 1, 5000) == 1);
            assert(!tomato_q_pop());
        } else {
            if (i) assert(tomato_q_pop() == h);
            h->resume(h);
            tomato_release(h);
        }
        if (i == TOTAL) break;
        consume(h, i, remote);
        if ((i + 1) % BATCH == 0) {
            Str *unused;
            assert(tomato_task_next_status(h, &unused) == 0);
            tomato_collect_cycles();
            printf(" %d:%lld", i + 1, (long long)(live_objects - base));
        }
    }
    Str *unused;
    assert(h->status == 1 && tomato_task_next_status(h, &unused) == -1);
    printf(" completed=%lld", (long long)live_objects);
    tomato_release(h);
    int dead = 0;
    for (int64_t i = 0; i < main_island.gc.roots_n; i++) {
        Hdr *root = main_island.gc.roots[i];
        if (tcode(root) == FRAME && !root->rc && (root->type & F_DEAD)) dead++;
    }
    printf(" dropped=%lld dead_frames=%d", (long long)live_objects, dead);
    tomato_collect_cycles();
    assert(!live_objects && !live_bigs);
    tomato_workers_end();
    puts(" released=0");
}

static void partial_export(void) {
    worker_limit = 1;
    assert(worker_add());
    WorkerFrame *source = generator();
    for (int i = 0; i < BATCH; i++) append_status(source);
    consume(source, 0, 0);
    WorkerFrame *view = export_handle(source);
    for (int i = 1; i <= BATCH / 2; i++) consume(view, i, 1);
    printf("export before=%lld", (long long)live_objects);
    tomato_workers_end();
    assert(!view->export && !worker_exports && worker_events[0] == -1);
    assert(is_shared(&((List *)view->statuses)->h));
    printf(" detached=%lld", (long long)live_objects);
    tomato_release(view);
    printf(" dropped=%lld", (long long)live_objects);
    tomato_collect_cycles();
    assert(!live_objects && !live_bigs);
    puts(" released=0");
}

int main(void) {
    starter = pthread_self();
    drain("local", 0, 0);
    drain("worker", 1, 0);
    drain("fallback", 1, 1);
    partial_export();
}
