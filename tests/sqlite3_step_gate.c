/* Hold the next real sqlite3_step call past task cancellation. Link with --wrap=dlsym. */
#include <pthread.h>
#include <stdint.h>
#include <string.h>
#include <time.h>

static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t release_gate = PTHREAD_COND_INITIALIZER;
static int armed, waiting, released;
struct sqlite3_stmt;
typedef int (*SqliteStep)(struct sqlite3_stmt *);
static SqliteStep real_step;

void sqlite_gate_arm(void) {
    pthread_mutex_lock(&lock);
    armed = 1;
    released = 0;
    pthread_mutex_unlock(&lock);
}

int64_t sqlite_gate_waiting(void) {
    pthread_mutex_lock(&lock);
    int status = waiting;
    pthread_mutex_unlock(&lock);
    return status;
}

void sqlite_gate_release(void) {
    pthread_mutex_lock(&lock);
    released = 1;
    pthread_cond_signal(&release_gate);
    pthread_mutex_unlock(&lock);
}

static int gated_step(struct sqlite3_stmt *stmt) {
    pthread_mutex_lock(&lock);
    if (armed) {
        armed = 0;
        waiting = 1;
        struct timespec deadline;
        clock_gettime(CLOCK_REALTIME, &deadline);
        deadline.tv_sec += 4;  /* a failed cancellation test must still get out */
        while (!released && pthread_cond_timedwait(&release_gate, &lock, &deadline) == 0) {}
        waiting = 0;
    }
    pthread_mutex_unlock(&lock);
    return real_step(stmt);
}

void *__real_dlsym(void *handle, const char *name);
void *__wrap_dlsym(void *handle, const char *name) {
    void *symbol = __real_dlsym(handle, name);
    if (strcmp(name, "sqlite3_step") != 0 || !symbol) return symbol;
    real_step = (SqliteStep)symbol;
    return (void *)gated_step;
}
