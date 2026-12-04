import { spawn, type ChildProcess } from 'node:child_process';
import { chmodSync, lstatSync, realpathSync, unlinkSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const MAX_INPUT_BYTES = 14 * 1024 * 1024;
const MAX_OUTPUT_BYTES = 8;
const MAX_ACTIVE_PARSERS = 2;
const PARSER_TIMEOUT_MS = 3_000;
const DEFAULT_SOCKET_PATH = '/run/metadusk-evidence-parser/parser.sock';

export interface EvidenceParserSupervisorOptions {
  socketPath?: string;
  launcherPath?: string;
  childPath?: string;
}

export interface EvidenceParserSupervisor {
  readonly socketPath: string;
  close(): Promise<void>;
}

function assertPrivateSocketDirectory(socketPath: string): void {
  const uid = typeof process.getuid === 'function' ? process.getuid() : -1;
  if (uid < 0 || resolve(socketPath) !== socketPath) {
    throw new Error('Parser socket path must be absolute and owned by a Unix process user.');
  }
  const directoryPath = dirname(socketPath);
  if (realpathSync(directoryPath) !== directoryPath) {
    throw new Error('Parser socket directory must not traverse symlinks.');
  }
  const directory = lstatSync(directoryPath);
  if (!directory.isDirectory() || directory.isSymbolicLink() ||
      directory.uid !== uid || (directory.mode & 0o077) !== 0) {
    throw new Error('Parser socket directory must be private and owned by the supervisor user.');
  }
}

function removeOwnedStaleSocket(socketPath: string): void {
  try {
    const socket = lstatSync(socketPath);
    const uid = typeof process.getuid === 'function' ? process.getuid() : -1;
    if (!socket.isSocket() || socket.uid !== uid) {
      throw new Error('Refusing to replace a non-socket or unowned parser path.');
    }
    unlinkSync(socketPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

/**
 * AF_UNIX supervisor for the disposable evidence parser.
 *
 * The supervisor is the only process in this container that creates sockets.
 * Each accepted connection receives a fresh native-launcher child. The child
 * inherits only stdin/stdout pipes, has a clean environment, and receives
 * the launcher's CPU, descriptor, file-size, core and seccomp restrictions.
 * The container itself must use --network none and a bounded memory/PID/CPU
 * cgroup. The socket directory must be a memory-backed shared volume.
 */
export async function startEvidenceParserSupervisor(
  options: EvidenceParserSupervisorOptions = {},
): Promise<EvidenceParserSupervisor> {
  const socketPath = options.socketPath ?? process.env.METADUSK_PARSER_SOCKET ?? DEFAULT_SOCKET_PATH;
  const launcherPath = options.launcherPath ?? process.env.METADUSK_PARSER_LAUNCHER ?? '/app/evidence-parser-launcher';
  const childPath = options.childPath ?? fileURLToPath(new URL('./evidence-validation-child.js', import.meta.url));

  if (!socketPath.startsWith('/') || socketPath.includes('\0') ||
      Buffer.byteLength(socketPath) > 107 || socketPath.trim() !== socketPath) {
    throw new Error('Invalid parser socket path.');
  }
  assertPrivateSocketDirectory(socketPath);
  removeOwnedStaleSocket(socketPath);

  let active = 0;
  let closing = false;
  const children = new Set<ChildProcess>();
  const sockets = new Set<Socket>();

  const server: Server = createServer({ allowHalfOpen: true, pauseOnConnect: false }, (socket) => {
    if (closing || active >= MAX_ACTIVE_PARSERS) {
      socket.destroy();
      return;
    }
    active += 1;
    sockets.add(socket);

    let child: ChildProcess | undefined;
    let settled = false;
    let inputBytes = 0;
    let outputBytes = 0;
    const outputChunks: Buffer[] = [];
    const timer = setTimeout(() => terminate(), PARSER_TIMEOUT_MS);

    const cleanup = (): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      active -= 1;
      sockets.delete(socket);
      if (child) children.delete(child);
    };

    const terminate = (): void => {
      if (settled) return;
      socket.destroy();
      if (child && child.exitCode === null && child.signalCode === null) {
        try { child.kill('SIGKILL'); } catch { /* process may already have exited */ }
      } else {
        cleanup();
      }
    };

    try {
      child = spawn(launcherPath, [process.execPath, '--max-old-space-size=128', childPath], {
        cwd: '/tmp',
        env: { LANG: 'C', TZ: 'UTC' },
        stdio: ['pipe', 'pipe', 'ignore'],
        windowsHide: true,
      });
    } catch {
      terminate();
      return;
    }
    children.add(child);

    child.once('error', terminate);
    child.once('close', (code) => {
      cleanup();
      const response = Buffer.concat(outputChunks, outputBytes);
      for (const chunk of outputChunks) chunk.fill(0);
      outputChunks.length = 0;
      const validResponse = code === 0 && response.length === 1 &&
        (response[0] === 0x30 || response[0] === 0x31);
      if (!socket.destroyed && validResponse) {
        socket.end(response, () => response.fill(0));
      } else {
        response.fill(0);
        socket.destroy();
      }
    });
    child.stdin?.once('error', terminate);
    child.stdout?.once('error', terminate);
    socket.once('error', terminate);
    socket.once('close', () => {
      if (child && child.exitCode === null && child.signalCode === null) {
        try { child.kill('SIGKILL'); } catch { /* process may already have exited */ }
      }
      if (!child || child.exitCode !== null || child.signalCode !== null) cleanup();
    });

    socket.on('data', (chunk: Buffer) => {
      inputBytes += chunk.length;
      const parserInput = child?.stdin;
      if (inputBytes > MAX_INPUT_BYTES || !parserInput) {
        chunk.fill(0);
        terminate();
        return;
      }
      try {
        // The writable stream may retain this buffer until the pipe flushes.
        // Clear it in the write callback, not immediately after enqueueing.
        const canContinue = parserInput.write(chunk, () => chunk.fill(0));
        if (!canContinue) socket.pause();
      } catch {
        chunk.fill(0);
        terminate();
      }
    });
    child.stdin?.on('drain', () => socket.resume());
    socket.once('end', () => child?.stdin?.end());

    child.stdout?.on('data', (chunk: Buffer) => {
      outputBytes += chunk.length;
      if (outputBytes > MAX_OUTPUT_BYTES) {
        chunk.fill(0);
        terminate();
        return;
      }
      outputChunks.push(Buffer.from(chunk));
      chunk.fill(0);
    });
    socket.on('drain', () => child?.stdout?.resume());
  });

  const previousUmask = process.umask(0o177);
  try {
    await new Promise<void>((resolveListen, reject) => {
      server.once('error', reject);
      server.listen(socketPath, () => {
        server.removeListener('error', reject);
        try {
          chmodSync(socketPath, 0o600);
          const socketStat = lstatSync(socketPath);
          const uid = typeof process.getuid === 'function' ? process.getuid() : -1;
          if (!socketStat.isSocket() || socketStat.uid !== uid || (socketStat.mode & 0o777) !== 0o600) {
            throw new Error('Parser socket ownership or mode did not match the required private endpoint.');
          }
          resolveListen();
        } catch (error) {
          reject(error);
        }
      });
    });
  } catch (error) {
    server.close();
    removeOwnedStaleSocket(socketPath);
    throw error;
  } finally {
    process.umask(previousUmask);
  }

  return {
    socketPath,
    async close(): Promise<void> {
      closing = true;
      for (const socket of sockets) socket.destroy();
      for (const child of children) {
        try { child.kill('SIGKILL'); } catch { /* best-effort shutdown */ }
      }
      await new Promise<void>((resolveClose) => {
        if (!server.listening) return resolveClose();
        server.close(() => resolveClose());
      });
      try {
        const current = lstatSync(socketPath);
        if (current.isSocket()) unlinkSync(socketPath);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    },
  };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  let supervisor: EvidenceParserSupervisor | undefined;
  const shutdown = (): void => {
    void supervisor?.close().finally(() => process.exit(0));
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
  startEvidenceParserSupervisor().then((started) => {
    supervisor = started;
  }).catch(() => {
    process.exitCode = 1;
  });
}
