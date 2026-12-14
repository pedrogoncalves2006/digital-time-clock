// A workday starts counting up to 4 hours before the scheduled time, so people on
// night shifts stay on the previous workday after midnight.
const EARLY_WINDOW_MIN = 4 * 60;
const DAY_MIN = 24 * 60;

export function localTime(date = new Date(), timeZone = process.env.TIMEZONE || undefined) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).format(date);
}

const toMinutes = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

export function getWorkday(now, startTime) {
  const [day, time] = now.split(' ');
  const rawDifference = toMinutes(time) - toMinutes(startTime);
  const difference = ((rawDifference + EARLY_WINDOW_MIN + DAY_MIN) % DAY_MIN) - EARLY_WINDOW_MIN;
  const dayOffset = (rawDifference - difference) / DAY_MIN;
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + dayOffset);
  return { workDate: date.toISOString().slice(0, 10), difference };
}

function getLateness(difference, toleranceMin) {
  return difference > toleranceMin
    ? { isLate: 1, minutes: difference }
    : { isLate: 0, minutes: 0 };
}

export function getOpenRecord(db, user, now) {
  const { workDate } = getWorkday(now, user.start_time);
  return db.prepare(
    'SELECT * FROM records WHERE user_id = ? AND work_date = ? AND clock_out IS NULL ORDER BY id DESC LIMIT 1',
  ).get(user.id, workDate);
}

export function registerClock(db, user, type, method, now = localTime()) {
  const open = getOpenRecord(db, user, now);
  if (type !== (open ? 'out' : 'in')) return null;

  if (open) {
    db.prepare('UPDATE records SET clock_out = ?, clock_out_method = ? WHERE id = ?')
      .run(now, method, open.id);
    return db.prepare('SELECT * FROM records WHERE id = ?').get(open.id);
  }

  const { workDate, difference } = getWorkday(now, user.start_time);
  // Only the first clock-in of the day can be late; later ones are returns from a break.
  const returningFromBreak = db.prepare(
    'SELECT 1 FROM records WHERE user_id = ? AND work_date = ?',
  ).get(user.id, workDate);
  const lateness = returningFromBreak
    ? { isLate: 0, minutes: 0 }
    : getLateness(difference, user.tolerance_min);

  const { lastInsertRowid } = db.prepare(`
    INSERT INTO records (user_id, work_date, clock_in, scheduled_start, is_late, minutes_late, clock_in_method)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(user.id, workDate, now, user.start_time, lateness.isLate, lateness.minutes, method);
  return db.prepare('SELECT * FROM records WHERE id = ?').get(lastInsertRowid);
}
