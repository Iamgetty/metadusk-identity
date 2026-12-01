#include <errno.h>
#include <stdlib.h>
#include <sys/socket.h>
#include <sys/prctl.h>
#include <linux/seccomp.h>
#include <unistd.h>

int main(void) {
  if (getenv("PATH") != NULL) return 10;
  if (prctl(PR_GET_NO_NEW_PRIVS, 0, 0, 0, 0) != 1) return 13;
  if (prctl(PR_GET_SECCOMP, 0, 0, 0, 0) != SECCOMP_MODE_FILTER) return 14;

  errno = 0;
  int network_fd = socket(AF_INET, SOCK_STREAM, 0);
  if (network_fd != -1 || errno != EPERM) return 11;

  int pair[2] = {-1, -1};
  if (socketpair(AF_UNIX, SOCK_STREAM, 0, pair) != 0) return 12;
  close(pair[0]);
  close(pair[1]);
  return 0;
}
