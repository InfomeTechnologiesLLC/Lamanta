/* Shapes, arena map and helpers used by every page */
const cfg = JSON.parse(document.getElementById('cfg').textContent);
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const fmt = n => n.toLocaleString('en-US');
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const ZONES = cfg.zones || [], Z = Object.fromEntries(ZONES.map(z => [z.id, z]));
const both = (en, ar) => `<span class="en" lang="en">${en}</span> <span class="ar" lang="ar" dir="rtl">${ar}</span>`;

/* Every request answers {status, data}; status 0 means the network failed */
async function call(url, data, ms = 15000) {
  const opt = { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(ms) };
  if (data) Object.assign(opt, { method: 'POST', body: JSON.stringify(data) }), Object.assign(opt.headers, { 'Content-Type': 'application/json', 'X-CSRFToken': (document.cookie.match(/csrftoken=([^;]+)/) || [])[1] || '' });
  try { const r = await fetch(url, opt); return { status: r.status, data: await r.json().catch(() => ({})) }; } catch (e) { return { status: 0, data: {} }; }
}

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

function place(svg, layout, x, y, k) {
  $$('.s', svg).forEach(g => { const [a, b, r, s] = layout[g.dataset.k]; g.style.transform = `translate(${x + a * k}px,${y + b * k}px) rotate(${r}deg) scale(${s * k})`; });
}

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
