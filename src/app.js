import express from 'express';
import { fileURLToPath } from 'node:url';
import { runTransaction } from './database.js';
import { getOpenRecord, localTime, registerClock } from './timeclock.js';
import { areSamplesConsistent, belongsToAnotherUser, identifyUser, isValidDescriptor } from './face.js';
import {
  createLimiter, createSession, endSession, hashPassword, readSession, verifyPassword,
} from './auth.js';

const resolvePath = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const TIME_FORMAT = /^([01]\d|2[0-3]):[0-5]\d$/;
const FIVE_MINUTES = 5 * 60 * 1000;

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function validateSamples({ faces, consent }) {
  if (!Array.isArray(faces) || faces.length < 1 || faces.length > 5 || !faces.every(isValidDescriptor)) {
    throw new ApiError(400, 'The face capture is invalid. Please try again.');
  }
  if (consent !== true) throw new ApiError(400, 'You must consent to the use of your face data.');
  if (!areSamplesConsistent(faces)) {
    throw new ApiError(400, 'The captures did not match each other. Hold still in good light and try again.');
  }
  return faces;
}

function saveFaces(db, userId, samples) {
  if (belongsToAnotherUser(db, samples, userId)) {
    throw new ApiError(409, 'This face is already registered to another account.');
  }
  db.prepare('DELETE FROM faces WHERE user_id = ?').run(userId);
  const insert = db.prepare('INSERT INTO faces (user_id, descriptor) VALUES (?, ?)');
  for (const sample of samples) insert.run(userId, JSON.stringify(sample));
}

export function createApp(db, { getNow = localTime } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  const passwordLimiter = createLimiter(10, FIVE_MINUTES);
  const faceLimiter = createLimiter(30, FIVE_MINUTES);

  const requireLogin = (req, _res, next) => {
    const session = readSession(db, req);
    if (!session) throw new ApiError(401, 'Please sign in to continue.');
    Object.assign(req, { user: session.user, loginMethod: session.method });
    next();
  };
  // A photo could fool the camera, so sensitive actions require a password login.
  const requirePasswordLogin = (req, _res, next) => {
    if (req.loginMethod !== 'password') {
      throw new ApiError(403, 'To do this, sign out and sign in with your email and password.');
    }
    next();
  };
  const requireAdmin = (req, _res, next) => {
    if (!req.user.is_admin) throw new ApiError(403, 'Only administrators can access this.');
    next();
  };

  app.post('/api/signup', async (req, res) => {
    const body = req.body ?? {};
    const name = String(body.name ?? '').trim();
    const email = String(body.email ?? '').trim().toLowerCase();
    const password = String(body.password ?? '');
    if (name.length < 2 || name.length > 100) throw new ApiError(400, 'Enter your name.');
    if (email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError(400, 'Enter a valid email.');
    if (password.length < 8 || password.length > 200) throw new ApiError(400, 'The password must have at least 8 characters.');
    const samples = body.faces ? validateSamples(body) : null;

    const passwordHash = await hashPassword(password);
    const userId = runTransaction(db, () => {
      if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) {
        throw new ApiError(409, 'This email is already registered.');
      }
      // The first account in the system is the administrator.
      const isAdmin = db.prepare('SELECT 1 FROM users LIMIT 1').get() ? 0 : 1;
      const { lastInsertRowid } = db.prepare(
        'INSERT INTO users (name, email, password_hash, is_admin) VALUES (?, ?, ?, ?)',
      ).run(name, email, passwordHash, isAdmin);
      if (samples) saveFaces(db, lastInsertRowid, samples);
      return lastInsertRowid;
    });
    createSession(db, req, res, userId, 'password');
    res.status(201).json({ ok: true });
  });

  app.post('/api/login', async (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '').slice(0, 200);
    const key = `${req.ip}|${email}`;
    if (passwordLimiter.isBlocked(key)) throw new ApiError(429, 'Too many attempts. Wait 5 minutes.');
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!await verifyPassword(password, user?.password_hash)) {
      passwordLimiter.addFailure(key);
      throw new ApiError(401, 'Incorrect email or password.');
    }
    if (!user.is_active) throw new ApiError(403, 'This account is deactivated.');
    passwordLimiter.reset(key);
    createSession(db, req, res, user.id, 'password');
    res.json({ ok: true });
  });

  app.post('/api/login/face', (req, res) => {
    if (faceLimiter.isBlocked(req.ip)) throw new ApiError(429, 'Too many attempts. Wait 5 minutes or use your password.');
    const descriptor = req.body?.descriptor;
    if (!isValidDescriptor(descriptor)) throw new ApiError(400, 'The face capture is invalid.');
    const userId = identifyUser(db, descriptor);
    if (userId === null) {
      faceLimiter.addFailure(req.ip);
      throw new ApiError(401, 'Face not recognized. Try again or sign in with your password.');
    }
    createSession(db, req, res, userId, 'face');
    res.json({ ok: true });
  });

  app.post('/api/logout', (req, res) => {
    endSession(db, req, res);
    res.json({ ok: true });
  });

  app.get('/api/me', requireLogin, (req, res) => {
    const { user } = req;
    const now = getNow();
    res.json({
      name: user.name,
      email: user.email,
      is_admin: Boolean(user.is_admin),
      login_method: req.loginMethod,
      start_time: user.start_time,
      end_time: user.end_time,
      tolerance_min: user.tolerance_min,
      has_face: Boolean(db.prepare('SELECT 1 FROM faces WHERE user_id = ?').get(user.id)),
      now,
      open_record: getOpenRecord(db, user, now) ?? null,
    });
  });

  app.post('/api/clock', requireLogin, (req, res) => {
    const type = req.body?.type;
    if (type !== 'in' && type !== 'out') throw new ApiError(400, 'Invalid record type.');
    const record = registerClock(db, req.user, type, req.loginMethod, getNow());
    if (!record) throw new ApiError(409, `You have already clocked ${type}.`);
    res.status(201).json(record);
  });

  app.get('/api/records', requireLogin, (req, res) => {
    const month = String(req.query.month ?? getNow().slice(0, 7));
    if (!/^\d{4}-\d{2}$/.test(month)) throw new ApiError(400, 'Invalid month.');
    res.json(db.prepare(
      'SELECT * FROM records WHERE user_id = ? AND substr(work_date, 1, 7) = ? ORDER BY clock_in DESC',
    ).all(req.user.id, month));
  });

  app.put('/api/face', requireLogin, requirePasswordLogin, (req, res) => {
    const samples = validateSamples(req.body ?? {});
    runTransaction(db, () => saveFaces(db, req.user.id, samples));
    res.json({ ok: true });
  });

  app.delete('/api/face', requireLogin, requirePasswordLogin, (req, res) => {
    db.prepare('DELETE FROM faces WHERE user_id = ?').run(req.user.id);
    res.json({ ok: true });
  });

  const adminOnly = [requireLogin, requireAdmin, requirePasswordLogin];

  app.get('/api/admin/users', adminOnly, (_req, res) => {
    res.json(db.prepare(`
      SELECT id, name, email, is_admin, is_active, start_time, end_time, tolerance_min,
             EXISTS (SELECT 1 FROM faces f WHERE f.user_id = users.id) AS has_face
      FROM users ORDER BY name COLLATE NOCASE
    `).all());
  });

  app.put('/api/admin/users/:id', adminOnly, (req, res) => {
    const id = Number(req.params.id);
    const { start_time, end_time, tolerance_min, is_active } = req.body ?? {};
    if (!TIME_FORMAT.test(start_time) || !TIME_FORMAT.test(end_time)) throw new ApiError(400, 'Invalid time.');
    if (!Number.isInteger(tolerance_min) || tolerance_min < 0 || tolerance_min > 120) {
      throw new ApiError(400, 'The tolerance must be between 0 and 120 minutes.');
    }
    if (typeof is_active !== 'boolean') throw new ApiError(400, 'Invalid status.');
    if (id === req.user.id && !is_active) throw new ApiError(400, 'You cannot deactivate your own account.');
    const { changes } = db.prepare(
      'UPDATE users SET start_time = ?, end_time = ?, tolerance_min = ?, is_active = ? WHERE id = ?',
    ).run(start_time, end_time, tolerance_min, is_active ? 1 : 0, id);
    if (!changes) throw new ApiError(404, 'User not found.');
    res.json({ ok: true });
  });

  app.get('/api/admin/records', adminOnly, (req, res) => {
    const date = String(req.query.date ?? getNow().slice(0, 10));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new ApiError(400, 'Invalid date.');
    res.json({
      date,
      records: db.prepare(`
        SELECT r.*, u.name FROM records r JOIN users u ON u.id = r.user_id
        WHERE r.work_date = ? ORDER BY r.clock_in
      `).all(date),
    });
  });

  app.use('/api', () => { throw new ApiError(404, 'Route not found.'); });

  app.use('/vendor/face-api', express.static(resolvePath('node_modules/@vladmandic/face-api/dist')));
  app.use('/models', express.static(resolvePath('node_modules/@vladmandic/face-api/model')));
  app.use(express.static(resolvePath('public'), { extensions: ['html'] }));

  app.use((error, _req, res, _next) => {
    if (error instanceof ApiError) return res.status(error.status).json({ error: error.message });
    if (error.status >= 400 && error.status < 500) return res.status(error.status).json({ error: 'Invalid request.' });
    console.error(error);
    res.status(500).json({ error: 'Internal error. Please try again.' });
  });
  return app;
}
