(() => {
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const fmt = n => n.toLocaleString('en-US');
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;

/* ---------- reference data ---------- */
const ZONES = [
  { id: 'blue', en: 'Blue Zone', ar: 'المنطقة الزرقاء', hex: '#1E4A9E', cap: 1000 },
  { id: 'green', en: 'Green Zone', ar: 'المنطقة الخضراء', hex: '#2B821B', cap: 1000 },
  { id: 'purple', en: 'Purple Zone', ar: 'المنطقة البنفسجية', hex: '#A81F9F', cap: 1000 },
  { id: 'red', en: 'Red Zone', ar: 'المنطقة الحمراء', hex: '#D5161C', cap: 1000 },
  { id: 'vip', en: 'VIP / VVIP', ar: 'كبار الشخصيات', hex: '#D9A21B', cap: null, priv: true, dark: true }];
const Z = Object.fromEntries(ZONES.map(z => [z.id, z]));
const ENT = [['DMT', 'Department of Municipalities and Transport', 'دائرة البلديات والنقل'], ['ADM', 'Abu Dhabi City Municipality', 'بلدية مدينة أبوظبي'],
  ['DRM', 'Al Dhafra Region Municipality', 'بلدية منطقة الظفرة'], ['AAM', 'Al Ain Region Municipality', 'بلدية منطقة العين'],
  ['AD Mobility', 'Abu Dhabi Mobility', 'أبوظبي للتنقل'], ['ADREC', 'Abu Dhabi Real Estate Centre', 'مركز أبوظبي العقاري']];
const BUS = ['AAM', 'DRM'];

/* ---------- sample attendees: seeded, so every device has the same people ---------- */
let seed = 20270127;
const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const makeId = r => 'LM' + Array.from({ length: 7 }, () => ABC[Math.floor(r() * 32)]).join('');
const DAY0 = Date.UTC(2026, 11, 28), DAYS = 30;
const dayWeight = Array.from({ length: DAYS }, (_, d) => ((new Date(DAY0 + d * 864e5).getUTCDay() % 6) ? 1 : .18) * (90 * Math.exp(-d / 5) + 22 + (d > 20 ? (d - 20) * 6 : 0)));
const dayTotal = dayWeight.reduce((a, b) => a + b);
const pickDay = () => { let r = rnd() * dayTotal, d = 0; while (d < DAYS - 1 && (r -= dayWeight[d]) > 0) d++; return d; };
const people = [];
// Entity, bus, and "neither" totals follow the client's sample report
[['AAM', 693, 0, 30], ['AD Mobility', 455, 0, 20], ['ADM', 1133, 0, 52], ['ADREC', 135, 0, 8], ['DMT', 1039, 0, 46], ['DRM', 493, 245, 8]].forEach(([e, n, bus, none]) => {
  for (let i = 0; i < n; i++) {
    const r = rnd();
    people.push({ entity: e, travel: i < bus ? 'bus' : i < bus + none ? 'none' : 'car', zone: r < .024 ? 'vip' : '', r,
      id: makeId(rnd), at: DAY0 + pickDay() * 864e5 + (4 + rnd() * 10) * 36e5 });
  }
});
// Fill the zones evenly enough that every one still has seats
people.filter(p => !p.zone).sort((a, b) => a.r - b.r).forEach((p, i) => { p.zone = i < 978 ? 'blue' : i < 1912 ? 'green' : i < 2901 ? 'purple' : 'red'; });
people.sort((a, b) => a.at - b.at).forEach((p, i) => { p.name = `Sample Attendee ${i + 1}`; p.email = `attendee${i + 1}@example.com`; p.opened = i < 3634; });

const KEY = 'lamatna-proto';
let saved = { added: [], ins: {}, edits: {}, log: {}, rem: [], report: { emails: '', daily: false, hour: 8 } };
try { saved = { ...saved, ...JSON.parse(localStorage.getItem(KEY)) }; } catch (e) { /* storage unavailable: keep in memory */ }
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch (e) { /* same */ } };
saved.added.forEach(p => people.push(p));
const byId = new Map(people.map(p => [p.id, p]));
Object.entries(saved.edits).forEach(([id, e]) => byId.has(id) && Object.assign(byId.get(id), e));
const inAt = new Map(Object.entries(saved.ins).filter(([id]) => byId.has(id)));

/* ---------- brand shapes ---------- */
// Order, colours and transparency as in the brand file, page 6. D is teal over black, already mixed
const SH = [
  ['L', '<path d="M-41-41h82v82h-82Z"', '#465C5D', .7, 755, 380], ['J', '<path d="M-131-131L131 131H-131Z"', '#465C5D', .7, 1184, 290],
  ['C', '<path d="M-105.5-105.5h211v211h-211Z"', '#000', 1, 105.5, 316.5], ['D', '<path d="M105.5-105.5v211h-211Z"', '#097D76', 1, 105.5, 316.5],
  ['B', '<path d="M-105.5-105.5h211l-211 211Z"', '#0DB2A9', .7, 316.5, 316.5], ['A', '<path d="M-211-105.5H0L211 105.5H0Z"', '#59CAC4', .7, 211, 105.5],
  ['E', '<path d="M105.5-211A211 211 0 0 0 105.5 211Z"', '#93B7BC', .75, 389.5, 211], ['G', '<path d="M-62-62H62L-62 62Z"', '#AC4044', .7, 816, 62],
  ['H', '<circle r="211"', '#26BAB2', .7, 1053, 211], ['K', '<circle r="44"', '#000', 1, 815, 300],
  ['F', '<path d="M0-211L211 0 0 211-211 0Z"', '#AC4044', .7, 631, 211], ['I', '<path d="M-132-32.5h264v65h-264Z"', '#000', 1, 1185, 126.5]];
const onWhite = (c, o) => '#' + [1, 3, 5].map(i => Math.round(255 - (255 - parseInt(c.slice(i, i + 2), 16)) * o).toString(16).padStart(2, '0')).join('');
// solid: the same colours without transparency, for dark backgrounds
const shapes = solid => SH.map(([k, s, c, o], i) => `<g class="s" data-k="${k}" style="transition-delay:${i * 28}ms"><g class="bob" style="animation-delay:${'ABCD'.includes(k) ? 0 : -i * 1.3}s">${s} fill="${solid && o < 1 ? onWhite(c, o) : c}"${solid || o === 1 ? '' : ` fill-opacity="${o}"`}/></g></g>`).join('');
const STRIP = Object.fromEntries(SH.map(([k, , , , x, y]) => [k, [x, y, 0, 1]]));
const STRIP2 = Object.fromEntries(SH.map(([k, , , , x, y]) => [k, [1317 - x, 422 - y, 180, 1]]));
const MOSAIC = [
  { H: [633, 211, 0, 1], A: [211, 105.5, 0, 1], F: [211, 422, 0, 1], E: [738.5, 633, 0, 1], C: [105.5, 738.5, 0, 1], D: [105.5, 738.5, 0, 1], B: [316.5, 738.5, 0, 1], I: [554, 455, 0, 1], G: [782, 484, 90, 1], J: [502, 713, 0, 1], K: [466, 44, 0, 1], L: [463, 565, 0, 1] },
  { F: [633, 211, 0, 1], H: [211, 211, 0, 1], I: [132, 455, 0, 1], A: [211, 593, 0, 1], E: [527.5, 633, 180, 1], C: [738.5, 738.5, 0, 1], D: [738.5, 738.5, 90, 1], B: [738.5, 527.5, 90, 1], J: [131, 713, 0, 1], G: [782, 62, 90, 1], K: [466, 44, 0, 1], L: [330, 803, 0, 1] },
  { H: [422, 422, 0, 1.25], F: [633, 633, 0, 1], E: [105.5, 211, 0, 1], A: [633, 105.5, 0, 1], C: [105.5, 738.5, 0, 1], D: [105.5, 738.5, 180, 1], B: [738.5, 316.5, 90, 1], I: [343, 811, 0, 1], J: [342, 131, 90, 1], G: [782, 782, 180, 1], K: [44, 500, 0, 1], L: [500, 700, 0, 1] },
  { E: [105.5, 422, 180, 1], F: [422, 211, 0, 1], H: [633, 633, 0, 1], A: [633, 105.5, 0, 1], B: [105.5, 105.5, 0, 1], C: [316.5, 738.5, 0, 1], D: [316.5, 738.5, 270, 1], I: [712, 390, 0, 1], J: [131, 713, 0, 1], G: [782, 282, 180, 1], K: [300, 500, 0, 1], L: [463, 460, 0, 1] }];

const stage = $('#stage'), reg = $('#register');
stage.innerHTML = `<g id="par">${shapes()}</g>`;
function place(svg, layout, x, y, k) {
  $$('.s', svg).forEach(g => { const [a, b, r, s] = layout[g.dataset.k]; g.style.transform = `translate(${x + a * k}px,${y + b * k}px) rotate(${r}deg) scale(${s * k})`; });
}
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

/* ---------- arena map, traced from the client's stage plan ---------- */
// Seat blocks as [front start, front end, back end, back start]. The right side mirrors the left
const flip = b => b.map(([x, y]) => [1214 - x, y]), outline = a => 'M' + a.map(p => p.join(' ')).join('L') + 'Z';
const SIDE_B = [[[428, 263], [428, 396], [358, 396], [358, 263]], [[343, 263], [343, 396], [155, 396], [155, 276]], [[343, 412], [343, 556], [223, 556], [223, 412]], [[209, 428], [209, 543], [155, 543], [155, 428]]];
const SIDE_A = [[217, 257], [435, 257], [435, 403], [351, 403], [351, 563], [217, 563], [217, 550], [148, 549], [148, 422], [217, 422], [217, 403], [148, 403], [148, 270], [217, 270]];
const BOWL_B = [[[343, 578], [343, 636], [157, 722], [157, 578]], [[356, 660], [378, 702], [276, 768], [246, 706]], [[384, 712], [416, 740], [348, 842], [284, 782]], [[426, 748], [464, 774], [444, 879], [360, 848]], [[474, 781], [532, 781], [532, 880], [455, 880]], [[542, 781], [600, 781], [600, 880], [542, 880]]];
const BOWL_A = [[150, 571], [351, 571], [351, 638], [375, 697], [414, 737], [467, 774], [607, 774], [607, 887], [445, 887], [340, 844], [261, 770], [238, 700], [150, 732]];
const SPARE = [[[428, 412], [428, 555], [358, 555], [358, 412]], [[428, 571], [428, 618], [358, 630], [358, 571]], [[482, 684], [600, 684], [600, 764], [470, 764]], [[466, 682], [390, 706], [402, 718], [456, 758]]];
const SEATING = { blue: { at: [280, 333], blocks: SIDE_B, area: SIDE_A }, green: { at: [934, 333], blocks: SIDE_B.map(flip), area: flip(SIDE_A) },
  purple: { at: [470, 829], blocks: BOWL_B, area: BOWL_A }, red: { at: [722, 829], blocks: BOWL_B.map(flip), area: flip(BOWL_A) } };
const mix = ([a, b], [c, d], t) => [a + (c - a) * t, b + (d - b) * t], far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const seatRow = (p, q, n, r, row = 0) => Array.from({ length: n + 1 }, (_, i) => { const [x, y] = mix(p, q, i / n); return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" style="--r:${row}"/>`; }).join('');
const seats = blocks => blocks.map(([a, b, c, d]) => { const rows = Math.round(far(a, d) / 16);
  return Array.from({ length: rows + 1 }, (_, r) => { const p = mix(a, d, r / rows), q = mix(b, c, r / rows); return seatRow(p, q, Math.round(far(p, q) / 14), 4.8, r); }).join(''); }).join('');
// The floor seats in front of the stage are part of the picture, not a zone
const FLOOR = seatRow([480, 265], [734, 265], 20, 4) + [279, 293, 307, 321].map(y => seatRow([470, y], [592, y], 10, 4) + seatRow([622, y], [744, y], 10, 4)).join('');
const FLOOR2 = [340, 350, 360, 370, 380].map(y => [[470, 526], [543, 592], [622, 671], [688, 744]].map(([a, b]) => seatRow([a, y], [b, y], Math.round((b - a) / 9), 3)).join('')).join('');
const VENUE = `<g class="venue"><path class="floor" d="M462 104H752V180H992V257H778V618L731 674H482L436 618V257H222V180H462Z"/>
  <path class="deck" d="M224 199H436V255H224ZM778 199H990V255H778Z"/>
  <path class="black" d="M483 113Q607 97 731 113C751 150 737 178 693 196L667 185Q607 201 547 185L521 196C477 178 463 150 483 113Z"/><path class="bars" d="M463 111h20v66h-20ZM528 111h20v66h-20ZM597 111h20v66h-20ZM666 111h20v66h-20ZM731 111h20v66h-20Z"/>
  <circle class="disc" cx="607" cy="147" r="35"/>
  <g transform="translate(3 0)"><path class="model" d="M441 426H766V614L724 668H483L441 614Z"/>
  <path class="black" d="M571 426h66v26l32 24v30h97v32h-97v44l97 34v14l-20 22-92-36H554l-92 36-21-22v-14l97-34v-44H441v-32h97v-30l33-24Z"/>
  <path class="deck" d="M574 545h58v36h-58Z"/><circle class="deck" cx="604" cy="493" r="31"/><circle class="black" cx="604" cy="493" r="25"/>
  <path class="dash" d="M604 428v26M443 522h92M672 522h92M470 632l84-30M738 632l-84-30"/></g></g>
  <g class="chairs">${FLOOR}</g><g class="chairs dim">${FLOOR2}</g>
  <g class="spare">${seats([...SPARE, ...SPARE.map(flip)])}</g><text class="stage" x="607" y="148">STAGE</text>`;
function drawArena(svg) {
  svg.innerHTML = VENUE + ZONES.filter(z => SEATING[z.id]).map(z => {
    const { at: [x, y], blocks, area } = SEATING[z.id], word = z.en.split(' ')[0].toUpperCase(), w = word.length * 28 + 20;
    return `<g class="z${z.full ? ' full' : ''}" data-zone="${z.id}" ${z.priv || z.full ? '' : 'data-pub'} style="--z:${z.hex}"><path class="hit" d="${outline(area)}"/>${seats(blocks)}
      <rect x="${x - w / 2}" y="${y - 24}" width="${w}" height="48" fill="${z.hex}"/><text x="${x}" y="${y}" fill="${z.dark ? '#000' : '#fff'}">${esc(word)}</text></g>`;
  }).join('');
}
function fillArena(svg, share) {
  ZONES.forEach(z => { const d = $$(`[data-zone=${z.id}] circle`, svg), n = share[z.id] > 0 ? Math.max(1, Math.round(d.length * Math.min(1, share[z.id]))) : 0; d.forEach((c, i) => c.classList.toggle('off', i >= n)); });
}
['#regMap', '#ovMap', '#liveMap'].forEach(s => drawArena($(s)));

/* ---------- registration ---------- */
const T = {
  en: { title: 'Event registration', date: '28 January 2027', time: 'From 8:00 AM', venue: 'Etihad Arena', start: 'Register now', q_details: 'Tell us who’s coming', name: 'Full name', email: 'Work email address',
    q_entity: 'Entity / Affiliate', q_car: 'Will you arrive at the venue using your own car?', q_bus: 'Do you require a bus service?', bus_note: 'Bus services will be arranged to and from the Lamatna venue, subject to sufficient demand.',
    q_zone: 'Select your seating zone color', zone_note: 'Your wristband will match this color.', done: 'Registration complete!', done_note: 'Please expect to receive a QR code in your email confirmation.',
    see_mail: 'See the email', again: 'New registration', back: 'Back', next: 'Continue', finish: 'Complete registration', yes: 'Yes', no: 'No',
    e_name: 'Enter your full name', e_email: 'Enter a valid work email, like name@dmt.gov.ae', e_dup: 'This email is already registered', e_pick: 'Choose one to continue' },
  ar: { title: 'التسجيل في الفعالية', date: '28 يناير 2027', time: 'من الساعة 8:00 صباحاً', venue: 'الاتحاد أرينا', start: 'سجّل الآن', q_details: 'أخبرنا من سيحضر', name: 'الاسم الكامل', email: 'البريد الإلكتروني الخاص بالعمل',
    q_entity: 'الجهة', q_car: 'هل ستستخدم سيارتك الخاصة للوصول لموقع الفعالية؟', q_bus: 'هل تحتاج إلى خدمة نقل بالحافلة؟', bus_note: 'سيتم تخصيص حافلات نقل من وإلى موقع فعالية "لمتنا" في حال توفر عدد كافٍ من الراغبين.',
    q_zone: 'اختر لون منطقة الجلوس', zone_note: 'سيكون سوار المعصم بلون المنطقة التي تختارها.', done: 'تم التسجيل بنجاح', done_note: 'يرجى توقع استلام رمز QR في رسالة التأكيد عبر البريد الإلكتروني.',
    see_mail: 'عرض الرسالة', again: 'تسجيل جديد', back: 'رجوع', next: 'متابعة', finish: 'إتمام التسجيل', yes: 'نعم', no: 'لا',
    e_name: 'أدخل اسمك الكامل', e_email: 'أدخل بريد عمل صحيحاً', e_dup: 'هذا البريد مسجّل مسبقاً', e_pick: 'اختر إجابة للمتابعة' } };
const ORDER = ['hero', 'details', 'entity', 'car', 'bus', 'zone', 'done'];
const form = $('#form'); let step = 'hero', current = null;
const both = (en, ar) => `<span class="en" lang="en">${en}</span> <span class="ar" lang="ar" dir="rtl">${ar}</span>`, tr = k => both(T.en[k], T.ar[k]);
const val = n => { const f = form.elements[n]; return f ? f.value.trim() : ''; };
const needsBus = () => BUS.includes(val('entity')) && val('car') === 'no';
const path = () => ORDER.filter(s => s !== 'bus' || needsBus());

const opt = (name, value, inner, style = '') => `<label class="opt" style="${style}"><input type="radio" name="${name}" value="${value}"><span>${inner}</span></label>`;
$('#entityOpts').innerHTML = ENT.map(([k, , ar]) => opt('entity', k, `<b>${k}</b><small>${ar}</small>`)).join('');
$$('[data-yn]').forEach(d => d.innerHTML = opt(d.dataset.yn, 'yes', '<b data-t="yes"></b>') + opt(d.dataset.yn, 'no', '<b data-t="no"></b>'));
function drawZones() { // the choice survives going back a step
  const pick = val('zone'); ZONES.forEach(z => { z.left = z.cap === null ? null : Math.max(0, z.cap - count(p => p.zone === z.id)); z.full = z.left === 0; });
  $('#zoneOpts').innerHTML = ZONES.filter(z => !z.priv).map(z => opt('zone', z.id, `<i></i><div><b>${both(z.en, z.ar)}</b><small>${z.full ? both('Full', 'مكتمل') : both(`Seats left: ${fmt(z.left)}`, `المقاعد المتبقية: ${fmt(z.left)}`)}</small></div>`, `--z:${z.hex}`, z.full)).join('');
  drawArena($('#regMap')); if (pick && !Z[pick].full) { form.elements.zone.value = pick; pickZone(pick); } else $('#regMap').classList.remove('pick');
}

function translate() {
  $$('[data-t]', reg).forEach(e => e.innerHTML = tr(e.dataset.t));
  $$('.err', reg).forEach(e => e.textContent = ''); $('#next').innerHTML = tr(step === 'zone' ? 'finish' : 'next');
}
function go(s) {
  step = s; reg.classList.remove(...ORDER.map(o => 'at-' + o)); reg.classList.add('at-' + s);
  $$('.step').forEach(e => e.classList.toggle('on', e.dataset.step === s));
  const p = path().slice(1, -1), i = p.indexOf(s); $('.prog').setAttribute('aria-valuemax', p.length); $('.prog').setAttribute('aria-valuenow', i + 1);
  if (s === 'zone') drawZones();
  $('.prog i').style.width = `${(i + 1) / p.length * 100}%`; translate(); scrollTo(0, 0); arrange();
  if (s === 'details') setTimeout(() => form.elements.name.focus({ preventScroll: true }), 500); else if (s !== 'hero') $('.step.on h2').focus({ preventScroll: true });
}
const fail = (el, key) => { el.innerHTML = tr(key); return false; };
function valid() {
  const box = $('.step.on'), errs = $$('.err', box); errs.forEach(e => e.textContent = '');
  if (step === 'details') {
    const mail = val('email').toLowerCase(); let ok = true;
    if (val('name').length < 3) ok = fail(errs[0], 'e_name');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(mail)) ok = fail(errs[1], 'e_email'); else if (people.some(p => p.email === mail)) ok = fail(errs[1], 'e_dup');
    if (!ok) form.elements[errs[0].textContent ? 'name' : 'email'].focus(); return ok;
  }
  return val(step) ? true : fail(errs[0], 'e_pick');
}
form.addEventListener('submit', e => { e.preventDefault(); if (step === 'hero') return go('details'); if (!valid()) return; if (step === 'zone') return finish(); const p = path(); go(p[p.indexOf(step) + 1]); });
$('[data-next]').onclick = () => go('details');
$('#back').onclick = () => { const p = path(); go(p[p.indexOf(step) - 1]); };
const pickZone = id => { $('#regMap').classList.add('pick', 'live-pick'); $$('#regMap .z').forEach(g => g.classList.toggle('sel', g.dataset.zone === id)); };
$('#regMap').classList.add('live-pick');
$('#zoneOpts').onchange = e => pickZone(e.target.value);
$('#regMap').onclick = e => { const g = e.target.closest('[data-pub]'); if (g) { form.elements.zone.value = g.dataset.zone; pickZone(g.dataset.zone); } };
function finish() {
  let id; do id = makeId(Math.random); while (byId.has(id));
  current = { id, name: val('name'), email: val('email').toLowerCase(), entity: val('entity'), travel: val('car') === 'yes' ? 'car' : needsBus() && val('bus') === 'yes' ? 'bus' : 'none', zone: val('zone'), at: Date.now(), opened: false, mine: true };
  people.push(current); byId.set(id, current); saved.added.push(current); persist();
  const z = Z[current.zone];
  $('#band').innerHTML = `<g fill="none" stroke-width="34"><path d="M30 62C30 20 390 20 390 62" stroke="${z.hex}" opacity=".45"/><path d="M30 62C30 128 390 128 390 62" stroke="${z.hex}" pathLength="1" stroke-dasharray="1" stroke-dashoffset="0"><animate attributeName="stroke-dashoffset" from="1" to="0" dur="1.1s" calcMode="spline" keySplines=".7 0 .15 1" keyTimes="0;1"/></path></g><svg x="168" y="99" width="84" height="24" viewBox="0 0 776 218" fill="#fff"><use href="#logo"/></svg>`;
  $('#doneMail').textContent = current.email;
  if (!calm) { scatter(reg.clientWidth, reg.clientHeight, .6); setTimeout(() => go('done'), 420); } else go('done');
}
$('#again').onclick = () => { form.reset(); $('#regMap').classList.remove('pick'); $$('#regMap .sel').forEach(g => g.classList.remove('sel')); go('hero'); };

/* ---------- QR and email ---------- */
function qrSvg(p) {
  const q = qrcode(0, 'H'); q.addData(p.id); q.make(); const n = q.getModuleCount(), m = Math.max(5, Math.round(n * .2) | 1), c = (n - m) / 2; let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x) && !(x >= c - .5 && x < c + m + .5 && y >= c - .5 && y < c + m + .5)) d += `M${x} ${y}h1v1h-1z`;
  return `<svg viewBox="-3 -3 ${n + 6} ${n + 6}" role="img" aria-label="QR code ${p.id}" shape-rendering="crispEdges"><path fill="#fff" d="M-3-3h${n + 6}v${n + 6}h-${n + 6}z"/><path d="${d}"/><rect x="${c + .5}" y="${c + .5}" width="${m - 1}" height="${m - 1}" fill="${Z[p.zone].hex}"/></svg>`;
}
const firstName = p => { const n = p.name.trim().split(/\s+/)[0]; return n.length > 3 && n === n.toUpperCase() && n !== n.toLowerCase() ? n[0] + n.slice(1).toLowerCase() : n[0].toUpperCase() + n.slice(1); };
const paras = t => esc(t.trim()).split(/\n\s*\n/).map(x => `<p>${x.replace(/\n/g, '<br>')}</p>`).join('');
// r: a reminder's own subject and text; without it this is the confirmation
function mailHtml(p, r) {
  return `<div class="mail-meta"><b>${r ? esc(r.subject) : 'Registration Confirmed - Lamatna'}</b><br>To: ${esc(p.email)}</div>
  <svg class="mail-art" viewBox="0 0 1317 422" aria-hidden="true">${SH.map(([, s, c, o, x, y]) => `<g transform="translate(${x} ${y})">${s} fill="${c}" fill-opacity="${o}"/></g>`).join('')}</svg>
  <div class="mail-in"><svg class="mail-logo" role="img" aria-label="Lamatna 2.0"><use href="#logo"/></svg><p><b>Dear ${esc(firstName(p))},</b></p>
  ${r ? paras(r.en) : `<p>We’re excited to invite you to <b>Lamatna</b>, happening on <b>28 January</b> from <b>8:00 AM</b> onwards at <b>Etihad Arena</b>.</p>
  <p>Your <b>QR code</b> is attached below—just have it ready to be scanned when you arrive.</p>`}<div class="qr">${qrSvg(p)}</div>
  <p class="reg">Registration number<b>${p.id}</b></p>${r ? '' : '<p>We can’t wait to welcome you and share this special day together!</p>'}<p>See you there,<br><b>The Lamatna Team</b></p>
  ${r && !r.ar.trim() ? '' : `<div class="mail-ar" lang="ar" dir="rtl"><p><b>مرحباً ${esc(firstName(p))}،</b></p>${r ? paras(r.ar) : `<p>يسعدنا دعوتك إلى فعالية <b>لمّتنا</b> يوم <b>28 يناير</b> ابتداءً من الساعة <b>8:00 صباحاً</b> في <b>الاتحاد أرينا</b>.</p><p>يرجى إبراز <b>رمز QR</b> أعلاه لمسحه عند وصولك.</p><p>نتطلع إلى الترحيب بك!<br><b>فريق لمّتنا</b></p>`}</div>`}</div>`;
}
$('#openMail').onclick = () => { current.opened = true; persist(); $('#mailBody').innerHTML = mailHtml(current); $('#mail').showModal(); };
$$('dialog').forEach(d => d.onclick = e => { if (e.target === d || e.target.closest('[data-close]')) d.close(); });

/* ---------- portal ---------- */
const count = f => people.reduce((n, p) => n + (f(p) ? 1 : 0), 0);
const mailed = () => count(p => !p.unsent), MAIL = { open: 'Opened', sent: 'Not opened', none: 'Not sent' }, mailOf = p => p.unsent ? 'none' : p.opened ? 'open' : 'sent';
const time = t => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
function countUp(el, to) { if (calm) return el.textContent = fmt(to); const t0 = performance.now(); (function f(t) { const k = Math.min(1, Math.max(0, (t - t0) / 1100)); el.textContent = fmt(Math.round(to * (1 - (1 - k) ** 4))); if (k < 1) requestAnimationFrame(f); })(t0); setTimeout(() => el.textContent = fmt(to), 1300); }
const zoneRows = (get, of) => ZONES.map(z => { const a = get(z), b = of(z); return `<div class="zl" style="--z:${z.hex}"><button class="nm" data-go="zone:${z.id}">${z.en}</button><div class="t"><i style="width:${b ? Math.min(100, a / b * 100) : 0}%"></i></div><span>${fmt(a)} of ${fmt(b)}</span></div>`; }).join('');
const seatTable = () => `<table class="seat-table"><thead><tr><th>Zone</th><th>Seats</th><th>Taken</th><th>Left</th></tr></thead><tbody>${ZONES.map(z => { const n = count(p => p.zone === z.id), c = z.cap; return `<tr style="--z:${z.hex}"><td><i class="dot-z"></i><button class="nm" data-go="zone:${z.id}">${esc(z.en)}</button></td><td>${c === null ? '–' : fmt(c)}</td><td>${fmt(n)}</td><td>${c === null ? '' : fmt(Math.max(0, c - n))}</td></tr>`; }).join('')}</tbody></table>`;
function overview() {
  const n = people.length, open = count(p => p.opened), by = k => count(p => p.travel === k);
  countUp($('[data-n=total]'), n);
  $('#facts').innerHTML = [['QR emails sent', fmt(mailed())], ['QR emails opened', `${fmt(open)} <small>${(open / mailed() * 100).toFixed(1)}%</small>`], ['Own car', fmt(by('car'))], ['Bus', fmt(by('bus'))], ['Neither', fmt(by('none'))]].map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('');
  const rows = ENT.map(([e]) => { const l = people.filter(p => p.entity === e), c = k => l.filter(p => p.travel === k).length; return { e, t: l.length, car: c('car'), bus: c('bus'), none: c('none') }; }).sort((a, b) => b.t - a.t), max = rows[0].t;
  $('#entities').innerHTML = `<thead><tr><th>Entity</th><th class="barcell"></th><th>Total</th><th>Car</th><th>Bus</th><th>Neither</th></tr></thead><tbody>${rows.map(r => `<tr><td><button class="nm" data-go="entity:${r.e}">${r.e}</button></td><td class="barcell"><div class="bar">${['car', 'bus', 'none'].filter(k => r[k]).map(k => `<i class="${k}" style="width:${r[k] / max * 100}%" data-tip="${r.e}, ${{ car: 'own car', bus: 'bus', none: 'neither' }[k]}: ${fmt(r[k])}"></i>`).join('')}</div></td><td>${fmt(r.t)}</td><td>${fmt(r.car)}</td><td>${fmt(r.bus)}</td><td>${fmt(r.none)}</td></tr>`).join('')}</tbody><tfoot><tr><td>Total</td><td></td><td>${fmt(n)}</td><td>${fmt(by('car'))}</td><td>${fmt(by('bus'))}</td><td>${fmt(by('none'))}</td></tr></tfoot>`;
  const z = Object.fromEntries(ZONES.map(v => [v.id, count(p => p.zone === v.id)]));
  fillArena($('#ovMap'), Object.fromEntries(ZONES.map(v => [v.id, z[v.id] / (v.cap || 1000)]))); $('#ovZones').innerHTML = seatTable();
  const d = Array(DAYS).fill(0); people.forEach(p => { if (!p.mine) d[Math.floor((p.at - DAY0) / 864e5)]++; }); const top = Math.max(...d);
  $('#days').innerHTML = d.map((v, i) => { const l = new Date(DAY0 + i * 864e5).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }); return `<div data-tip="${l}: ${fmt(v)}"><i style="height:${v / top * 100}%;--i:${i}"></i>${i % 7 ? '' : `<em>${l}</em>`}</div>`; }).join('');
}
const TRAVEL = { car: 'Own car', bus: 'Bus', none: 'Neither' };
let shown = [], found = [], allPicked = false; const picked = new Set();
let limit = 20, sort = { k: 'at', d: -1 };
// Each group: options within it are OR, groups combine with AND
const GROUPS = {
  entity: ['Entity', ENT.map(([e]) => [e, e]), p => p.entity], zone: ['Seating zone', ZONES.map(z => [z.id, z.en]), p => p.zone],
  travel: ['Travel', Object.entries(TRAVEL), p => p.travel], email: ['QR email', Object.entries(MAIL), mailOf],
  arrival: ['Check-in', [['in', 'Arrived'], ['out', 'Not arrived']], p => inAt.has(p.id) ? 'in' : 'out'] };
const blank = () => ({ q: '', from: '', to: '', ...Object.fromEntries(Object.keys(GROUPS).map(k => [k, new Set()])) });
let flt = blank();
const VIEWS = [['Everyone', {}], ['Email not opened', { email: ['sent'] }], ['Needs a bus', { travel: ['bus'] }], ['No transport', { travel: ['none'] }], ['VIP guests', { zone: ['vip'] }], ['VIPs not arrived', { zone: ['vip'], arrival: ['out'] }]];
const dubaiDay = t => new Date(t + 4 * 36e5).toISOString().slice(0, 10);
const match = (p, skip) => { const d = dubaiDay(p.at);
  return (!flt.q || flt.q.split(/\s+/).every(w => (p.name + ' ' + p.email + ' ' + p.id).toLowerCase().includes(w))) && (!flt.from || d >= flt.from) && (!flt.to || d <= flt.to)
    && Object.entries(GROUPS).every(([k, g]) => k === skip || !flt[k].size || flt[k].has(g[2](p))); };
const SORTS = { name: p => p.name.toLowerCase(), email: p => p.email, entity: p => p.entity, travel: p => TRAVEL[p.travel], zone: p => Z[p.zone].en, at: p => p.at, opened: p => MAIL[mailOf(p)] };
const order = new Intl.Collator('en', { numeric: true }).compare;
const results = () => { const f = SORTS[sort.k]; return people.filter(p => match(p)).map(p => [f(p), p]).sort((a, b) => sort.d * (typeof a[0] === 'number' ? a[0] - b[0] : order(a[0], b[0])) || b[1].at - a[1].at).map(x => x[1]); };
$('#fPanel').innerHTML = Object.entries(GROUPS).map(([k, [t, o]]) => `<fieldset data-g="${k}"><legend>${t}</legend><div>${o.map(([v, l]) => `<label class="chip"${k === 'zone' ? ` style="--z:${Z[v].hex}"` : ''}><input type="checkbox" data-f="${k}" value="${v}"><span>${k === 'zone' ? '<i class="dot"></i>' : ''}${l}<em></em></span></label>`).join('')}</div></fieldset>`).join('')
  + '<fieldset><legend>Registered between</legend><div class="dates"><label><span class="vh">From</span><input type="date" data-d="from"></label><span>and</span><label><span class="vh">To</span><input type="date" data-d="to"></label></div></fieldset>';
$('#views').innerHTML = VIEWS.map(([t], i) => `<button data-view="${i}">${t}</button>`).join('');
const isView = v => !flt.q && !flt.from && !flt.to && Object.keys(GROUPS).every(k => { const w = v[k] || []; return flt[k].size === w.length && w.every(x => flt[k].has(x)); });
const nice = d => new Date(d + 'T00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
function list() {
  const r = results(), on = Object.entries(GROUPS).flatMap(([k, g]) => g[1].filter(([v]) => flt[k].has(v)).map(([v, l]) => [k, v, `${g[0]}: ${l}`]));
  if (flt.from) on.push(['from', '', `From ${nice(flt.from)}`]); if (flt.to) on.push(['to', '', `Until ${nice(flt.to)}`]);
  $('#found').textContent = r.length === people.length ? `${fmt(r.length)} people` : `${fmt(r.length)} of ${fmt(people.length)} people`; $('#more').hidden = r.length <= limit;
  Object.entries(GROUPS).forEach(([k, g]) => { const c = {}; people.forEach(p => { if (match(p, k)) { const v = g[2](p); c[v] = (c[v] || 0) + 1; } });
    $$(`[data-f=${k}]`).forEach(i => { i.checked = flt[k].has(i.value); i.closest('label').classList.toggle('zero', !c[i.value]); $('em', i.parentNode).textContent = fmt(c[i.value] || 0); }); });
  $$('[data-d]').forEach(i => { i.value = flt[i.dataset.d]; }); if ($('#q').value.trim().toLowerCase() !== flt.q) $('#q').value = flt.q;
  $$('[data-view]').forEach(b => b.setAttribute('aria-pressed', isView(VIEWS[b.dataset.view][1])));
  $('#active').innerHTML = on.map(([k, v, l]) => `<button data-off="${k}" data-v="${v}" aria-label="Remove filter ${l}">${l}<svg><use href="#i-cross"/></svg></button>`).join('') + (on.length || flt.q ? '<button class="clear" data-off="all">Clear all</button>' : '');
  const th = [['name', 'Name'], ['email', 'Work email'], ['entity', 'Entity'], ['travel', 'Travel'], ['zone', 'Zone'], ['at', 'Registered'], ['opened', 'QR email']];
  shown = r.slice(0, limit).map(p => p.id); found = r.map(p => p.id);
  $('#people').innerHTML = `<thead><tr><th class="tick"><label><input type="checkbox" id="tickAll"><span class="vh">Select everyone shown</span></label></th>${th.map(([k, l]) => `<th aria-sort="${sort.k === k ? (sort.d > 0 ? 'ascending' : 'descending') : 'none'}"><button data-sort="${k}">${l}<i>${sort.k === k ? (sort.d > 0 ? '↑' : '↓') : ''}</i></button></th>`).join('')}</tr></thead><tbody>${r.slice(0, limit).map(p => `<tr data-id="${p.id}"><td class="tick"><label><input type="checkbox" data-tick="${p.id}"><span class="vh">Select ${esc(p.name)}</span></label></td><td><button class="nm">${esc(p.name)}</button>${p.mine ? '<span class="new">New</span>' : ''}<br><small>${p.id}</small></td><td>${esc(p.email)}</td><td>${p.entity}</td><td>${TRAVEL[p.travel]}</td><td style="--z:${Z[p.zone].hex}"><i class="dot"></i>${Z[p.zone].en}</td><td>${nice(dubaiDay(p.at))}</td><td>${MAIL[mailOf(p)]}</td></tr>`).join('') || '<tr><td colspan="8">No one matches these filters. Remove one above, or clear them all.</td></tr>'}</tbody>`;
  drawTicks();
}
const refilter = () => { limit = 20; if (allPicked) picked.clear(), allPicked = false; list(); };
const setView = v => { flt = blank(); Object.entries(v).forEach(([k, a]) => flt[k] = new Set(a)); refilter(); };
$('#q').addEventListener('input', e => { flt.q = e.target.value.trim().toLowerCase(); refilter(); });
$('#fPanel').addEventListener('change', e => { const { f, d } = e.target.dataset; if (f) flt[f][e.target.checked ? 'add' : 'delete'](e.target.value); if (d) flt[d] = e.target.value; refilter(); });
$('#views').onclick = e => { const b = e.target.closest('[data-view]'); if (b) setView(VIEWS[b.dataset.view][1]); };
$('#active').onclick = e => { const b = e.target.closest('[data-off]'); if (!b) return; const k = b.dataset.off; if (k === 'all') flt = blank(); else if (GROUPS[k]) flt[k].delete(b.dataset.v); else flt[k] = ''; refilter(); $('#q').focus({ preventScroll: true }); };
const togglePanel = open => { $('#fPanel').hidden = !open; $('#fToggle').setAttribute('aria-expanded', open); $('#fToggle').textContent = open ? 'Hide filters' : 'Show filters'; };
$('#fToggle').onclick = () => togglePanel($('#fPanel').hidden); togglePanel(innerWidth > 760);
$('.work').addEventListener('click', e => { const b = e.target.closest('[data-go]'); if (!b) return; const [k, v] = b.dataset.go.split(':'), day = tab === 'live'; show('people'); setView(day ? { [k]: [v], arrival: ['in'] } : { [k]: [v] }); scrollTo(0, 0); });
$('#more').onclick = () => { limit += 40; list(); };
$('#people').onclick = e => { if (e.target.closest('.tick')) return; const s = e.target.closest('[data-sort]'); if (s) { const k = s.dataset.sort; sort = { k, d: sort.k === k ? -sort.d : k === 'at' ? -1 : 1 }; refilter(); return $(`[data-sort=${k}]`).focus(); } const tr = e.target.closest('[data-id]'); if (tr) openPerson(byId.get(tr.dataset.id)); };

/* ---------- changes: kept in this browser only ---------- */
const ppl = n => n === 1 ? '1 person' : `${fmt(n)} people`;
const change = (p, c) => { Object.assign(p, c); if (!p.mine) saved.edits[p.id] = { ...saved.edits[p.id], ...c }; };
const log = (p, what) => (saved.log[p.id] = saved.log[p.id] || []).unshift({ what, at: Date.now() });
const stamp = t => `${new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}, ${time(t)}`;
const zoneOptions = chosen => ZONES.map(z => `<option value="${z.id}" ${z.id === chosen ? 'selected' : ''}>${z.en} (${fmt(count(p => p.zone === z.id))} ${z.cap === null ? 'seated' : `of ${fmt(z.cap)} seats`})</option>`).join('');

/* ---------- selecting many ---------- */
function drawTicks() {
  const ticks = $$('[data-tick]'), head = $('#tickAll');
  ticks.forEach(i => { i.checked = picked.has(i.dataset.tick); i.closest('tr').classList.toggle('picked', i.checked); });
  const on = ticks.filter(i => i.checked).length; head.checked = on > 0 && on === ticks.length; head.indeterminate = on > 0 && on < ticks.length;
  $('#bulk').hidden = !picked.size; $('#selN').textContent = `${ppl(picked.size)} selected`;
  $('#selAll').hidden = allPicked || !head.checked || found.length <= shown.length; $('#selAll').textContent = `Select all ${fmt(found.length)} in this list`;
}
const clearTicks = () => { picked.clear(); allPicked = false; drawTicks(); };
$('#people').addEventListener('change', e => {
  const one = e.target.dataset.tick, set = id => picked[e.target.checked ? 'add' : 'delete'](id);
  if (one) set(one); else if (e.target.id === 'tickAll') { if (allPicked) picked.clear(); shown.forEach(set); } else return;
  allPicked = false; drawTicks();
});
$('#selAll').onclick = () => { picked.clear(); found.forEach(id => picked.add(id)); allPicked = true; drawTicks(); };
$('#bulk').onclick = e => { const b = e.target.closest('[data-bulk]'); if (b) ({ clear: clearTicks, zone: askZone, resend: askResend, remind: askReminder })[b.dataset.bulk](); };

/* ---------- dialog ---------- */
const box = $('#dialog'), boxForm = $('form', box); let boxGo;
// go() returns the message to show when it is done, or nothing when something needs correcting
function dialog(title, html, button, go, wide) {
  $('#dialogTitle').textContent = title; $('#dialogBody').innerHTML = html; $('#dialogGo').textContent = button; $('#dialogErr').textContent = '';
  box.classList.toggle('wide-dlg', !!wide); boxGo = go; box.showModal(); $('#dialogBody').scrollTop = 0;
}
boxForm.onsubmit = e => { e.preventDefault(); $('#dialogErr').textContent = ''; const done = boxGo(); if (done) { box.close(); toast(done); } };
const spell = n => { const m = Math.ceil(n / 25); return m < 2 ? 'about a minute' : m < 90 ? `about ${m} minutes` : `about ${Math.round(m / 60)} hours`; };
const chosen = () => [...picked].map(id => byId.get(id)).filter(Boolean);
function askZone() {
  const l = chosen();
  dialog(`Move ${ppl(l.length)} to another zone`, `<label class="line">New zone<select class="pick-zone" id="bulkZone">${zoneOptions()}</select></label><p class="alert-line" id="over" hidden></p>
    <label class="tickline"><input type="checkbox" id="bulkSend" checked><span>Send them their confirmation again, so the QR code shows the new colour</span></label><p class="sub">Their current QR code keeps working either way.</p>`,
  `Move ${ppl(l.length)}`, () => {
    const z = $('#bulkZone').value, send = $('#bulkSend').checked, move = l.filter(p => p.zone !== z), same = l.length - move.length;
    move.forEach(p => { log(p, `Zone changed from ${Z[p.zone].en} to ${Z[z].en}`); change(p, send ? { zone: z, opened: false, unsent: false } : { zone: z }); });
    persist(); clearTicks(); list(); return `${ppl(move.length)} moved to ${Z[z].en}${same ? `, ${fmt(same)} already there` : ''}`;
  });
  const warn = () => { const z = Z[$('#bulkZone').value], free = z.cap === null ? Infinity : z.cap - count(p => p.zone === z.id), over = l.filter(p => p.zone !== z.id).length > free; $('#over').hidden = !over; if (over) $('#over').textContent = `This zone has ${fmt(Math.max(0, free))} free seats. You can still move them.`; };
  $('#bulkZone').onchange = warn; warn();
}
function askResend() {
  const l = chosen();
  dialog(`Send the confirmation again to ${ppl(l.length)}?`, `<p>Each person gets their registration email with their QR code. Sending takes ${spell(l.length)}.</p>`, `Send to ${ppl(l.length)}`, () => {
    l.forEach(p => { log(p, 'Confirmation sent again'); change(p, { opened: false, unsent: false }); }); persist(); clearTicks(); list(); return `Sent to ${ppl(l.length)} (sample only)`;
  });
}

/* ---------- reminders ---------- */
const DRAFT = { subject: 'Reminder: Lamatna is on 28 January', en: 'Lamatna is on 28 January from 8:00 AM at Etihad Arena.\n\nYour QR code is below. Please have it ready to be scanned when you arrive.',
  ar: 'نذكّركم بفعالية لمّتنا يوم 28 يناير ابتداءً من الساعة 8:00 صباحاً في الاتحاد أرينا.\n\nيرجى إبراز رمز QR أعلاه لمسحه عند وصولكم.' };
function askReminder() {
  const l = chosen(), field = (k, label, html) => `<label class="line">${label}${html}<em class="err" data-err="${k}"></em></label>`;
  dialog(`Send a reminder to ${ppl(l.length)}`, `<div class="compose"><div>
      ${field('subject', 'Subject', `<input name="subject" maxlength="150" value="${esc(DRAFT.subject)}">`)}
      ${field('en', 'Message in English', `<textarea name="en" rows="6">${esc(DRAFT.en)}</textarea>`)}
      ${field('ar', 'Message in Arabic', `<textarea name="ar" rows="6" dir="rtl" lang="ar">${esc(DRAFT.ar)}</textarea>`)}
      <p class="sub">The greeting with their name, the QR code and the registration number are added for you. Sending takes ${spell(l.length)}.</p>
      ${field('to', 'Send a test first', '<div class="testrow"><input name="to" type="email" placeholder="Your email" autocomplete="off"><button type="button" class="btn small ghost" id="sendTest">Send test</button></div>')}
    </div><div><p class="line-h">Preview for ${esc(l[0].name)}</p><div id="mailView" class="mail-view" tabindex="0"></div></div></div>`,
  `Send to ${ppl(l.length)}`, () => {
    if (!valid()) return; const r = text();
    saved.rem.unshift({ id: Date.now(), subject: r.subject.trim(), at: Date.now(), total: l.length }); l.forEach(p => log(p, `Added to reminder: ${r.subject.trim()}`));
    persist(); clearTicks(); show('reminders'); return `Reminder is on its way to ${ppl(l.length)} (sample only)`;
  }, true);
  const text = () => Object.fromEntries(['subject', 'en', 'ar'].map(k => [k, boxForm.elements[k].value]));
  const err = (k, m) => { $(`[data-err=${k}]`, boxForm).textContent = m; return !m; };
  const valid = () => { const r = text(), ok = [err('to', ''), ...['subject', 'en'].map(k => err(k, r[k].trim() ? '' : 'This can’t be empty'))].every(Boolean); $('#dialogErr').textContent = ok ? '' : 'Check the marked fields.'; return ok; };
  const draw = () => { $('#mailView').innerHTML = mailHtml(l[0], text()); };
  $$('[name=subject],textarea', boxForm).forEach(i => i.oninput = draw); draw();
  $('#sendTest').onclick = () => { if (valid() && err('to', /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(boxForm.elements.to.value.trim()) ? '' : 'Enter a valid email')) toast('Test sent (sample only)'); };
}
let remTimer;
// Sample sending finishes in about 20 seconds; the real system sends 25 a minute
const sentOf = r => r.stopped ?? Math.min(r.total, Math.floor((Date.now() - r.at) / 20000 * r.total));
function reminders() {
  clearTimeout(remTimer); if (tab !== 'reminders' || $('#portal').hidden) return;
  $('#reminders').innerHTML = saved.rem.map(r => { const n = sentOf(r), left = r.stopped === undefined ? r.total - n : 0; return `<article class="rem"><div><h3>${esc(r.subject)}</h3><p class="sub">${stamp(r.at)}</p></div>
    <div class="zl" style="--z:var(--teal-d)"><span></span><div class="t"><i style="width:${n / r.total * 100}%"></i></div><span>${fmt(n)} of ${fmt(r.total)}</span></div>
    <p>${left ? `${fmt(left)} waiting` : n < r.total ? `Stopped, ${fmt(r.total - n)} not sent` : 'All sent'}</p>${left ? `<button class="btn small ghost" data-stop="${r.id}">Stop sending</button>` : ''}</article>`; }).join('') || '<p>No reminders yet. Choose who to remind in Attendees, then send them a message.</p>';
  if (saved.rem.some(r => r.stopped === undefined && sentOf(r) < r.total)) remTimer = setTimeout(reminders, 1000);
}
$('#reminders').onclick = e => {
  const b = e.target.closest('[data-stop]'), r = b && saved.rem.find(x => x.id === +b.dataset.stop); if (!r) return;
  dialog('Stop this reminder?', '<p>People still waiting won’t get it. Emails already sent can’t be taken back.</p>', 'Stop sending', () => { if (sentOf(r) === r.total) { reminders(); return 'It had already finished sending'; } r.stopped = sentOf(r); persist(); reminders(); return 'Reminder stopped'; });
};
$('#newReminder').onclick = () => { show('people'); toast('Filter or tick the people to remind, then choose Send reminder'); };

/* ---------- add or edit a person ---------- */
function personForm(p) {
  const yn = v => `<option value="">Choose</option><option value="yes" ${v === true ? 'selected' : ''}>Yes</option><option value="no" ${v === false ? 'selected' : ''}>No</option>`;
  const line = (k, label, html) => `<label data-line="${k}">${label}${html}<em class="err" data-err="${k}"></em></label>`;
  $('#personBody').innerHTML = `<h2>${p ? 'Edit details' : 'Add person'}</h2><form novalidate>${line('name', 'Full name', `<input name="name" maxlength="120" value="${p ? esc(p.name) : ''}">`)}${line('email', 'Work email', `<input name="email" type="email" maxlength="200" value="${p ? esc(p.email) : ''}">`)}
    ${line('entity', 'Entity', `<select name="entity"><option value="">Choose</option>${ENT.map(([e]) => `<option ${p && p.entity === e ? 'selected' : ''}>${e}</option>`).join('')}</select>`)}
    ${line('car', 'Coming in their own car?', `<select name="car">${yn(p ? p.travel === 'car' : null)}</select>`)}${line('bus', 'Needs the bus?', `<select name="bus">${yn(p && p.travel !== 'car' && BUS.includes(p.entity) ? p.travel === 'bus' : null)}</select>`)}
    ${line('zone', 'Seating zone', `<select name="zone">${p ? '' : '<option value="">Choose</option>'}${zoneOptions(p && p.zone)}</select>`)}
    ${p ? '<p class="sub" id="newMail" hidden>Saving sends a new confirmation to this address.</p>' : '<label class="tickline"><input type="checkbox" name="send" checked><span>Email them their QR code</span></label><label class="tickline"><input type="checkbox" name="here"><span>They’re here now: check them in</span></label>'}
    <button class="btn">${p ? 'Save changes' : 'Add person'}</button><button type="button" class="btn ghost mt-2" id="formBack">Cancel</button></form>`;
  const f = $('#personBody form'), v = k => f.elements[k].value.trim(), mail = () => v('email').toLowerCase(), asksBus = () => v('car') === 'no' && BUS.includes(v('entity'));
  const fit = () => { $('[data-line=bus]').hidden = !asksBus(); if (p) $('#newMail').hidden = mail() === p.email; };
  f.oninput = fit; fit(); if (!$('#person').open) $('#person').showModal(); $('#person').scrollTop = 0; f.elements.name.focus();
  $('#formBack').onclick = () => p ? openPerson(p) : $('#person').close();
  f.onsubmit = e => {
    e.preventDefault(); const bad = {};
    if (v('name').length < 3) bad.name = 'Enter their full name';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(mail())) bad.email = 'Enter a valid email'; else if (people.some(q => q !== p && q.email === mail())) bad.email = 'Someone is already registered with this email';
    ['entity', 'car', 'zone', ...(asksBus() ? ['bus'] : [])].forEach(k => { if (!v(k)) bad[k] = 'Choose one'; });
    $$('[data-err]', f).forEach(x => x.textContent = bad[x.dataset.err] || ''); const first = ['name', 'email', 'entity', 'car', 'bus', 'zone'].find(k => bad[k]); if (first) return f.elements[first].focus();
    const d = { name: v('name'), email: mail(), entity: v('entity'), travel: v('car') === 'yes' ? 'car' : asksBus() && v('bus') === 'yes' ? 'bus' : 'none', zone: v('zone') };
    if (p) {
      const show = { name: ['Name', x => x], email: ['Email', x => x], entity: ['Entity', x => x], travel: ['Travel', x => TRAVEL[x]], zone: ['Zone', x => Z[x].en] }, diff = Object.keys(show).filter(k => d[k] !== p[k]);
      if (diff.length) { log(p, diff.map(k => `${show[k][0]}: ${show[k][1](p[k])} → ${show[k][1](d[k])}`).join('; ')); change(p, d.email !== p.email ? { ...d, opened: false, unsent: false } : d); }
    } else {
      let id; do id = makeId(Math.random); while (byId.has(id));
      p = { id, ...d, at: Date.now(), opened: false, unsent: !f.elements.send.checked, mine: true }; people.push(p); byId.set(id, p); saved.added.push(p);
      if (f.elements.here.checked) { checkIn(p); saved.ins[id] = inAt.get(id); } log(p, `Added in the portal${f.elements.here.checked ? ', checked in' : ''}`);
      persist(); list(); openPerson(p); return toast(`${p.name} added`);
    }
    persist(); list(); openPerson(p); toast('Changes saved');
  };
}
$('#addPerson').onclick = () => personForm(null);
function openPerson(p) {
  const here = inAt.has(p.id), past = saved.log[p.id] || [];
  $('#personBody').innerHTML = `<h2>${esc(p.name)}</h2><p class="sub">${esc(p.email)}</p><div class="qr">${qrSvg(p)}</div><p class="reg"><b>${p.id}</b></p><dl><dt>Entity</dt><dd>${p.entity}</dd><dt>Travel</dt><dd>${TRAVEL[p.travel]}</dd><dt>Email</dt><dd>${{ open: 'Opened', sent: 'Sent, not opened', none: 'Not sent' }[mailOf(p)]}</dd><dt>Check-in</dt><dd>${here ? 'Arrived ' + time(+inAt.get(p.id)) : 'Not arrived'}</dd></dl>
  <label>Seating zone<select class="pick-zone">${ZONES.map(z => `<option value="${z.id}" ${z.id === p.zone ? 'selected' : ''}>${z.en}</option>`).join('')}</select></label>
  <button class="btn" id="edit">Edit details</button><button class="btn ghost mt-2" id="again1">${p.unsent ? 'Send the email' : 'Send the email again'}</button>${here ? '<button class="btn ghost mt-2" id="undoIn">Undo check-in</button>' : ''}
  ${past.length ? `<h3>History</h3><ol class="history">${past.map(h => `<li>${esc(h.what)}<span>Sample staff, ${stamp(h.at)}</span></li>`).join('')}</ol>` : ''}`;
  const done = m => { persist(); list(); openPerson(p); toast(m); };
  $('#person .pick-zone').onchange = e => { const z = e.target.value; log(p, `Zone changed from ${Z[p.zone].en} to ${Z[z].en}`); change(p, { zone: z }); done(`Moved to ${Z[z].en}`); };
  $('#edit').onclick = () => personForm(p);
  $('#again1').onclick = () => { log(p, 'Confirmation sent again'); change(p, { opened: false, unsent: false }); done('Email sent (sample only)'); };
  if (here) $('#undoIn').onclick = () => { inAt.delete(p.id); delete saved.ins[p.id]; feed.splice(feed.indexOf(p), 1); log(p, 'Check-in undone'); done('Check-in undone'); };
  if (!$('#person').open) $('#person').showModal();
}
$('#reset').onclick = () => dialog('Reset the sample data?', '<p>This removes the changes made on this device and brings back the original sample attendees.</p>', 'Reset', () => { localStorage.removeItem(KEY); location.reload(); return 'Resetting'; });

/* ---------- daily report ---------- */
function report() {
  const n = people.length, by = (k, l = people) => l.filter(p => p.travel === k).length, sent = mailed(), open = count(p => p.opened); let start = 0;
  $('#tiles').innerHTML = [['Total registrations', 'إجمالي التسجيلات', fmt(n)], ['QR code emails sent', 'رسائل رمز QR المرسلة', fmt(sent)], ['QR code emails opened', 'رسائل رمز QR المفتوحة', `${fmt(open)} <small>${(open / sent * 100).toFixed(1)}%</small>`], ['People using buses', 'مستخدمو الحافلات', fmt(by('bus'))], ['People using cars', 'مستخدمو السيارات', fmt(by('car'))]]
    .map(([en, ar, v], i) => `<div${i ? '' : ' class="r"'}><dt>${en}<span lang="ar" dir="rtl">${ar}</span></dt><dd>${v}</dd></div>`).join('');
  $('#ring').innerHTML = ['car', 'bus', 'none'].map(k => { const s = by(k) / n * 100, c = `<circle cx="21" cy="21" r="15.915" fill="none" stroke="${{ car: '#A63439', bus: '#00A09B', none: 'url(#hatch)' }[k]}" stroke-width="6.5" pathLength="100" stroke-dasharray="${s.toFixed(3)} 100" stroke-dashoffset="${(-start).toFixed(3)}" transform="rotate(-90 21 21)"/>`; start += s; return s ? c : ''; }).join('') + `<text x="21" y="21.6">${fmt(n)}</text><text x="21" y="25.4" class="s">registered</text>`;
  $('#ringKey').innerHTML = ['car', 'bus', 'none'].map(k => `<p><i class="k ${k}"></i>${TRAVEL[k]}<b>${fmt(by(k))}</b><span>${(by(k) / n * 100).toFixed(1)}%</span></p>`).join('');
  const cells = (name, l) => `<tr><td>${name}</td><td>${fmt(l.length)}</td><td>${fmt(by('bus', l))}</td><td>${fmt(by('car', l))}</td><td>${fmt(by('none', l))}</td></tr>`;
  $('#repRows').innerHTML = ENT.map(([e]) => [e, people.filter(p => p.entity === e)]).sort((a, b) => b[1].length - a[1].length).map(x => cells(...x)).join(''); $('#repTotal').innerHTML = cells('Total', people);
  $('#repSeats').innerHTML = ZONES.map(z => { const t = count(p => p.zone === z.id); return `<tr><td><i class="dot-z" style="--z:${z.hex}"></i>${z.en}</td><td>${z.cap === null ? '–' : fmt(z.cap)}</td><td>${fmt(t)}</td><td>${z.cap === null ? '' : fmt(Math.max(0, z.cap - t))}</td></tr>`; }).join('');
}
$('#repArt').innerHTML = [0, 1, 2, 3, 4].map(i => `<g transform="translate(${i * 1317})">${shapes()}</g>`).join('');
[...$('#repArt').children].forEach((g, i) => place(g, i % 2 ? STRIP2 : STRIP, 0, 0, 1));
$('#print').onclick = () => print();
const repForm = $('#repMail'), rf = repForm.elements;
rf.hour.innerHTML = [...Array(24).keys()].map(h => `<option value="${h}">${h % 12 || 12}:00 ${h < 12 ? 'AM' : 'PM'}</option>`).join('');
rf.emails.value = saved.report.emails; rf.daily.checked = saved.report.daily; rf.hour.value = saved.report.hour;
$('#openRepMail').onclick = e => { repForm.hidden = !repForm.hidden; e.target.setAttribute('aria-expanded', !repForm.hidden); if (!repForm.hidden) rf.emails.focus(); };
function repEmails(need) {
  const l = rf.emails.value.split(/[\s,;]+/).filter(Boolean), bad = l.find(x => !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(x)), m = bad ? `${bad} isn’t a valid email.` : need && !l.length ? 'Enter at least one email.' : '';
  $('.err', repForm).textContent = m; return !m;
}
$('#repNow').onclick = () => { if (repEmails(true)) toast('Report sent (sample only)'); };
repForm.onsubmit = e => { e.preventDefault(); if (!repEmails(rf.daily.checked)) return; saved.report = { emails: rf.emails.value, daily: rf.daily.checked, hour: +rf.hour.value }; persist(); toast(rf.daily.checked ? `Report will be sent every day at ${rf.hour.selectedOptions[0].text} (sample only)` : 'Daily email is off'); };

const SIDE = { overview: 0, people: 1, reminders: 2, live: 3 };
$('#sideArt').innerHTML = shapes(true); $$('#sideArt [fill="#000"]').forEach(e => e.setAttribute('fill', '#fff'));
let tab = 'overview', sim = 0; const feed = [];
function show(t) {
  tab = t; $$('[data-tab]').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === t)); $$('[data-panel]').forEach(p => p.classList.toggle('on', p.dataset.panel === t));
  place($('#sideArt'), MOSAIC[SIDE[t]], 0, 0, 1); if (t !== 'live') stopSim(); ({ overview, people: list, reminders, live })[t]();
}
$$('[data-tab]').forEach(b => b.onclick = () => show(b.dataset.tab));
function live() {
  const tot = {}, inn = {}; ZONES.forEach(z => tot[z.id] = inn[z.id] = 0); people.forEach(p => { tot[p.zone]++; if (inAt.has(p.id)) inn[p.zone]++; });
  $('#inN').textContent = fmt(inAt.size); $('#inOf').textContent = `of ${fmt(people.length)} arrived`;
  fillArena($('#liveMap'), Object.fromEntries(ZONES.map(z => [z.id, inn[z.id] / tot[z.id]]))); $('#liveZones').innerHTML = zoneRows(z => inn[z.id], z => tot[z.id]);
  const top = feed[0] && feed[0].id; if ($('#feed').dataset.top !== String(top) || !$('#feed').children.length) { $('#feed').dataset.top = top;
    $('#feed').innerHTML = feed.slice(0, 6).map(p => `<li style="--z:${Z[p.zone].hex}"><i class="dot"></i>${esc(p.name)}<span>${p.entity}, ${time(+inAt.get(p.id))}</span></li>`).join('') || '<li class="empty">No one has arrived yet. Scan a guest or simulate arrivals.</li>'; }
}
inAt.forEach((t, id) => feed.unshift(byId.get(id)));
const checkIn = p => { inAt.set(p.id, Date.now()); feed.unshift(p); };
function stopSim() { clearInterval(sim); sim = 0; $('#sim').textContent = 'Simulate arrivals'; }
$('#sim').onclick = () => { if (sim) return stopSim(); $('#sim').textContent = 'Pause'; sim = setInterval(() => { const left = people.filter(p => !inAt.has(p.id)); if (!left.length) return stopSim(); for (let i = 0; i < 24 && left.length; i++) checkIn(left.splice(Math.floor(Math.random() * left.length), 1)[0]); live(); }, 700); };
const cell = s => { s = String(s); if (/^[=+\-@\t]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
$$('[data-export]').forEach(b => b.onclick = () => {
  const kind = b.dataset.export, src = kind === 'filtered' ? results() : people;
  const rows = kind !== 'opens' ? [['Full name', 'Work email address', 'Entity / Affiliate', 'Own car?', 'Bus service?', 'Seating zone', 'Registration ID'], ...src.map(p => [p.name, p.email, p.entity, p.travel === 'car' ? 'Yes' : 'No', p.travel !== 'car' && BUS.includes(p.entity) ? (p.travel === 'bus' ? 'Yes' : 'No') : '', Z[p.zone].en, p.id])]
    : [['Subject', 'Email', 'Status'], ...people.filter(p => !p.unsent).map(p => ['Registration Confirmed - Lamatna', p.email, p.opened ? 'open' : 'sent'])];
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' })); a.download = `lamatna-sample-${b.dataset.export}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});
let tt; function toast(m) { const t = $('#toast'), d = $$('dialog').find(x => x.open); (d || document.body).append(t); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 2200); }
document.addEventListener('pointermove', e => { const h = e.target.closest && e.target.closest('[data-tip]'), t = $('#tip'); t.classList.toggle('on', !!h); if (h) { t.textContent = h.dataset.tip; t.style.left = Math.min(innerWidth - 90, Math.max(90, e.clientX)) + 'px'; t.style.top = e.clientY + 'px'; } });

/* ---------- TC15 ---------- */
const wedge = $('#wedge'), result = $('#result'); let audio, hide, lastId, wt;
function sound(ok) {
  try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); (ok ? [880, 1320] : [220, 180]).forEach((f, i) => { const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * .13; o.type = ok ? 'sine' : 'square'; o.frequency.value = f; g.gain.setValueAtTime(.18, t); g.gain.exponentialRampToValueAtTime(.001, t + .12); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + .13); }); } catch (e) { /* no audio */ }
  if (navigator.vibrate) navigator.vibrate(ok ? 80 : [120, 80, 120]);
}
function scanned(raw) {
  const id = raw.trim().toUpperCase(); if (!id) return; const p = byId.get(id); let html, ok = false; result.className = ''; result.removeAttribute('style'); void result.offsetWidth;
  const who = p && `<div class="who"><b>${esc(p.name)}</b>${p.entity}, ${p.id}</div>`;
  if (!p) html = `<svg class="ico"><use href="#i-cross"/></svg><div class="zone">Not found</div><p class="act">No wristband. Send the guest to the help desk.</p><div class="who"><b>${esc(id.slice(0, 24))}</b>This code isn’t on the list</div>`;
  else if (inAt.has(id)) html = `<svg class="ico"><use href="#i-repeat"/></svg><div class="zone">Already used</div><p class="act">Checked in at ${time(+inAt.get(id))}. Don’t give another wristband.</p>${who}`;
  else { const z = Z[p.zone]; ok = true; checkIn(p); saved.ins[id] = inAt.get(id); persist(); result.style.setProperty('--z', z.hex); result.style.setProperty('--zt', z.dark ? '#000' : '#fff');
    html = `<svg class="ico"><use href="#i-check"/></svg><div class="zone">${z.en}</div><div class="zone-ar" lang="ar" dir="rtl" style="text-align:left">${z.ar}</div><p class="act">Give a ${z.id === 'vip' ? 'gold' : z.id} wristband</p>${who}`; lastId = id; }
  result.innerHTML = html + '<button type="button" class="btn">Next guest</button>'; result.className = 'on' + (ok ? '' : ' stop'); $('.btn', result).onclick = clearResult;
  sound(ok); $('#last').textContent = p ? `Last: ${p.name}, ${ok ? Z[p.zone].en : 'already used'}` : 'Last: code not found'; stats(); clearTimeout(hide); hide = setTimeout(clearResult, ok ? 4500 : 9000);
}
function clearResult() { clearTimeout(hide); result.className = ''; focusWedge(); }
const stats = () => $('#scanCount').textContent = `${fmt(inAt.size)} checked in`;
const focusWedge = () => { if (location.hash === '#scan') wedge.focus({ preventScroll: true }); };
const take = () => { clearTimeout(wt); const v = wedge.value; wedge.value = ''; scanned(v); };
// DataWedge types the code into this field; Enter ends a scan, a short pause covers profiles without Enter
wedge.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); take(); } });
wedge.addEventListener('input', () => { clearTimeout(wt); wt = setTimeout(take, 250); });
$('#screen').addEventListener('click', e => { if (!e.target.closest('#manual')) focusWedge(); });
$('#manual').onsubmit = e => { e.preventDefault(); scanned($('#code').value); $('#code').value = ''; $('#code').blur(); };
$$('[data-demo]').forEach(b => b.onclick = () => {
  const k = b.dataset.demo, free = f => people.find(p => !inAt.has(p.id) && f(p));
  if (k === 'bad') return scanned('LMXXXX000'); if (k === 'again') return scanned(lastId || (scanned(free(p => p.zone !== 'vip').id), lastId));
  const mine = free(p => p.mine), order = ['purple', 'blue', 'green', 'red'], want = order[inAt.size % 4]; const p = k === 'vip' ? free(p => p.zone === 'vip') : mine || free(p => p.zone === want) || free(p => p.zone !== 'vip'); if (p) scanned(p.id);
});
const test = people.filter(p => !p.mine && p.zone === 'purple')[40]; $('#testQr').innerHTML = qrSvg(test); $('#testId').textContent = test.id;

/* ---------- routes ---------- */
function route() {
  const r = ['register', 'portal', 'scan', 'report'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'register';
  $$('.view').forEach(v => v.hidden = v.id !== r); $$('.proto a').forEach(a => a.getAttribute('href') === (r === 'report' ? '#portal' : '#' + r) ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  scrollTo(0, 0); if (r !== 'portal') stopSim(); if (r === 'register') arrange(); if (r === 'portal') show(tab); if (r === 'report') report(); if (r === 'scan') { stats(); focusWedge(); }
}
addEventListener('hashchange', route); addEventListener('resize', () => { if (!reg.hidden) arrange(); });
translate(); reg.classList.add('at-hero'); $('.hero').classList.add('on'); scatter(reg.clientWidth || innerWidth, innerHeight, .9); void stage.getBoundingClientRect(); route();
document.fonts && document.fonts.ready.then(() => { if (!reg.hidden) arrange(); });
})();
