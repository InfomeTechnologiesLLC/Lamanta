(() => {
const ENT = cfg.entities, BUS = cfg.bus, w = cfg.when;
const reg = $('#register');
if (!$('#form')) return;
const stage = $('#stage');
stage.innerHTML = `<g id="par">${shapes()}</g>`;
function scatter(w, h, spread = .75) {
  $$('.s', stage).forEach((g, i) => { const t = i / 12 * Math.PI * 2 + .4;
    g.style.transform = `translate(${w / 2 + Math.cos(t) * w * spread}px,${h / 2 + Math.sin(t) * h * (spread + .2)}px) rotate(${i % 2 ? 160 : -140}deg) scale(.7)`; });
}
function arrange() {
  const w = reg.clientWidth, h = reg.clientHeight, big = w >= 900, n = ORDER.indexOf(step);
  if (!w) return;
  if (step === 'zone') return scatter(w, h, .85);
  if (step === 'hero' || step === 'done') {
    if (big && step === 'hero') { const k = Math.max(w / 1317, 0) * 1.0, H = 422 * k, room = h - $('.hero').getBoundingClientRect().bottom + reg.getBoundingClientRect().top - 30, kk = Math.min(k, room / 422);
      return place(stage, STRIP, (w - 1317 * kk) / 2, h - 422 * kk, kk); }
    if (big) { const k = Math.min(w * .46, h * .86) / 844; return place(stage, MOSAIC[3], w * .98 - 844 * k, (h - 844 * k) / 2, k); }
    const top = $(`.step.on`).getBoundingClientRect().bottom - reg.getBoundingClientRect().top + 34, k = w / 844;
    if (step === 'done') return place(stage, STRIP2, 0, Math.max(top, h - w * .32), w / 1317);
    return place(stage, MOSAIC[0], 0, Math.max(top, h - 844 * k), k);
  }
  if (big) { const k = Math.min(w * .46, h * .86) / 844; return place(stage, MOSAIC[n % 4], w * .98 - 844 * k, (h - 844 * k) / 2, k); }
  place(stage, n % 2 ? STRIP2 : STRIP, 20, 78, (w - 40) / 1317);
}
if (!calm) addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { const p = $('#par'); p.style.transition = 'transform .5s ease-out'; p.style.transform = `translate(${(e.clientX / innerWidth - .5) * -18}px,${(e.clientY / innerHeight - .5) * -12}px)`; } });

ZONES.forEach(z => { z.full = z.left === 0; });
drawArena($('#regMap'));

/* ---------- registration ---------- */
const T = {
  en: { title: 'Event registration', date: `${w.day_en} ${w.year}`, time: `From ${w.time_en}`, venue: esc(cfg.venue[0]), start: 'Register now', q_details: 'Tell us who’s coming', name: 'Full name', email: 'Work email address',
    q_entity: 'Entity / Affiliate', q_car: 'Will you arrive at the venue using your own car?', q_bus: 'Do you require a bus service?', bus_note: 'Bus services will be arranged to and from the Lamatna venue, subject to sufficient demand.',
    q_zone: 'Select your seating zone color', zone_note: 'Your wristband will match this color.', done: 'Registration complete!', done_note: 'Please expect to receive a QR code in your email confirmation.',
    again: 'New registration', back: 'Back', next: 'Continue', finish: 'Complete registration', yes: 'Yes', no: 'No',
    e_name: 'Enter your full name', e_email: 'Enter a valid work email, like name@' + esc(cfg.domain || 'dmt.gov.ae'), e_domain: 'Use your work email' + (cfg.domain ? ', like name@' + esc(cfg.domain) : ''), e_dup: 'Already registered. Check your inbox for the QR code', e_pick: 'Choose one to continue',
    e_full: 'This zone is now full. Choose another', e_closed: 'Registration is closed', e_net: 'Could not connect. Check your internet and try again', full: 'Full', left: 'Seats left:', sending: 'Sending', checking: 'Checking' },
  ar: { title: 'التسجيل في الفعالية', date: `${w.day_ar} ${w.year}`, time: `من الساعة ${w.time_ar}`, venue: esc(cfg.venue[1]), start: 'سجّل الآن', q_details: 'أخبرنا من سيحضر', name: 'الاسم الكامل', email: 'البريد الإلكتروني الخاص بالعمل',
    q_entity: 'الجهة', q_car: 'هل ستستخدم سيارتك الخاصة للوصول لموقع الفعالية؟', q_bus: 'هل تحتاج إلى خدمة نقل بالحافلة؟', bus_note: 'سيتم تخصيص حافلات نقل من وإلى موقع فعالية "لمتنا" في حال توفر عدد كافٍ من الراغبين.',
    q_zone: 'اختر لون منطقة الجلوس', zone_note: 'سيكون سوار المعصم بلون المنطقة التي تختارها.', done: 'تم التسجيل بنجاح', done_note: 'يرجى توقع استلام رمز QR في رسالة التأكيد عبر البريد الإلكتروني.',
    again: 'تسجيل جديد', back: 'رجوع', next: 'متابعة', finish: 'إتمام التسجيل', yes: 'نعم', no: 'لا',
    e_name: 'أدخل اسمك الكامل', e_email: 'أدخل بريد عمل صحيحاً', e_domain: 'استخدم بريد العمل', e_dup: 'مسجّل مسبقاً. ابحث عن رمز QR في بريدك', e_pick: 'اختر إجابة للمتابعة',
    e_full: 'اكتملت هذه المنطقة. اختر منطقة أخرى', e_closed: 'التسجيل مغلق', e_net: 'تعذّر الاتصال. تحقق من الإنترنت وحاول مجدداً', full: 'مكتمل', left: 'المقاعد المتبقية:', sending: 'جارٍ الإرسال', checking: 'جارٍ التحقق' } };
const ORDER = ['hero', 'details', 'entity', 'car', 'bus', 'zone', 'done'];
const form = $('#form'); let step = 'hero', busy = false;
const tr = k => both(T.en[k], T.ar[k]);
const val = n => { const f = form.elements[n]; return f ? f.value.trim() : ''; };
const needsBus = () => BUS.includes(val('entity')) && val('car') === 'no';
const path = () => ORDER.filter(s => s !== 'bus' || needsBus());

const opt = (name, value, inner, style = '', off = false) => `<label class="opt${off ? ' off' : ''}" style="${style}"><input type="radio" name="${name}" value="${value}"${off ? ' disabled' : ''}><span>${inner}</span></label>`;
$('#entityOpts').innerHTML = ENT.map(([k, ar]) => opt('entity', k, `<b>${k}</b><small>${ar}</small>`)).join('');
$$('[data-yn]').forEach(d => d.innerHTML = opt(d.dataset.yn, 'yes', '<b data-t="yes"></b>') + opt(d.dataset.yn, 'no', '<b data-t="no"></b>'));
const drawZones = () => { $('#zoneOpts').innerHTML = ZONES.filter(z => !z.priv).map(z => opt('zone', z.id, `<i></i><div><b>${both(esc(z.en), esc(z.ar))}</b>${z.left === null ? '' : `<small>${z.full ? tr('full') : both(...['en', 'ar'].map(l => `${T[l].left} ${fmt(z.left)}`))}</small>`}</div>`, `--z:${z.hex}`, z.full)).join(''); };
drawZones();

function translate() {
  $$('[data-t]', reg).forEach(e => e.innerHTML = tr(e.dataset.t));
  $$('.err:not([data-t])', reg).forEach(e => e.textContent = ''); $('#next').innerHTML = tr(step === 'zone' ? 'finish' : 'next');
}
function go(s) {
  step = s; reg.classList.remove(...ORDER.map(o => 'at-' + o)); reg.classList.add('at-' + s);
  $$('.step').forEach(e => e.classList.toggle('on', e.dataset.step === s));
  const p = path().slice(1, -1), i = p.indexOf(s); $('.prog').setAttribute('aria-valuemax', p.length); $('.prog').setAttribute('aria-valuenow', i + 1);
  if (s === 'zone') freshSeats(); $('.prog i').style.width = `${(i + 1) / p.length * 100}%`; translate(); scrollTo(0, 0); arrange();
  if (s === 'details') setTimeout(() => form.elements.name.focus({ preventScroll: true }), 500); else if (s !== 'hero') $('.step.on h2').focus({ preventScroll: true });
}
const fail = (el, key) => { el.innerHTML = tr(key); return false; };
function valid() {
  const box = $('.step.on'), errs = $$('.err', box); errs.forEach(e => e.textContent = '');
  if (step === 'details') {
    const mail = val('email').toLowerCase(); let ok = true;
    if (val('name').length < 3) ok = fail(errs[0], 'e_name');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(mail)) ok = fail(errs[1], 'e_email');
    if (!ok) form.elements[errs[0].textContent ? 'name' : 'email'].focus(); return ok;
  }
  return val(step) ? true : fail(errs[0], 'e_pick');
}
form.addEventListener('submit', e => { e.preventDefault(); if (step === 'hero') return go('details'); if (!valid()) return; if (step === 'zone') return finish(); if (step === 'details') return checkGuest(); const p = path(); go(p[p.indexOf(step) + 1]); });
$('[data-next]').onclick = () => go('details');
$('#back').onclick = () => { const p = path(); go(p[p.indexOf(step) - 1]); };
const pickZone = id => { $('#regMap').classList.add('pick', 'live-pick'); $$('#regMap .z').forEach(g => g.classList.toggle('sel', g.dataset.zone === id)); };
$('#regMap').classList.add('live-pick');
$('#zoneOpts').onchange = e => pickZone(e.target.value);
$('#regMap').onclick = e => { const g = e.target.closest('[data-pub]'); if (g) { form.elements.zone.value = g.dataset.zone; pickZone(g.dataset.zone); } };
// Seats go while someone fills in the form, so count again when they reach the zones
async function freshSeats() {
  const { status, data } = await call(form.dataset.seats); if (status !== 200 || !ZONES.some(z => z.left !== data[z.id])) return;
  const pick = val('zone'); ZONES.forEach(z => { z.left = data[z.id] ?? null; z.full = z.left === 0; }); drawZones(); drawArena($('#regMap'));
  if (pick && !Z[pick].full) { form.elements.zone.value = pick; pickZone(pick); } else $('#regMap').classList.remove('pick');
}
// The server checks the name and email before the other questions, so a registered email stops here
async function checkGuest() {
  if (busy) return; busy = true; const btn = $('#next'); btn.disabled = true; btn.innerHTML = tr('checking');
  const { status, data } = await call(form.dataset.check, { name: val('name'), email: val('email') });
  busy = false; btn.disabled = false; btn.innerHTML = tr('next');
  if (step !== 'details') return; // they went back while waiting
  if (status === 200 && data.ok) return go('entity');
  const errors = data.errors || { form: 'e_net' }, boxes = $$('.step.on .err');
  if (errors.name) fail(boxes[0], errors.name);
  if (errors.email || errors.form) fail(boxes[1], errors.email || errors.form);
  form.elements[errors.name ? 'name' : 'email'].focus();
}
const STEP_OF = { name: 'details', email: 'details', entity: 'entity', car: 'car', bus: 'bus', zone: 'zone', form: 'zone' };
async function finish() {
  if (busy) return; busy = true; const btn = $('#next'); btn.disabled = true; btn.innerHTML = tr('sending');
  const pick = val('zone'), { status, data } = await call(form.dataset.url, { name: val('name'), email: val('email'), entity: val('entity'), car: val('car'), bus: needsBus() ? val('bus') : '', zone: pick, website: form.elements.website.value });
  busy = false; btn.disabled = false; btn.innerHTML = tr('finish');
  if (status === 200 && data.ok) return celebrate(pick);
  const errors = data.errors || { form: 'e_net' }, first = ['name', 'email', 'entity', 'car', 'bus', 'zone', 'form'].find(k => errors[k]);
  if (errors.zone === 'e_full') { Z[pick].left = 0; Z[pick].full = true; drawZones(); drawArena($('#regMap')); $('#regMap').classList.remove('pick'); }
  if (STEP_OF[first] !== step) go(STEP_OF[first]);
  const boxes = $$('.step.on .err'); Object.entries(errors).filter(([k]) => STEP_OF[k] === step).forEach(([k, code]) => fail(boxes[k === 'email' ? 1 : 0], code));
}
function celebrate(id) {
  const z = Z[id];
  $('#band').innerHTML = `<g fill="none" stroke-width="34"><path d="M30 62C30 20 390 20 390 62" stroke="${z.hex}" opacity=".45"/><path d="M30 62C30 128 390 128 390 62" stroke="${z.hex}" pathLength="1" stroke-dasharray="1" stroke-dashoffset="0"><animate attributeName="stroke-dashoffset" from="1" to="0" dur="1.1s" calcMode="spline" keySplines=".7 0 .15 1" keyTimes="0;1"/></path></g><svg x="168" y="99" width="84" height="24" viewBox="0 0 776 218" fill="${z.dark ? '#000' : '#fff'}"><use href="#logo"/></svg>`;
  $('#doneMail').textContent = val('email').toLowerCase();
  if (!calm) { scatter(reg.clientWidth, reg.clientHeight, .6); setTimeout(() => go('done'), 420); } else go('done');
}
$('#again').onclick = () => { form.reset(); $('#regMap').classList.remove('pick'); $$('#regMap .sel').forEach(g => g.classList.remove('sel')); go('hero'); };

addEventListener('resize', arrange);
translate(); reg.classList.add('at-hero'); $('.hero').classList.add('on'); scatter(reg.clientWidth, innerHeight, .9); void stage.getBoundingClientRect(); arrange();
document.fonts.ready.then(arrange);
})();
