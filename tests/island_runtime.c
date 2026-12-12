/* Move an island to another pthread with join as the ownership handoff. Only the
 * bound island may drain its retained frames, text cache and trial-deletion roots. */
#define TOMATO_THREADED 1
#include "../runtime/tomato_rt.c"
#include <assert.h>
#include <stddef.h>

typedef struct Node { Hdr h; struct Node *child; Str *text; } Node;
static const int32_t node_fields[] = {offsetof(Node, child), offsetof(Node, text), -1, -1};
typedef struct { Hdr h; WorkerFrame *first, *second; } Handles;
static const int32_t handle_fields[] = {offsetof(Handles, first), offsetof(Handles, second), -1, -1};
static const int32_t frame_fields[] = {-1, -1};
static const int32_t receiver_fields[] = {sizeof(WorkerFrame), -1, -1};
static const int32_t sem_fields[] = {offsetof(NativeSemaphore, pending), -1, offsetof(NativeSemaphore, limit),
                                     offsetof(NativeSemaphore, held), offsetof(NativeSemaphore, reserved), -1};
static const int32_t event_fields[] = {offsetof(NativeEvent, waiters), -1, -1};
static const int32_t permit_frame_fields[] = {sizeof(WorkerFrame), sizeof(WorkerFrame) + 8, -1, -1};
static const int32_t lock_fields[] = {offsetof(NativeLock, permits), offsetof(NativeLock, taken_at), -1, -1};
static const int32_t queue_fields[] = {offsetof(NativeQueue, front), offsetof(NativeQueue, back),
    offsetof(NativeQueue, getters), offsetof(NativeQueue, putters), offsetof(NativeQueue, get_claims),
    offsetof(NativeQueue, put_claims), -1, offsetof(NativeQueue, maxsize), -1};
const int32_t tomato_kinds[] = {0, 0, 1, 1025, 1, 1025, 2 | 256, 1, 1, 1025, 2 | 2048, 1, 1};
const int32_t *const tomato_offsets[] = {NULL, NULL, node_fields, frame_fields, handle_fields, receiver_fields, NULL,
                                         sem_fields, event_fields, permit_frame_fields, NULL, lock_fields, queue_fields};
enum { runtime_types = sizeof tomato_kinds / sizeof tomato_kinds[0] };
const int32_t tomato_frame_layouts[runtime_types][4] = {
    [3] = {sizeof(WorkerFrame) + 8, 8, 0, 0},
    [5] = {sizeof(WorkerFrame) + 8, 8, 1, 0},
    [9] = {sizeof(WorkerFrame) + 16, 8, 0, 0},
};
const int32_t *const tomato_error_layouts[runtime_types] = {NULL};
int64_t tomato_parents[runtime_types];
const char *tomato_class_names[runtime_types];
_Atomic int32_t tomato_exc_seen;

static void queue_cycle(void) {
    Node *n = tomato_alloc(sizeof *n, 2);
    n->child = n;
    tomato_retain(n);
    tomato_q_push(n);
    tomato_release(n);
    assert((n->h.type & F_BUFFERED) && n->h.rc == 2);
}

static void drain_cycle(void) {
    tomato_collect_cycles();                  /* still reachable from this island's ready queue */
    Node *n = tomato_q_pop();
    assert(n && n->child == n && n->h.rc == 2);
    assert(!tomato_q_pop());
    tomato_release(n);
    tomato_collect_cycles();
    assert(running_island()->gc.freed == 1 && running_island()->gc.roots_n == 0);
}

/* A rendezvous after each round keeps both workers exercising the allocator and
 * collector together. pthread_barrier_t is unavailable on macOS. */
static pthread_mutex_t gate = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t arrived = PTHREAD_COND_INITIALIZER;
static unsigned arrivals;
static void meet(void) {
    pthread_mutex_lock(&gate);
    unsigned phase = arrivals++ / 2;
    if (arrivals % 2 == 0) pthread_cond_broadcast(&arrived);
    else while (arrivals / 2 == phase) pthread_cond_wait(&arrived, &gate);
    pthread_mutex_unlock(&gate);
}

/* Each side publishes numeric loopback results while the other side uses its
 * own IDs. Hand the live IDs across pthreads before reading and freeing them. */
static int64_t address_ids[2][8];
static void check_addresses(int side) {
    struct addrinfo hints = {.ai_family = AF_INET, .ai_socktype = SOCK_STREAM,
                             .ai_flags = AI_NUMERICHOST | AI_NUMERICSERV};
    SkLookup lookup = {0};
    assert(pthread_mutex_init(&lookup.lock, NULL) == 0);
    meet();
    for (int i = 0; i < 8; i++) {
        char port[8];
        snprintf(port, sizeof port, "%d", 8000 + 10 * side + i);
        assert(getaddrinfo("127.0.0.1", port, &hints, &lookup.result) == 0);
        int64_t id = tomato_sock_lookup_result((intptr_t)&lookup);
        assert(id > 0 && lookup.result == NULL);
        address_ids[side][i] = id;
        assert(tomato_sock_addr_count(id) == 1);
    }
    meet();
    for (int i = 0; i < 8; i++) {
        int64_t id = address_ids[1 - side][i];
        assert(tomato_sock_addr_family(id, 0) == 4);
        assert(tomato_sock_addr_port(id, 0) == 8000 + 10 * (1 - side) + i);
        tomato_sock_resolve_free(id);
        assert(tomato_sock_addr_count(id) == 0);
    }
    pthread_mutex_destroy(&lookup.lock);
}

/* Publication happens before pthread_create. Both islands later release edges to
 * the same graph, some through ordinary destruction and some through trial deletion. */
static Node *published;
/* Same fixed prefix as native generated frames. The sentinels catch a flags
 * operation hitting the collector header or the aligned result by mistake. */
static struct {
    Hdr h;
    int64_t scalars[9];
    void *pointers[3];
    int64_t flags;
    void *trace, *export;
    unsigned char result[16];
} flag_frame = {.h = {.rc = 1, .type = 2}, .result = {97}};

static void shared_edges(void) {
    for (int i = 0; i < 64; i++) {
        tomato_retain(published);
        tomato_release(published);
        tomato_retain(published->text);
        tomato_release_flat(published->text);
    }
    Node *cycle = tomato_alloc(sizeof *cycle, 2);
    cycle->child = cycle;
    tomato_retain(cycle);
    cycle->text = published->text;
    tomato_retain(cycle->text);
    tomato_release(cycle);
    tomato_collect_cycles();
}

static void collect_together(void) {
    for (int round = 0; round < 32; round++) {
        meet();
        shared_edges();
        for (int i = 0; i < 64; i++) queue_cycle();
        while (1) {
            Node *n = tomato_q_pop();
            if (!n) break;
            tomato_release(n);
        }
        tomato_collect_cycles();
    }
}

static void *drain_on_worker(void *arg) {
    uintptr_t here = (uintptr_t)__builtin_frame_address(0);
    stack_t alt;
    assert(!stack_top && bind_stack_guard());
    assert(here > stack_low && here < stack_top);
    assert(sigaltstack(NULL, &alt) == 0 && !(alt.ss_flags & SS_DISABLE));
    assert(!current_island);
    current_island = arg;
    assert(tomato_sock_err_kind() == SK_NONE && current_island->trace_count == 0);
    sk_fail(SK_RESET, "worker");
    tomato_trace("worker", 31);
    drain_cycle();
    assert(current_island->text_index[0].s);
    tomato_str_index_free();
    for (int i = 0; i < 8192; i++) {
        tomato_task_retrieved(&flag_frame);
        tomato_task_inline(&flag_frame);
    }
    collect_together();
    check_addresses(1);
    return NULL;
}

/* A private handle embedded twice in one graph keeps one identity. The
 * owner and the reactor access different frames while a reader is waiting. */
static void check_embedded_handle(void) {
    WorkerJob owner = {.island = ISLAND_INIT};
    owner.island.job = &owner;
    current_island = &owner.island;
    WorkerFrame *source = tomato_alloc(sizeof *source + 8, 3);
    Handles *graph = tomato_alloc(sizeof *graph, 4);
    tomato_retain(source);
    graph->first = graph->second = source;     /* the graph owns both references */
    tomato_promote(graph);
    WorkerFrame *view = graph->first;
    assert(is_shared(&graph->h) && is_handle_view(view) && graph->second == view);
    assert(tomato_task_local(view) == source && !is_shared(&source->h));
    assert(!owner.exports->next && owner.exports->endpoint != source);

    current_island = &main_island;
    assert(tomato_task_local(view) == view);
    WorkerFrame *waiter = tomato_alloc(sizeof *waiter + 8, 3);
    tomato_task_wait(view, waiter);
    assert(waiter->awaiting == (intptr_t)owner.exports->endpoint);
    current_island = &owner.island;
    assert(!source->waiters);
    source->status = 1;
    *(int64_t *)source->payload = 37;
    publish_export(owner.exports);
    assert(tomato_task_status(view) == 1 && *(int64_t *)view->payload == 37);
    current_island = &main_island;
    service_exports(&owner.exports);
    assert(!waiter->awaiting && tomato_q_pop() == waiter);
    tomato_release(waiter);
    tomato_release(waiter);

    assert(pipe(worker_events) == 0);
    /* Only a local cycle keeps these outside references. Its destruction
     * must drop the graph and the direct alias before retiring the export. */
    List *cycle = tomato_list_new(6);
    tomato_retain(cycle);
    *(List **)tomato_list_push(cycle, 8) = cycle;
    *(Handles **)tomato_list_push(cycle, 8) = graph;
    tomato_retain(view);
    *(WorkerFrame **)tomato_list_push(cycle, 8) = view;
    tomato_collect_cycles();
    assert(!exports_changed && tomato_task_status(view) == 1);
    tomato_release(cycle);
    tomato_collect_cycles();
    assert(exports_changed);
    worker_completions();
    service_exports(&owner.exports);
    assert(!owner.exports);
    close(worker_events[0]);
    close(worker_events[1]);
    worker_events[0] = worker_events[1] = -1;
    current_island = &owner.island;
    tomato_collect_cycles();
    free(owner.island.gc.roots);
    free(owner.island.gc.garbage);
    free(owner.island.gc.stack);
    current_island = &main_island;
    tomato_collect_cycles();
}

/* The reactor mirrors the local leaf's current wait. Removing a wait must
 * retire its public edge, even when the same leaf immediately waits again. */
static void check_cycle_delivery(void) {
    WorkerJob owner = {.island = ISLAND_INIT};
    owner.island.job = &owner;
    WorkerFrame *public = tomato_alloc(sizeof *public + 8, 3);
    WorkerFrame *remote = tomato_alloc(sizeof *remote + 8, 3);
    current_island = &owner.island;
    WorkerFrame *leaf = tomato_alloc(sizeof *leaf + 8, 3);
    WorkerFrame *local = tomato_alloc(sizeof *local + 8, 3);
    NestedTask child = {.local = local, .remote = remote};
    owner.children = &child;
    tomato_task_wait(local, leaf);
    current_island = &main_island;
    worker_route_dependency(&owner, leaf, public);
    assert(public->awaiting == (intptr_t)remote);

    current_island = &owner.island;
    tomato_task_cancel(leaf);
    assert(tomato_q_pop() == leaf && tomato_task_cancelled(leaf));
    tomato_release(leaf);          /* queue reference */
    current_island = &main_island;
    worker_route_dependency(&owner, leaf, public);
    assert(!public->awaiting);
    worker_dependency(remote, public);
    for (int cancel = 0; cancel <= 1; cancel++) {
        current_island = &owner.island;
        tomato_task_wait(local, leaf);
        current_island = &main_island;
        worker_route_dependency(&owner, leaf, public);
        assert(!public->awaiting && !leaf->awaiting);
        current_island = &owner.island;
        assert(tomato_q_pop() == leaf && task_has(leaf, F_WAIT_CYCLE));
        if (cancel) tomato_task_cancel(leaf);
        assert(tomato_task_cancelled(leaf) == cancel);
        assert(tomato_task_wait_rejected(leaf) == !cancel);
        assert(!tomato_task_wait_rejected(leaf) && !tomato_task_cycle(local, leaf));
        tomato_release(leaf);
    }
    tomato_release(local);
    tomato_release(leaf);
    tomato_collect_cycles();
    free(owner.island.ready.items);
    free(owner.island.gc.roots);
    free(owner.island.gc.stack);
    free(owner.island.gc.garbage);
    current_island = &main_island;
    worker_dependency(remote, NULL);
    tomato_release(remote);
    tomato_release(public);
    tomato_collect_cycles();
    assert(!live_objects);
}

static void *pulse_event(void *arg) {
    WorkerJob owner = {.island = ISLAND_INIT};
    owner.island.job = &owner;
    current_island = &owner.island;
    tomato_event_update(arg, 1);
    tomato_event_update(arg, 0);
    return NULL;
}

/* The worker pulses and clears the event while the reactor has two waiting
 * frames and a private island has suspended but not yet sent its ticket. */
static void check_event_pulse(void) {
    worker_limit = 1;
    NativeEvent *event = tomato_alloc(sizeof *event, 0);
    tomato_promote(event);
    assert(pipe(worker_events) == 0);
    WorkerFrame *first = tomato_alloc(sizeof *first + 8, 3);
    WorkerFrame *second = tomato_alloc(sizeof *second + 8, 3);
    assert(tomato_event_wait(first, event));
    assert(tomato_event_wait(second, event));
    WorkerJob owner = {.island = ISLAND_INIT};
    owner.island.job = &owner;
    current_island = &owner.island;
    WorkerFrame *leaf = tomato_alloc(sizeof *leaf + 8, 3);
    assert(tomato_event_wait(leaf, event));
    WorkerWait *wait = owner.waits;

    current_island = &main_island;
    pthread_t setter;
    assert(pthread_create(&setter, NULL, pulse_event, event) == 0);
    assert(pthread_join(setter, NULL) == 0);
    assert(!tomato_event_is_set(event));
    worker_completions();
    assert(tomato_q_pop() == first && tomato_q_pop() == second && !tomato_q_pop());
    tomato_release(first);
    tomato_release(second);
    worker_register_wait(wait);
    assert(!tomato_q_pop() && wait->delivered && !event_head);
    tomato_release(wait->ticket);
    current_island = &owner.island;
    tomato_release(wait->event);
    tomato_release(wait->leaf);
    free(wait);
    tomato_release(leaf);
    tomato_collect_cycles();
    free(owner.island.gc.roots);
    free(owner.island.gc.stack);
    free(owner.island.gc.garbage);
    current_island = &main_island;

    assert(tomato_event_wait(first, event));
    tomato_task_cancel(first);
    tomato_event_update(event, 1);
    assert(tomato_q_pop() == first && !tomato_q_pop() && !event_head);
    assert(tomato_task_cancelled(first) && !tomato_event_wait(second, event));
    tomato_release(first);
    tomato_release(first);
    tomato_release(second);
    tomato_release(event);
    close(worker_events[0]);
    close(worker_events[1]);
    worker_events[0] = worker_events[1] = -1;
    worker_limit = 0;
    tomato_collect_cycles();
}

/* A detached waiter survives as long as another task can set the Event.
 * The generated hidden receiver slot is an actual edge back to the Event. */
static void check_event_collection(void) {
    worker_limit = 1;
    for (int retain_event = 0; retain_event < 2; retain_event++) {
        NativeEvent *event = tomato_alloc(sizeof *event, 0);
        tomato_promote(event);
        WorkerFrame *frame = tomato_alloc(sizeof *frame + 8, 5);
        *(void **)frame->payload = event;
        tomato_retain(event);
        assert(tomato_event_wait(frame, event));
        tomato_release(frame);
        if (!retain_event) tomato_release(event);
        tomato_collect_cycles();
        assert(!tomato_q_pop());
        if (retain_event) {
            assert(event_head && event_head->frame == frame);
            tomato_event_update(event, 1);
            assert(tomato_q_pop() == frame);
            tomato_release(frame);
            tomato_release(event);
        }
        tomato_collect_cycles();
        assert(!event_head && !event_registrations && live_objects == 0);
    }
    worker_limit = 0;
}

/* A real worker posts its turn and goes idle with the root suspended. The
 * reactor has set up the ticket when the program reaches quiescence. */
static int cancel_event_turn;

static void park_worker_on_event(void *value) {
    WorkerFrame *leaf = value;
    if (leaf->state++) {
        assert(tomato_task_cancelled(leaf) == cancel_event_turn);
        tomato_release(*(void **)leaf->payload);
        *(void **)leaf->payload = NULL;
        leaf->status = 1;
        return;
    }
    if (cancel_event_turn) {
        meet();
        meet();
    }
    assert(tomato_event_wait(leaf, *(void **)leaf->payload));
}

static void check_worker_event_lifetime(int keep_event, int shutdown) {
    worker_limit = 1;
    assert(worker_add());
    WorkerFrame *handle = tomato_alloc(sizeof *handle + 8, 5);
    handle->resume = park_worker_on_event;
    NativeEvent *event = tomato_alloc(sizeof *event, 0);
    *(void **)handle->payload = event;
    tomato_retain(handle);
    if (keep_event) tomato_retain(event);
    worker_start(handle, sizeof *handle + 8, 8, NULL);
    while (worker_busy) {
        assert(tomato_sched_idle());
        assert(!tomato_q_pop());
    }
    tomato_collect_cycles();
    assert(!tomato_q_pop() && active_jobs && active_jobs->parked && event_head);
    assert(tomato_sched_idle() == 0);
    if (!shutdown) {
        tomato_release(handle);
        tomato_collect_cycles();
        assert(!tomato_q_pop());
        if (keep_event) {
            assert(active_jobs && active_jobs->parked && event_head);
            tomato_event_update(event, 1);
            assert(!tomato_q_pop());
            while (worker_busy) {
                assert(tomato_sched_idle());
                assert(!tomato_q_pop());
            }
            tomato_release(event);
        }
        assert(!active_jobs && !event_head);
    }
    tomato_workers_end();
    if (shutdown) tomato_release(handle);
    tomato_collect_cycles();
    assert(!workers && !active_jobs && !worker_active && !worker_busy);
    assert(!event_head && worker_events[0] == -1 && live_objects == 0);
}

/* Cancel while the worker owns the root, before it hands the Event wait to
 * the reactor. No ticket or second resume may survive that handoff. */
static void check_event_inflight_cancel(void) {
    worker_limit = 1;
    assert(worker_add());
    WorkerFrame *handle = tomato_alloc(sizeof *handle + 8, 5);
    *(void **)handle->payload = tomato_alloc(sizeof(NativeEvent), 0);
    handle->resume = park_worker_on_event;
    cancel_event_turn = 1;
    tomato_retain(handle);
    worker_start(handle, sizeof *handle + 8, 8, NULL);
    meet();
    tomato_task_cancel(handle);
    meet();
    while (worker_busy) {
        assert(tomato_sched_idle());
        assert(!tomato_q_pop());
    }
    cancel_event_turn = 0;
    assert(handle->status == 1 && !event_head && !active_jobs);
    tomato_release(handle);
    tomato_workers_end();
    tomato_collect_cycles();
    assert(live_objects == 0);
}

static NativeSemaphore *semaphore(void) {
    NativeSemaphore *s = tomato_alloc(sizeof *s, 7);
    s->limit = int_mk_small(1);
    s->held = s->reserved = int_mk_small(0);
    s->pending = tomato_list_new(6);
    return s;
}

static int try_permit(NativeSemaphore *s) {
    return !tomato_sem_locked(s) && tomato_sem_try(s);
}

static NativeEvent *permit_signal(void) {
    NativeEvent *signal = tomato_alloc(sizeof *signal, 8);
    signal->waiters = tomato_list_new(6);
    return signal;
}

/* The first waiter is cancelled before release, the second after its grant.
 * Neither a later acquire nor an extra release can consume that reservation. */
static void check_semaphore_fifo(int multiple) {
    worker_limit = multiple;
    NativeSemaphore *s = semaphore();
    Str *huge = tomato_str_from_cstr("100000000000000000000000000000000000000000");
    int64_t limit = tomato_int_parse(huge);
    tomato_sem_limit(s, limit);
    assert(!int_is_small(s->limit) && s->limit != limit && !tomato_int_cmp(s->limit, limit));
    tomato_int_free(limit);
    tomato_release(huge);
    tomato_sem_limit(s, int_mk_small(1));
    if (multiple) tomato_promote(s);
    assert(try_permit(s));
    NativeEvent *signals[3];
    WorkerFrame *frames[3];
    for (int i = 0; i < 3; i++) {
        signals[i] = permit_signal();
        frames[i] = tomato_alloc(sizeof(WorkerFrame) + 8, 3);
        assert(!tomato_sem_join(s, signals[i]));
        assert(tomato_permit_wait(frames[i], signals[i]));
        assert(is_shared(&signals[i]->h) == multiple);
    }
    tomato_task_cancel(frames[0]);
    assert(tomato_sem_release(s));
    assert(!tomato_event_is_set(signals[0]) && tomato_event_is_set(signals[1]));
    assert(!tomato_event_is_set(signals[2]) && !try_permit(s) && !tomato_sem_release(s));
    tomato_task_cancel(frames[1]);
    for (int i = 0; i < 3; i++) {
        assert(tomato_q_pop() == frames[i]);
        tomato_event_leave(frames[i], signals[i]);
        if (i < 2) {
            assert(tomato_task_cancelled(frames[i]));
            tomato_sem_cancel(s, signals[i]);
            assert(!try_permit(s));
        } else {
            assert(tomato_event_is_set(signals[i]) && !tomato_task_cancelled(frames[i]));
            tomato_sem_claim(s);
            assert(tomato_sem_release(s));
        }
        tomato_release(frames[i]);
        tomato_release(frames[i]);
        tomato_release(signals[i]);
    }
    assert(!tomato_q_pop() && !tomato_sem_locked(s) && !tomato_sem_release(s));
    tomato_release(s);
    tomato_collect_cycles();
    assert(!live_objects && !live_bigs);
    worker_limit = 0;
}

/* The releasing island can grant a reservation before its owner reaches
 * the registration call. Keep the cancellation point at that acquire. */
static void check_early_permit_grant(void) {
    worker_limit = 1;
    NativeSemaphore *s = semaphore();
    tomato_promote(s);
    NativeEvent *signal = permit_signal();
    WorkerFrame *waiter = tomato_alloc(sizeof *waiter + 8, 3);
    assert(try_permit(s) && !tomato_sem_join(s, signal));
    assert(tomato_sem_release(s) && !try_permit(s));
    assert(tomato_permit_wait(waiter, signal));
    tomato_task_cancel(waiter);
    assert(tomato_q_pop() == waiter && !tomato_q_pop());
    tomato_event_leave(waiter, signal);
    assert(tomato_task_cancelled(waiter));
    tomato_sem_cancel(s, signal);
    assert(!tomato_sem_locked(s) && !tomato_sem_release(s));
    tomato_release(waiter);
    tomato_release(waiter);
    tomato_release(signal);
    tomato_release(s);
    tomato_collect_cycles();
    assert(!event_head && !live_objects && !live_bigs);
    worker_limit = 0;
}

static int permit_cancellations;  /* read by the reactor after the worker posts its completed turn */

static void park_worker_on_permit(void *value) {
    WorkerFrame *leaf = value;
    void **slots = (void **)leaf->payload;
    NativeSemaphore *s = slots[0];
    if (!leaf->state++) {
        NativeEvent *signal = slots[1] = permit_signal();
        assert(!tomato_sem_join(s, signal) && tomato_permit_wait(leaf, signal));
        return;
    }
    tomato_event_leave(leaf, slots[1]);
    if (tomato_task_cancelled(leaf)) {
        tomato_sem_cancel(s, slots[1]);
        permit_cancellations++;
    } else {
        tomato_sem_claim(s);
        assert(tomato_sem_release(s));
    }
    tomato_release(slots[0]);
    tomato_release(slots[1]);
    slots[0] = slots[1] = NULL;
    leaf->status = 1;
}

static void check_semaphore_lifetime(int reachable) {
    worker_limit = 1;
    assert(worker_add());
    WorkerFrame *handle = tomato_alloc(sizeof *handle + 16, 9);
    handle->resume = park_worker_on_permit;
    NativeSemaphore *s = semaphore();
    assert(try_permit(s));
    *(void **)handle->payload = s;
    if (reachable) tomato_retain(s);
    worker_start(handle, sizeof *handle + 16, 8, NULL);
    while (worker_busy) {
        assert(tomato_sched_idle());
        assert(!tomato_q_pop());
    }
    tomato_collect_cycles();
    assert(!tomato_q_pop());
    if (reachable) {
        assert(active_jobs && event_head && s->pending->len == 1);
        assert(tomato_sem_release(s));
        assert(!tomato_q_pop());
        while (worker_busy) {
            assert(tomato_sched_idle());
            assert(!tomato_q_pop());
        }
        assert(!tomato_sem_locked(s) && !tomato_sem_release(s));
        tomato_release(s);
    }
    assert(!active_jobs && !event_head);
    tomato_workers_end();
    tomato_collect_cycles();
    assert(!live_objects && !live_bigs);
}

/* Cancel the private acquire on either side of release without taking a
 * reactor step in between. Its reservation must go to the next queued frame. */
static void check_private_permit_cancel(int granted_first) {
    worker_limit = 1;
    assert(worker_add());
    NativeSemaphore *s = semaphore();
    assert(try_permit(s));
    WorkerFrame *handle = tomato_alloc(sizeof *handle + 16, 9);
    handle->resume = park_worker_on_permit;
    tomato_retain(s);
    tomato_retain(handle);
    *(void **)handle->payload = s;
    worker_start(handle, sizeof *handle + 16, 8, NULL);
    while (worker_busy) {
        assert(tomato_sched_idle());
        assert(!tomato_q_pop());
    }
    assert(active_jobs && active_jobs->parked && event_head && s->pending->len == 1);
    NativeEvent *next = permit_signal();
    WorkerFrame *waiter = tomato_alloc(sizeof *waiter + 8, 3);
    assert(!tomato_sem_join(s, next) && tomato_permit_wait(waiter, next));
    if (!granted_first) tomato_task_cancel(handle);
    assert(tomato_sem_release(s));
    if (granted_first) tomato_task_cancel(handle);
    assert(!try_permit(s) && !tomato_sem_release(s));
    assert(tomato_event_is_set(next) == !granted_first);
    int received = 0;
    while (active_jobs || !received) {
        void *ready = tomato_q_pop();
        if (ready) {
            assert(ready == waiter && !received);
            tomato_event_leave(waiter, next);
            tomato_sem_claim(s);
            tomato_release(ready);
            received = 1;
        } else if (worker_busy) tomato_sched_idle();
    }
    assert(handle->status && permit_cancellations == 1);
    permit_cancellations = 0;
    assert(tomato_sem_release(s) && !tomato_sem_locked(s) && !tomato_sem_release(s));
    tomato_release(next);
    tomato_release(waiter);
    tomato_release(handle);
    tomato_release(s);
    tomato_workers_end();
    tomato_collect_cycles();
    assert(!event_head && !live_objects && !live_bigs);
}

/* Exercise the two lock release errors and the public waiting count in
 * the interval after cancellation and before the cancelled leaf resumes. */
static void check_lock_reservation(int multiple) {
    worker_limit = multiple;
    NativeSemaphore *s = semaphore();
    List *cell = tomato_list_new(10);
    *(int64_t *)tomato_list_push(cell, 8) = int_mk_small(0);
    NativeLock *lock = tomato_alloc(sizeof *lock, 11);
    lock->permits = s;
    lock->taken_at = cell;
    if (multiple) tomato_promote(lock);
    assert(tomato_lock_release(lock) == int_mk_small(1));
    assert(tomato_lock_try(lock, int_mk_small(19)));
    WorkerFrame *frames[3];
    NativeEvent *signals[3];
    for (int i = 0; i < 3; i++) {
        frames[i] = tomato_alloc(sizeof(WorkerFrame) + 8, 3);
        signals[i] = permit_signal();
        assert(!tomato_lock_join(lock, signals[i], int_mk_small(23 + i)));
        assert(tomato_lock_signal_wait(frames[i], signals[i], cell, int_mk_small(23 + i)));
    }
    assert(main_island.lock_count == 3 && main_island.lock_waits[1].site == 24);
    tomato_task_cancel(frames[0]);
    assert(tomato_lock_waiting(lock) == int_mk_small(3));
    assert(tomato_lock_release(lock) == int_mk_small(0));
    assert(tomato_lock_release(lock) == int_mk_small(2));
    assert(!tomato_lock_try(lock, int_mk_small(77)));
    assert(tomato_lock_waiting(lock) == int_mk_small(1));
    tomato_task_cancel(frames[1]);
    for (int i = 0; i < 3; i++) {
        assert(tomato_q_pop() == frames[i]);
        tomato_event_leave(frames[i], signals[i]);
        if (i < 2) {
            assert(tomato_task_cancelled(frames[i]));
            tomato_sem_cancel(s, signals[i]);
        } else {
            assert(!tomato_task_cancelled(frames[i]));
            tomato_lock_claim(lock, int_mk_small(25));
        }
        tomato_release(frames[i]);
        tomato_release(frames[i]);
        tomato_release(signals[i]);
    }
    assert(!main_island.lock_count && tomato_lock_waiting(lock) == int_mk_small(0));
    assert(LIST_SLOT(cell, 0, int64_t) == int_mk_small(25));
    assert(tomato_lock_release(lock) == int_mk_small(0) && !tomato_sem_locked(s));
    tomato_release(lock);
    tomato_collect_cycles();
    assert(!live_objects && !live_bigs);
    worker_limit = 0;
}

static NativeQueue *test_queue(int64_t capacity, int item_list_type) {
    NativeQueue *q = tomato_alloc(sizeof *q, 12);
    q->front = tomato_list_new(item_list_type);
    q->back = tomato_list_new(item_list_type);
    q->getters = tomato_list_new(6);
    q->putters = tomato_list_new(6);
    q->get_claims = tomato_list_new(6);
    q->put_claims = tomato_list_new(6);
    tomato_queue_set_limit(q, int_mk_small(capacity));
    return q;
}

static NativeQueue *int_queue(int64_t capacity) { return test_queue(capacity, 10); }

/* Make a buffered item whose frozen field (or completed task result) points
 * back to its Queue. Both the source and the exported result own the box. */
static void put_queue_backedge(NativeQueue *q, int task_item) {
    Node *box = tomato_alloc(sizeof *box, 2);
    tomato_retain(q);
    box->child = (Node *)q;
    void *item = box;
    if (task_item) {
        WorkerFrame *source = tomato_alloc(sizeof *source + 8, 5);
        *(Node **)source->payload = box;
        source->status = 1;
        item = source;
    }
    NativeEvent *signal = permit_signal();
    assert(tomato_queue_join(q, signal, 1));
    tomato_queue_put(q, signal, &item, 8, 1);
    tomato_release(signal);
}

static void buffer_private_handle(void *frame) {
    WorkerFrame *h = frame;
    assert(running_island()->job);
    NativeQueue *q = *(NativeQueue **)h->payload;
    put_queue_backedge(q, 1);
    tomato_release(q);
    *(NativeQueue **)h->payload = NULL;
    h->status = 1;
}

static void check_queue_backedge(int task_item, int prefilled, int private_owner) {
    worker_limit = 1;
    assert(worker_add());
    NativeQueue *q = test_queue(1, 6);
    if (private_owner) {
        WorkerFrame *producer = tomato_alloc(sizeof *producer + 8, 5);
        tomato_retain(q);
        *(NativeQueue **)producer->payload = q;
        producer->resume = buffer_private_handle;
        worker_start(producer, sizeof *producer + 8, 8, NULL);
        while (worker_busy) {
            assert(tomato_sched_idle());
            assert(!tomato_q_pop());
        }
    } else {
        if (!prefilled) tomato_promote(q);
        put_queue_backedge(q, task_item);
        if (prefilled) tomato_promote(q);
    }
    Hdr *item = LIST_SLOT(q->back, 0, Hdr *);
    assert(is_shared(item) && is_handle_view(item) == task_item);
    tomato_retain(item);    /* the outside reader keeps the entire cycle alive */
    tomato_release(q);
    tomato_collect_cycles();
    assert(!tomato_q_pop() && queue_size(q) == 1 && LIST_SLOT(q->back, 0, Hdr *) == item);
    Node *box = task_item ? *(Node **)((WorkerFrame *)item)->payload : (Node *)item;
    assert(box->child == (Node *)q);
    tomato_release(item);
    tomato_collect_cycles();
    assert(!tomato_q_pop());   /* remove the now unreachable payload */
    assert(!tomato_q_pop());   /* service its last-reader notification */
    assert(!worker_exports && !active_jobs && !queue_buffer_count && !live_objects);
    tomato_workers_end();
    tomato_collect_cycles();
    assert(!live_objects && !live_bigs);
}

static void put_number(NativeQueue *q, int64_t n) {
    NativeEvent *signal = permit_signal();
    assert(tomato_queue_join(q, signal, 1));
    int64_t word = int_mk_small(n);
    tomato_queue_put(q, signal, &word, 8, 0);
    tomato_release(signal);
}

static int64_t take_number(NativeQueue *q, NativeEvent *claim) {
    int64_t word;
    tomato_queue_get(q, claim, &word, 8);
    return int_small_val(word);
}

/* Claim in reverse resume order, with waiting puts on the bounded side.
 * A cancellation on either side forwards its reservation to the oldest waiter. */
static void check_queue_fifo(int multiple) {
    worker_limit = multiple;
    NativeQueue *q = int_queue(2);
    if (multiple) tomato_promote(q);
    NativeEvent *read[4], *write[3];
    for (int i = 0; i < 4; i++) {
        read[i] = permit_signal();
        assert(!tomato_queue_join(q, read[i], 0));
        assert(is_shared(&read[i]->h) == multiple);
    }
    tomato_queue_cancel(q, read[1], 0);
    put_number(q, 11);
    put_number(q, 22);
    assert(tomato_queue_full(q) && tomato_event_is_set(read[0]) && tomato_event_is_set(read[2]));
    for (int i = 0; i < 3; i++) {
        write[i] = permit_signal();
        assert(!tomato_queue_join(q, write[i], 1));
    }
    /* The oldest cancels while the second promise is still outstanding. */
    tomato_queue_cancel(q, read[0], 0);
    assert(tomato_event_is_set(read[3]));
    assert(take_number(q, read[2]) == 22);
    assert(tomato_event_is_set(write[0]) && !tomato_event_is_set(write[1]));
    tomato_queue_cancel(q, write[0], 1);
    assert(tomato_event_is_set(write[1]) && !tomato_event_is_set(write[2]));
    assert(take_number(q, read[3]) == 11);
    assert(tomato_event_is_set(write[2]));
    assert(tomato_queue_size(q) == int_mk_small(0));
    int64_t number = int_mk_small(33);
    tomato_queue_put(q, write[1], &number, 8, 0);
    tomato_queue_cancel(q, write[2], 1);
    put_number(q, 44);
    assert(tomato_queue_full(q));
    for (int i = 0; i < 4; i++) tomato_release(read[i]);
    for (int i = 0; i < 3; i++) tomato_release(write[i]);
    tomato_release(q);
    tomato_collect_cycles();
    assert(!live_objects && !live_bigs);
    worker_limit = 0;
}

static int64_t get_number(NativeQueue *q) {
    NativeEvent *signal = permit_signal();
    assert(tomato_queue_join(q, signal, 0));
    int64_t number = take_number(q, signal);
    tomato_release(signal);
    return number;
}

static void park_queue_waiter(void *value, int put) {
    WorkerFrame *leaf = value;
    void **slots = (void **)leaf->payload;
    NativeQueue *q = slots[0];
    if (!leaf->state++) {
        NativeEvent *signal = slots[1] = permit_signal();
        assert(!tomato_queue_join(q, signal, put) && tomato_permit_wait(leaf, signal));
        return;
    }
    tomato_event_leave(leaf, slots[1]);
    if (tomato_task_cancelled(leaf)) tomato_queue_cancel(q, slots[1], put);
    else if (put) {
        int64_t word = int_mk_small(99);
        tomato_queue_put(q, slots[1], &word, 8, 0);
    }
    else assert(take_number(q, slots[1]) == 42);
    tomato_release(q);
    tomato_release(slots[1]);
    slots[0] = slots[1] = NULL;
    leaf->status = 1;
}

static void park_queue_reader(void *value) { park_queue_waiter(value, 0); }
static void park_queue_writer(void *value) { park_queue_waiter(value, 1); }

/* Stop the reactor between the two grants so cancellation is deterministic
 * both before readiness and after a specific item or place has been promised. */
static void check_private_queue_cancel(int put, int granted_first) {
    worker_limit = 1;
    assert(worker_add());
    NativeQueue *q = int_queue(1);
    if (put) put_number(q, 1);
    WorkerFrame *handle = tomato_alloc(sizeof *handle + 16, 9);
    handle->resume = put ? park_queue_writer : park_queue_reader;
    *(void **)handle->payload = q;
    tomato_retain(q);
    tomato_retain(handle);
    worker_start(handle, sizeof *handle + 16, 8, NULL);
    while (worker_busy) {
        assert(tomato_sched_idle());
        assert(!tomato_q_pop());
    }
    assert(event_head && active_jobs && active_jobs->parked);
    NativeEvent *next = permit_signal();
    WorkerFrame *waiter = tomato_alloc(sizeof *waiter + 8, 3);
    assert(!tomato_queue_join(q, next, put) && tomato_permit_wait(waiter, next));
    if (!granted_first) tomato_task_cancel(handle);
    if (put) assert(get_number(q) == 1);
    else put_number(q, 42);
    if (granted_first) tomato_task_cancel(handle);
    assert(tomato_event_is_set(next) == !granted_first);
    int received = 0;
    while (active_jobs || !received) {
        void *ready = tomato_q_pop();
        if (ready) {
            assert(ready == waiter && !received);
            tomato_event_leave(waiter, next);
            if (put) {
                int64_t word = int_mk_small(42);
                tomato_queue_put(q, next, &word, 8, 0);
            } else assert(take_number(q, next) == 42);
            tomato_release(ready);
            received = 1;
        } else if (worker_busy) tomato_sched_idle();
    }
    if (put) assert(get_number(q) == 42);
    assert(!queue_size(q) && handle->status);
    tomato_release(waiter);
    tomato_release(next);
    tomato_release(handle);
    tomato_release(q);
    tomato_workers_end();
    tomato_collect_cycles();
    assert(!event_head && !live_objects && !live_bigs);
}

static void check_queue_lifetime(int reachable) {
    worker_limit = 1;
    assert(worker_add());
    NativeQueue *q = int_queue(1);
    WorkerFrame *handle = tomato_alloc(sizeof *handle + 16, 9);
    *(void **)handle->payload = q;
    handle->resume = park_queue_reader;
    if (reachable) tomato_retain(q);
    worker_start(handle, sizeof *handle + 16, 8, NULL);
    while (worker_busy) {
        assert(tomato_sched_idle());
        assert(!tomato_q_pop());
    }
    tomato_collect_cycles();
    assert(!tomato_q_pop());
    if (reachable) {
        assert(event_head && active_jobs && q->getters->len == 1);
        put_number(q, 42);
        assert(!tomato_q_pop());
        while (worker_busy) {
            assert(tomato_sched_idle());
            assert(!tomato_q_pop());
        }
        assert(!queue_size(q));
        tomato_release(q);
    }
    assert(!active_jobs && !event_head);
    tomato_workers_end();
    tomato_collect_cycles();
    assert(!live_objects && !live_bigs);
}

typedef struct { SocketGuard guard; unsigned turns; } TestSocket;
typedef struct { TestSocket *first, *second; } SocketPair;

static void count_socket_turns(TestSocket *s) {
    for (unsigned i = 0; i < 512; i++) {
        void *outer = tomato_socket_enter(s);
        assert(outer == s && !tomato_socket_enter(s));
        s->turns++;
        tomato_socket_leave(outer);
    }
}

static void *compete_for_socket(void *arg) {
    SocketPair *s = arg;
    void *guard = tomato_socket_enter(s->second);
    meet(); /* both pthreads hold an independent socket */
    tomato_socket_leave(guard);
    count_socket_turns(s->first);
    return NULL;
}

static void check_socket_guard(void) {
    SocketPair s = {tomato_alloc(sizeof(TestSocket), 0), tomato_alloc(sizeof(TestSocket), 0)};
    assert(!tomato_socket_enter(s.first));
    tomato_promote(s.first);
    tomato_promote(s.second);
    void *outer = tomato_socket_enter(s.first);
    pthread_t competitor;
    assert(pthread_create(&competitor, NULL, compete_for_socket, &s) == 0);
    meet();
    tomato_socket_leave(outer);
    count_socket_turns(s.first);
    assert(!pthread_join(competitor, NULL) && s.first->turns == 1024);
    outer = tomato_socket_enter(s.first);
    tomato_release(s.first); /* the finishing resume clears its self slot */
    tomato_socket_leave(outer);
    tomato_release(s.second);
    assert(!live_objects);
}

static void *close_from_worker(void *arg) {
    WorkerJob owner = {.island = ISLAND_INIT};
    owner.island.job = &owner;
    current_island = &owner.island;
    tomato_sock_close(*(int *)arg);
    return NULL;
}

static void check_queued_close_alias(void) {
    int old[2], fresh[2];
    assert(socketpair(AF_UNIX, SOCK_STREAM, 0, old) == 0);
    assert(socketpair(AF_UNIX, SOCK_STREAM, 0, fresh) == 0);
    assert(pipe(worker_events) == 0);
    worker_request_close(old[0]);
    worker_request_close(old[0]);
    tomato_sock_close(old[0]);  /* a second wrapper closed it on the reactor */
    assert(dup2(fresh[0], old[0]) == old[0]);
    close(fresh[0]);
    assert(worker_completions());
    assert(write(old[0], "x", 1) == 1);
    char byte;
    assert(read(fresh[1], &byte, 1) == 1 && byte == 'x');
    close(old[0]);
    close(old[1]);
    close(fresh[1]);
    tomato_workers_end();
}

static void park_socket_reader(void *value) {
    WorkerFrame *frame = value;
    assert(!frame->state++);
    tomato_fd_wait(frame, *(int64_t *)frame->payload, 1);
}

/* End a pool with a reader still registered, already ready, or about to be
 * woken by a close on the completion pipe. No ticket may outlive its wait. */
static void check_socket_shutdown(int ready, int queued_close) {
    int pair[2];
    assert(socketpair(AF_UNIX, SOCK_STREAM, 0, pair) == 0);
    worker_limit = 1;
    assert(worker_add());
    WorkerFrame *handle = tomato_alloc(sizeof *handle + 8, 3);
    handle->resume = park_socket_reader;
    *(int64_t *)handle->payload = pair[0];
    worker_start(handle, sizeof *handle + 8, 8, NULL);
    while (!fd_n) {
        struct pollfd event = {worker_events[0], POLLIN, 0};
        assert(poll(&event, 1, 5000) == 1);
        worker_completions();
    }
    assert(active_jobs->parked && fd_n == 1);
    if (ready) {
        assert(write(pair[1], "x", 1) == 1 && fd_step() == 1);
    }
    if (queued_close) worker_request_close(pair[0]);
    tomato_workers_end();
    assert(!fd_n && !tomato_q_pop() && !pending_fd_waits);
    if (queued_close) assert(fcntl(pair[0], F_GETFD) < 0 && errno == EBADF);
    else close(pair[0]);
    close(pair[1]);
    tomato_collect_cycles();
    assert(!live_objects && !active_jobs);
}

/* One wait is already registered. The private leaf is still in flight when
 * close runs. A fresh reader on exactly the same fd must receive neither wake. */
static void check_worker_fd_close(int private_close, int cancel_leaf) {
    int old[2], fresh[2];
    assert(socketpair(AF_UNIX, SOCK_STREAM, 0, old) == 0);
    assert(socketpair(AF_UNIX, SOCK_STREAM, 0, fresh) == 0);
    assert(pipe(worker_events) == 0);
    WorkerFrame *reader = tomato_alloc(sizeof *reader + 8, 3);
    tomato_fd_wait(reader, old[0], 1);
    WorkerJob owner = {.island = ISLAND_INIT};
    owner.island.job = &owner;
    current_island = &owner.island;
    WorkerFrame *leaf = tomato_alloc(sizeof *leaf + 8, 3);
    tomato_fd_wait(leaf, old[0], 1);
    WorkerWait *wait = owner.waits;
    current_island = &main_island;
    if (private_close) {
        pthread_t closer;
        assert(pthread_create(&closer, NULL, close_from_worker, &old[0]) == 0);
        assert(pthread_join(closer, NULL) == 0);
        assert(fcntl(old[0], F_GETFD) >= 0 && fd_n == 1);
        assert(worker_completions());
    } else tomato_sock_close(old[0]);
    assert(fcntl(old[0], F_GETFD) < 0 && errno == EBADF);
    assert(tomato_q_pop() == reader && !tomato_q_pop() && fd_n == 0);
    tomato_release(reader);
    assert(dup2(fresh[0], old[0]) == old[0]);
    close(fresh[0]);
    tomato_fd_wait(reader, old[0], 1);
    if (cancel_leaf) worker_cancel_wait(wait);
    else worker_register_wait(wait);
    assert(!tomato_q_pop() && wait->delivered && !pending_fd_waits);
    assert(fd_n == 1 && !fd_step());
    assert(write(fresh[1], "x", 1) == 1 && fd_step() == 1);
    assert(tomato_q_pop() == reader && !tomato_q_pop());
    tomato_release(reader);
    tomato_release(reader);
    tomato_release(wait->ticket);
    current_island = &owner.island;
    tomato_release(wait->leaf);
    tomato_release(leaf);
    free(wait);
    tomato_collect_cycles();
    free(owner.island.gc.roots);
    free(owner.island.gc.stack);
    free(owner.island.gc.garbage);
    current_island = &main_island;
    close(old[0]);
    close(old[1]);
    close(fresh[1]);
    tomato_workers_end();
    tomato_collect_cycles();
    assert(!live_objects && !worker_closes);
}

/* The blocking worker owns C data. A private Tomato frame receives only the
 * numeric job handle and the reactor registers a distinct ticket for it. */
typedef struct { BlockingJob job; int gate[2]; } GatedJob;

static void run_gated_job(BlockingJob *job) {
    char byte;
    assert(read(((GatedJob *)job)->gate[0], &byte, 1) == 1);
}

static void finish_gated_job(BlockingJob *job) {
    assert(write(((GatedJob *)job)->gate[1], "x", 1) == 1);
}

static void dispose_gated_job(BlockingJob *job) {
    GatedJob *gated = (GatedJob *)job;
    close(gated->gate[0]);
    close(gated->gate[1]);
    free(gated);
}

static void wait_for_blocking_job(void *value) {
    WorkerFrame *leaf = value;
    assert(running_island()->job);
    if (!leaf->state++) {
        tomato_fd_wait(leaf, *(int64_t *)leaf->payload, 3);
        return;
    }
    *(int64_t *)leaf->payload = tomato_task_cancelled(leaf);
    leaf->status = 1;
}

static void check_worker_blocking_wait(int cancel, int shutdown) {
    worker_limit = 1;
    assert(worker_add() && blocking_start() == 0);
    GatedJob *gated = calloc(1, sizeof *gated);
    assert(gated && pipe(gated->gate) == 0);
    BlockingJob *job = &gated->job;
    job->owned = 1;
    job->run = run_gated_job;
    job->interrupt = finish_gated_job;
    job->dispose = dispose_gated_job;
    WorkerFrame *handle = tomato_alloc(sizeof *handle + 8, 3);
    *(int64_t *)handle->payload = blocking_handle(job);
    handle->resume = wait_for_blocking_job;
    blocking_submit(job);
    tomato_retain(handle);
    worker_start(handle, sizeof *handle + 8, 8, NULL);
    while (!blocking_waiting()) {
        assert(tomato_sched_idle());
        assert(!tomato_q_pop());
    }
    assert(active_jobs->parked && job->frame == active_jobs->waits->ticket);
    assert(job->frame != active_jobs->waits->leaf);
    if (shutdown) {
        tomato_workers_end();
        assert(!active_jobs && !tomato_q_pop() && !job->frame);
    } else {
        if (cancel) tomato_task_cancel(handle);
        else finish_gated_job(job);
        while (!handle->status) {
            if (!tomato_q_pop() && !handle->status) assert(tomato_sched_idle());
        }
        assert(*(int64_t *)handle->payload == cancel);
    }
    assert(!blocking_waiting() && blocking_cancelled(job) == (cancel || shutdown));
    /* A cancelled job can finish later than its caller. Drain its C result
     * before dropping the last job claim in this test. */
    while (!job->complete) {
        io_block(100);
        blocking_step();
    }
    blocking_release(job, 0);
    tomato_release(handle);
    if (!shutdown) tomato_workers_end();
    tomato_collect_cycles();
    assert(!active_jobs && !blocking_active && !live_objects);
}

/* Two submitters use one connection lane while the reactor retires completed jobs.
 * Alternate consuming a real result with relinquishing the claim before completion. */
static _Atomic int sql_submitters_done;
static void *submit_queries(void *arg) {
    Island island = ISLAND_INIT;
    current_island = &island;
    SqlConn *conn = arg;
    Str *query = tomato_str_from_cstr("SELECT 42");
    const unsigned char bindings[] = {0, 0, 0, 1, 0, 0, 0, 0};
    Str *params = bytes_new(bindings, sizeof bindings);
    for (int i = 0; i < 32; i++) {
        meet();
        int64_t id = tomato_sql_statement((intptr_t)conn, SQL_QUERY, query, params);
        assert(tomato_sql_submit(id) > 0);
        if (i % 2 == 0) {
            SqlJob *job = (SqlJob *)(intptr_t)id;
            int complete;
            do {
                blocking_enter();
                complete = job->job.complete;
                blocking_leave();
                if (!complete) sched_yield();
            } while (!complete);
            assert(tomato_sql_code(id) == SQL_OK && job->result_len && job->result[job->result_len - 1] == 42);
        }
        tomato_sql_release(id, i % 2 == 0);
        assert(!tomato_sql_transaction((intptr_t)conn));
    }
    tomato_release_flat(query);
    tomato_release_flat(params);
    sql_submitters_done++;
    return NULL;
}

static void check_sql_submission(void) {
    Str *path = tomato_str_from_cstr(":memory:"), *options = tomato_str_from_cstr("");
    int64_t opening = tomato_sql_open(path, 0, 100, options);
    tomato_release_flat(path);
    tomato_release_flat(options);
    assert(tomato_sql_submit(opening) > 0);
    while (!((SqlJob *)(intptr_t)opening)->job.complete) { io_block(20); blocking_step(); }
    assert(tomato_sql_code(opening) == SQL_OK);
    SqlConn *conn = (SqlConn *)(intptr_t)tomato_sql_connection(opening);
    tomato_sql_release(opening, 1);
    pthread_t first, second;
    assert(!pthread_create(&first, NULL, submit_queries, conn));
    assert(!pthread_create(&second, NULL, submit_queries, conn));
    while (sql_submitters_done != 2) {
        if (blocking_active) { io_block(10); blocking_step(); }
        else sched_yield();
    }
    assert(!pthread_join(first, NULL) && !pthread_join(second, NULL));
    tomato_sql_cleanup((intptr_t)conn, 1, 0);
    while (blocking_active) { io_block(20); blocking_step(); }
    for (size_t i = 0; i < blocking_handles_n; i++) assert(!blocking_handles[i]);
}

/* Leave both an undrained last-reader notification and an externally held
 * view at shutdown. A later final release must not target the closed pipe. */
static void check_export_shutdown(void) {
    worker_limit = 1;
    assert(worker_add());
    WorkerFrame *first = tomato_alloc(sizeof *first + 8, 3);
    WorkerFrame *last = tomato_alloc(sizeof *last + 8, 3);
    WorkerFrame *survives = export_handle(last);
    tomato_release(export_handle(first));
    assert(exports_changed && worker_exports);
    tomato_workers_end();
    assert(!exports_changed && !worker_exports && !survives->export);
    tomato_release(survives);
    tomato_collect_cycles();
    assert(live_objects == 0);
}

int main(void) {
    Island other = ISLAND_INIT;
    queue_cycle();
    current_island = &other;
    assert(!tomato_q_pop() && other.gc.roots_n == 0);
    queue_cycle();
    Str *s = tomato_str_from_cstr("sample");
    assert(chunk_index_of(s));
    tomato_release(s);                       /* only the island's index still owns it */
    current_island = &main_island;
    assert(!main_island.text_index[0].s);
    sk_fail(SK_REFUSED, "main");
    tomato_trace("main", 17);
    uintptr_t main_top = stack_top;
    published = tomato_alloc(sizeof *published, 2);
    published->text = tomato_str_from_cstr("shared text");
    tomato_retain(published);
    tomato_release(published);              /* a buffered root before it is published */
    assert(published->h.type & F_BUFFERED);
    int64_t roots = main_island.gc.roots_n;
    tomato_promote(published);
    tomato_promote(published);              /* repeat publication must not walk it again */
    assert(main_island.gc.roots_n == roots - 1);
    assert(!(published->h.type & F_BUFFERED) && is_shared(&published->h));
    assert(is_shared(&published->text->h));
    pthread_t worker;
    assert(pthread_create(&worker, NULL, drain_on_worker, &other) == 0);
    for (int i = 0; i < 8192; i++) {
        task_set(&flag_frame, F_CANCEL);
        assert(tomato_task_cancelled(&flag_frame));
        assert(!tomato_task_cancelled(&flag_frame));
    }
    drain_cycle();
    collect_together();
    check_addresses(0);
    assert(pthread_join(worker, NULL) == 0);
    assert(flag_frame.flags == (F_INLINE | F_RETRIEVED));
    assert(flag_frame.h.type == 2 && flag_frame.result[0] == 97);
    assert(main_top == stack_top);
    assert(tomato_sock_err_kind() == SK_REFUSED && strcmp(sk_text, "main") == 0);
    assert(current_island->trace_count == 1 && current_island->trace_lines[0] == 17);
    assert(main_island.gc.freed == 2081 && other.gc.freed == 2081);
    assert(published->h.rc == 1 && published->text->h.rc == 1);
    tomato_release(published);
    assert(live_objects == 0);
    check_embedded_handle();
    assert(live_objects == 0);
    check_cycle_delivery();
    check_event_pulse();
    check_event_collection();
    check_worker_event_lifetime(0, 0);
    check_worker_event_lifetime(1, 0);
    check_worker_event_lifetime(0, 1);
    check_event_inflight_cancel();
    check_semaphore_fifo(0);
    check_semaphore_fifo(1);
    check_semaphore_lifetime(0);
    check_semaphore_lifetime(1);
    check_early_permit_grant();
    check_private_permit_cancel(0);
    check_private_permit_cancel(1);
    check_lock_reservation(0);
    check_lock_reservation(1);
    for (int task_item = 0; task_item < 2; task_item++) {
        check_queue_backedge(task_item, 0, 0);
        check_queue_backedge(task_item, 1, 0);
    }
    check_queue_backedge(1, 0, 1);
    check_queue_fifo(0);
    check_queue_fifo(1);
    check_queue_lifetime(0);
    check_queue_lifetime(1);
    for (int put = 0; put < 2; put++) {
        check_private_queue_cancel(put, 0);
        check_private_queue_cancel(put, 1);
    }
    check_socket_guard();
    check_queued_close_alias();
    check_worker_fd_close(0, 0);
    check_worker_fd_close(1, 0);
    check_worker_fd_close(1, 1);
    check_socket_shutdown(0, 0);
    check_socket_shutdown(1, 0);
    check_socket_shutdown(0, 1);
    check_sql_submission();
    check_worker_blocking_wait(0, 0);
    check_worker_blocking_wait(1, 0);
    check_worker_blocking_wait(0, 1);
    check_export_shutdown();
    assert(live_objects == 0);
    free(other.ready.items);
    free(other.gc.roots);
    free(other.gc.stack);
    free(other.gc.garbage);
    return 0;
}
