import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import tls from 'node:tls';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface Mailer {
  readonly kind: 'smtp' | 'memory' | 'file';
  send(msg: MailMessage): Promise<void>;
}

/** In-memory mailer for automated tests (never used in production). */
export class MemoryMailer implements Mailer {
  readonly kind = 'memory' as const;
  readonly outbox: MailMessage[] = [];
  failNext = false;

  async send(msg: MailMessage): Promise<void> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('MOCK_SMTP_FAILURE');
    }
    this.outbox.push({ ...msg });
  }

  lastCodeFor(email: string): string | null {
    for (let i = this.outbox.length - 1; i >= 0; i--) {
      const m = this.outbox[i];
      if (m.to === email) {
        const match = /\b(\d{6})\b/.exec(m.text);
        if (match) return match[1];
      }
    }
    return null;
  }
}

/** Dev-only JSONL outbox mailer for local browser smoke tests (refused when NODE_ENV=production). */
export class FileOutboxMailer implements Mailer {
  readonly kind = 'file' as const;
  constructor(private readonly filePath: string) {}

  async send(msg: MailMessage): Promise<void> {
    await fs.promises.appendFile(
      this.filePath,
      `${JSON.stringify({ ...msg, ts: Date.now() })}\n`,
      'utf8'
    );
  }
}

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean; // implicit TLS (465); false -> STARTTLS upgrade
  user: string;
  pass: string;
  from: string;
  fromName: string;
  timeoutMs: number;
}

function encodeHeaderUtf8(value: string): string {
  // eslint-disable-next-line no-control-regex
  if (/^[\x20-\x7e]*$/.test(value)) return value;
  return `=?UTF-8?B?${Buffer.from(value, 'utf8').toString('base64')}?=`;
}

function wrapBase64(buf: Buffer): string {
  return (buf.toString('base64').match(/.{1,76}/g) || []).join('\r\n');
}

function extractAddress(from: string): string {
  const m = /<([^>]+)>/.exec(from);
  return (m ? m[1] : from).trim();
}

/**
 * Zero-dependency SMTP client supporting implicit TLS (NetEase 163/126 port 465)
 * and STARTTLS (port 587/25), AUTH LOGIN, multi-line replies and UTF-8 multipart bodies.
 */
export class SmtpMailer implements Mailer {
  readonly kind = 'smtp' as const;
  constructor(private readonly cfg: SmtpConfig) {}

  async send(msg: MailMessage): Promise<void> {
    const cfg = this.cfg;
    let socket: net.Socket | tls.TLSSocket = await this.connect();
    let buffer = '';
    let pending: { resolve: (r: { code: number; text: string }) => void; reject: (e: Error) => void } | null = null;
    let closedErr: Error | null = null;

    const attach = (s: net.Socket | tls.TLSSocket) => {
      s.setEncoding('utf8');
      s.setTimeout(cfg.timeoutMs, () => {
        closedErr = new Error('SMTP_TIMEOUT');
        s.destroy(closedErr);
      });
      s.on('data', (chunk: string) => {
        buffer += chunk;
        tryResolve();
      });
      s.on('error', (err) => {
        closedErr = err;
        if (pending) {
          const p = pending;
          pending = null;
          p.reject(err);
        }
      });
      s.on('close', () => {
        if (pending) {
          const p = pending;
          pending = null;
          p.reject(closedErr ?? new Error('SMTP_CONNECTION_CLOSED'));
        }
      });
    };

    const tryResolve = () => {
      if (!pending) return;
      const lines = buffer.split('\r\n');
      for (let i = 0; i < lines.length - 1; i++) {
        const line = lines[i];
        if (/^\d{3} /.test(line) || /^\d{3}$/.test(line)) {
          const consumed = lines.slice(0, i + 1);
          buffer = lines.slice(i + 1).join('\r\n');
          const p = pending;
          pending = null;
          p.resolve({ code: Number(line.slice(0, 3)), text: consumed.join('\n') });
          return;
        }
      }
    };

    const readReply = (): Promise<{ code: number; text: string }> =>
      new Promise((resolve, reject) => {
        if (closedErr) {
          reject(closedErr);
          return;
        }
        pending = { resolve, reject };
        tryResolve();
      });

    const command = async (line: string | null, expect: number[], label: string) => {
      if (line !== null) socket.write(`${line}\r\n`);
      const reply = await readReply();
      if (!expect.includes(reply.code)) {
        throw new Error(`SMTP_${label}_FAILED (${reply.code}): ${reply.text.slice(0, 160)}`);
      }
      return reply;
    };

    attach(socket);
    try {
      await command(null, [220], 'GREETING');
      const heloName = os.hostname().replace(/[^a-zA-Z0-9.-]/g, '') || 'raft2d.local';
      await command(`EHLO ${heloName}`, [250], 'EHLO');

      if (!cfg.secure) {
        await command('STARTTLS', [220], 'STARTTLS');
        socket.removeAllListeners('data');
        socket.removeAllListeners('error');
        socket.removeAllListeners('close');
        const upgraded = await new Promise<tls.TLSSocket>((resolve, reject) => {
          const t = tls.connect({ socket: socket as net.Socket, servername: cfg.host }, () => resolve(t));
          t.once('error', reject);
        });
        socket = upgraded;
        buffer = '';
        attach(socket);
        await command(`EHLO ${heloName}`, [250], 'EHLO_TLS');
      }

      await command('AUTH LOGIN', [334], 'AUTH');
      await command(Buffer.from(cfg.user, 'utf8').toString('base64'), [334], 'AUTH_USER');
      await command(Buffer.from(cfg.pass, 'utf8').toString('base64'), [235], 'AUTH_PASS');

      const fromAddr = extractAddress(cfg.from);
      await command(`MAIL FROM:<${fromAddr}>`, [250], 'MAIL_FROM');
      await command(`RCPT TO:<${msg.to}>`, [250, 251], 'RCPT_TO');
      await command('DATA', [354], 'DATA');

      const boundary = `raft2d_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
      const headers = [
        `From: ${encodeHeaderUtf8(cfg.fromName)} <${fromAddr}>`,
        `To: <${msg.to}>`,
        `Subject: ${encodeHeaderUtf8(msg.subject)}`,
        `Date: ${new Date().toUTCString()}`,
        `Message-ID: <${boundary}@${fromAddr.split('@')[1] || 'raft2d.local'}>`,
        'MIME-Version: 1.0',
        `Content-Type: multipart/alternative; boundary="${boundary}"`,
      ];
      const parts = [
        `--${boundary}`,
        'Content-Type: text/plain; charset=UTF-8',
        'Content-Transfer-Encoding: base64',
        '',
        wrapBase64(Buffer.from(msg.text, 'utf8')),
      ];
      if (msg.html) {
        parts.push(
          `--${boundary}`,
          'Content-Type: text/html; charset=UTF-8',
          'Content-Transfer-Encoding: base64',
          '',
          wrapBase64(Buffer.from(msg.html, 'utf8'))
        );
      }
      parts.push(`--${boundary}--`, '');
      const body = [...headers, '', ...parts].join('\r\n').replace(/\r\n\./g, '\r\n..');
      await command(`${body}\r\n.`, [250], 'SEND');
      try {
        socket.write('QUIT\r\n');
      } catch {
        // ignore
      }
    } finally {
      socket.end();
      socket.destroy();
    }
  }

  private connect(): Promise<net.Socket | tls.TLSSocket> {
    const cfg = this.cfg;
    return new Promise((resolve, reject) => {
      const onError = (err: Error) => reject(err);
      if (cfg.secure) {
        const s = tls.connect({ host: cfg.host, port: cfg.port, servername: cfg.host }, () => {
          s.off('error', onError);
          resolve(s);
        });
        s.once('error', onError);
      } else {
        const s = net.connect({ host: cfg.host, port: cfg.port }, () => {
          s.off('error', onError);
          resolve(s);
        });
        s.once('error', onError);
      }
    });
  }
}

export interface MailerResolution {
  mailer: Mailer | null;
  reason: string;
}

/**
 * Resolve mailer from environment variables only (never hardcoded):
 * SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS / SMTP_FROM [/ SMTP_SECURE / SMTP_FROM_NAME].
 * Dev-only: SMTP_MOCK_OUTBOX=<file> writes mails to a JSONL file (refused in production).
 */
export function resolveMailerFromEnv(env: NodeJS.ProcessEnv = process.env): MailerResolution {
  const mockOutbox = (env.SMTP_MOCK_OUTBOX || '').trim();
  if (mockOutbox) {
    if (env.NODE_ENV === 'production') {
      return { mailer: null, reason: 'SMTP_MOCK_OUTBOX 在生产环境被禁止，请配置真实 SMTP_* 环境变量' };
    }
    return { mailer: new FileOutboxMailer(mockOutbox), reason: `开发模拟发信：写入 ${mockOutbox}` };
  }

  const host = (env.SMTP_HOST || '').trim();
  const user = (env.SMTP_USER || '').trim();
  const pass = env.SMTP_PASS || '';
  const missing: string[] = [];
  if (!host) missing.push('SMTP_HOST');
  if (!user) missing.push('SMTP_USER');
  if (!pass) missing.push('SMTP_PASS');
  if (missing.length > 0) {
    return { mailer: null, reason: `邮件服务未配置（缺少 ${missing.join(' / ')}）` };
  }
  const port = Number(env.SMTP_PORT || 465);
  const secureEnv = (env.SMTP_SECURE || '').trim().toLowerCase();
  const secure = secureEnv ? secureEnv === 'true' || secureEnv === '1' : port === 465;
  return {
    mailer: new SmtpMailer({
      host,
      port: Number.isFinite(port) && port > 0 ? port : 465,
      secure,
      user,
      pass,
      from: (env.SMTP_FROM || user).trim(),
      fromName: (env.SMTP_FROM_NAME || '纸片漂流 Raft2D').trim(),
      timeoutMs: 15_000,
    }),
    reason: `SMTP ${host}:${port}${secure ? ' (SSL)' : ' (STARTTLS)'}`,
  };
}
