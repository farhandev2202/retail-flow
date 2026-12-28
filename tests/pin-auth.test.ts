import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createPinAuth, generatePin, validPin } from '../server/pin-auth.ts';

const fakeReq = (ip = '127.0.0.1', cookie = '') =>
  ({ socket: { remoteAddress: ip }, headers: { cookie } }) as unknown as IncomingMessage;
const fakeRes = () => {
  const headers = new Map<string, string>();
  return {
    res: { setHeader: (key: string, value: string) => headers.set(key.toLowerCase(), value) } as unknown as ServerResponse,
    headers,
  };
};

test('PIN auth issues HttpOnly session cookies and clears them on logout', () => {
  assert.equal(validPin(generatePin()), true);
  assert.equal(validPin('123'), false);
  const auth = createPinAuth({ pin: '123456', cookieName: 'rf_test' });
  const req = fakeReq();
  const { res, headers } = fakeRes();
  assert.equal(auth.authenticated(req), false);
  assert.deepEqual(auth.attempt(req, '000000'), { ok: false, status: 401, error: 'PIN salah.' });
  assert.deepEqual(auth.attempt(req, '123456'), { ok: true });
  auth.startSession(req, res);
  const cookie = headers.get('set-cookie') ?? '';
  assert.match(cookie, /^rf_test=[\w-]+; HttpOnly; SameSite=Strict; Path=\/; Max-Age=43200$/);
  const token = cookie.split(';')[0];
  assert.equal(auth.authenticated(fakeReq('127.0.0.1', token)), true);
  assert.equal(auth.authenticated(fakeReq('127.0.0.1', 'rf_test=wrong')), false);
  const out = fakeRes();
  auth.endSession(fakeReq('127.0.0.1', token), out.res);
  assert.match(out.headers.get('set-cookie') ?? '', /Max-Age=0/);
  assert.equal(auth.authenticated(fakeReq('127.0.0.1', token)), false);
});

test('session cookies are Secure over TLS or trusted HTTPS proxy and plain on HTTP', () => {
  const auth = createPinAuth({ pin: '123456', cookieName: 'rf_test' });
  const direct = { socket: { remoteAddress: '127.0.0.1', encrypted: true }, headers: {} } as unknown as IncomingMessage;
  const directRes = fakeRes();
  auth.startSession(direct, directRes.res);
  assert.match(directRes.headers.get('set-cookie') ?? '', /^rf_test=[\w-]+; HttpOnly; SameSite=Strict; Path=\/; Max-Age=43200; Secure$/);
  const proxied = { socket: { remoteAddress: '127.0.0.1' }, headers: { 'x-forwarded-proto': 'https' } } as unknown as IncomingMessage;
  const proxyRes = fakeRes();
  auth.startSession(proxied, proxyRes.res);
  assert.match(proxyRes.headers.get('set-cookie') ?? '', /; Secure$/);
  const plainRes = fakeRes();
  auth.startSession(fakeReq(), plainRes.res);
  const plainCookie = plainRes.headers.get('set-cookie') ?? '';
  assert.doesNotMatch(plainCookie, /Secure/);
  assert.match(plainCookie, /Max-Age=43200/);
});

test('PIN auth locks out an IP after five failed attempts', () => {
  const auth = createPinAuth({ pin: '123456', cookieName: 'rf_test' });
  const req = fakeReq('192.168.0.10');
  for (let i = 0; i < 4; i++) assert.equal(auth.attempt(req, 'bad').status, 401);
  assert.equal(auth.attempt(req, 'bad').status, 429);
  assert.equal(auth.attempt(req, '123456').status, 429);
  assert.equal(auth.attempt(fakeReq('192.168.0.11'), '123456').ok, true);
  assert.throws(() => createPinAuth({ pin: '12ab', cookieName: 'rf_test' }));
});

test('PIN auth uses forwarded client IP only from a local proxy', () => {
  const auth = createPinAuth({ pin: '123456', cookieName: 'rf_test' });
  const proxied = (forwarded: string) => ({ socket: { remoteAddress: '127.0.0.1' }, headers: { 'x-forwarded-for': forwarded } }) as unknown as IncomingMessage;
  for (let i = 0; i < 4; i++) assert.equal(auth.attempt(proxied('spoofed, 10.0.0.1'), 'bad').status, 401);
  assert.equal(auth.attempt(proxied('10.0.0.1'), 'bad').status, 429);
  assert.equal(auth.attempt(proxied('10.0.0.1'), '123456').status, 429);
  assert.equal(auth.attempt(proxied('10.0.0.2'), '123456').ok, true);
  const direct = { socket: { remoteAddress: '192.168.0.10' }, headers: { 'x-forwarded-for': '10.0.0.1' } } as unknown as IncomingMessage;
  assert.equal(auth.attempt(direct, '123456').ok, true);
});
