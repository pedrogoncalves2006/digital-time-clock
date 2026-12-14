import {
  $, addCell, api, countLabel, createBadge, formatDate, formatDuration, formatTime,
  getFirstRecordIds, getWorkedMinutes, loadPage, logout, runAction, showNotice, toMilliseconds,
} from './common.js';
import { captureFace } from './face.js';

let nextType = 'in';
let clockOffset = null;

setInterval(() => {
  if (clockOffset === null) return;
  $('#clock').textContent = new Date(Date.now() + clockOffset).toISOString().slice(11, 19);
}, 250);

async function loadUser() {
  const user = await api('/me');
  clockOffset = toMilliseconds(user.now) - Date.now();
  $('#name').textContent = user.name;
  $('#schedule').textContent = `Schedule: ${user.start_time} to ${user.end_time}, with a ${user.tolerance_min} min tolerance`;

  const usedPassword = user.login_method === 'password';
  $('#admin-link').hidden = !(user.is_admin && usedPassword);

  nextType = user.open_record ? 'out' : 'in';
  $('#clock-button').textContent = user.open_record ? 'Clock out' : 'Clock in';
  $('#clock-button').disabled = false;
  $('#status').textContent = user.open_record
    ? `Working since ${formatTime(user.open_record.clock_in)}`
    : 'You are off the clock';

  $('#face-status').textContent = (user.has_face
    ? 'Your face is registered.'
    : 'Register your face to sign in without typing your password.')
    + (usedPassword ? '' : ' To change this, sign out and sign in with your password.');
  $('#face-consent').hidden = !usedPassword || user.has_face;
  $('#register-face').hidden = !usedPassword || user.has_face;
  $('#remove-face').hidden = !usedPassword || !user.has_face;
  if (!$('#month').value) $('#month').value = user.now.slice(0, 7);
}

async function loadRecords() {
  const records = await api(`/records?month=${$('#month').value}`);
  const firstIds = getFirstRecordIds(records);
  const tableBody = $('#records');
  tableBody.replaceChildren();
  for (const record of records) {
    const row = tableBody.insertRow();
    addCell(row, formatDate(record.work_date));
    addCell(row, formatTime(record.clock_in));
    addCell(row, formatTime(record.clock_out));
    addCell(row, record.clock_out ? formatDuration(getWorkedMinutes(record)) : '—');
    addCell(row, createBadge(record, firstIds.has(record.id)));
  }
  const lateCount = records.filter((record) => record.is_late).length;
  const total = records.reduce((sum, record) => sum + getWorkedMinutes(record), 0);
  $('#summary').textContent = records.length
    ? `Month total: ${formatDuration(total)} · ${countLabel(lateCount, 'late arrival', 'late arrivals')}`
    : 'No records this month.';
}

const loadDashboard = async () => {
  await loadUser();
  await loadRecords();
};

$('#clock-button').addEventListener('click', (event) => runAction(event.currentTarget, async () => {
  try {
    const record = await api('/clock', { method: 'POST', body: { type: nextType } });
    if (record.clock_out) showNotice(`Clocked out at ${formatTime(record.clock_out)}.`, 'ok');
    else if (record.is_late) showNotice(`Clocked in at ${formatTime(record.clock_in)}, ${formatDuration(record.minutes_late)} late.`);
    else showNotice(`Clocked in at ${formatTime(record.clock_in)}.`, 'ok');
  } finally {
    await loadDashboard();
  }
}));

$('#month').addEventListener('change', (event) => {
  if (event.currentTarget.value) runAction(event.currentTarget, loadRecords);
});

$('#register-face').addEventListener('click', (event) => runAction(event.currentTarget, async () => {
  if (!$('#consent').checked) throw new Error('Check the consent box to register your face.');
  const faces = await captureFace(3);
  await api('/face', { method: 'PUT', body: { faces, consent: true } });
  await loadUser();
  showNotice('Face registered. You can now use it to sign in.', 'ok');
}));

$('#remove-face').addEventListener('click', (event) => {
  if (!confirm('Remove your face data? You can still sign in with your password.')) return;
  runAction(event.currentTarget, async () => {
    await api('/face', { method: 'DELETE' });
    $('#consent').checked = false;
    await loadUser();
    showNotice('Face data removed.', 'ok');
  });
});

$('#logout').addEventListener('click', (event) => runAction(event.currentTarget, logout));
loadPage(loadDashboard);
