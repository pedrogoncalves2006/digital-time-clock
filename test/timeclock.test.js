import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/database.js';
import { createApp } from '../src/app.js';
import { getWorkday } from '../src/timeclock.js';

// Fake descriptor: each person uses a different axis; noise simulates another capture.
const createFace = (person, noise = 0) => {
  const descriptor = Array(128).fill(0);
  descriptor[person] = 1;
  descriptor[100] = noise;
  return descriptor;
};

async function setup(t) {
  const clock = { now: '2026-03-10 08:00:00' };
  const db = openDatabase(':memory:');
  const server = createApp(db, { getNow: () => clock.now }).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  const createClient = () => {
    let cookie = '';
    return async (method, path, body) => {
      const response = await fetch(baseUrl + path, {
        method,
        headers: { 'Content-Type': 'application/json', cookie },
        body: body && JSON.stringify(body),
      });
      const newCookie = response.headers.getSetCookie().at(-1);
      if (newCookie) cookie = newCookie.split(';')[0];
      return { status: response.status, data: await response.json() };
    };
  };
  return { db, clock, createClient };
}

const alice = { name: 'Alice', email: 'alice@example.com', password: 'test-password-1' };
const bob = { name: 'Bob', email: 'bob@example.com', password: 'test-password-2' };
const withFace = (user, person) => ({
  ...user, consent: true, faces: [createFace(person), createFace(person, 0.1)],
});

test('workday handles shifts that cross midnight', () => {
  assert.deepEqual(getWorkday('2026-03-10 08:15:00', '08:00'), { workDate: '2026-03-10', difference: 15 });
  assert.deepEqual(getWorkday('2026-03-11 00:10:00', '22:00'), { workDate: '2026-03-10', difference: 130 });
  assert.deepEqual(getWorkday('2026-02-28 23:50:00', '00:00'), { workDate: '2026-03-01', difference: -10 });
  assert.deepEqual(getWorkday('2026-03-10 21:00:00', '08:00'), { workDate: '2026-03-10', difference: 780 });
});

test('clock in, clock out, lateness and breaks', async (t) => {
  const { clock, createClient } = await setup(t);
  const client = createClient();
  await client('POST', '/signup', alice);
  const register = async (now, type) => {
    clock.now = now;
    return client('POST', '/clock', { type });
  };

  let result = await register('2026-03-10 08:10:59', 'in');
  assert.equal(result.data.is_late, 0, 'within the tolerance');
  assert.equal((await register('2026-03-10 08:11:00', 'in')).status, 409, 'repeated click');
  result = await register('2026-03-10 12:00:00', 'out');
  assert.equal(result.data.clock_out, '2026-03-10 12:00:00');
  result = await register('2026-03-10 13:00:00', 'in');
  assert.equal(result.data.is_late, 0, 'returning from a break is not late');

  // Forgot to clock out: the next day starts a new record.
  result = await register('2026-03-11 08:11:00', 'in');
  assert.equal(result.status, 201);
  assert.equal(result.data.is_late, 1);
  assert.equal(result.data.minutes_late, 11);

  const { data } = await client('GET', '/records?month=2026-03');
  assert.equal(data.length, 3);
  assert.equal(data[1].clock_out, null);
});

test('face login', async (t) => {
  const { createClient, db } = await setup(t);
  assert.equal((await createClient()('POST', '/signup', withFace(alice, 1))).status, 201);
  assert.equal((await createClient()('POST', '/signup', withFace(bob, 2))).status, 201);

  const client = createClient();
  assert.equal((await client('POST', '/login/face', { descriptor: createFace(3) })).status, 401);
  assert.equal((await client('POST', '/login/face', { descriptor: [1, 2] })).status, 400);
  assert.equal((await client('POST', '/login/face', { descriptor: createFace(2, 0.2) })).status, 200);
  assert.equal((await client('GET', '/me')).data.name, 'Bob');
  assert.equal((await client('POST', '/clock', { type: 'in' })).data.clock_in_method, 'face');
  assert.equal((await client('DELETE', '/face')).status, 403, 'changing the face requires a password login');

  const duplicate = { ...withFace(alice, 1), email: 'other@example.com' };
  assert.equal((await createClient()('POST', '/signup', duplicate)).status, 409);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 2, 'a rejected sign-up creates no account');

  const withoutConsent = { ...withFace(bob, 5), email: 'another@example.com', consent: false };
  assert.equal((await createClient()('POST', '/signup', withoutConsent)).status, 400);
});

test('passwords, sessions and admin permissions', async (t) => {
  const { createClient } = await setup(t);
  const admin = createClient();
  const employee = createClient();
  await admin('POST', '/signup', withFace(alice, 1));
  await employee('POST', '/signup', bob);

  assert.equal((await createClient()('GET', '/me')).status, 401);
  assert.equal((await createClient()('POST', '/login', { ...alice, password: 'wrong' })).status, 401);
  assert.equal((await createClient()('POST', '/login', alice)).status, 200);
  assert.equal((await employee('GET', '/admin/users')).status, 403);

  const { data } = await admin('GET', '/admin/users');
  assert.deepEqual(data.map((user) => [user.name, user.is_admin]), [['Alice', 1], ['Bob', 0]]);
  assert.ok(!('password_hash' in data[0]));

  const faceAdmin = createClient();
  await faceAdmin('POST', '/login/face', { descriptor: createFace(1) });
  assert.equal((await faceAdmin('GET', '/admin/users')).status, 403, 'admin area requires a password login');

  const changes = { start_time: '07:00', end_time: '16:00', tolerance_min: 5, is_active: true };
  assert.equal((await admin('PUT', '/admin/users/2', changes)).status, 200);
  assert.equal((await admin('PUT', '/admin/users/2', { ...changes, start_time: '25:00' })).status, 400);
  assert.equal((await employee('POST', '/clock', { type: 'in' })).data.minutes_late, 60);
  assert.equal((await admin('GET', '/admin/records')).data.records[0].name, 'Bob');

  await admin('PUT', '/admin/users/2', { ...changes, is_active: false });
  assert.equal((await employee('GET', '/me')).status, 401, 'a deactivated account loses its session');

  for (let i = 0; i < 10; i++) await createClient()('POST', '/login', { ...alice, password: 'wrong' });
  assert.equal((await createClient()('POST', '/login', alice)).status, 429);
});
