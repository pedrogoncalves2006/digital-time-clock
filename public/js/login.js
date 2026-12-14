import { $, api, runAction, showNotice } from './common.js';
import { captureFace } from './face.js';

const openDashboard = () => { location.href = '/dashboard'; };

for (const button of document.querySelectorAll('[data-show]')) {
  button.addEventListener('click', () => {
    showNotice('');
    for (const id of ['login', 'signup']) $(`#${id}`).hidden = id !== button.dataset.show;
  });
}

$('#face-login').addEventListener('click', (event) => runAction(event.currentTarget, async () => {
  const [descriptor] = await captureFace();
  await api('/login/face', { method: 'POST', body: { descriptor } });
  openDashboard();
}));

$('#login-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const body = Object.fromEntries(new FormData(event.currentTarget));
  runAction(event.submitter, async () => {
    await api('/login', { method: 'POST', body });
    openDashboard();
  });
});

$('#signup-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const { name, email, password, consent } = Object.fromEntries(new FormData(event.currentTarget));
  runAction(event.submitter, async () => {
    const body = { name, email, password };
    if (consent) Object.assign(body, { consent: true, faces: await captureFace(3) });
    await api('/signup', { method: 'POST', body });
    openDashboard();
  });
});
