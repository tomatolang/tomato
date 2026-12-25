/* Hold the next file reads of std/httpserver until they are released. Link with --wrap=pread. */
#include <pthread.h>
#include <stdint.h>
#include <sys/types.h>
#include <time.h>

static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t release_gate = PTHREAD_COND_INITIALIZER;
static int armed, waiting, released;

void file_gate_arm(int64_t reads) {
    pthread_mutex_lock(&lock);
    armed = (int)reads;
    released = 0;
    pthread_mutex_unlock(&lock);
}

int64_t file_gate_waiting(void) {
    pthread_mutex_lock(&lock);
    int count = waiting;
    pthread_mutex_unlock(&lock);
    return count;
}

void file_gate_release(void) {
    pthread_mutex_lock(&lock);
    armed = 0;
    released = 1;
    pthread_cond_broadcast(&release_gate);
    pthread_mutex_unlock(&lock);
}

ssize_t __real_pread(int fd, void *data, size_t n, off_t offset);
ssize_t __wrap_pread(int fd, void *data, size_t n, off_t offset) {
    pthread_mutex_lock(&lock);
    if (armed > 0) {
        armed--;
        waiting++;
        struct timespec deadline;
        clock_gettime(CLOCK_REALTIME, &deadline);
        deadline.tv_sec += 10;  /* a failed test must still get out */
        while (!released && pthread_cond_timedwait(&release_gate, &lock, &deadline) == 0) {}
        waiting--;
    }
    pthread_mutex_unlock(&lock);
    return __real_pread(fd, data, n, offset);
}
