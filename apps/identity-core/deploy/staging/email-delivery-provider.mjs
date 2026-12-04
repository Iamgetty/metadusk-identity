import net from 'node:net';
import { createInterface } from 'node:readline';

function safeAddress(value) {
  return typeof value === 'string' && value.length <= 254 &&
    /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}$/.test(value);
}

function safeText(value, fallback = '') {
  return String(value ?? fallback).replace(/[\r\n\u0000-\u001f\u007f]/g, ' ').slice(0, 160);
}

async function readResponse(lines) {
  const response = [];
  while (true) {
    const next = await lines.next();
    if (next.done) throw new Error('Staging SMTP connection closed unexpectedly.');
    response.push(next.value);
    if (/^\d{3} /.test(next.value)) break;
    if (response.length > 20) throw new Error('Staging SMTP response exceeded its line limit.');
  }
  const code = Number(response[response.length - 1].slice(0, 3));
  return { code, text: response.join('\n') };
}

async function sendSmtp({ host, port, email, subject, body }) {
  const socket = net.createConnection({ host, port });
  socket.setTimeout(5000);
  await new Promise((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('error', reject);
    socket.once('timeout', () => reject(new Error('Staging SMTP connection timed out.')));
  });
  const lines = createInterface({ input: socket, crlfDelay: Infinity })[Symbol.asyncIterator]();
  const command = async (value, accepted) => {
    socket.write(value + '\r\n');
    const response = await readResponse(lines);
    if (!accepted.includes(response.code)) throw new Error('Staging SMTP rejected a command with status ' + response.code + '.');
    return response;
  };
  try {
    const greeting = await readResponse(lines);
    if (greeting.code !== 220) throw new Error('Staging SMTP greeting was rejected.');
    await command('EHLO metadusk-identity.local', [250]);
    await command('MAIL FROM:<no-reply@identity.local>', [250]);
    await command('RCPT TO:<' + email + '>', [250, 251]);
    await command('DATA', [354]);
    const message = [
      'From: Metadusk Identity <no-reply@identity.local>',
      'To: ' + email,
      'Subject: ' + subject,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: 8bit',
      '',
      body,
    ].join('\r\n').replace(/(^|\r\n)\./g, '$1..');
    socket.write(message + '\r\n.\r\n');
    const accepted = await readResponse(lines);
    if (accepted.code !== 250) throw new Error('Staging SMTP did not accept the message.');
    await command('QUIT', [221]);
  } finally {
    lines.return?.();
    socket.end();
  }
}

export function createEmailDeliveryProvider({ env = process.env } = {}) {
  const host = env.IDENTITY_STAGING_SMTP_HOST ?? 'mailpit';
  const port = Number(env.IDENTITY_STAGING_SMTP_PORT ?? 1025);
  if (host !== 'mailpit' || port !== 1025) {
    throw new TypeError('The staging email adapter may connect only to the private Mailpit service on port 1025.');
  }
  const send = async (payload, purpose) => {
    if (!payload || !safeAddress(payload.email) ||
        typeof payload.token !== 'string' || !/^[A-Za-z0-9_-]{40,128}$/.test(payload.token)) {
      throw new TypeError('A valid staging email recipient and opaque token are required.');
    }
    const displayName = safeText(payload.displayName, 'there');
    const expiresAt = safeText(payload.expiresAt, 'the stated expiry');
    const reset = purpose === 'password_reset';
    const subject = reset ? 'Reset your Metadusk Identity password' : 'Verify your Metadusk Identity email';
    const body = [
      'Hello ' + displayName + ',',
      '',
      reset ? 'A password reset was requested for your Metadusk Identity account.' :
        'Verify the email address associated with your Metadusk Identity account.',
      '',
      'Staging verification token: ' + payload.token,
      'Expires: ' + expiresAt,
      '',
      'This message was delivered to the private staging mailbox. It is not a production email.',
    ].join('\n');
    await sendSmtp({ host, port, email: payload.email, subject, body });
  };
  return Object.freeze({
    sendPasswordReset: payload => send(payload, 'password_reset'),
    sendEmailVerification: payload => send(payload, 'email_verification'),
    async healthCheck() {
      const socket = net.createConnection({ host, port });
      socket.setTimeout(3000);
      try {
        await new Promise((resolve, reject) => {
          socket.once('connect', resolve);
          socket.once('error', reject);
          socket.once('timeout', () => reject(new Error('Staging SMTP connection timed out.')));
        });
        const lines = createInterface({ input: socket, crlfDelay: Infinity })[Symbol.asyncIterator]();
        const greeting = await readResponse(lines);
        socket.write('QUIT\r\n');
        const closing = await readResponse(lines);
        lines.return?.();
        return greeting.code === 220 && closing.code === 221;
      } catch {
        return false;
      } finally {
        socket.end();
      }
    },
  });
}
