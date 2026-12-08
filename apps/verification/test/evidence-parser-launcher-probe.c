#define _GNU_SOURCE
#include <errno.h>
#include <signal.h>
#include <stdlib.h>
#include <sys/socket.h>
#include <sys/prctl.h>
#include <sys/syscall.h>
#include <sys/wait.h>
#include <linux/seccomp.h>
#include <unistd.h>

static int is_denied(long result) {
  return result == -1 && errno == EPERM;
}

int main(void) {
  if (getenv("PATH") != NULL) return 10;
  if (prctl(PR_GET_NO_NEW_PRIVS, 0, 0, 0, 0) != 1) return 13;
  if (prctl(PR_GET_SECCOMP, 0, 0, 0, 0) != SECCOMP_MODE_FILTER) return 14;

  errno = 0;
  int network_fd = socket(AF_INET, SOCK_STREAM, 0);
  if (network_fd != -1 || errno != EPERM) return 11;

#if defined(__x86_64__)
  /* A syscall-number ABI bit must not bypass the native socket deny rule. */
  pid_t x32_child = fork();
  if (x32_child < 0) return 23;
  if (x32_child == 0) {
    (void)syscall((long)SYS_socket | 0x40000000L, AF_INET, SOCK_STREAM, 0);
    _exit(24);
  }
  int x32_status = 0;
  if (waitpid(x32_child, &x32_status, 0) != x32_child ||
      !WIFSIGNALED(x32_status) || WTERMSIG(x32_status) != SIGSYS) return 25;
#endif

  int pair[2] = {-1, -1};
  if (socketpair(AF_UNIX, SOCK_STREAM, 0, pair) != 0) return 12;

  struct sockaddr address = { .sa_family = AF_UNIX };
  errno = 0;
  if (!is_denied(syscall(SYS_connect, pair[0], &address, sizeof(address)))) return 15;
  errno = 0;
  if (!is_denied(syscall(SYS_bind, pair[0], &address, sizeof(address)))) return 16;
  errno = 0;
  if (!is_denied(syscall(SYS_listen, pair[0], 1))) return 17;
  errno = 0;
  if (!is_denied(syscall(SYS_accept, pair[0], NULL, NULL))) return 18;
#ifdef SYS_accept4
  errno = 0;
  if (!is_denied(syscall(SYS_accept4, pair[0], NULL, NULL, 0))) return 19;
#endif
#ifdef SYS_io_uring_setup
  errno = 0;
  if (!is_denied(syscall(SYS_io_uring_setup, 1, NULL))) return 20;
#endif
#ifdef SYS_io_uring_enter
  errno = 0;
  if (!is_denied(syscall(SYS_io_uring_enter, -1, 0, 0, 0, NULL, 0))) return 21;
#endif
#ifdef SYS_io_uring_register
  errno = 0;
  if (!is_denied(syscall(SYS_io_uring_register, -1, 0, NULL, 0))) return 22;
#endif

  close(pair[0]);
  close(pair[1]);
  return 0;
}
