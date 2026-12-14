import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);
const SESSION_DURATION_MS = 8 * 60 * 60 * 1000;
const COOKIE_NAME = 'session';

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

// Compared when the email does not exist, so response time does not reveal it.
const FAKE_HASH = await hashPassword(randomBytes(16).toString('hex'));

export async function verifyPassword(password, savedHash) {
  const [salt, hash] = (savedHash ?? FAKE_HASH).split(':').map((part) => Buffer.from(part, 'hex'));
  const matches = timingSafeEqual(await scrypt(password, salt, 64), hash);
  return matches && Boolean(savedHash);
}

const hashToken = (token) => createHash('sha256').update(token).digest('hex');

function readToken(req) {
  const pair = (req.headers.cookie ?? '').split(';').map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith(`${COOKIE_NAME}=`));
  return pair?.slice(COOKIE_NAME.length + 1);
}

export function createSession(db, req, res, userId, method) {
  endSession(db, req, res);
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  const token = randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token_hash, user_id, method, expires_at) VALUES (?, ?, ?, ?)')
    .run(hashToken(token), userId, method, Date.now() + SESSION_DURATION_MS);
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true, sameSite: 'strict', secure: req.secure, maxAge: SESSION_DURATION_MS,
  });
}

export function endSession(db, req, res) {
  const token = readToken(req);
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
  res.clearCookie(COOKIE_NAME);
}

export function readSession(db, req) {
  const token = readToken(req);
  if (!token) return null;
  const session = db.prepare('SELECT * FROM sessions WHERE token_hash = ? AND expires_at > ?')
    .get(hashToken(token), Date.now());
  if (!session) return null;
  const user = db.prepare('SELECT * FROM users WHERE id = ? AND is_active = 1').get(session.user_id);
  return user ? { user, method: session.method } : null;
}

export function createLimiter(maxFailures, windowMs) {
  const failures = new Map();
  const getCurrent = (key) => {
    const entry = failures.get(key);
    if (entry && entry.until > Date.now()) return entry;
    failures.delete(key);
    return null;
  };
  return {
    isBlocked: (key) => (getCurrent(key)?.count ?? 0) >= maxFailures,
    addFailure(key) {
      if (failures.size > 10000) failures.clear();
      const entry = getCurrent(key) ?? { count: 0, until: Date.now() + windowMs };
      entry.count++;
      failures.set(key, entry);
    },
    reset: (key) => failures.delete(key),
  };
}
