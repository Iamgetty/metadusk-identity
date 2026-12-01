#include <errno.h>
#include <stdlib.h>
#include <sys/socket.h>
#include <unistd.h>

int main(void) {
  if (getenv("PATH") != NULL) return 10;

  errno = 0;
  int network_fd = socket(AF_INET, SOCK_STREAM, 0);
  if (network_fd != -1 || errno != EPERM) return 11;

  int pair[2] = {-1, -1};
  if (socketpair(AF_UNIX, SOCK_STREAM, 0, pair) != 0) return 12;
  close(pair[0]);
  close(pair[1]);
  return 0;
}
