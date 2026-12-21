(() => {
$('#art').innerHTML = [0, 1, 2, 3, 4].map(i => `<g transform="translate(${i * 1317})">${shapes()}</g>`).join('');
[...$('#art').children].forEach((g, i) => place(g, i % 2 ? STRIP2 : STRIP, 0, 0, 1));
$('#print').onclick = () => print();

const form = $('#mail'), f = form.elements, err = $('.err', form);
f.hour.innerHTML = [...Array(24).keys()].map(h => `<option value="${h}">${h % 12 || 12}:00 ${h < 12 ? 'AM' : 'PM'}</option>`).join('');
f.emails.value = cfg.emails.join('\n'); f.hour.value = cfg.hour; f.daily.checked = cfg.daily;
$('#openMail').onclick = e => { form.hidden = !form.hidden; e.target.setAttribute('aria-expanded', !form.hidden); if (!form.hidden) f.emails.focus(); };

let timer;
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(timer); timer = setTimeout(() => t.classList.remove('on'), 3500); }
async function ask(data, done) {
  const buttons = $$('button', form); buttons.forEach(b => b.disabled = true); err.textContent = '';
  const { status, data: answer } = await call('/portal/api/report/', { emails: f.emails.value, daily: f.daily.checked, hour: +f.hour.value, ...data }, 45000);
  buttons.forEach(b => b.disabled = false);
  if (status === 401) location.href = '/login/?next=/portal/report/';
  else if (status === 200) toast(done(answer));
  else err.textContent = answer.error || (status ? 'Something went wrong. Try again.' : 'No connection. Check it and try again.');
}
$('#sendNow').onclick = () => ask({ action: 'send' }, () => 'Report sent');
form.onsubmit = e => { e.preventDefault(); ask({}, a => a.daily ? `Report will be sent every day at ${f.hour.selectedOptions[0].text}` : 'Daily email is off'); };
})();
