/* Fail only the update-stream seek, before libc touches the ordinary temporary file. */
#define _GNU_SOURCE
#include <assert.h>
#include <errno.h>
#include <stdio.h>

static FILE *target;
static int fault, seeks, transfers;

static int test_seek(FILE *f, long offset, int origin) {
    if (f == target) {
        assert(offset == 0 && origin == SEEK_CUR);
        seeks++;
        if (fault) {
            errno = fault > 0 ? fault : 0;
            return 1;  /* any nonzero result means failure */
        }
    }
    return fseek(f, offset, origin);
}

#define fseek test_seek
#undef getc
#define getc(f) (transfers++, getc(f))
#define fread(...) (transfers++, fread(__VA_ARGS__))
#define fwrite(...) (transfers++, fwrite(__VA_ARGS__))
#include "../runtime/tomato_rt.c"
#undef fseek
#undef getc
#undef fread
#undef fwrite

const int32_t tomato_kinds[] = {0};
const int32_t *const tomato_offsets[] = {0};
int64_t tomato_parents[] = {0};
const char *tomato_class_names[] = {0};

int main(void) {
    target = tmpfile();
    assert(target && fwrite("ab\ncd", 1, 5, target) == 5);
    rewind(target);
    File file = {.f = target};
    plus_register(target);
    Str *first = tomato_file_readline(&file);
    assert(first && first->bytes == 3);
    tomato_release(first);
    Str *s = str_new("X", 1);
    List lines = {.len = 1, .data = (char *)&s};
    fault = ESPIPE;
    transfers = 0;
    assert(tomato_file_write(&file, s) == 1 && write_errno == ESPIPE);
    assert(plus_files[0].last == 1 && ftell(target) == 3);
    fault = -1;
    errno = EINVAL;
    assert(tomato_file_writelines(&file, &lines) == 1 && write_errno == EIO);
    assert(plus_files[0].last == 1 && ftell(target) == 3 && transfers == 0 && seeks == 2);

    fault = 0;
    assert(tomato_file_write(&file, s) == 0 && seeks == 3);
    tomato_release(s);
    fault = ESPIPE;
    transfers = 0;
    List out = {0};
    assert(!tomato_file_read(&file) && read_errno == ESPIPE);
    assert(plus_files[0].last == 2 && ftell(target) == 4);
    assert(!tomato_file_readline(&file) && tomato_file_read_failed() && read_errno == ESPIPE);
    assert(!tomato_file_next_line(&file) && tomato_file_read_failed());
    assert(tomato_file_readlines(&file, &out) == 1 && out.len == 0);
    assert(plus_files[0].last == 2 && ftell(target) == 4 && transfers == 0 && seeks == 7);

    fault = 0;
    Str *rest = tomato_file_next_line(&file);
    assert(rest && rest->bytes == 1 && rest->data[0] == 'd' && !tomato_file_read_failed() && seeks == 8);
    tomato_release(rest);
    assert(!tomato_file_next_line(&file) && !tomato_file_read_failed() && seeks == 8);
    rewind(target);
    char data[6];
    assert(fread(data, 1, sizeof data, target) == 5 && !memcmp(data, "ab\nXd", 5));
    assert(tomato_file_close(&file) == 0);
    return 0;
}
