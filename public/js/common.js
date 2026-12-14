export const $ = (selector) => document.querySelector(selector);

export async function api(path, { method = 'GET', body } = {}) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('Could not connect to the server.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw Object.assign(new Error(data.error ?? 'Something went wrong.'), { status: response.status });
  }
  return data;
}

export function showNotice(text, type = 'error') {
  const element = $('#notice');
  element.textContent = text;
  element.className = `notice ${type}`;
  element.hidden = !text;
}

export async function runAction(button, action) {
  showNotice('');
  button.disabled = true;
  try {
    await action();
  } catch (error) {
    if (error.status === 401 && location.pathname !== '/') location.href = '/';
    else if (error.name !== 'AbortError') showNotice(error.message);
  } finally {
    button.disabled = false;
  }
}

export async function loadPage(load) {
  try {
    await load();
  } catch (error) {
    if (error.status === 401) location.href = '/';
    else showNotice(error.message);
  }
}

export async function logout() {
  await api('/logout', { method: 'POST' });
  location.href = '/';
}

export const formatTime = (timestamp) => timestamp?.slice(11, 16) ?? '—';

export const formatDate = (date) => new Date(`${date}T00:00:00Z`)
  .toLocaleDateString('en-US', { dateStyle: 'medium', timeZone: 'UTC' });

export function formatDuration(totalMinutes) {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours ? `${hours}h ${String(minutes).padStart(2, '0')}min` : `${minutes} min`;
}

export const countLabel = (count, singular, plural) => `${count} ${count === 1 ? singular : plural}`;

export const toMilliseconds = (timestamp) => Date.parse(`${timestamp.replace(' ', 'T')}Z`);

export function getWorkedMinutes({ clock_in, clock_out }) {
  if (!clock_out) return 0;
  return Math.floor((toMilliseconds(clock_out) - toMilliseconds(clock_in)) / 60000);
}

export function addCell(row, content) {
  const cell = row.insertCell();
  cell.append(content);
  return cell;
}

export function createBadge(record, isFirst) {
  const element = document.createElement('span');
  if (record.is_late) {
    element.className = 'badge late';
    element.textContent = `${formatDuration(record.minutes_late)} late`;
  } else if (isFirst) {
    element.className = 'badge ok';
    element.textContent = 'On time';
  } else {
    element.className = 'badge';
    element.textContent = 'Back from break';
  }
  return element;
}

export function getFirstRecordIds(records) {
  const firstIds = new Map();
  for (const record of records) {
    const key = `${record.user_id}|${record.work_date}`;
    if (!firstIds.has(key) || record.id < firstIds.get(key)) firstIds.set(key, record.id);
  }
  return new Set(firstIds.values());
}
