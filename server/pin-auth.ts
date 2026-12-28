import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

const PIN_PATTERN = /^\d{4,12}$/;
const WINDOW_MS = 5 * 60_000;
const BLOCK_MS = 5 * 60_000;
const MAX_FAILURES = 5;
const SESSION_MS = 12 * 60 * 60_000;
const SESSION_MAX_AGE_SEC = SESSION_MS / 1000;

export function validPin(value: string): boolean {
  return PIN_PATTERN.test(value);
}

export function generatePin(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export interface PinAuth {
  attempt(req: IncomingMessage, candidate: unknown): { ok: true } | { ok: false; status: number; error: string };
  startSession(req: IncomingMessage, res: ServerResponse): void;
  authenticated(req: IncomingMessage): boolean;
  endSession(req: IncomingMessage, res: ServerResponse): void;
}

export function requestIsSecure(req: IncomingMessage): boolean {
  return Boolean(
    (req.socket as { encrypted?: boolean }).encrypted ||
      String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim().toLowerCase() === 'https',
  );
}

export function requestOrigin(req: IncomingMessage): string {
  const forwardedHost = String(req.headers['x-forwarded-host'] ?? '').split(',')[0].trim();
  return (requestIsSecure(req) ? 'https' : 'http') + '://' + (forwardedHost || req.headers.host || '');
}

function cookieValue(req: IncomingMessage, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return undefined;
}

export function createPinAuth(options: { pin: string; cookieName: string }): PinAuth {
  if (!validPin(options.pin)) throw new Error('PIN harus 4-12 angka.');
  const expected = createHash('sha256').update(options.pin).digest();
  const sessions = new Map<string, number>();
  const failures = new Map<string, { count: number; first: number; blockedUntil: number }>();
  const normalizeIp = (value: string) => value.trim().replace(/^::ffff:/, '');
  // shortcut: trust X-Forwarded-For only from a local reverse proxy; add trusted-proxy config if the proxy moves to another host.
  const ipOf = (req: IncomingMessage) => {
    const remote = normalizeIp(String(req.socket.remoteAddress ?? ''));
    if (remote === '127.0.0.1' || remote === '::1') {
      const forwarded = String(req.headers['x-forwarded-for'] ?? '').split(',').map((part) => normalizeIp(part)).filter(Boolean).at(-1);
      if (forwarded) return forwarded;
    }
    return remote || 'unknown';
  };
  const locked = { ok: false as const, status: 429, error: 'Terlalu banyak percobaan PIN. Coba lagi beberapa menit.' };
  return {
    attempt(req, candidate) {
      const ip = ipOf(req);
      const now = Date.now();
      if (failures.size > 1000) for (const [key, record] of failures) if (record.blockedUntil <= now && now - record.first > WINDOW_MS) failures.delete(key);
      let record = failures.get(ip);
      if (record && record.blockedUntil > now) return locked;
      if (record && now - record.first > WINDOW_MS) {
        failures.delete(ip);
        record = undefined;
      }
      const actual = createHash('sha256').update(typeof candidate === 'string' ? candidate : '').digest();
      if (timingSafeEqual(actual, expected)) {
        failures.delete(ip);
        return { ok: true };
      }
      if (!record) {
        record = { count: 0, first: now, blockedUntil: 0 };
        failures.set(ip, record);
      }
      record.count += 1;
      if (record.count >= MAX_FAILURES) {
        record.blockedUntil = now + BLOCK_MS;
        return locked;
      }
      return { ok: false, status: 401, error: 'PIN salah.' };
    },
    startSession(req, res) {
      const now = Date.now();
      for (const [token, expires] of sessions) if (expires <= now) sessions.delete(token);
      const token = randomBytes(32).toString('base64url');
      sessions.set(token, now + SESSION_MS);
      res.setHeader('Set-Cookie', `${options.cookieName}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MAX_AGE_SEC}${requestIsSecure(req) ? '; Secure' : ''}`);
    },
    authenticated(req) {
      const token = cookieValue(req, options.cookieName);
      if (!token) return false;
      const expires = sessions.get(token);
      if (!expires) return false;
      if (expires <= Date.now()) {
        sessions.delete(token);
        return false;
      }
      return true;
    },
    endSession(req, res) {
      const token = cookieValue(req, options.cookieName);
      if (token) sessions.delete(token);
      res.setHeader('Set-Cookie', `${options.cookieName}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${requestIsSecure(req) ? '; Secure' : ''}`);
    },
  };
}
