#define _GNU_SOURCE
#include <errno.h>
#include <linux/io_uring.h>
#include <netinet/in.h>
#include <stdio.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/syscall.h>
#include <unistd.h>

static int expect_eperm(const char *name, long result) {
  if (result != -1 || errno != EPERM) {
    fprintf(stderr, "FAIL: %s expected EPERM, result=%ld errno=%d (%s)\n",
            name, result, errno, strerror(errno));
    return 1;
  }
  printf("PASS: %s denied with EPERM\n", name);
  return 0;
}

int main(void) {
  int pair[2];
  if (socketpair(AF_UNIX, SOCK_STREAM, 0, pair) != 0) {
    perror("socketpair must remain available for local IPC");
    return 10;
  }
  puts("PASS: AF_UNIX socketpair remains available for local IPC");

  const char marker = 'M';
  char received = 0;
  if (send(pair[0], &marker, sizeof(marker), 0) != 1 ||
      recv(pair[1], &received, sizeof(received), 0) != 1 ||
      received != marker) {
    perror("local socketpair send/receive failed");
    return 11;
  }
  puts("PASS: local socketpair send/receive remains available");

  const struct sockaddr_in address = {
    .sin_family = AF_INET,
    .sin_port = htons(9),
    .sin_addr.s_addr = htonl(INADDR_LOOPBACK),
  };

  errno = 0;
  if (expect_eperm("socket(AF_INET)", socket(AF_INET, SOCK_STREAM, 0))) return 12;

  errno = 0;
  if (expect_eperm("connect", connect(pair[0], (const struct sockaddr *)&address, sizeof(address)))) return 13;

  errno = 0;
  if (expect_eperm("bind", bind(pair[0], (const struct sockaddr *)&address, sizeof(address)))) return 14;

  errno = 0;
  if (expect_eperm("listen", listen(pair[0], 1))) return 15;

  errno = 0;
  if (expect_eperm("accept", accept(pair[0], NULL, NULL))) return 16;

  errno = 0;
  if (expect_eperm("accept4", accept4(pair[0], NULL, NULL, 0))) return 17;

#ifdef SYS_io_uring_setup
  struct io_uring_params params;
  memset(&params, 0, sizeof(params));
  errno = 0;
  if (expect_eperm("io_uring_setup", syscall(SYS_io_uring_setup, 1U, &params))) return 18;
#endif

#ifdef SYS_io_uring_enter
  errno = 0;
  if (expect_eperm("io_uring_enter", syscall(SYS_io_uring_enter, -1, 0U, 0U, 0U, NULL, 0U))) return 19;
#endif

#ifdef SYS_io_uring_register
  errno = 0;
  if (expect_eperm("io_uring_register", syscall(SYS_io_uring_register, -1, 0U, NULL, 0U))) return 20;
#endif

  close(pair[0]);
  close(pair[1]);
  puts("PASS: architecture-specific parser network syscall-denial probe completed");
  return 0;
}
