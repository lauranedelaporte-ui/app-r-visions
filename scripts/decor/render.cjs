/* Décors originaux de Life OS (nœuds, cerises, cœur, étoile, boule disco, bords léopard et satin), dessinés en SVG puis rendus en PNG.
   Usage : node scripts/decor/render.cjs <dossier des matières et de sortie> (il faut Playwright) */
const { chromium } = require('/opt/node-tools/node_modules/playwright');
const fs = require('fs');
const dir = process.argv[2];
const img = (f) => `data:image/png;base64,${fs.readFileSync(`${dir}/${f}.png`).toString('base64')}`;
const LEO = img('leopard'), SAT = img('satin');
const GOLD = `<linearGradient id="gold" x1="0" x2="1" y1="0" y2=".3"><stop offset="0" stop-color="#8d6330"/><stop offset=".25" stop-color="#f3dca6"/><stop offset=".5" stop-color="#b98a45"/><stop offset=".75" stop-color="#fbeac0"/><stop offset="1" stop-color="#94692f"/></linearGradient>`;
const defs = `<defs>${GOLD}
<pattern id="leo" width="300" height="300" patternUnits="userSpaceOnUse"><image href="${LEO}" width="300" height="300"/></pattern>
<pattern id="leoS" width="170" height="170" patternUnits="userSpaceOnUse"><image href="${LEO}" width="170" height="170"/></pattern>
<linearGradient id="wine" x1="0" y1="0" x2=".3" y2="1"><stop offset="0" stop-color="#8d2038"/><stop offset=".45" stop-color="#6a1127"/><stop offset="1" stop-color="#3a0714"/></linearGradient>
<linearGradient id="wineT" x1=".6" y1="0" x2=".2" y2="1"><stop offset="0" stop-color="#3a0714"/><stop offset=".35" stop-color="#7c1a31"/><stop offset="1" stop-color="#560d20"/></linearGradient>
<linearGradient id="chrome" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".3" stop-color="#8f8a92"/><stop offset=".5" stop-color="#f4f1f5"/><stop offset=".75" stop-color="#5e5963"/><stop offset="1" stop-color="#e8e4ea"/></linearGradient>
<filter id="b3" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3"/></filter><filter id="b7" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="8"/></filter>
<filter id="sh" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="9" stdDeviation="9" flood-color="#2a0510" flood-opacity=".42"/></filter></defs>`;

const LOOP = 'M292 168C250 92 150 26 74 48C30 62 22 128 34 188C44 240 82 268 138 252C200 234 256 212 292 188Z';
const TAIL = 'M286 186C262 262 206 352 104 432L170 428L196 482C262 398 300 296 312 200Z';
const side = (id, fill, tail, k) => `<g>
<clipPath id="${id}t"><path d="${TAIL}"/></clipPath><path d="${TAIL}" fill="${tail}"/>
<g clip-path="url(#${id}t)"><path d="M290 190C262 290 210 370 140 440" stroke="#ffb9c0" stroke-opacity="${.42 * k}" stroke-width="11" fill="none" filter="url(#b3)"/><path d="M300 190C280 300 232 390 182 470" stroke="#16020a" stroke-opacity=".55" stroke-width="16" fill="none" filter="url(#b3)"/><path d="M276 186C240 280 180 350 100 425" stroke="#16020a" stroke-opacity=".4" stroke-width="12" fill="none" filter="url(#b3)"/><ellipse cx="294" cy="205" rx="42" ry="46" fill="#120108" fill-opacity=".6" filter="url(#b7)"/></g>
<clipPath id="${id}l"><path d="${LOOP}"/></clipPath><path d="${LOOP}" fill="${fill}"/>
<g clip-path="url(#${id}l)" fill="none">
<path d="M34 60C62 110 62 190 44 250L10 260L10 40Z" fill="#1c030b" fill-opacity=".5" filter="url(#b7)"/>
<path d="M292 172C230 120 160 84 84 84" stroke="#ffc4c9" stroke-opacity="${.62 * k}" stroke-width="13" filter="url(#b3)"/>
<path d="M292 175C220 140 150 124 76 130" stroke="#16020a" stroke-opacity=".5" stroke-width="13" filter="url(#b3)"/>
<path d="M292 178C220 166 150 168 74 182" stroke="#ffb0b8" stroke-opacity="${.36 * k}" stroke-width="12" filter="url(#b3)"/>
<path d="M292 182C230 190 160 208 84 224" stroke="#16020a" stroke-opacity=".5" stroke-width="13" filter="url(#b3)"/>
<path d="M286 192C230 216 180 236 120 250" stroke="#ffb0b8" stroke-opacity="${.3 * k}" stroke-width="7" filter="url(#b3)"/>
<ellipse cx="298" cy="178" rx="52" ry="40" fill="#120108" fill-opacity=".62" filter="url(#b7)"/></g></g>`;
const bow = (id, fill, tail, k = 1) => `<g filter="url(#sh)">${side(id, fill, tail, k)}<g transform="translate(600 0) scale(-1 1)">${side(id + 'r', fill, tail, k)}</g>
<path id="${id}k" d="M268 150C280 138 320 138 332 150C342 168 342 192 332 210C318 222 282 222 268 210C258 192 258 168 268 150Z" fill="${fill}"/>
<g fill="none" filter="url(#b3)"><path d="M280 152C274 172 274 190 280 208" stroke="#ffc4c9" stroke-opacity="${.6 * k}" stroke-width="7"/><path d="M302 146C298 170 298 192 302 214" stroke="#16020a" stroke-opacity=".5" stroke-width="8"/><path d="M320 152C324 172 324 190 320 208" stroke="#ffb0b8" stroke-opacity="${.35 * k}" stroke-width="6"/></g></g>`;

const star = (cx, cy, R, r, n = 5, rot = -90) => 'M' + Array.from({ length: n * 2 }, (_, i) => { const a = (rot + i * 180 / n) * Math.PI / 180, q = i % 2 ? r : R; return `${(cx + q * Math.cos(a)).toFixed(1)} ${(cy + q * Math.sin(a)).toFixed(1)}`; }).join('L') + 'Z';
const glint = (x, y, s) => `<path d="M${x} ${y - s}Q${x} ${y} ${x + s} ${y}Q${x} ${y} ${x} ${y + s}Q${x} ${y} ${x - s} ${y}Q${x} ${y} ${x} ${y - s}Z" fill="#fff"/>`;
const HEART = 'M150 262C60 196 28 150 34 100C40 52 104 34 150 86C196 34 260 52 266 100C272 150 240 196 150 262Z';
const cherry = (x, y) => `<circle cx="${x}" cy="${y}" r="50" fill="url(#ch)"/><path d="M${x - 30} ${y - 10}Q${x - 26} ${y - 34} ${x - 4} ${y - 36}" stroke="#fff" stroke-opacity=".8" stroke-width="8" stroke-linecap="round" fill="none"/><path d="M${x - 14} ${y + 38}Q${x + 26} ${y + 34} ${x + 38} ${y + 4}" stroke="#ff8d9c" stroke-opacity=".45" stroke-width="6" stroke-linecap="round" fill="none"/>`;

/* Cœur taillé comme une pierre : petits triangles de rouges différents. */
let seed = 5; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const gem = () => { const reds = ['#5a0a1c', '#7d1029', '#a51a38', '#c93353', '#e8748a', '#3d0613', '#930f2e', '#b8233f']; let s = ''; const P = {}; const at = (i, j) => (P[`${i},${j}`] ??= [20 + i * 38 + (rnd() - .5) * 20, 30 + j * 38 + (rnd() - .5) * 20]);
  for (let i = 0; i < 7; i++) for (let j = 0; j < 7; j++) for (const t of [[at(i, j), at(i + 1, j), at(i, j + 1)], [at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]]) { const c = reds[Math.floor(rnd() * reds.length)]; s += `<path d="M${t.map((q) => q.map((v) => v.toFixed(1)).join(' ')).join('L')}Z" fill="${c}" stroke="${c}" stroke-width=".6"/>`; }
  return s; };
const disco = () => { let s = ''; for (let r = 0; r < 15; r++) { const la = -90 + (r + .5) * 12, y0 = 160 + 112 * Math.sin((la - 6) * Math.PI / 180), y1 = 160 + 112 * Math.sin((la + 6) * Math.PI / 180); for (let k = 0; k < 15; k++) { const lo = -90 + k * 12; const w = 112 * Math.cos(la * Math.PI / 180); const x0 = 150 + w * Math.sin(lo * Math.PI / 180), x1 = 150 + w * Math.sin((lo + 12) * Math.PI / 180); const v = Math.max(0, .75 - Math.hypot(lo + 32, la + 34) / 120) + rnd() * .5; const m = Math.min(1, v); const mix = (a, b) => Math.round(a + (b - a) * m); s += `<path d="M${x0.toFixed(1)} ${y0.toFixed(1)}L${x1.toFixed(1)} ${y0.toFixed(1)}L${x1.toFixed(1)} ${y1.toFixed(1)}L${x0.toFixed(1)} ${y1.toFixed(1)}Z" fill="rgb(${mix(70, 255)},${mix(48, 240)},${mix(58, 244)})" stroke="#2b1a20" stroke-width="1.1"/>`; } } return s; };

const S = {
  bow: [600, 510, bow('a', 'url(#wine)', 'url(#wineT)')],
  'bow-leopard': [600, 510, bow('b', 'url(#leoS)', 'url(#leoS)', .55)],
  cherries: [300, 300, `<defs><radialGradient id="ch" cx=".36" cy=".3" r=".8"><stop offset="0" stop-color="#e2465f"/><stop offset=".35" stop-color="#a3112e"/><stop offset="1" stop-color="#3f0412"/></radialGradient></defs><g filter="url(#sh)"><path d="M150 62C140 110 112 138 98 178M150 62C166 110 196 130 206 184" stroke="#54602f" stroke-width="7" fill="none" stroke-linecap="round"/>${cherry(96, 212)}${cherry(204, 220)}</g><g transform="translate(60 6) scale(.3)">${bow('c', 'url(#wine)', 'url(#wineT)')}</g>`],
  heart: [300, 300, `<clipPath id="hc"><path d="${HEART}"/></clipPath><g filter="url(#sh)"><path d="${HEART}" fill="url(#gold)" stroke="url(#gold)" stroke-width="20" stroke-linejoin="round"/><g clip-path="url(#hc)">${gem()}<path d="M40 60Q90 50 130 110Q80 90 50 140Z" fill="#fff" fill-opacity=".28"/></g></g>${glint(212, 98, 24)}`],
  star: [300, 300, `<g filter="url(#sh)"><path d="${star(150, 160, 128, 58)}" fill="url(#gold)" stroke="url(#gold)" stroke-width="16" stroke-linejoin="round"/><path d="${star(150, 160, 122, 55)}" fill="url(#leoS)" stroke="#2a0a10" stroke-width="2" stroke-linejoin="round"/><path d="${star(150, 162, 58, 26)}" fill="#a3213d" stroke="#f3dca6" stroke-width="3" stroke-linejoin="round"/></g>${glint(150, 60, 18)}`],
  disco: [300, 300, `<clipPath id="dc"><circle cx="150" cy="160" r="112"/></clipPath><g filter="url(#sh)"><circle cx="150" cy="160" r="114" fill="#2b1a20"/><g clip-path="url(#dc)">${disco()}</g><path d="M150 46V14" stroke="url(#gold)" stroke-width="5"/></g>${glint(108, 108, 30)}${glint(204, 206, 16)}`],
  /* Coin haut de l'accueil : léopard, filet doré, nœud. */
  coin: [860, 620, `<g filter="url(#sh)"><path d="M0 0H700C640 60 560 60 500 130C430 214 330 190 262 262C190 338 200 420 110 470C60 500 30 540 0 600Z" fill="url(#leo)"/><path d="M700 -4C640 60 560 60 500 130C430 214 330 190 262 262C190 338 200 420 110 470C60 500 30 540 -4 604" fill="none" stroke="url(#gold)" stroke-width="7"/></g><g transform="translate(-52 16) rotate(-9 300 180) scale(.98)">${bow('d', 'url(#wine)', 'url(#wineT)')}</g>`],
  /* Bas de page : drapé de satin et léopard. */
  bas: [2000, 380, `<pattern id="sat" width="1400" height="700" patternUnits="userSpaceOnUse"><image href="${SAT}" width="1400" height="700"/></pattern><g filter="url(#sh)"><path d="M700 384C800 250 960 270 1080 210C1240 130 1360 170 1520 110C1700 44 1840 70 2004 20V384Z" fill="url(#leo)"/><path d="M700 384C800 250 960 270 1080 210C1240 130 1360 170 1520 110C1700 44 1840 70 2004 20" fill="none" stroke="url(#gold)" stroke-width="6"/></g><g filter="url(#sh)"><path d="M-4 60C160 20 260 110 420 130C640 158 760 250 960 262C1140 272 1260 330 1400 384H-4Z" fill="url(#sat)"/><path d="M-4 60C160 20 260 110 420 130C640 158 760 250 960 262C1140 272 1260 330 1400 384" fill="none" stroke="url(#gold)" stroke-width="5"/></g>`],
};
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  for (const [name, [w, h, body]] of Object.entries(S)) {
    await p.setViewportSize({ width: w, height: h });
    await p.setContent(`<body style="margin:0"><svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="display:block">${defs}${body}</svg>`);
    await p.waitForTimeout(150);
    await p.screenshot({ path: `${dir}/${name}.png`, omitBackground: true });
  }
  await b.close();
})();
