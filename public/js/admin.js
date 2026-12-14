import {
  $, addCell, api, countLabel, createBadge, formatTime, getFirstRecordIds, loadPage, logout, runAction, showNotice,
} from './common.js';

async function loadRecords() {
  const selectedDate = $('#date').value;
  const { date, records } = await api(`/admin/records${selectedDate ? `?date=${selectedDate}` : ''}`);
  $('#date').value = date;
  const firstIds = getFirstRecordIds(records);
  const tableBody = $('#records');
  tableBody.replaceChildren();
  for (const record of records) {
    const row = tableBody.insertRow();
    addCell(row, record.name);
    addCell(row, record.scheduled_start);
    addCell(row, formatTime(record.clock_in));
    addCell(row, formatTime(record.clock_out));
    addCell(row, createBadge(record, firstIds.has(record.id)));
  }
  const lateCount = records.filter((record) => record.is_late).length;
  $('#summary').textContent = records.length
    ? `${countLabel(firstIds.size, 'person', 'people')} · ${countLabel(lateCount, 'late arrival', 'late arrivals')}`
    : 'No records on this day.';
}

function createInput(type, value, label) {
  const input = document.createElement('input');
  input.type = type;
  if (type === 'checkbox') input.checked = value;
  else input.value = value;
  input.setAttribute('aria-label', label);
  return input;
}

async function loadUsers() {
  const users = await api('/admin/users');
  const tableBody = $('#users');
  tableBody.replaceChildren();
  for (const user of users) {
    const row = tableBody.insertRow();
    const nameCell = addCell(row, user.name);
    const email = document.createElement('div');
    email.className = 'muted small';
    email.textContent = user.email;
    nameCell.append(email);

    const startTime = createInput('time', user.start_time, `Start time for ${user.name}`);
    const endTime = createInput('time', user.end_time, `End time for ${user.name}`);
    const tolerance = createInput('number', user.tolerance_min, `Tolerance for ${user.name}`);
    tolerance.min = 0;
    tolerance.max = 120;
    const isActive = createInput('checkbox', Boolean(user.is_active), `${user.name} is active`);
    const saveButton = document.createElement('button');
    saveButton.type = 'button';
    saveButton.className = 'button secondary';
    saveButton.textContent = 'Save';
    saveButton.addEventListener('click', () => runAction(saveButton, async () => {
      await api(`/admin/users/${user.id}`, {
        method: 'PUT',
        body: {
          start_time: startTime.value,
          end_time: endTime.value,
          tolerance_min: tolerance.value === '' ? null : Number(tolerance.value),
          is_active: isActive.checked,
        },
      });
      showNotice(`Changes to ${user.name} saved.`, 'ok');
    }));

    addCell(row, startTime);
    addCell(row, endTime);
    addCell(row, tolerance);
    addCell(row, user.has_face ? 'Registered' : 'No');
    addCell(row, isActive);
    addCell(row, saveButton);
  }
}

$('#date').addEventListener('change', (event) => {
  if (event.currentTarget.value) runAction(event.currentTarget, loadRecords);
});
$('#logout').addEventListener('click', (event) => runAction(event.currentTarget, logout));
loadPage(async () => {
  await loadRecords();
  await loadUsers();
});
