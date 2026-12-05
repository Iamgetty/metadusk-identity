#define _GNU_SOURCE
#include <errno.h>
#include <linux/audit.h>
#include <linux/filter.h>
#include <linux/seccomp.h>
#include <stddef.h>
#include <stdint.h>
#include <sys/prctl.h>
#include <sys/resource.h>
#include <sys/syscall.h>
#include <unistd.h>

#if defined(__x86_64__)
#define METADUSK_AUDIT_ARCH AUDIT_ARCH_X86_64
#define METADUSK_X32_SYSCALL_BIT 0x40000000U
#elif defined(__aarch64__)
#define METADUSK_AUDIT_ARCH AUDIT_ARCH_AARCH64
#else
#error "Unsupported architecture: parser launcher requires an explicit seccomp audit architecture"
#endif

static int apply_limit(int resource, rlim_t value) {
  const struct rlimit limit = { .rlim_cur = value, .rlim_max = value };
  return setrlimit(resource, &limit);
}

#define DENY_SYSCALL(number) \
  BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, (number), 0, 1), \
  BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ERRNO | (EPERM & SECCOMP_RET_DATA))

static int apply_network_seccomp(void) {
  struct sock_filter filter[] = {
    BPF_STMT(BPF_LD | BPF_W | BPF_ABS, (unsigned int)offsetof(struct seccomp_data, arch)),
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, METADUSK_AUDIT_ARCH, 1, 0),
    BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_KILL_PROCESS),
    BPF_STMT(BPF_LD | BPF_W | BPF_ABS, (unsigned int)offsetof(struct seccomp_data, nr)),
#if defined(__x86_64__)
    /* Reject the alternate x32 syscall ABI before checking native syscall numbers. */
    BPF_JUMP(BPF_JMP | BPF_JSET | BPF_K, METADUSK_X32_SYSCALL_BIT, 0, 1),
    BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_KILL_PROCESS),
#endif
    /* No network socket can be created, connected, bound, or accepted. */
    DENY_SYSCALL(SYS_socket),
    /* socketpair and its send/receive operations remain available for local IPC. */
    DENY_SYSCALL(SYS_connect),
    DENY_SYSCALL(SYS_bind),
    DENY_SYSCALL(SYS_listen),
    DENY_SYSCALL(SYS_accept),
    DENY_SYSCALL(SYS_accept4),
#ifdef SYS_io_uring_setup
    DENY_SYSCALL(SYS_io_uring_setup),
#endif
#ifdef SYS_io_uring_enter
    DENY_SYSCALL(SYS_io_uring_enter),
#endif
#ifdef SYS_io_uring_register
    DENY_SYSCALL(SYS_io_uring_register),
#endif
    BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ALLOW),
  };
  const struct sock_fprog program = {
    .len = (unsigned short)(sizeof(filter) / sizeof(filter[0])),
    .filter = filter,
  };
  return prctl(PR_SET_SECCOMP, SECCOMP_MODE_FILTER, &program);
}

int main(int argc, char **argv) {
  if (argc < 2) return 64;

  if (apply_limit(RLIMIT_CPU, 2) != 0 ||
      apply_limit(RLIMIT_NOFILE, 64) != 0 ||
      apply_limit(RLIMIT_FSIZE, 0) != 0 ||
      apply_limit(RLIMIT_CORE, 0) != 0 ||
      prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) != 0 ||
      prctl(PR_SET_DUMPABLE, 0, 0, 0, 0) != 0 ||
      syscall(SYS_close_range, 3U, ~0U, 0U) != 0 ||
      apply_network_seccomp() != 0) {
    return 70;
  }

  char *const clean_environment[] = { "LANG=C", "TZ=UTC", NULL };
  execve(argv[1], &argv[1], clean_environment);
  return errno == ENOENT ? 127 : 126;
}
