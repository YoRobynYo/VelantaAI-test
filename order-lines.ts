// Order preview lines. Use: add <div id="app"></div> to your page, then load the compiled file.
const STYLES = `
:root{--buy:#3861f6;--sell:#e0474c;--tp:#459782;--tpEdge:#6fd6b8;--sl:#f29d38;--slEdge:#ffc274}
*{box-sizing:border-box}
body{margin:0;background:#000}
#app{background:#000;color:#ddd;font:15px -apple-system,Segoe UI,Roboto,sans-serif;display:flex;flex-wrap:wrap;gap:12px;padding:12px}
#chart{flex:1 1 560px;min-width:0;align-self:flex-start;background:#171a24;touch-action:none;user-select:none;-webkit-user-select:none}
#panel{flex:1 1 280px;max-width:420px}
button,input{font:inherit;color:inherit}
button{cursor:pointer;border:0;background:#222}
.row{display:flex;gap:4px}
.row>*{flex:1;min-width:0}
.side{padding:10px;border-radius:10px;text-align:left}
#buy{text-align:right}
.tab{background:none;padding:10px;border-bottom:3px solid #444}
.tab.on{border-color:#fff}
label{display:block;color:#999;margin:14px 0 6px}
input[type=number]{width:100%;background:#000;border:1px solid #444;border-radius:9px;padding:10px}
input.bad{border-color:var(--sell)}
.box{background:#161616;border-radius:9px;padding:12px;margin-top:12px;line-height:1.9}
.box span{float:right}
#submit{width:100%;padding:14px;border-radius:12px;margin-top:14px;font-weight:600;color:#fff}
#msg{color:#999;min-height:20px}
[data-a]{cursor:pointer}
[data-drag]{cursor:ns-resize}
text{dominant-baseline:central;font-size:17px}
`;
const HTML = `
<svg id="chart" viewBox="0 0 860 760"></svg>

<div id="panel">
  <div class="row">
    <button class="side" id="sell">Sell<br><b id="bid"></b></button>
    <button class="side" id="buy">Buy<br><b id="ask"></b></button>
  </div>
  <div class="row" style="margin-top:8px">
    <button class="tab" data-type="Market">Market</button>
    <button class="tab" data-type="Limit">Limit</button>
    <button class="tab" data-type="Stop">Stop</button>
  </div>
  <label>% balance</label>
  <input type="number" id="pct" step="0.05" min="0" value="0.30">
  <div class="box">Units <span id="units"></span><br>Trade value (125x) <span id="value"></span><br>Available margin <span>129,773.82 USD</span></div>

  <label><input type="checkbox" id="tpOn"> Take profit (% and price)</label>
  <div class="row"><input type="number" id="tpPct" step="0.01"><input type="number" id="tpPrice" step="0.1"></div>
  <label><input type="checkbox" id="slOn"> Stop loss (% and price)</label>
  <div class="row"><input type="number" id="slPct" step="0.01"><input type="number" id="slPrice" step="0.1"></div>

  <div class="box">Risk / Reward <span id="rr"></span></div>
  <button id="submit"></button>
  <p id="msg"></p>
</div>
`;

document.head.insertAdjacentHTML('beforeend', `<style>${STYLES}</style>`);
(document.getElementById('app') as HTMLElement).innerHTML = HTML;

const EQUITY = 129773.82, LEVERAGE = 125;
const MARKET = 49411.5;               // demo price: replace with your feed
const TOP = 50150, BOTTOM = 48350, H = 760, W = 740;
const C = {buy:'#3861f6', sell:'#e0474c', tp:'#459782', tpEdge:'#6fd6b8', sl:'#f29d38', slEdge:'#ffc274'};

type Side = 'buy' | 'sell';
type OrderType = 'Market' | 'Limit' | 'Stop';
type Exit = 'tp' | 'sl';
interface Level { on: boolean; price: number; }
interface State { side: Side; type: OrderType; active: boolean; entry: number; pct: number; tp: Level; sl: Level; }

const EXITS: Exit[] = ['tp', 'sl'];
const s: State = {side:'sell', type:'Market', active:true, entry:MARKET, pct:0.30,
                  tp:{on:false, price:0}, sl:{on:false, price:0}};
let drag: Exit | 'entry' | null = null;
const $ = <T extends Element = HTMLElement>(id: string): T => document.getElementById(id) as unknown as T;
const y = (p: number): number => (TOP - p) / (TOP - BOTTOM) * H;
const price = (py: number): number => Math.round((TOP - py / H * (TOP - BOTTOM)) * 10) / 10;
const fmt = (n: number, d = 1): string => n.toLocaleString('en-US', {minimumFractionDigits:d, maximumFractionDigits:d});
const dir = () => s.side === 'buy' ? 1 : -1;
// +1 for take profit, -1 for stop loss
const sign = (k: Exit): number => k === 'tp' ? 1 : -1;
const units = () => EQUITY * s.pct / 100 * LEVERAGE / s.entry;
const pctOf = (k: Exit): number => sign(k) * dir() * (s[k].price - s.entry) / s.entry * 100;
const fromPct = (k: Exit, v: number): number => s.entry * (1 + sign(k) * dir() * v / 100);
const pnl = (k: Exit): number => (s[k].price - s.entry) * dir() * units();
const invalid = (k: Exit): boolean => s[k].on && pctOf(k) <= 0;

function enable(k: Exit): void { s[k].on = true; s[k].price = Math.round(fromPct(k, 0.25) * 10) / 10; }

/* ---------- drawing ---------- */
const text = (x: number, ty: number, t: string, fill: string, anchor = 'middle'): string =>
  `<text x="${x}" y="${ty}" fill="${fill}" text-anchor="${anchor}">${t}</text>`;

// tag with rounded left corners and a pointed right end
function tag(x1: number, x2: number, cy: number, stroke: string, width = 2): string {
  const t = cy - 20, b = cy + 20;
  return `<path d="M${x1+7} ${t}H${x2-12}L${x2} ${cy}L${x2-12} ${b}H${x1+7}Q${x1} ${b} ${x1} ${b-7}V${t+7}Q${x1} ${t} ${x1+7} ${t}Z" fill="#000" stroke="${stroke}" stroke-width="${width}"/>`;
}
const grip = (x: number, cy: number): string => [-7,0,7].map(d =>
  `<circle cx="${x}" cy="${cy+d}" r="1.8" fill="#999"/><circle cx="${x+7}" cy="${cy+d}" r="1.8" fill="#999"/>`).join('');
const minus = (cy: number, col: string, act: string): string =>
  `<g data-a="${act}"><circle cx="237" cy="${cy}" r="19" fill="#171a24" stroke="${col}" stroke-width="2"/><path d="M228 ${cy}h18" stroke="${col}" stroke-width="2"/></g>`;
const line = (cy: number, col: string): string =>
  `<path d="M0 ${cy}H${W}" stroke="${col}" stroke-dasharray="2 5" stroke-width="1.5"/>`;
const ring = (cy: number, col: string, fill: string): string =>
  `<circle cx="666" cy="${cy}" r="7" fill="${fill}" stroke="${col}" stroke-width="2"/>`;

// full-size TP / SL: starts where the Buy/Sell pill is, ends where the Market tag ends
function exitLine(k: Exit): string {
  const cy = y(s[k].price), col = C[k], edge = C[`${k}Edge`], v = pnl(k);
  let o = line(cy, col) + ring(cy, col, drag === k ? col : '#171a24');
  if (invalid(k))
    o += `<circle cx="175" cy="${cy}" r="16" fill="${C.sell}"/>` + text(175, cy, '!', '#fff');
  o += minus(cy, col, 'off-' + k);
  o += `<g data-drag="${k}">` + tag(270, 599, cy, edge, drag === k ? 4 : 2.5) + grip(286, cy)
     + text(360, cy, units().toFixed(3), col) + text(408, cy, '|', '#555')
     + text(500, cy, (v >= 0 ? '+' : '−') + fmt(Math.abs(v), 2) + ' USD', col) + '</g>';
  return o;
}

// small grey tag shown while TP / SL is not ticked
function ghost(k: Exit): string {
  const above = (sign(k) * dir()) > 0;
  const cy = y(s.entry) + (above ? -52 : 52);
  return `<g data-drag="${k}">` + tag(380, 466, cy, '#555') + grip(392, cy)
       + text(432, cy, k.toUpperCase(), '#888') + '</g>';
}

function axisLabels(): string {
  const list: [number, string, boolean][] = [[s.entry, C[s.side], true]];
  EXITS.forEach(k => { if (s[k].on) list.push([s[k].price, C[k], false]); });
  list.sort((a, b) => b[0] - a[0]);
  let last = -99;
  return list.map(([p, col, solid]) => {
    const cy = Math.max(y(p), last + 34); last = cy;
    return `<rect x="${W+2}" y="${cy-16}" width="114" height="32" rx="3" fill="${solid ? col : '#000'}" stroke="${col}" stroke-width="2"/>`
         + text(W+59, cy, fmt(p), solid ? '#fff' : col);
  }).join('');
}

function draw(): void {
  let o = '';
  for (let p = 48400; p <= 50000; p += 200)
    o += `<path d="M0 ${y(p)}H${W}" stroke="#252936"/>` + text(W+59, y(p), fmt(p), '#bbb');
  if (s.active){
    const cy = y(s.entry), col = C[s.side];
    const ys = EXITS.filter(k => s[k].on).map(k => y(s[k].price)).concat(cy);
    o += `<path d="M666 ${Math.min(...ys)}V${Math.max(...ys)}" stroke="${col}" stroke-width="2"/>`;
    o += line(cy, col) + ring(cy, col, '#171a24') + minus(cy, col, 'cancel');
    o += `<g data-a="submit"><rect x="270" y="${cy-20}" width="90" height="40" rx="20" fill="${col}"/>`
       + text(315, cy, s.side === 'buy' ? 'Buy' : 'Sell', '#fff') + '</g>';
    o += `<g ${s.type === 'Market' ? '' : 'data-drag="entry"'}>` + tag(380, 599, cy, col)
       + text(425, cy, units().toFixed(3), col) + text(466, cy, '|', '#555')
       + text(524, cy, s.type, col) + '</g>';
    EXITS.forEach(k => o += s[k].on ? exitLine(k) : ghost(k));
    o += axisLabels();
  }
  $('chart').innerHTML = o;
}

/* ---------- order panel ---------- */
function set(id: string, v: string): void { const e = $<HTMLInputElement>(id); if (document.activeElement !== e) e.value = v; }

function panel(): void {
  $('bid').textContent = fmt(MARKET);
  $('ask').textContent = fmt(MARKET + 0.1);
  $('sell').style.background = s.side === 'sell' ? '#4a1f22' : '#222';
  $('buy').style.background  = s.side === 'buy'  ? '#1c2c5e' : '#222';
  document.querySelectorAll<HTMLButtonElement>('.tab').forEach(t => t.classList.toggle('on', t.dataset.type === s.type));
  $('units').textContent = units().toFixed(3);
  $('value').textContent = fmt(units() * s.entry, 2) + ' USD';
  EXITS.forEach(k => {
    $<HTMLInputElement>(k+'On').checked = s[k].on;
    set(k+'Pct', s[k].on ? pctOf(k).toFixed(2) : '');
    set(k+'Price', s[k].on ? s[k].price.toFixed(1) : '');
    $(k+'Pct').classList.toggle('bad', invalid(k));
    $(k+'Price').classList.toggle('bad', invalid(k));
  });
  $('rr').textContent = s.tp.on && s.sl.on && pctOf('sl') ? Math.abs(pctOf('tp') / pctOf('sl')).toFixed(2) : '—';
  const b = $('submit');
  b.style.background = C[s.side];
  b.innerHTML = `${s.side === 'buy' ? 'Buy' : 'Sell'}<br><small>${units().toFixed(3)} BTCUSDT ${s.type.toUpperCase()}</small>`;
}
function render(): void { draw(); panel(); }

/* ---------- actions ---------- */
function submit(): void {
  $('msg').textContent = invalid('tp') || invalid('sl')
    ? 'Fix the TP / SL marked with ! first.'
    : 'Demo only: no order was sent.';
}
function chooseSide(side: Side): void {
  s.side = side; s.active = true; $('msg').textContent = '';
  EXITS.forEach(k => { if (s[k].on) enable(k); });
  render();
}
$('buy').onclick = () => chooseSide('buy');
$('sell').onclick = () => chooseSide('sell');
$('submit').onclick = submit;
document.querySelectorAll<HTMLButtonElement>('.tab').forEach(t => t.onclick = () => {
  s.type = t.dataset.type as OrderType; s.active = true;
  if (s.type === 'Market') s.entry = MARKET;
  render();
});
$<HTMLInputElement>('pct').oninput = e => { s.pct = Math.max(0, +(e.target as HTMLInputElement).value || 0); render(); };
const value = (e: Event): string => (e.target as HTMLInputElement).value;
EXITS.forEach(k => {
  $<HTMLInputElement>(k+'On').onchange = e => {
    if ((e.target as HTMLInputElement).checked) enable(k); else s[k].on = false;
    s.active = true; render();
  };
  $<HTMLInputElement>(k+'Pct').onchange = e => { if (value(e) !== ''){ s[k] = {on:true, price:fromPct(k, +value(e))}; render(); } };
  $<HTMLInputElement>(k+'Price').onchange = e => { if (+value(e) > 0){ s[k] = {on:true, price:+value(e)}; render(); } };
});

const svg = $<SVGSVGElement>('chart');
const pointerY = (e: PointerEvent): number => (e.clientY - svg.getBoundingClientRect().top) * H / svg.getBoundingClientRect().height;

svg.addEventListener('pointerdown', e => {
  const target = e.target as Element;
  const act = target.closest<SVGElement>('[data-a]'), d = target.closest<SVGElement>('[data-drag]');
  if (act){
    const a = act.dataset.a as string;
    if (a === 'submit') return submit();
    if (a === 'cancel'){ s.active = false; s.tp.on = s.sl.on = false; }
    else s[a.slice(4) as Exit].on = false;
    return render();
  }
  if (d){
    const next = d.dataset.drag as Exit | 'entry';
    drag = next;
    if (next !== 'entry' && !s[next].on) enable(next);
    render();
  }
});
window.addEventListener('pointermove', e => {
  if (!drag) return;
  const p = price(Math.min(H - 20, Math.max(20, pointerY(e))));
  if (drag === 'entry') s.entry = p; else s[drag].price = p;
  render();
});
['pointerup','pointercancel'].forEach(n => window.addEventListener(n, () => { if (drag){ drag = null; render(); } }));

render();
