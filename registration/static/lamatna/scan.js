(() => {
const wedge = $('#wedge'), result = $('#result'), KEY = 'lamatna-desk';
const store = { get: () => { try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; } }, set: v => { try { localStorage.setItem(KEY, v); } catch (e) { /* kept for this visit only */ } } };
let desk = store.get(), busy = false, audio, hide, pause, retry = {};

/* ---------- desk ---------- */
function askDesk() { $('#desk').hidden = false; $('#deskInput').value = desk; $('#deskInput').focus(); }
$('#deskName').onclick = askDesk;
$('#desk').onsubmit = e => { e.preventDefault(); const v = $('#deskInput').value.trim(); if (!v) return; desk = v; store.set(v); $('#desk').hidden = true; start(); };
function start() { count(); stayAwake(); sound(null); focusWedge(); }
async function stayAwake() { try { await navigator.wakeLock.request('screen'); } catch (e) { /* the device setting applies */ } }
document.addEventListener('visibilitychange', () => { if (!document.hidden && $('#desk').hidden) { stayAwake(); focusWedge(); } });

let arrived = null;
const label = () => $('#deskName').innerHTML = `${esc(desk || 'Desk')}<br><b>${arrived === null ? '' : fmt(arrived) + ' checked in'}</b>`;
async function count() { const { status, data } = await call('/scan/api/'); if (status === 401) return signIn(); if (status === 200) arrived = data.count; label(); }
const signIn = () => { location.href = '/login/?next=/scan/'; };

/* ---------- feedback ---------- */
function sound(ok) {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') audio.resume(); if (ok === null) return;
    (ok ? [880, 1320] : [220, 180]).forEach((f, i) => { const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * .13; o.type = ok ? 'sine' : 'square'; o.frequency.value = f; g.gain.setValueAtTime(.2, t); g.gain.exponentialRampToValueAtTime(.001, t + .12); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + .13); });
  } catch (e) { /* no speaker */ }
  if (ok !== null && navigator.vibrate) navigator.vibrate(ok ? 80 : [120, 80, 120]);
}
function screen(html, ok, zone) {
  result.className = ''; result.removeAttribute('style'); void result.offsetWidth;
  if (zone) { result.style.setProperty('--z', zone.hex); result.style.setProperty('--zt', zone.dark ? '#000' : '#fff'); }
  result.innerHTML = html + '<button type="button" class="btn">Next guest</button>'; result.className = 'on' + (ok ? '' : ' stop'); $('.btn', result).onclick = clear;
  sound(ok); clearTimeout(hide); hide = setTimeout(clear, ok ? 4500 : 9000);
}
function clear() { clearTimeout(hide); result.className = ''; focusWedge(); }

/* ---------- scanning ---------- */
async function scanned(raw, typed = false) {
  const code = raw.trim().toUpperCase(); if (!code || busy) return;
  busy = true; $('#state').textContent = 'Checking'; clear();
  // If the answer to a scan never arrived, repeating it with the same ref must not say "Already used"
  const ref = retry[code] || (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random()); retry[code] = ref;
  const { status, data } = await call('/scan/api/', { code, ref, desk, typed }, 8000);
  busy = false; $('#state').textContent = 'Ready to scan';
  if (status === 401 || status === 403) return signIn();
  if (status !== 200) return screen(`<svg class="ico"><use href="#i-cross"/></svg><div class="zone">No answer</div><p class="act">The check-in didn’t go through. Check the Wi-Fi, then scan the same guest again.</p><div class="who"><b>${esc(code.slice(0, 24))}</b></div>`, false);
  delete retry[code]; arrived = data.count; label();
  const who = data.name && `<div class="who"><b>${esc(data.name)}</b>${esc(data.entity)}, ${data.id}</div>`, z = Z[data.zone];
  if (data.status === 'ok') screen(`<svg class="ico"><use href="#i-check"/></svg><div class="zone">${esc(z.en)}</div><div class="zone-ar" lang="ar">${esc(z.ar)}</div><p class="act">Give a ${esc(z.band)} wristband</p>${who}`, true, z);
  else if (data.status === 'used') screen(`<svg class="ico"><use href="#i-repeat"/></svg><div class="zone">Already used</div><p class="act">Checked in at ${data.time}${data.desk ? ', ' + esc(data.desk) : ''}. Don’t give another wristband.</p>${who}`, false);
  else screen(`<svg class="ico"><use href="#i-cross"/></svg><div class="zone">Not found</div><p class="act">No wristband. Send the guest to the help desk.</p><div class="who"><b>${esc(data.code)}</b>This code isn’t on the list</div>`, false);
  $('#last').textContent = data.name ? `Last: ${data.name}, ${data.status === 'ok' ? z.en : 'already used'}` : 'Last: code not found';
}
const focusWedge = () => { if ($('#desk').hidden && document.activeElement !== $('#code')) wedge.focus({ preventScroll: true }); };
const take = () => { clearTimeout(pause); const v = wedge.value; wedge.value = ''; scanned(v); };
// DataWedge types the code into this field. Enter ends a scan; a short pause covers profiles that don't send Enter
wedge.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); take(); } });
wedge.addEventListener('input', () => { clearTimeout(pause); pause = setTimeout(take, 250); });
$('#screen').addEventListener('click', e => { if (!e.target.closest('#manual,#desk,#deskName')) focusWedge(); });
$('#code').addEventListener('blur', () => setTimeout(focusWedge, 100));
$('#manual').onsubmit = e => { e.preventDefault(); const v = $('#code').value; $('#code').value = ''; $('#code').blur(); scanned(v, true); };

label(); if (desk) start(); else askDesk();
setInterval(() => { if (!busy) count(); }, 30000);
})();
