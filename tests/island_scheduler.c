/* Link this runtime to the compiler's IR for island_scheduler.tom. A hook at
 * the first cancellation check runs inside each generated resume function.
 * Its rendezvous requires distinct pthreads even on a one-CPU test runner. */
#define TOMATO_THREADED 1
#define tomato_task_cancelled runtime_cancelled
#define tomato_task_yield runtime_yield
#define tomato_wake_waiters runtime_wake_waiters
#include "../runtime/tomato_rt.c"
#undef tomato_task_cancelled
#undef tomato_task_yield
#undef tomato_wake_waiters
#include <assert.h>

#ifdef __APPLE__
#define ASM_PREFIX "_"
#else
#define ASM_PREFIX ""
#endif
extern void db_count_resume(void *) __asm__(ASM_PREFIX "tomato.async.db_count.resume");
extern void read_virtual_constant_resume(void *) __asm__(ASM_PREFIX "tomato.async.read_virtual_constant.resume");
extern void db_borrow_resume(void *) __asm__(ASM_PREFIX "tomato.async.db_borrow.resume");
extern void db_close_resume(void *) __asm__(ASM_PREFIX "tomato.async.db_close.resume");
extern void accept_peer_resume(void *) __asm__(ASM_PREFIX "tomato.async.accept_peer.resume");
extern void handle_resume(void *) __asm__(ASM_PREFIX "tomato.async.handle.resume");
extern void read_line_resume(void *) __asm__(ASM_PREFIX "tomato.async.read_line.resume");
extern void receive_packet_resume(void *) __asm__(ASM_PREFIX "tomato.async.receive_packet.resume");
extern void event_handshake_resume(void *) __asm__(ASM_PREFIX "tomato.async.event_handshake.resume");
extern void check_queue_link_resume(void *) __asm__(ASM_PREFIX "tomato.async.check_queue_link.resume");
extern void queue_handshake_resume(void *) __asm__(ASM_PREFIX "tomato.async.queue_handshake.resume");
extern void lock_handshake_resume(void *) __asm__(ASM_PREFIX "tomato.async.lock_handshake.resume");
extern void timed_lock_resume(void *) __asm__(ASM_PREFIX "tomato.async.timed_lock.resume");
extern void semaphore_handshake_resume(void *) __asm__(ASM_PREFIX "tomato.async.semaphore_handshake.resume");
extern void private_cycle_resume(void *) __asm__(ASM_PREFIX "tomato.async.private_cycle.resume");
extern void private_graph_resume(void *) __asm__(ASM_PREFIX "tomato.async.private_graph.resume");
extern void inspect_graph_resume(void *) __asm__(ASM_PREFIX "tomato.async.inspect_graph.resume");
extern void read_failure_field_resume(void *) __asm__(ASM_PREFIX "tomato.async.read_failure_field.resume");
extern void private_forward_resume(void *) __asm__(ASM_PREFIX "tomato.async.private_forward.resume");
extern void private_consume_resume(void *) __asm__(ASM_PREFIX "tomato.async.private_consume.resume");
extern void private_producer_resume(void *) __asm__(ASM_PREFIX "tomato.async.private_producer.resume");
extern void nested_orphan_resume(void *) __asm__(ASM_PREFIX "tomato.async.nested_orphan.resume");
extern void nested_compute_resume(void *) __asm__(ASM_PREFIX "tomato.async.nested_compute.resume");
extern void nested_parallel_resume(void *) __asm__(ASM_PREFIX "tomato.async.nested_parallel.resume");
extern void nested_updates_resume(void *) __asm__(ASM_PREFIX "tomato.async.nested_updates.resume");
extern void nested_waits_resume(void *) __asm__(ASM_PREFIX "tomato.async.nested_waits.resume");
extern void nested_timer_resume(void *) __asm__(ASM_PREFIX "tomato.async.nested_timer.resume");
extern void nested_descriptor_resume(void *) __asm__(ASM_PREFIX "tomato.async.nested_descriptor.resume");
extern void nested_reader_resume(void *) __asm__(ASM_PREFIX "tomato.async.nested_reader.resume");
extern void nested_tail_resume(void *) __asm__(ASM_PREFIX "tomato.async.nested_tail.resume");
extern void detached_parent_resume(void *) __asm__(ASM_PREFIX "tomato.async.detached_parent.resume");
extern void release_nested_resume(void *) __asm__(ASM_PREFIX "tomato.async.release_nested.resume");
extern void abandon_handle_resume(void *) __asm__(ASM_PREFIX "tomato.async.abandon_handle.resume");
extern void consume_statuses_resume(void *) __asm__(ASM_PREFIX "tomato.async.consume_statuses.resume");
extern void read_handle_resume(void *) __asm__(ASM_PREFIX "tomato.async.read_handle.resume");
extern void read_owner_error_resume(void *) __asm__(ASM_PREFIX "tomato.async.read_owner_error.resume");
extern void cancel_reader_resume(void *) __asm__(ASM_PREFIX "tomato.async.cancel_reader.resume");
extern void release_owner_resume(void *) __asm__(ASM_PREFIX "tomato.async.release_owner.resume");
extern void apply_callback_resume(void *) __asm__(ASM_PREFIX "tomato.async.apply_callback.resume");
extern void receiver_probe_resume(void *) __asm__(ASM_PREFIX "tomato.async.receiver_probe.resume");
extern void cell_probe_resume(void *) __asm__(ASM_PREFIX "tomato.async.cell_probe.resume");
extern void method_label_resume(void *) __asm__(ASM_PREFIX "tomato.async.method_label.resume");
extern void compute_resume(void *) __asm__(ASM_PREFIX "tomato.async.compute.resume");
extern void fail_detail_resume(void *) __asm__(ASM_PREFIX "tomato.async.fail_detail.resume");
extern void read_record_resume(void *) __asm__(ASM_PREFIX "tomato.async.read_record.resume");
extern Hdr *constant_record __asm__(ASM_PREFIX "cv.RECORD");
extern Hdr *starter_text __asm__(ASM_PREFIX "cv.STARTER_TEXT");
extern Hdr *constant_indices __asm__(ASM_PREFIX "cv.INDICES");
extern void read_computed_resume(void *) __asm__(ASM_PREFIX "tomato.async.read_computed.resume");
extern void describe_resume(void *) __asm__(ASM_PREFIX "tomato.async.describe.resume");
extern void paused_text_resume(void *) __asm__(ASM_PREFIX "tomato.async.paused_text.resume");
extern void after_pause_resume(void *) __asm__(ASM_PREFIX "tomato.async.after_pause.resume");
extern void cancel_leaf_resume(void *) __asm__(ASM_PREFIX "tomato.async.cancel_leaf.resume");
extern void cancel_child_resume(void *) __asm__(ASM_PREFIX "tomato.async.cancel_child.resume");
extern void progress_resume(void *) __asm__(ASM_PREFIX "tomato.async.progress.resume");
extern void narrow_resume(void *) __asm__(ASM_PREFIX "tomato.async.narrow_status.resume");
extern void big_resume(void *) __asm__(ASM_PREFIX "tomato.async.big_status.resume");
extern void local_resume(void *) __asm__(ASM_PREFIX "tomato.async.local_status.resume");
extern void edit_resume(void *) __asm__(ASM_PREFIX "tomato.async.edit.resume");
extern Hdr *make_detail(void) __asm__(ASM_PREFIX "tomato.make_detail");
extern void edit_detail(Hdr *) __asm__(ASM_PREFIX "tomato.edit_detail");
extern int64_t check_detail(Hdr *) __asm__(ASM_PREFIX "tomato.check_detail");
extern _Thread_local void *tomato_exc;
static Hdr *detail;
static pthread_mutex_t gate = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t arrived = PTHREAD_COND_INITIALIZER;
static int record_participants, method_participants, free_callbacks, local_callbacks;
static int participants, described, paused_steps, cancel_rounds;
static Island *paused_owner, *migrating_owner;
static WorkerFrame *migrating_frame;
static int migrated, cancelled_leaves;
static int multiple_workers(void) {
    const char *count = getenv("TOMATO_THREADS");
    return count && strcmp(count, "2") == 0;
}
static pthread_t starter;
__attribute__((constructor)) static void capture_starter(void) { starter = pthread_self(); }

/* A turn on the starter contributes the second worker. Both must enter the
 * tested resume before either is allowed to return. */
static void rendezvous(int *mask, int is_starter) {
    struct timespec until;
    clock_gettime(CLOCK_REALTIME, &until);
    until.tv_sec += 30;
    pthread_mutex_lock(&gate);
    *mask |= is_starter ? 1 : 2;
    pthread_cond_broadcast(&arrived);
    while (*mask != 3) assert(!pthread_cond_timedwait(&arrived, &gate, &until));
    pthread_mutex_unlock(&gate);
}

static int nested_registrations, tail_finished, nested_participants;

static void check_nested_waits(void) {
    assert(pthread_equal(pthread_self(), starter));
    WorkerJob *job = active_jobs;
    while (job && (!job->handle || job->handle->resume != nested_waits_resume)) job = job->active_next;
    assert(job);
    while (!job->parked) {
        struct pollfd event = {worker_events[0], POLLIN, 0};
        assert(poll(&event, 1, 5000) == 1);
        worker_completions();
    }
    int kinds = 0;
    for (WorkerWait *w = job->waits; w; w = w->next) {
        assert(!w->delivered && w->ticket && w->leaf);
        assert(w->ticket != w->leaf && w->ticket != job->handle);
        if (w->kind == WORKER_SLEEP) assert(w->leaf->resume == nested_timer_resume);
        else if (w->kind == WORKER_FD) assert(w->leaf->resume == nested_descriptor_resume);
        else {
            assert(w->kind == WORKER_HANDLE && w->leaf->resume == nested_reader_resume);
            assert(w->ticket->awaiting == (intptr_t)w->view->export->source);
        }
        assert(!(kinds & (1 << w->kind)));
        kinds |= 1 << w->kind;
    }
    assert(kinds == ((1 << WORKER_SLEEP) | (1 << WORKER_FD) | (1 << WORKER_HANDLE)));
    nested_registrations++;
}

void tomato_wake_waiters(void *frame) {
    WorkerFrame *f = frame;
    if (f->resume == nested_tail_resume && f->status == 1) {
        assert(tomato_int_raw(*(int64_t *)f->payload) == 12);
        tail_finished++;
    }
    runtime_wake_waiters(frame);
}

static _Atomic int cancel_cycle;
static int yields_seen;
void tomato_task_yield(void *frame, int64_t width) {
    WorkerFrame *f = frame;
    WorkerJob *job = running_island()->job;
    runtime_yield(frame, width);
    if (f->resume == private_graph_resume) {
        assert((job != NULL) == multiple_workers());
        return;
    }
    if (f->resume == private_producer_resume) {
        assert(!job || job->execution != f);
        return;
    }
    if (f->resume == nested_updates_resume) {
        assert(!multiple_workers() || (job && job->parent));
        return;
    }
    if (f->resume == local_resume) {
        assert(!job && pthread_equal(pthread_self(), starter));
    } else {
        assert(f->resume == progress_resume || f->resume == narrow_resume || f->resume == big_resume);
        assert((job != NULL) == multiple_workers());
        if (job) {
            assert(job->execution == f && job->yielded_size == (size_t)width);
            if (f->resume == progress_resume) {
                Hdr *tuple;
                memcpy(&tuple, job->yielded, sizeof tuple);
                assert(is_shared(tuple) && is_shared(*(Hdr **)(tuple + 1)));
            } else if (f->resume == narrow_resume) assert(width == 2);
        }
    }
    yields_seen++;
}

int32_t tomato_task_cancelled(void *frame) {
    WorkerFrame *f = frame;
    if (f->resume == read_virtual_constant_resume) assert(!running_island()->job);
    if (f->resume == db_count_resume || f->resume == db_borrow_resume || f->resume == db_close_resume ||
        f->resume == accept_peer_resume || f->resume == handle_resume || f->resume == read_line_resume || f->resume == receive_packet_resume ||
        f->resume == event_handshake_resume || f->resume == semaphore_handshake_resume ||
        f->resume == queue_handshake_resume || f->resume == check_queue_link_resume ||
        f->resume == lock_handshake_resume || f->resume == private_cycle_resume)
        assert((running_island()->job != NULL) == multiple_workers());
    if (f->resume == private_cycle_resume && !f->state && getenv("ISLAND_TEST_CANCEL_CYCLE"))
        atomic_store(&cancel_cycle, 1);
    /* Deliver cancellation after the reactor rejected this exact wait and
     * before the generated continuation chooses which exception to raise. */
    if (task_has(f, F_WAIT_CYCLE) && atomic_exchange(&cancel_cycle, 0))
        tomato_task_cancel(f);
    int is_starter = pthread_equal(pthread_self(), starter);
    if (f->resume == inspect_graph_resume && !f->state && multiple_workers()) {
        WorkerJob *job = running_island()->job;
        assert(job && job->execution == f);
        Hdr *pair = ((Hdr **)f->payload)[1], *lookup = ((Hdr **)f->payload)[2];
        assert(is_shared(pair) && is_shared(lookup));
        WorkerFrame *view = *(WorkerFrame **)(pair + 1);
        Hdr *cell = ((Hdr **)(pair + 1))[1];
        assert(is_handle_view(view) && is_shared(cell));
        assert(*(WorkerFrame **)(cell + 1) == view);
        assert(((WorkerFrame **)(lookup + 1))[1] == view);
    }
    if (f->resume == read_failure_field_resume && multiple_workers()) {
        WorkerJob *job = running_island()->job;
        assert(job && job->parent && job->execution == f);
    }
    if ((f->resume == private_consume_resume || f->resume == private_forward_resume) && multiple_workers() && !f->state) {
        WorkerJob *job = running_island()->job;
        assert(job && job->parent && job->execution == f);
        WorkerFrame *view = ((WorkerFrame **)f->payload)[1];
        assert(is_handle_view(view) && view->export->owner);
        if (f->resume == private_consume_resume) {
            assert(((WorkerFrame **)f->payload)[2] == view);
            assert(view->export->owner == job->parent->parent);
        }
    }
    if (f->resume == nested_orphan_resume && multiple_workers()) {
        WorkerJob *job = running_island()->job;
        assert(job && !job->execution);
    }
    if (f->resume == nested_compute_resume && !f->state && multiple_workers()) {
        WorkerJob *job = running_island()->job;
        assert(job && job->parent);
        rendezvous(&nested_participants, is_starter);
    }
    if (f->resume == nested_parallel_resume) assert((running_island()->job != NULL) == multiple_workers());
    if (f->resume == release_nested_resume && multiple_workers()) check_nested_waits();
    if (f->resume == nested_waits_resume || f->resume == detached_parent_resume ||
        f->resume == nested_timer_resume || f->resume == nested_descriptor_resume ||
        f->resume == nested_reader_resume || f->resume == nested_tail_resume)
        assert((running_island()->job != NULL) == multiple_workers());
    if (f->resume == consume_statuses_resume || f->resume == abandon_handle_resume)
        assert((running_island()->job != NULL) == multiple_workers());
    if (f->resume == read_handle_resume) {
        assert((running_island()->job != NULL) == multiple_workers());
        if (multiple_workers() && !f->state) {
            WorkerFrame *view = ((WorkerFrame **)f->payload)[1];
            assert(is_handle_view(view) && is_shared(&view->h));
        }
    }
    if (f->resume == read_owner_error_resume)
        assert((running_island()->job != NULL) == multiple_workers());
    if ((f->resume == release_owner_resume || f->resume == cancel_reader_resume) && multiple_workers()) {
        /* Hold the pinned producer until both islands' public handles have
         * registered on it. The dedicated scheduler is still on this thread. */
        assert(is_starter && worker_exports && !worker_exports->next);
        WorkerFrame *source = worker_exports->source;
        PtrVec *waiters;
        int expected = f->resume == cancel_reader_resume ? 1 : 2;
        while (!(waiters = (PtrVec *)(uintptr_t)source->waiters) || waiters->n != expected) {
            struct pollfd event = {worker_events[0], POLLIN, 0};
            assert(poll(&event, 1, 5000) == 1);
            worker_completions();
        }
    }
    if (f->resume == read_record_resume) {
        int multiple = multiple_workers();
        assert((running_island()->job != NULL) == multiple);
        assert(is_shared(constant_record) == multiple);
        assert(is_shared(*(Hdr **)(constant_record + 1)) == multiple);
        assert(!is_shared(starter_text) && !is_shared(constant_indices));
        if (multiple) rendezvous(&record_participants, is_starter);
    }
    if (f->resume == apply_callback_resume) {
        int independent = ((int64_t *)f->payload)[2] != 0;
        assert((running_island()->job != NULL) == (independent && multiple_workers()));
        if (independent && multiple_workers()) {
            Hdr *closure = ((Hdr **)f->payload)[1];
            if (is_shared(closure)) {
                for (const int32_t *off = tomato_offsets[tcode(closure)]; *off >= 0; off++) {
                    Hdr *capture = *(Hdr **)((char *)closure + *off);
                    assert(!capture || is_shared(capture) || capture->rc < 0);
                }
            } else assert(closure->rc < 0);
        }
        if (independent) free_callbacks++;
        else local_callbacks++;
    }
    if (f->resume == timed_lock_resume)
        assert((running_island()->job != NULL) == multiple_workers());
    if (f->resume == receiver_probe_resume) {
        int direct = ((int64_t *)f->payload)[1] != 0;
        assert((running_island()->job != NULL) == (direct && multiple_workers()));
    }
    if (f->resume == cell_probe_resume) assert(is_starter == !multiple_workers());
    if (f->resume == method_label_resume) {
        /* The direct and virtual starts run the same override. Only the direct
         * site qualifies, even after another start has promoted its receiver. */
        Hdr **slots = (Hdr **)f->payload;
        int direct = ((int64_t *)f->payload)[2] != 0;
        assert((running_island()->job != NULL) == (direct && multiple_workers()));
        if (direct && multiple_workers()) rendezvous(&method_participants, is_starter);
        if (multiple_workers()) {
            assert(is_shared(slots[1]) && is_shared(*(Hdr **)(slots[1] + 1)));
        }
    }
    if (f->resume == after_pause_resume) {
        assert((running_island()->job != NULL) == multiple_workers());
        paused_owner = running_island();
    }
    if (f->resume == paused_text_resume) {
        assert(paused_owner == running_island());
        assert((running_island()->job != NULL) == multiple_workers());
        paused_steps++;
    }
    if (f->resume == cancel_leaf_resume) {
        assert(is_starter == !multiple_workers());
        if (f->state) {
            int cancelled = runtime_cancelled(frame);
            assert(cancelled);
            cancelled_leaves++;
            return cancelled;
        }
    }
    if (f->resume == cancel_child_resume) {
        assert(is_starter);
        if (multiple_workers()) {
            /* The source cancels just after this hook. Drive the starter to the
             * exact registration boundary. On alternating turns deliver timer
             * readiness first, while the handle is still in the ready queue. */
            WorkerJob *job = active_jobs;
            assert(job && !job->active_next);
            while (!job->parked) {
                struct pollfd event = {worker_events[0], POLLIN, 0};
                assert(poll(&event, 1, 5000) == 1);
                worker_completions();
            }
            if (cancel_rounds % 4 >= 2) {
                assert(fd_n == 1 && fd_q[0].frame == job->waits->ticket);
                if (cancel_rounds % 2) assert(fd_step() == 1);
            } else {
                assert(sl_n == 1 && sl_q[0].frame == job->waits->ticket);
                if (cancel_rounds % 2) sleeper_wake(0);
            }
        }
        cancel_rounds++;
    }
    if (f->resume == describe_resume) {
        assert(is_starter == !multiple_workers());
        if (!is_starter) {
            /* result is empty at first resume. Both owned arguments and the
             * nested text retained by the starter have already been published. */
            Hdr **slots = (Hdr **)f->payload;
            assert(is_shared(slots[1]) && is_shared(slots[2]));
            Hdr *nested = *(Hdr **)((char *)slots[1] + sizeof(Hdr));
            assert(is_shared(nested));
        }
        described++;
    }
    if (f->resume == fail_detail_resume) assert(is_starter == !multiple_workers());
    if (f->resume == edit_resume || f->resume == read_computed_resume) assert(is_starter);
    if (f->resume == compute_resume && f->state && multiple_workers()) {
        assert(!is_starter);
        if (f == migrating_frame) {
            assert(running_island() == migrating_owner);
            migrated++;
        }
    }
    if (f->resume == compute_resume && !f->state) {
        if (!multiple_workers()) {
            assert(is_starter);
            participants = 1;
            return runtime_cancelled(frame);
        }
        if (!is_starter) {
            Hdr *source = make_detail();
            detail = snapshot_error(source);
            assert(detail != source && tcode(detail) == tcode(source));
            edit_detail(source);
            assert(!tomato_exc);
            tomato_release(source);
        }
        if (is_starter) {
            migrating_owner = running_island();
            migrating_frame = f;
            assert(migrating_owner != &main_island);
        }
        rendezvous(&participants, is_starter);
        if (is_starter) {
            assert(detail && check_detail(detail) && !tomato_exc);
            assert(check_detail(detail) && !tomato_exc);
            tomato_release(detail);
            detail = NULL;
        }
    }
    return runtime_cancelled(frame);
}

__attribute__((destructor)) static void check_overlap(void) {
    assert(nested_participants == (multiple_workers() ? 3 : 0));
    assert(nested_registrations == multiple_workers() && tail_finished == 1);
    assert(free_callbacks == 6 && local_callbacks == 5);
    assert(record_participants == (multiple_workers() ? 3 : 0));
    assert(method_participants == (multiple_workers() ? 3 : 0));
    assert(participants == (multiple_workers() ? 3 : 1));
    assert(described == 1 && paused_steps == 4 && cancel_rounds == 8);
    assert(yields_seen == 8);
    assert(migrated == multiple_workers() && cancelled_leaves == 8);
    assert(!detail && live_objects == 0 && live_bigs == 0);
    assert(worker_count == 0 && worker_active == 0 && !worker_exports);
}
