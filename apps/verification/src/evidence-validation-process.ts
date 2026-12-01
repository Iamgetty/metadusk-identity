import { spawn } from 'node:child_process';
import { lstatSync, realpathSync } from 'node:fs';
import { createConnection } from 'node:net';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { VerificationEvidence } from './contracts.js';
import { OperationAbortedError } from './operation-timeout.js';

const MAX_PARSER_INPUT_BYTES = 14 * 1024 * 1024;
const MAX_PARSER_OUTPUT_BYTES = 8;
const PARSER_TIMEOUT_MS = 3_000;
const MAX_ACTIVE_PARSER_PROCESSES = 2;
const PARSER_CPU_SECONDS = 2;
const PARSER_MAX_OPEN_FILES = 64;
let activeParserProcesses = 0;

/** Copy streamed output and wipe the superseded mutable buffers. */
function appendAndWipe(current: Buffer, chunk: Buffer): Buffer {
  const next = Buffer.concat([current, chunk]);
  current.fill(0);
  chunk.fill(0);
  return next;
}

/** Verify the configured parser socket is a private, owner-controlled AF_UNIX endpoint. */
function isTrustedParserSocket(socketPath: string): boolean {
  try {
    const uid = typeof process.getuid === 'function' ? process.getuid() : -1;
    if (uid < 0) return false;
    const directoryPath = dirname(socketPath);
    if (resolve(socketPath) !== socketPath || realpathSync(directoryPath) !== directoryPath) return false;
    const socket = lstatSync(socketPath);
    const directory = lstatSync(directoryPath);
    return socket.isSocket() && socket.uid === uid && (socket.mode & 0o777) === 0o600 &&
      !directory.isSymbolicLink() && directory.isDirectory() &&
      (directory.uid === 0 || directory.uid === uid) && (directory.mode & 0o022) === 0;
  } catch {
    return false;
  }
}

export class EvidenceParserUnavailableError extends Error {
  constructor() {
    super('The evidence validation service is temporarily unavailable.');
    this.name = 'EvidenceParserUnavailableError';
  }
}

function validateEvidenceViaSocket(
  payload: Buffer,
  socketPath: string,
  signal: AbortSignal | undefined,
  timeoutMs: number,
): Promise<boolean> {
  return new Promise<boolean>((resolve, reject) => {
    let settled = false;
    let output: Buffer<ArrayBufferLike> = Buffer.alloc(0);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let socket: ReturnType<typeof createConnection> | undefined;
    const finish = (error?: Error, valid?: boolean): void => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      payload.fill(0);
      output.fill(0);
      activeParserProcesses -= 1;
      socket?.destroy();
      if (error) reject(error);
      else resolve(valid === true);
    };
    const onAbort = (): void => finish(new OperationAbortedError());
    try {
      socket = createConnection({ path: socketPath });
    } catch {
      finish(new EvidenceParserUnavailableError());
      return;
    }
    if (!socket) {
      finish(new EvidenceParserUnavailableError());
      return;
    }
    const connectedSocket = socket;
    connectedSocket.on('data', (chunk: Buffer) => {
      if (settled) {
        chunk.fill(0);
        return;
      }
      if (output.length + chunk.length > MAX_PARSER_OUTPUT_BYTES) {
        finish(new EvidenceParserUnavailableError());
        chunk.fill(0);
        return;
      }
      output = appendAndWipe(output, chunk);
    });
    connectedSocket.once('end', () => {
      const result = output.toString('ascii');
      if (result !== '1' && result !== '0') {
        finish(new EvidenceParserUnavailableError());
      } else {
        finish(undefined, result === '1');
      }
    });
    connectedSocket.once('error', () => finish(new EvidenceParserUnavailableError()));
    connectedSocket.once('close', () => {
      if (!settled) finish(new EvidenceParserUnavailableError());
    });
    signal?.addEventListener('abort', onAbort, { once: true });
    if (signal?.aborted) {
      onAbort();
      return;
    }
    timer = setTimeout(() => finish(new EvidenceParserUnavailableError()), timeoutMs);
    connectedSocket.once('connect', () => {
      connectedSocket.end(payload, () => payload.fill(0));
    });
  });
}

/**
 * Run structural evidence checks in a disposable OS process. Only media type
 * and base64 evidence bytes cross IPC; subject, consent and tenant context do not.
 * Production must use METADUSK_PARSER_SOCKET, backed by the systemd Accept=yes
 * socket/template units: each connection receives its own parser process,
 * no-network namespace and cgroup. The native launcher applies CPU, descriptor,
 * file-growth and core-dump limits plus seccomp. Inline child mode is test/dev
 * only; production fails closed if the isolated socket is not configured.
 */
export function validateEvidenceInIsolatedProcess(
  evidence: readonly VerificationEvidence[],
  signal?: AbortSignal,
  timeoutMs = PARSER_TIMEOUT_MS,
): Promise<boolean> {
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > PARSER_TIMEOUT_MS) {
    return Promise.reject(new RangeError('Evidence parser timeout must be between 1 and 3000 milliseconds.'));
  }
  if (signal?.aborted) return Promise.reject(new OperationAbortedError());
  if (activeParserProcesses >= MAX_ACTIVE_PARSER_PROCESSES) {
    return Promise.reject(new EvidenceParserUnavailableError());
  }
  const payload = Buffer.from(JSON.stringify(evidence.map(({ mediaType, data }) => ({ mediaType, data }))), 'utf8');
  if (payload.length > MAX_PARSER_INPUT_BYTES) {
    payload.fill(0);
    return Promise.resolve(false);
  }

  activeParserProcesses += 1;
  const parserSocket = process.env.METADUSK_PARSER_SOCKET;
  if (parserSocket !== undefined) {
    if (!parserSocket.startsWith('/') || Buffer.byteLength(parserSocket) > 107 || parserSocket.includes('\0') ||
        parserSocket.trim() !== parserSocket || !isTrustedParserSocket(parserSocket)) {
      payload.fill(0);
      activeParserProcesses -= 1;
      return Promise.reject(new EvidenceParserUnavailableError());
    }
    return validateEvidenceViaSocket(payload, parserSocket, signal, timeoutMs);
  }
  // Production must use the systemd socket-activated parser service, which
  // places each request in its own no-network namespace and cgroup. Inline
  // child mode is reserved for CI smoke tests and local development.
  if (process.env.NODE_ENV === 'production') {
    payload.fill(0);
    activeParserProcesses -= 1;
    return Promise.reject(new EvidenceParserUnavailableError());
  }
  const childPath = fileURLToPath(new URL('./evidence-validation-child.js', import.meta.url));
  return new Promise<boolean>((resolve, reject) => {
    let settled = false;
    let pendingError: Error | undefined;
    let output: Buffer<ArrayBufferLike> = Buffer.alloc(0);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let child: ReturnType<typeof spawn>;
    try {
      // prlimit execs Node in-place, so the tracked PID remains the parser PID.
      // If the Linux limit utility is unavailable, spawn fails closed rather
      // than silently falling back to an unconstrained parser process.
      // Production uses the tiny native launcher. Local tests/development
      // retain the equivalent prlimit invocation; a configured launcher never
      // falls back if it is missing, so production fails closed.
      const nativeLauncher = process.env.METADUSK_PARSER_LAUNCHER;
      const command = nativeLauncher || 'prlimit';
      const args = nativeLauncher
        ? [process.execPath, '--max-old-space-size=128', childPath]
        : [
            `--cpu=${PARSER_CPU_SECONDS}:${PARSER_CPU_SECONDS}`,
            `--nofile=${PARSER_MAX_OPEN_FILES}:${PARSER_MAX_OPEN_FILES}`,
            '--fsize=0:0',
            '--core=0:0',
            '--',
            process.execPath,
            '--max-old-space-size=128',
            childPath,
          ];
      child = spawn(command, args, {
        cwd: '/tmp',
        env: { LANG: 'C', TZ: 'UTC' },
        stdio: ['pipe', 'pipe', 'ignore'],
        windowsHide: true,
      });
    } catch {
      payload.fill(0);
      activeParserProcesses -= 1;
      reject(new EvidenceParserUnavailableError());
      return;
    }

    const finish = (error?: Error, valid?: boolean): void => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      payload.fill(0);
      output.fill(0);
      activeParserProcesses -= 1;
      if (error) reject(error);
      else resolve(valid === true);
    };
    const kill = (): void => {
      try { child.kill('SIGKILL'); } catch { /* best-effort child termination */ }
    };
    // Do not release capacity or settle the request until close confirms that
    // the OS process is gone. This prevents abort/timeout churn bypassing the cap.
    const terminate = (error: Error): void => {
      if (settled || pendingError) return;
      pendingError = error;
      kill();
    };
    const onAbort = (): void => terminate(new OperationAbortedError());

    child.stdout?.on('data', (chunk: Buffer) => {
      if (settled || pendingError) {
        chunk.fill(0);
        return;
      }
      if (output.length + chunk.length > MAX_PARSER_OUTPUT_BYTES) {
        terminate(new EvidenceParserUnavailableError());
        chunk.fill(0);
        return;
      }
      output = appendAndWipe(output, chunk);
    });
    child.once('error', () => {
      const error = new EvidenceParserUnavailableError();
      if (child.pid === undefined) finish(error);
      else terminate(error);
    });
    child.once('close', (code: number | null) => {
      if (pendingError) {
        finish(pendingError);
        return;
      }
      const result = output.toString('ascii');
      if (code !== 0 || (result !== '1' && result !== '0')) {
        finish(new EvidenceParserUnavailableError());
      } else {
        finish(undefined, result === '1');
      }
    });
    child.stdin?.once('error', () => terminate(new EvidenceParserUnavailableError()));

    signal?.addEventListener('abort', onAbort, { once: true });
    if (signal?.aborted) {
      onAbort();
      return;
    }
    timer = setTimeout(() => terminate(new EvidenceParserUnavailableError()), timeoutMs);
    child.stdin?.end(payload, () => payload.fill(0));
  });
}
