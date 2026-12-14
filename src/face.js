const MAX_DISTANCE = 0.5;
const MARGIN_BETWEEN_PEOPLE = 0.05;

export function isValidDescriptor(d) {
  return Array.isArray(d) && d.length === 128
    && d.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 2)
    && d.some((n) => n !== 0);
}

function getDistance(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += (a[i] - b[i]) ** 2;
  return Math.sqrt(sum);
}

export function areSamplesConsistent(samples) {
  return samples.every((a) => samples.every((b) => getDistance(a, b) < MAX_DISTANCE));
}

export function identifyUser(db, descriptor) {
  const rows = db.prepare(`
    SELECT f.user_id, f.descriptor FROM faces f
    JOIN users u ON u.id = f.user_id WHERE u.is_active = 1
  `).all();

  const bestByUser = new Map();
  for (const { user_id, descriptor: saved } of rows) {
    const distance = getDistance(descriptor, JSON.parse(saved));
    if (distance < (bestByUser.get(user_id) ?? Infinity)) bestByUser.set(user_id, distance);
  }
  const [first, second] = [...bestByUser].sort((a, b) => a[1] - b[1]);
  if (!first || first[1] >= MAX_DISTANCE) return null;
  if (second && second[1] - first[1] < MARGIN_BETWEEN_PEOPLE) return null;
  return first[0];
}

export function belongsToAnotherUser(db, samples, userId) {
  const rows = db.prepare('SELECT descriptor FROM faces WHERE user_id <> ?').all(userId);
  return rows.some(({ descriptor }) => {
    const saved = JSON.parse(descriptor);
    return samples.some((sample) => getDistance(sample, saved) < MAX_DISTANCE);
  });
}
