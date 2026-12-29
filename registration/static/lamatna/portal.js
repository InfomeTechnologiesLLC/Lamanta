(() => {
const API = '/portal/api/', TRAVEL = { car: 'Own car', bus: 'Bus', none: 'Neither' };
const MAIL = { open: 'Opened', sent: 'Not opened', pending: 'Sending', failed: 'Failed', none: 'Not sent' };
['#ovMap', '#liveMap'].forEach(s => drawArena($(s)));

/* ---------- requests ---------- */
async function get(path, data) {
  const { status, data: out } = await call(API + path, data);
  if (status === 401) { location.href = '/login/?next=/portal/'; return null; }
  const bad = status < 200 || status >= 300;
  $('#offline').hidden = !bad;
  if (bad) $('#offline').textContent = status ? 'Something went wrong on the server. Reload the page to try again.' : 'No connection. What you see may be out of date.';
  return bad ? null : out;
}

// For actions: gives back the server's answer, so the form can show what to correct
async function post(path, data, ms) {
  const r = await call(API + path, data, ms);
  if (r.status === 401) location.href = '/login/?next=/portal/';
  return { ok: r.status === 200, ...r };
}
const why = r => r.status === 0 ? 'No connection. Check it and try again.' : r.data.error === 'changed' ? `The list now has ${fmt(r.data.count)} people. Check it, then try again.`
  : r.data.error === 'nobody' ? 'Nobody is selected.' : r.status >= 502 || r.status === 422 && r.data.error ? r.data.error : 'Something went wrong. Try again.';

let toastTimer;
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 2600); }
document.addEventListener('pointermove', e => { const h = e.target.closest && e.target.closest('[data-tip]'), t = $('#tip'); t.classList.toggle('on', !!h); if (h) { t.textContent = h.dataset.tip; t.style.left = Math.min(innerWidth - 90, Math.max(90, e.clientX)) + 'px'; t.style.top = e.clientY + 'px'; } });
function countUp(el, to) {
  if (calm) return void (el.textContent = fmt(to));
  const t0 = performance.now(); (function f(t) { const k = Math.min(1, Math.max(0, (t - t0) / 1100)); el.textContent = fmt(Math.round(to * (1 - (1 - k) ** 4))); if (k < 1) requestAnimationFrame(f); })(t0);
}
const zoneRows = (get, of) => ZONES.map(z => { const a = get(z), b = of(z); return `<div class="zl" style="--z:${z.hex}"><button class="nm" data-go="zone:${z.id}">${esc(z.en)}</button><div class="t"${b === null ? ' style="visibility:hidden"' : ''}><i style="width:${b ? Math.min(100, a / b * 100) : 0}%"></i></div><span>${fmt(a)}${b === null ? '' : ` of ${fmt(b)}`}</span></div>`; }).join('');

/* ---------- overview ---------- */
async function overview() {
  const d = await get('overview/'); if (!d) return;
  const pct = d.sent ? (d.opened / d.sent * 100).toFixed(1) : '0.0';
  $('#asOf').textContent = `As of ${d.as_of}`; countUp($('#total'), d.total);
  $('#failed').hidden = !d.failed; $('#failed').innerHTML = `${fmt(d.failed)} confirmation ${d.failed === 1 ? 'email' : 'emails'} couldn’t be delivered. <button class="nm" data-go="mail:failed">See who</button>`;
  $('#facts').innerHTML = [['QR emails sent', fmt(d.sent)], ['QR emails opened', `${fmt(d.opened)} <small>${pct}%</small>`], ...Object.entries(TRAVEL).map(([k, l]) => [l, fmt(d.travel[k])])].map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('');
  const max = Math.max(1, ...d.entities.map(e => e.total));
  $('#entities').innerHTML = `<thead><tr><th>Entity</th><th class="barcell"></th><th>Total</th><th>Car</th><th>Bus</th><th>Neither</th></tr></thead><tbody>${d.entities.map(r => `<tr><td><button class="nm" data-go="entity:${esc(r.name)}">${esc(r.name)}</button></td><td class="barcell"><div class="bar">${Object.keys(TRAVEL).filter(k => r[k]).map(k => `<i class="${k}" style="width:${r[k] / max * 100}%" data-tip="${esc(r.name)}, ${TRAVEL[k].toLowerCase()}: ${fmt(r[k])}"></i>`).join('')}</div></td><td>${fmt(r.total)}</td><td>${fmt(r.car)}</td><td>${fmt(r.bus)}</td><td>${fmt(r.none)}</td></tr>`).join('')}</tbody><tfoot><tr><td>Total</td><td></td><td>${fmt(d.total)}</td><td>${fmt(d.travel.car)}</td><td>${fmt(d.travel.bus)}</td><td>${fmt(d.travel.none)}</td></tr></tfoot>`;
  // Without a seat limit there is no "full", so the map shows each zone against the busiest one
  const most = Math.max(1, ...Object.values(d.zones).map(z => z.taken));
  fillArena($('#ovMap'), Object.fromEntries(ZONES.map(z => [z.id, d.zones[z.id].taken / (d.zones[z.id].capacity ?? most)])));
  $('#noLimits').hidden = ZONES.filter(z => SEATING[z.id]).every(z => d.zones[z.id].capacity !== null);
  $('#ovZones').innerHTML = `<table class="seat-table"><thead><tr><th>Zone</th><th>Seats</th><th>Taken</th><th>Left</th></tr></thead><tbody>${ZONES.map(z => { const { taken: n, capacity: c } = d.zones[z.id]; return `<tr style="--z:${z.hex}"><td><i class="dot-z"></i><button class="nm" data-go="zone:${z.id}">${esc(z.en)}</button></td><td>${c === null ? '–' : fmt(c)}</td><td>${fmt(n)}</td><td>${c === null ? '' : fmt(Math.max(0, c - n))}</td></tr>`; }).join('')}</tbody></table>`;
  const top = Math.max(1, ...d.days.map(x => x[1])), every = Math.ceil(d.days.length / 6) || 1;
  $('#days').innerHTML = d.days.map(([day, n], i) => { const l = new Date(day + 'T00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }); return `<div data-tip="${l}: ${fmt(n)}"><i style="height:${n / top * 100}%;--i:${i}"></i>${i % every ? '' : `<em>${l}</em>`}</div>`; }).join('') || '<p class="sub">Registrations will appear here once people sign up.</p>';
}

/* ---------- attendees ---------- */
const GROUPS = {
  entity: ['Entity', cfg.entities.map(e => [e, e])], zone: ['Seating zone', ZONES.map(z => [z.id, z.en])], travel: ['Travel', Object.entries(TRAVEL)],
  mail: ['QR email', Object.entries(MAIL)], arrival: ['Check-in', [['in', 'Arrived'], ['out', 'Not arrived']]] };
const PRIV = ZONES.filter(z => z.priv).map(z => z.id);
const VIEWS = [['Everyone', {}], ['Email not opened', { mail: ['sent'] }], ['Needs a bus', { travel: ['bus'] }], ['No transport', { travel: ['none'] }], ['VIP guests', { zone: PRIV }], ['VIPs not arrived', { zone: PRIV, arrival: ['out'] }]];
const blank = () => ({ q: '', from: '', to: '', ...Object.fromEntries(Object.keys(GROUPS).map(k => [k, new Set()])) });
let flt = blank(), sort = { k: 'at', d: 'desc' }, limit = 25, asked = 0, shown = [], found = 0;

function query() {
  const p = new URLSearchParams({ sort: sort.k, dir: sort.d });
  ['q', 'from', 'to'].forEach(k => flt[k] && p.set(k, flt[k])); Object.keys(GROUPS).forEach(k => flt[k].forEach(v => p.append(k, v)));
  return p;
}
$('#fPanel').innerHTML = Object.entries(GROUPS).map(([k, [t, o]]) => `<fieldset><legend>${t}</legend><div>${o.map(([v, l]) => `<label class="chip"${k === 'zone' ? ` style="--z:${Z[v].hex}"` : ''}><input type="checkbox" data-f="${k}" value="${esc(v)}"><span>${k === 'zone' ? '<i class="dot"></i>' : ''}${esc(l)}<em></em></span></label>`).join('')}</div></fieldset>`).join('')
  + '<fieldset><legend>Registered between</legend><div class="dates"><label><span class="vh">From</span><input type="date" data-d="from"></label><span>and</span><label><span class="vh">To</span><input type="date" data-d="to"></label></div></fieldset>';
$('#views').innerHTML = VIEWS.map(([t], i) => `<button data-view="${i}">${t}</button>`).join('');
const isView = v => !flt.q && !flt.from && !flt.to && Object.keys(GROUPS).every(k => { const w = v[k] || []; return flt[k].size === w.length && w.every(x => flt[k].has(x)); });
const nice = d => new Date(d + 'T00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

async function people() {
  // Controls respond at once; the rows follow when the server answers
  $$('[data-f]').forEach(i => i.checked = flt[i.dataset.f].has(i.value)); $$('[data-d]').forEach(i => { if (i.value !== flt[i.dataset.d]) i.value = flt[i.dataset.d]; });
  if ($('#q').value.trim() !== flt.q) $('#q').value = flt.q;
  $$('[data-view]').forEach(b => b.setAttribute('aria-pressed', isView(VIEWS[b.dataset.view][1])));
  const on = Object.entries(GROUPS).flatMap(([k, g]) => g[1].filter(([v]) => flt[k].has(v)).map(([v, l]) => [k, v, `${g[0]}: ${l}`]));
  if (flt.from) on.push(['from', '', `From ${nice(flt.from)}`]); if (flt.to) on.push(['to', '', `Until ${nice(flt.to)}`]);
  $('#applied').innerHTML = on.map(([k, v, l]) => `<button data-off="${k}" data-v="${esc(v)}" aria-label="Remove filter ${esc(l)}">${esc(l)}<svg><use href="#i-cross"/></svg></button>`).join('') + (on.length || flt.q ? '<button class="clear" data-off="all">Clear all</button>' : '');
  $('#download').href = '/portal/attendees.xlsx?' + query();

  const turn = ++asked, p = query(); p.set('limit', limit);
  const d = await get('people/?' + p); if (!d || turn !== asked) return;
  $('#found').textContent = d.found === d.total ? `${fmt(d.total)} people` : `${fmt(d.found)} of ${fmt(d.total)} people`; $('#more').hidden = d.found <= d.rows.length;
  $$('[data-f]').forEach(i => { const n = d.counts[i.dataset.f][i.value] || 0; $('em', i.parentNode).textContent = fmt(n); i.parentNode.classList.toggle('zero', !n); });
  const th = [['name', 'Name'], ['email', 'Work email'], ['entity', 'Entity'], ['travel', 'Travel'], ['zone', 'Zone'], ['at', 'Registered'], ['mail', 'QR email']];
  shown = d.rows.map(r => r.pk); found = d.found;
  $('#people').innerHTML = `<thead><tr><th class="tick"><label><input type="checkbox" id="tickAll"><span class="vh">Select everyone shown</span></label></th>${th.map(([k, l]) => `<th aria-sort="${sort.k === k ? (sort.d === 'asc' ? 'ascending' : 'descending') : 'none'}"><button data-sort="${k}">${l}<i>${sort.k === k ? (sort.d === 'asc' ? '↑' : '↓') : ''}</i></button></th>`).join('')}</tr></thead><tbody>${d.rows.map(r => `<tr data-pk="${r.pk}"><td class="tick"><label><input type="checkbox" data-tick="${r.pk}"><span class="vh">Select ${esc(r.name)}</span></label></td><td><button class="nm">${esc(r.name)}</button><br><small>${r.id}</small></td><td>${esc(r.email)}</td><td>${esc(r.entity)}</td><td>${TRAVEL[r.travel]}</td><td style="--z:${Z[r.zone].hex}"><i class="dot"></i>${esc(Z[r.zone].en)}</td><td>${r.day}</td><td>${MAIL[r.mail]}</td></tr>`).join('') || `<tr><td colspan="8">${d.total ? 'No one matches these filters. Remove one above, or clear them all.' : 'No one has registered yet.'}</td></tr>`}</tbody>`;
  drawTicks();
}
const refilter = () => { limit = 25; if (sel.all) clearTicks(); return people(); };
const setView = v => { flt = blank(); Object.entries(v).forEach(([k, a]) => flt[k] = new Set(a)); refilter(); };
let typing; $('#q').addEventListener('input', e => { flt.q = e.target.value.trim(); clearTimeout(typing); typing = setTimeout(refilter, 220); });
$('#fPanel').addEventListener('change', e => { const { f, d } = e.target.dataset; if (f) flt[f][e.target.checked ? 'add' : 'delete'](e.target.value); if (d) flt[d] = e.target.value; refilter(); });
$('#views').onclick = e => { const b = e.target.closest('[data-view]'); if (b) setView(VIEWS[b.dataset.view][1]); };
$('#applied').onclick = e => { const b = e.target.closest('[data-off]'); if (!b) return; const k = b.dataset.off; if (k === 'all') flt = blank(); else if (GROUPS[k]) flt[k].delete(b.dataset.v); else flt[k] = ''; refilter(); $('#q').focus({ preventScroll: true }); };
$('#more').onclick = () => { limit += 75; people(); };
const togglePanel = open => { $('#fPanel').hidden = !open; $('#fToggle').setAttribute('aria-expanded', open); $('#fToggle').textContent = open ? 'Hide filters' : 'Show filters'; };
$('#fToggle').onclick = () => togglePanel($('#fPanel').hidden); togglePanel(innerWidth > 760);
$('#people').onclick = async e => {
  if (e.target.closest('.tick')) return;
  const s = e.target.closest('[data-sort]');
  if (s) { const k = s.dataset.sort; sort = { k, d: sort.k === k ? (sort.d === 'asc' ? 'desc' : 'asc') : k === 'at' ? 'desc' : 'asc' }; await refilter(); return void $(`[data-sort=${k}]`).focus(); }
  const tr = e.target.closest('[data-pk]'); if (tr) openPerson(tr.dataset.pk);
};
$('.work').addEventListener('click', e => { const b = e.target.closest('[data-go]'); if (!b) return; const i = b.dataset.go.indexOf(':'), k = b.dataset.go.slice(0, i), v = b.dataset.go.slice(i + 1), day = tab === 'live'; show('people', day ? { [k]: [v], arrival: ['in'] } : { [k]: [v] }); scrollTo(0, 0); });

/* ---------- selecting many ---------- */
// all: everyone matching the filter, including rows not on screen. n: how many staff saw when they chose that
let sel = { all: false, pks: new Set(), n: 0, filter: '' };
function clearTicks() { sel = { all: false, pks: new Set(), n: 0, filter: '' }; drawTicks(); }
const selected = () => sel.all ? sel.n : sel.pks.size;
const target = () => sel.all ? { filter: sel.filter, expect: sel.n } : { pks: [...sel.pks] };
const count = n => n === 1 ? '1 person' : `${fmt(n)} people`;
function selectEveryone() { sel = { all: true, pks: new Set(), n: found, filter: query().toString() }; drawTicks(); }
function drawTicks() {
  $$('[data-tick]').forEach(i => { i.checked = sel.all || sel.pks.has(+i.dataset.tick); i.closest('tr').classList.toggle('picked', i.checked); });
  const ticks = $$('[data-tick]'), on = ticks.filter(i => i.checked).length, head = $('#tickAll');
  if (head) { head.checked = on > 0 && on === ticks.length; head.indeterminate = on > 0 && on < ticks.length; }
  $('#bulk').hidden = !selected(); $('#selN').textContent = `${count(selected())} selected`;
  const offer = !sel.all && head && head.checked && found > shown.length; $('#selAll').hidden = !offer; $('#selAll').textContent = `Select all ${fmt(found)} in this list`;
}
$('#people').addEventListener('change', e => {
  const one = e.target.dataset.tick, set = (pk, on) => sel.pks[on ? 'add' : 'delete'](pk);
  if (sel.all) sel = { all: false, pks: new Set(shown), n: 0, filter: '' };
  if (one) set(+one, e.target.checked); else if (e.target.id === 'tickAll') shown.forEach(pk => set(pk, e.target.checked)); else return;
  drawTicks();
});
$('#selAll').onclick = selectEveryone;
$('#bulk').onclick = e => { const b = e.target.closest('[data-bulk]'); if (b) ({ clear: clearTicks, zone: askZone, resend: askResend, remind: askReminder })[b.dataset.bulk](); };

/* ---------- dialog ---------- */
const box = new bootstrap.Modal('#dialog'), boxForm = $('#dialog form'); let boxGo;
// go() returns an error message, or nothing when it is done
function dialog(title, html, button, go, wide) {
  $('#dialogTitle').textContent = title; $('#dialogBody').innerHTML = html; $('#dialogGo').textContent = button; $('#dialogGo').disabled = false; $('#dialogErr').textContent = '';
  $('#dialog .modal-dialog').classList.toggle('modal-xl', !!wide); boxGo = go; box.show();
}
boxForm.onsubmit = async e => {
  e.preventDefault(); const b = $('#dialogGo'); if (b.disabled) return; b.disabled = true; $('#dialogErr').textContent = '';
  const problem = await boxGo(); b.disabled = false; if (problem) $('#dialogErr').textContent = problem; else box.hide();
};
const spell = m => m < 2 ? 'about a minute' : m < 90 ? `about ${m} minutes` : `about ${Math.round(m / 60)} hours`;
async function check() {
  const r = await post('bulk/', { action: 'check', ...target() });
  if (r.ok) return r.data;
  if (r.data.error === 'changed') { clearTicks(); await people(); }
  toast(why(r)); return null;
}
async function zoneOptions(chosen) {
  const d = await get('zones/') || {};
  return { d, html: ZONES.map(z => { const i = d[z.id]; return `<option value="${z.id}" ${z.id === chosen ? 'selected' : ''}>${esc(z.en)}${i ? ` (${fmt(i.taken)}${i.capacity === null ? ' seated' : ` of ${fmt(i.capacity)} seats`})` : ''}</option>`; }).join('') };
}
async function askZone() {
  const [c, z] = [await check(), await zoneOptions()]; if (!c) return;
  dialog(`Move ${count(c.count)} to another zone`, `<label class="line">New zone<select class="pick-zone" id="bulkZone">${z.html}</select></label><p class="alert-line" id="over" hidden></p>
    <label class="tickline"><input type="checkbox" id="bulkSend" checked><span>Send them their confirmation again, so the QR code shows the new colour</span></label><p class="sub">Their current QR code keeps working either way.</p>`,
  `Move ${count(c.count)}`, async () => {
    const zone = $('#bulkZone').value, r = await post('bulk/', { action: 'zone', zone, send: $('#bulkSend').checked, ...target() }, 60000); if (!r.ok) return why(r);
    const same = c.count - r.data.count; toast(`${count(r.data.count)} moved to ${Z[zone].en}${same ? `, ${fmt(same)} already there` : ''}`); clearTicks(); people();
  });
  const warn = () => { const i = z.d[$('#bulkZone').value], over = i && i.capacity !== null && i.taken + c.count > i.capacity; $('#over').hidden = !over; if (over) $('#over').textContent = `This zone has ${fmt(Math.max(0, i.capacity - i.taken))} free seats. You can still move them.`; };
  $('#bulkZone').onchange = warn; warn();
}
async function askResend() {
  const c = await check(); if (!c) return;
  dialog(`Send the confirmation again to ${count(c.count)}?`, `<p>Each person gets their registration email with their QR code. Sending takes ${spell(c.minutes)}.</p>`, `Send to ${count(c.count)}`, async () => {
    const r = await post('bulk/', { action: 'resend', ...target() }, 60000); if (!r.ok) return why(r);
    toast(`${count(r.data.count)} will get the email in ${spell(c.minutes)}`); clearTicks(); people();
  });
}

/* ---------- reminders ---------- */
async function askReminder() {
  const c = await check(); if (!c) return;
  const d = cfg.draft, ref = crypto.randomUUID ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, x => (+x ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> +x / 4).toString(16));
  const field = (k, label, html) => `<label class="line">${label}${html}<em class="err" data-err="${k}"></em></label>`;
  dialog(`Send a reminder to ${count(c.count)}`, `<div class="compose"><div>
      ${field('subject', 'Subject', `<input name="subject" maxlength="150" value="${esc(d.subject)}">`)}
      ${field('text_en', 'Message in English', `<textarea name="text_en" rows="6">${esc(d.text_en)}</textarea>`)}
      ${field('text_ar', 'Message in Arabic', `<textarea name="text_ar" rows="6" dir="rtl" lang="ar">${esc(d.text_ar)}</textarea>`)}
      <p class="sub">The greeting with their name, the QR code and the registration number are added for you. Sending takes ${spell(c.minutes)}.</p>
      ${field('to', 'Send a test first', '<div class="testrow"><input name="to" type="email" placeholder="Your email" autocomplete="email"><button type="button" class="btn small ghost" id="sendTest">Send test</button></div>')}
    </div><div><p class="line-h">Preview with a sample guest</p><iframe id="mailView" title="Email preview" sandbox></iframe></div></div>`,
  `Send to ${count(c.count)}`, async () => {
    const r = await post('remind/', { action: 'send', ref, ...text(), ...target() }, 60000); if (!r.ok) return errs(r);
    toast(`Reminder is on its way to ${count(r.data.count)}`); clearTicks(); show('reminders');
  }, true);
  const text = () => Object.fromEntries(['subject', 'text_en', 'text_ar'].map(k => [k, boxForm.elements[k].value]));
  const errs = r => { const e = r.data.errors || {}; $$('[data-err]', boxForm).forEach(x => x.textContent = e[x.dataset.err] || ''); return r.data.errors ? 'Check the marked fields.' : why(r); };
  let wait, turn = 0;
  const draw = async () => { const t = ++turn, r = await post('remind/', { action: 'preview', ...text() }); const view = $('#mailView'); if (t !== turn || !view) return; if (r.ok) { errs({ data: { errors: {} } }); view.srcdoc = r.data.html; } else errs(r); };
  $$('[name=subject],textarea', boxForm).forEach(i => i.oninput = () => { clearTimeout(wait); wait = setTimeout(draw, 500); }); draw();
  $('#sendTest').onclick = async e => {
    const b = e.target; b.disabled = true; $('#dialogErr').textContent = ''; const r = await post('remind/', { action: 'test', to: boxForm.elements.to.value.trim(), ...text() }, 45000); b.disabled = false;
    if (r.ok) { errs({ data: { errors: {} } }); toast('Test sent. Check your inbox.'); } else $('#dialogErr').textContent = errs(r);
  };
}
async function reminders() {
  clearTimeout(poll); const d = await get('reminders/'); if (tab !== 'reminders') return; if (!d) return void (poll = setTimeout(reminders, 5000));
  $('#reminders').innerHTML = d.rows.map(r => `<article class="rem"><div><h3>${esc(r.subject)}</h3><p class="sub">${r.at}${r.by ? ` by ${esc(r.by)}` : ''}</p></div>
    <div class="zl" style="--z:var(--teal-d)"><span></span><div class="t"><i style="width:${r.total ? r.sent / r.total * 100 : 0}%"></i></div><span>${fmt(r.sent)} of ${fmt(r.total)}</span></div>
    <p>${[r.waiting && `${fmt(r.waiting)} waiting`, r.failed && `${fmt(r.failed)} failed`, r.stopped && `Stopped, ${fmt(r.stopped)} not sent`].filter(Boolean).join(', ') || 'All sent'}</p>
    ${r.waiting ? `<button class="btn small ghost" data-stop="${r.pk}">Stop sending</button>` : ''}</article>`).join('') || '<p>No reminders yet. Choose who to remind in Attendees, then send them a message.</p>';
  if (d.rows.some(r => r.waiting)) poll = setTimeout(reminders, 5000);
}
$('#reminders').onclick = e => {
  const b = e.target.closest('[data-stop]'); if (!b) return;
  dialog('Stop this reminder?', '<p>People still waiting won’t get it. Emails already sent can’t be taken back.</p>', 'Stop sending', async () => { const r = await post('reminders/', { cancel: +b.dataset.stop }); if (!r.ok) return why(r); toast('Reminder stopped'); reminders(); });
};
$('#newReminder').onclick = () => { show('people'); toast('Filter or tick the people to remind, then choose Send reminder'); };

/* ---------- add or edit a person ---------- */
const ERR = { e_name: 'Enter their full name', e_email: 'Enter a valid email', e_dup: 'Someone is already registered with this email', e_pick: 'Choose one' };
async function personForm(p) {
  const z = await zoneOptions(p ? p.zone : ''), yn = v => `<option value="">Choose</option><option value="yes" ${v === true ? 'selected' : ''}>Yes</option><option value="no" ${v === false ? 'selected' : ''}>No</option>`;
  const line = (k, label, html) => `<label data-line="${k}">${label}${html}<em class="err" data-err="${k}"></em></label>`;
  $('#personName').textContent = p ? 'Edit details' : 'Add person';
  $('#personBody').innerHTML = `<form novalidate>${line('name', 'Full name', `<input name="name" maxlength="120" value="${p ? esc(p.name) : ''}">`)}${line('email', 'Work email', `<input name="email" type="email" maxlength="200" value="${p ? esc(p.email) : ''}">`)}
    ${line('entity', 'Entity', `<select name="entity"><option value="">Choose</option>${cfg.entities.map(e => `<option ${p && p.entity === e ? 'selected' : ''}>${esc(e)}</option>`).join('')}</select>`)}
    ${line('car', 'Coming in their own car?', `<select name="car">${yn(p && p.car)}</select>`)}${line('bus', 'Needs the bus?', `<select name="bus">${yn(p && p.bus)}</select>`)}
    ${line('zone', 'Seating zone', `<select name="zone">${p ? '' : '<option value="">Choose</option>'}${z.html}</select>`)}
    ${p ? '<p class="sub" id="newMail" hidden>Saving sends a new confirmation to this address.</p>' : '<label class="tickline"><input type="checkbox" name="send" checked><span>Email them their QR code</span></label><label class="tickline"><input type="checkbox" name="here"><span>They’re here now: check them in</span></label>'}
    <p class="err" id="formErr" role="alert"></p><button class="btn">${p ? 'Save changes' : 'Add person'}</button><button type="button" class="btn ghost mt-2" id="formBack">Cancel</button></form>`;
  const f = $('#personBody form'), v = k => f.elements[k].value;
  const fit = () => { $('[data-line=bus]').hidden = !(v('car') === 'no' && cfg.bus.includes(v('entity'))); if (p) $('#newMail').hidden = v('email').trim().toLowerCase() === p.email; };
  f.oninput = fit; fit(); panel.show(); $('#formBack').onclick = () => p ? person(p) : panel.hide();
  f.onsubmit = async e => {
    e.preventDefault(); const b = $('.btn', f); if (b.disabled) return; b.disabled = true;
    const data = Object.fromEntries(['name', 'email', 'entity', 'car', 'bus', 'zone'].map(k => [k, v(k)])); if (p) data.action = 'edit'; else Object.assign(data, { send: f.elements.send.checked, here: f.elements.here.checked });
    const r = await post(p ? `people/${p.pk}/` : 'people/add/', data); b.disabled = false; const bad = r.data.errors || {};
    $$('[data-err]', f).forEach(x => x.textContent = ERR[bad[x.dataset.err]] || ''); $('#formErr').textContent = r.ok || r.data.errors ? '' : why(r);
    if (!r.ok) { const first = $$('[data-err]', f).find(x => x.textContent); if (first) $('input,select', first.parentNode).focus(); return; }
    person(r.data); toast(p ? 'Changes saved' : `${r.data.name} added`); reload();
  };
}
$('#addPerson').onclick = () => personForm(null);

/* ---------- one person ---------- */
const panel = new bootstrap.Offcanvas('#person');
async function openPerson(pk) { const p = await get(`people/${pk}/`); if (p) { person(p); panel.show(); } }
function person(p) {
  $('#personName').textContent = p.name;
  const mail = { open: `Opened ${p.opened}`, sent: `Sent ${p.sent}, not opened`, pending: p.error ? 'Trying again soon' : 'Waiting to send', failed: 'Could not be delivered', none: 'Not sent' }[p.mail];
  $('#personBody').innerHTML = `<p class="sub">${esc(p.email)}</p><div class="qr"><img src="/portal/qr/${p.pk}.png?z=${p.zone}" width="220" height="220" alt="QR code"></div><p class="reg"><b>${p.id}</b></p>
  <dl><dt>Entity</dt><dd>${esc(p.entity)}</dd><dt>Travel</dt><dd>${TRAVEL[p.travel]}</dd><dt>Email</dt><dd>${mail}</dd><dt>Check-in</dt><dd>${p.arrived ? `${p.arrived}${p.desk ? ', ' + esc(p.desk) : ''}` : 'Not arrived'}</dd></dl>
  ${p.error ? `<p class="alert-line">Mail server said: ${esc(p.error)}</p>` : ''}
  <label>Seating zone<select class="pick-zone">${ZONES.map(z => `<option value="${z.id}" ${z.id === p.zone ? 'selected' : ''}>${esc(z.en)}</option>`).join('')}</select></label>
  <button class="btn" id="edit">Edit details</button><button class="btn ghost mt-2" data-act="resend">${p.mail === 'none' ? 'Send the email' : 'Send the email again'}</button>${p.arrived ? '<button class="btn ghost mt-2" data-act="undo_checkin">Undo check-in</button>' : ''}${cfg.canDelete ? '<button class="link-btn danger mt-3" id="deletePerson">Delete this guest</button>' : ''}
  ${p.history.length ? `<h3>History</h3><ol class="history">${p.history.map(h => `<li>${esc(h.what)}<span>${esc(h.who)}, ${h.at}</span></li>`).join('')}</ol>` : ''}`;
  $('#edit').onclick = () => personForm(p);
  if ($('#deletePerson')) $('#deletePerson').onclick = () => { panel.hide(); askDelete(p); };
  const act = async (data, message) => { const n = await get(`people/${p.pk}/`, data); if (n) { person(n); toast(message); reload(); } };
  $('.pick-zone').onchange = e => act({ action: 'zone', zone: e.target.value }, `Moved to ${Z[e.target.value].en}. Send the email again to update their QR colour.`);
  $$('[data-act]').forEach(b => b.onclick = () => { b.disabled = true; act({ action: b.dataset.act }, b.dataset.act === 'resend' ? 'Email is on its way' : 'Check-in undone'); });
}

function askDelete(p) {
  dialog('Delete this guest?', `<p><b>${esc(p.name)}</b> (${p.id})<br>${esc(p.email)}</p><p>Their QR code stops working and their seat is free again. They can register again with the same email.</p>${p.arrived ? '<p class="alert-line">This guest has already checked in.</p>' : ''}<p><b>This can’t be undone.</b></p>`, 'Delete guest', async () => {
    const r = await post(`people/${p.pk}/`, { action: 'delete' }); if (!r.ok && r.status !== 404) return why(r);
    toast(`${p.name} deleted`); clearTicks(); reload();
  });
}

/* ---------- checked in ---------- */
let poll, arrLimit = 50, arrTurn = 0, arrDrawn = '';
const reload = () => tab === 'arrivals' ? arrivals() : people();
$('#arrZone').innerHTML = `<option value="">All zones</option>${ZONES.map(z => `<option value="${z.id}">${esc(z.en)}</option>`).join('')}`;
async function arrivals() {
  clearTimeout(poll); const turn = ++arrTurn, p = new URLSearchParams(), q = $('#arrQ').value.trim(), zone = $('#arrZone').value;
  if (q) p.set('q', q); if (zone) p.set('zone', zone);
  $('#arrDownload').href = '/portal/checked-in.xlsx?' + p; p.set('limit', arrLimit);
  const d = await get('arrivals/?' + p); if (tab !== 'arrivals' || turn !== arrTurn) return;
  poll = setTimeout(arrivals, 5000); if (!d) return;
  $('#arrFound').textContent = q || zone ? `${fmt(d.found)} of ${fmt(d.total)} checked in` : `${fmt(d.total)} of ${fmt(d.guests)} guests checked in`; $('#arrMore').hidden = d.found <= d.rows.length;
  const html = `<thead><tr><th>Name</th><th>Checked in at</th><th>Desk</th><th>Zone</th><th>Entity</th><th>Work email</th></tr></thead><tbody>${d.rows.map(r => `<tr data-pk="${r.pk}"><td><button class="nm">${esc(r.name)}</button><br><small>${r.id}</small></td><td><b>${r.time}</b><br><small>${r.day}</small></td><td>${esc(r.desk) || '–'}${r.by ? `<br><small>${esc(r.by)}</small>` : ''}</td><td style="--z:${Z[r.zone].hex}"><i class="dot"></i>${esc(Z[r.zone].en)}</td><td>${esc(r.entity)}</td><td>${esc(r.email)}</td></tr>`).join('') || `<tr class="none"><td colspan="6">${d.total ? 'No checked-in guest matches this search.' : 'No one has checked in yet. Guests appear here as soon as they are scanned.'}</td></tr>`}</tbody>`;
  if (html !== arrDrawn) $('#arrivals').innerHTML = arrDrawn = html;  // unchanged rows stay put, so a click or the keyboard focus isn't lost
}
let arrTyping; $('#arrQ').addEventListener('input', () => { clearTimeout(arrTyping); arrTyping = setTimeout(() => { arrLimit = 50; arrivals(); }, 220); });
$('#arrZone').onchange = () => { arrLimit = 50; arrivals(); };
$('#arrMore').onclick = () => { arrLimit += 200; arrivals(); };
$('#arrivals').onclick = e => { const tr = e.target.closest('[data-pk]'); if (tr) openPerson(tr.dataset.pk); };

/* ---------- event day ---------- */
async function live() {
  clearTimeout(poll); const d = await get('live/'); if (tab !== 'live') return; poll = setTimeout(live, 3000); if (!d) return;
  const at = z => d.zones[z.id] || { total: 0, arrived: 0 };
  $('#inN').textContent = fmt(d.arrived); $('#inOf').textContent = `of ${fmt(d.total)} arrived`;
  fillArena($('#liveMap'), Object.fromEntries(ZONES.map(z => [z.id, at(z).total ? at(z).arrived / at(z).total : 0]))); $('#liveZones').innerHTML = zoneRows(z => at(z).arrived, z => at(z).total);
  const key = d.latest.map(p => p.id).join(), feed = $('#feed'); if (feed.dataset.key === key && feed.children.length) return; feed.dataset.key = key;
  feed.innerHTML = d.latest.map(p => `<li style="--z:${Z[p.zone].hex}"><i class="dot"></i>${esc(p.name)}<span>${esc(p.desk || p.entity)}, ${p.time}</span></li>`).join('') || '<li class="empty">No one has arrived yet. Guests appear here as desks scan them.</li>';
}

/* ---------- settings ---------- */
let saved;
async function settings() { const [d, a] = await Promise.all([get('settings/'), get('accounts/')]); if (d) drawSettings(d); if (a) drawAccounts(a); }
function drawSettings(d) {
  saved = d;
  $('#setOpen').className = 'set-open' + (d.open ? ' on' : '');
  $('#setOpen').innerHTML = `<div><h3>${d.open ? 'Registration is open' : 'Registration is closed'}</h3><p>${d.open ? 'Guests can register on the registration page.' : 'Guests see the event details but can’t register yet.'}</p></div>
    <button class="btn small${d.open ? ' ghost' : ''}" id="flip">${d.open ? 'Close registration' : 'Open registration'}</button>`;
  $('#flip').onclick = () => dialog(d.open ? 'Close registration?' : 'Open registration?',
    d.open ? '<p>New guests won’t be able to register until you open it again. People already registered keep their QR codes.</p>'
      : `<p>Anyone with the link can register from now on.</p><p>${d.domains ? `Only emails ending in ${d.domains.split('\n').map(x => `<b>@${esc(x)}</b>`).join(', ')} are accepted.` : '<b>Any email address is accepted</b>, because no email domains are set.'}</p>`,
    d.open ? 'Close registration' : 'Open registration', async () => {
      const r = await post('settings/', { action: 'open', open: !d.open }); if (!r.ok) return why(r);
      drawSettings(r.data); toast(r.data.open ? 'Registration is open' : 'Registration is closed');
    });
  const f = $('#setEvent');
  ['date', 'time', 'venue_en', 'venue_ar', 'domains'].forEach(k => f.elements[k].value = d[k]);
  $('#zoneRows').innerHTML = d.zones.map(z => `<tr data-zone="${z.id}" style="--z:${z.hex}"><td><i class="dot-z"></i>${esc(z.id.toUpperCase())}</td>
    <td><input name="en" maxlength="60" value="${esc(z.en)}" aria-label="${esc(z.id)} name"></td><td><input name="ar" maxlength="60" dir="rtl" lang="ar" value="${esc(z.ar)}" aria-label="${esc(z.id)} Arabic name"></td>
    <td><input name="capacity" type="number" min="1" max="100000" inputmode="numeric" value="${z.capacity ?? ''}" placeholder="No limit" aria-label="${esc(z.id)} seats"></td><td>${fmt(z.taken)}</td>
    <td><label class="tickline"><input type="checkbox" name="public" ${z.public ? 'checked' : ''}><span class="vh">${esc(z.id)} guests can choose</span></label></td></tr>
    <tr class="row-err" data-err-zone="${z.id}" hidden><td colspan="6"><em class="err"></em></td></tr>`).join('');
  drawLog(d);
  // The rest of the portal uses the new names and colours straight away
  d.zones.forEach(z => { if (Z[z.id]) Object.assign(Z[z.id], { en: z.en, ar: z.ar, priv: !z.public }); });
}
function drawLog(d) { $('#setLog').innerHTML = d.history.map(h => `<li>${esc(h.what)}<span>${esc(h.who)}, ${h.at}</span></li>`).join('') || '<li class="sub">Nothing changed here yet.</li>'; }
async function saveSettings(form, data, errBox, onErrors, message) {
  const b = $('.btn', form); if (b.disabled) return; b.disabled = true; $(errBox).textContent = '';
  const r = await post('settings/', data); b.disabled = false; onErrors(r.data.errors || {});
  if (!r.ok) { $(errBox).textContent = r.data.errors ? r.data.errors.form || 'Check the highlighted fields.' : why(r); return; }
  drawSettings(r.data); toast(message);
}
if ($('#setEvent')) {
  $('#setEvent').onsubmit = e => {
    e.preventDefault(); const f = e.target, data = { action: 'event' };
    ['date', 'time', 'venue_en', 'venue_ar', 'domains'].forEach(k => data[k] = f.elements[k].value);
    saveSettings(f, data, '#eventErr', bad => $$('[data-err]', f).forEach(x => x.textContent = bad[x.dataset.err] || ''), 'Event details saved');
  };
  $('#setZones').onsubmit = e => {
    e.preventDefault();
    const zones = $$('#zoneRows tr[data-zone]').map(t => ({ id: t.dataset.zone, en: $('[name=en]', t).value, ar: $('[name=ar]', t).value, capacity: $('[name=capacity]', t).value, public: $('[name=public]', t).checked }));
    saveSettings(e.target, { action: 'zones', zones }, '#zonesErr', bad => $$('[data-err-zone]').forEach(t => { const m = bad[t.dataset.errZone] || ''; t.hidden = !m; $('.err', t).textContent = m; }), 'Zones saved');
  };
}

/* ---------- staff accounts ---------- */
const ROLE = { 'Check-in staff': 'Scanner only', 'Portal staff': 'Portal and scanner, without Settings', 'Event managers': 'Everything, including Settings and accounts' };
const roleBox = chosen => `<label class="line">Can use<select class="pick-zone" id="accRole">${Object.entries(ROLE).map(([k, v]) => `<option value="${k}" ${k === chosen ? 'selected' : ''}>${k}: ${v}</option>`).join('')}</select></label>`;
const passBox = label => `<label class="line">${label}<input id="accPass" maxlength="128" autocomplete="new-password" autocapitalize="none" spellcheck="false"><small class="sub">At least 10 characters. Write it down now: it can’t be shown again.</small></label><button type="button" class="link-btn" id="accMake">Make a password for me</button>`;
function makePassword() {  // no letters or numbers that look alike, as staff type it on a small keyboard
  const set = 'abcdefghjkmnpqrstuvwxyz23456789', out = []; while (out.length < 12) { const n = crypto.getRandomValues(new Uint8Array(1))[0]; if (n < 248) out.push(set[n % 31]); }
  return out.join('').replace(/(.{4})(?=.)/g, '$1-');
}
const readyPass = () => { $('#accMake').onclick = () => { $('#accPass').value = makePassword(); $('#accPass').select(); }; };
async function saveAccount(data, message) {
  const r = await post('accounts/', data); if (!r.ok) return r.data.error && r.status !== 401 ? r.data.error : why(r);
  toast(message); drawAccounts(r.data); const d = await get('settings/'); if (d) drawLog(d);
}
function drawAccounts(d) {
  $('#accountRows').innerHTML = d.rows.map(a => `<tr${a.active ? '' : ' class="off"'}><td><b>${esc(a.name)}</b>${a.me ? ' (you)' : ''}</td><td>${a.locked ? 'Admin' : esc(a.role) || 'Nothing yet'}</td><td>${a.last || 'Never'}</td><td>${a.active ? 'On' : 'Off'}</td>
    <td>${a.locked ? '<span class="sub">Change in Admin</span>' : `<button class="nm" data-acc="password:${a.pk}">New password</button>${a.me ? '' : ` <button class="nm" data-acc="role:${a.pk}">Change access</button> <button class="nm" data-acc="active:${a.pk}">Turn ${a.active ? 'off' : 'on'}</button>`}`}</td></tr>`).join('');
  $$('[data-acc]').forEach(b => b.onclick = () => {
    const [action, pk] = b.dataset.acc.split(':'), a = d.rows.find(x => x.pk === +pk), name = esc(a.name);
    if (action === 'password') { dialog(`New password for ${a.name}`, passBox('New password') + '<p class="sub mt-2">Their old password stops working at once.</p>', 'Save password', () => saveAccount({ action, pk: a.pk, password: $('#accPass').value }, 'Password changed')); readyPass(); }
    else if (action === 'role') dialog(`What can ${a.name} use?`, roleBox(a.role), 'Save', () => saveAccount({ action, pk: a.pk, role: $('#accRole').value }, 'Access changed'));
    else dialog(a.active ? `Turn off ${a.name}?` : `Turn on ${a.name}?`, a.active ? `<p><b>${name}</b> is signed out and can’t sign in until you turn the account on again.</p>` : `<p><b>${name}</b> can sign in again with their password.</p>`,
      a.active ? 'Turn off' : 'Turn on', () => saveAccount({ action, pk: a.pk, active: !a.active }, a.active ? 'Account turned off' : 'Account turned on'));
  });
}
if ($('#addAccount')) $('#addAccount').onclick = () => {
  dialog('Add account', `<label class="line">Username<input id="accName" maxlength="150" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="desk1"></label>${passBox('Password')}<div class="mt-3">${roleBox('Check-in staff')}</div>`,
    'Create account', () => saveAccount({ action: 'add', name: $('#accName').value, password: $('#accPass').value, role: $('#accRole').value }, 'Account created'));
  readyPass();
};

/* ---------- tabs ---------- */
const SIDE = { overview: 0, people: 1, arrivals: 3, reminders: 2, live: 3, settings: 2 }, TABS = { overview, people: refilter, arrivals, reminders, live, ...($('#setEvent') ? { settings } : {}) };
$('#sideArt').innerHTML = shapes(true); $$('#sideArt [fill="#000"]').forEach(e => e.setAttribute('fill', '#fff'));
let tab;
function show(t, view) {
  tab = t; clearTimeout(poll); history.replaceState(null, '', '#' + t);
  $$('[data-tab]').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === t)); $$('[data-panel]').forEach(p => p.classList.toggle('on', p.dataset.panel === t));
  place($('#sideArt'), MOSAIC[SIDE[t]], 0, 0, 1); const on = $(`[data-tab="${t}"]`); if (on) setTimeout(() => { const row = on.parentNode; row.scrollLeft = Math.max(0, on.offsetLeft + on.offsetWidth / 2 - row.clientWidth / 2); }, 50); view ? setView(view) : TABS[t]();
}
$$('[data-tab]').forEach(b => b.onclick = () => show(b.dataset.tab));
show(TABS[location.hash.slice(1)] ? location.hash.slice(1) : 'overview');
})();
