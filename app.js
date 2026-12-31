import { CONFIG } from './config.js';
import { ic } from './icons.js';

const VERSION = 'v27'; // subirla junto con CACHE en sw.js y version.json en cada publicación
const POS = { POR: 'Arquero', DEF: 'Defensa', MED: 'Volante', DEL: 'Delantero' };
const POS_CORTO = { POR: 'Arq', DEF: 'Def', MED: 'Vol', DEL: 'Del' };
const NOSOTROS = 'Los Favoritos';
const rivalDe = m => m.rival || 'Rival';
const resultado = (a, b) => a > b ? 'Ganamos' : a < b ? 'Perdimos' : 'Empatamos';
const VISTAS = ['ranking', 'partidos', 'plantel', 'proxima'];
const S = { players: [], eliminados: [], matches: [], notasRes: [], figuraRes: [], votantes: {}, misVotos: [], minVotos: 3, registroAbierto: true, anotados: [], proxima: null, cargado: false, sinRed: false,
  view: 'ranking', sort: 'g', rankPos: '', posSort: 'nota', periodo: '', verRivales: false, pushClave: null, pantalla: 'cargando' };

/* ---------- sesión (queda guardada solo en este celular) ---------- */
const KEY = 'favoritos-sesion';
let SES = {};
try { SES = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { SES = {}; }
function guardarSes() { try { localStorage.setItem(KEY, JSON.stringify(SES)); } catch {} }
const auth = () => ({ grupo: SES.grupo || '', jugador: SES.jugador || '', pin: SES.pin || '', admin: SES.admin || '' });
const esAdmin = () => !!SES.admin;
// Este celular ya usó la clave de administrador: aquí sale "Eliminar" aunque haya salido de ese modo. A los demás no les aparece.
const fueAdmin = () => { try { return localStorage.getItem('favoritos-fue-admin') === '1'; } catch { return false; } };
const marcarAdmin = () => { try { localStorage.setItem('favoritos-fue-admin', '1'); } catch {} };

/* ---------- conexión con Supabase ---------- */
// Corta una conexión que se quedó pegada: si no, los botones de guardar dejarían de responder.
function corte(ms) { const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; }
async function rpc(fn, args = {}) {
  const headers = { 'Content-Type': 'application/json', apikey: CONFIG.supabaseKey };
  if (!CONFIG.supabaseKey.startsWith('sb_')) headers.Authorization = 'Bearer ' + CONFIG.supabaseKey;
  const r = await fetch(CONFIG.supabaseUrl + '/rest/v1/rpc/' + fn, { method: 'POST', headers, body: JSON.stringify(args), signal: corte(20000) });
  if (!r.ok) throw new Error('http ' + r.status);
  return r.json();
}
const ERRORES = {
  grupo: 'La clave del grupo no es correcta.',
  clave_cambiada: 'La clave del grupo cambió. Pídele la nueva al administrador.',
  registro_cerrado: 'El registro está cerrado. Pídele al administrador que te agregue.',
  grupo_corto: 'La clave del grupo debe tener al menos 6 caracteres.',
  admin_corto: 'La clave de administrador debe tener al menos 6 caracteres.',
  iguales: 'Las dos claves tienen que ser distintas.',
  pin: 'Ese PIN no corresponde a ese jugador.',
  admin: 'La clave de administrador no es correcta.',
  bloqueado: 'Demasiados intentos fallidos. Espera unos minutos y vuelve a probar.',
  sin_jugador: 'Primero dinos quién eres.',
  pin_formato: 'El PIN tiene que ser de 4 números.',
  datos: 'Algún dato no es válido. Revísalo.',
  equipos: 'Marca a los que jugaron.',
  goles: 'Hay más goles de jugadores que goles nuestros en el marcador.',
  solo_admin: 'Eso lo puede hacer solo el administrador.',
  no_es_tuyo: 'Solo puedes editar tu propia ficha.',
  lleno: 'Ya hay 60 jugadores. No caben más.',
  eliminado: 'Ese jugador ya fue eliminado.',
  partido: 'Ese partido ya no existe.',
  no_jugaste: 'Solo votan los que jugaron ese partido.',
  jugador: 'Ese jugador ya no existe.',
  sin_configurar: 'La app todavía no está configurada.',
};
function manejarError(code) {
  toast(ERRORES[code] || 'Algo falló. Inténtalo de nuevo.');
  if (code === 'grupo' || code === 'clave_cambiada') { SES = {}; guardarSes(); S.pantalla = 'grupo'; closeSheet(); render(); }
  else if (code === 'sin_configurar') { SES = {}; guardarSes(); S.pantalla = 'setup'; closeSheet(); render(); }
  else if (code === 'bloqueado') { if (S.pantalla !== 'app') { S.pantalla = 'bloqueado'; render(); } }
  else if (code === 'pin' || code === 'jugador') { if (SES.jugador) { olvidarJugador(); render(); } }
  else if (code === 'admin') { delete SES.admin; guardarSes(); render(); }
  else if (code === 'sin_jugador') { quienEres(); }
}
function olvidarJugador() { apagarPush(); delete SES.jugador; delete SES.pin; guardarSes(); S.misVotos = []; S.errorJugador = null; }
// Ejecuta una acción que cambia datos. Devuelve la respuesta si salió bien, o null.
async function accion(fn, args, okMsg) {
  let r;
  try { r = await rpc(fn, { a: auth(), ...args }); }
  catch { toast('Sin conexión. Revisa tu señal e inténtalo de nuevo.'); return null; }
  if (!r || !r.ok) { manejarError(r?.error); return null; }
  if (okMsg) toast(okMsg);
  await refrescar();
  return r;
}
async function refrescar() {
  if (!SES.grupo || alinGuardando) return;
  let r;
  try { r = await rpc('estado', { a: { grupo: SES.grupo, jugador: SES.jugador || '', pin: SES.pin || '' } }); }
  catch { S.sinRed = true; render(); return; }
  S.sinRed = false;
  if (!r.ok) { manejarError(r.error); return; }
  S.players = r.players || []; S.eliminados = r.eliminados || []; S.matches = r.matches || [];
  S.notasRes = r.notasRes || []; S.figuraRes = r.figuraRes || []; S.votantes = r.votantes || {}; S.misVotos = r.misVotos || [];
  S.minVotos = r.minVotos || 3; S.registroAbierto = r.registroAbierto !== false; S.pushClave = r.pushClave || null;
  S.anotados = r.anotados || []; S.proxima = r.proxima || null; S.cargado = true;
  if (SES.jugador && (!pById(SES.jugador) || r.errorJugador === 'pin' || r.errorJugador === 'jugador')) {
    if (r.errorJugador === 'pin') toast(ERRORES.pin + ' Vuelve a elegir tu jugador.');
    olvidarJugador();
  }
  S.errorJugador = r.errorJugador || null;
  S.pantalla = 'app';
  render();
  revisarPush();
}

/* ---------- utilidades ---------- */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pById = id => S.players.find(p => p.id === id);
// Los eliminados no salen en listas ni rankings, pero siguen en los partidos que jugaron.
const conocido = id => pById(id) || S.eliminados.find(p => p.id === id);
const pName = id => { const p = conocido(id); return p ? (p.apodo || p.nombre) : '(eliminado)'; };
const myPlayer = () => SES.jugador ? pById(SES.jugador) : null;
const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const today = () => ymd(new Date());
const fmtFecha = (f, opt = { weekday: 'short', day: 'numeric', month: 'short' }) => { if (!f) return ''; const d = new Date(f + 'T12:00:00'); return isNaN(d) ? f : d.toLocaleDateString('es-CL', opt); };
const fmt1 = n => n == null ? '-' : n.toFixed(1).replace('.', ',');
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, 3600); }

// Movimiento: corto y solo cuando muestra qué cambió. Si el celular pide menos movimiento, no se mueve nada.
const CURVA = 'cubic-bezier(.23,1,.32,1)';
function mover(el, cuadros, ms = 220) { return el?.animate && !matchMedia('(prefers-reduced-motion:reduce)').matches ? el.animate(cuadros, { duration: ms, easing: CURVA }) : null; }
// Pliega algo que se va, para que lo de abajo suba en vez de saltar. "hueco" es la separación que también se cierra.
function plegar(el, hueco = 0) {
  const a = el && mover(el, [{ height: el.offsetHeight + 'px', minHeight: 0, opacity: 1, overflow: 'hidden' }, { height: 0, minHeight: 0, paddingBlock: 0, marginBottom: -hueco + 'px', opacity: 0, overflow: 'hidden' }], 200);
  return a ? Promise.race([a.finished.catch(() => {}), new Promise(r => setTimeout(r, 300))]).then(() => { el.hidden = true; }) : Promise.resolve(); // escondido hasta que se vuelva a pintar
}
let nAntes = null; // anotados que se veían en la banda
function rodar(el, antes, ahora) {
  if (!el || antes === null || antes === ahora) return;
  const d = ahora > antes ? 1 : -1, viejo = document.createElement('i'), nuevo = el.firstElementChild;
  viejo.textContent = antes; viejo.setAttribute('aria-hidden', 'true');
  el.append(viejo);
  const a = mover(viejo, [{ transform: 'none' }, { transform: `translateY(${-100 * d}%)` }], 320);
  if (!a) { viejo.remove(); return; }
  mover(nuevo, [{ transform: `translateY(${100 * d}%)` }, { transform: 'none' }], 320);
  a.onfinish = a.oncancel = () => viejo.remove();
}
let recienVoy = ''; // a quien se acaba de anotar: su tic se dibuja
const tic = id => `<svg class="tic${id === recienVoy ? ' recien' : ''}" viewBox="0 0 16 16" aria-hidden="true"><path pathLength="1" d="M3 8.6 6.4 12 13 4.8"/></svg>`;

// La camiseta con el número: así se reconoce a cada jugador en toda la app. Amarilla la tuya, gris la de un parche.
const polera = (p, txt) => `<span class="polera${p?.id && p.id === SES.jugador ? ' yo' : p?.parche ? ' parche' : ''}">${ic('plantel')}<b class="num">${esc(txt ?? p?.numero ?? '')}</b></span>`;
// Explicación larga, plegada. Lo que se abre sigue abierto cuando la pantalla se actualiza sola.
const mas = (k, titulo, html) => `<details class="mas" data-mas="${k}"><summary>${titulo}${ic('abajo')}</summary><p>${html}</p></details>`;
const plural = (n, uno, muchos = uno + 's') => `${n} ${n === 1 ? uno : muchos}`;

/* ---------- estadísticas ---------- */
const byFecha = (a, b) => (a.fecha || '').localeCompare(b.fecha || '') || (a.creado || 0) - (b.creado || 0);
function jugo(mid, id) { const m = S.matches.find(x => x.id === mid); return !!m && ((m.equipoA || []).includes(id) || (m.equipoB || []).includes(id)); }
// Gato del partido: el de mejor nota promedio en ese partido (aparece cuando lo califican al menos 3).
// Si empatan en nota, gana quien sumó más goles + asistencias; si siguen empatados, son gatos todos.
// Los partidos sin notas usan el elegido al cargarlos (versiones viejas).
function figuras(m) {
  const np = notasPartido(m.id), ids = Object.keys(np).filter(conocido);
  if (!ids.length) return { ids: m.mvp ? [m.mvp] : [] };
  const k = id => [Math.round(np[id].avg * 100), (+m.goles?.[id] || 0) + (+m.asist?.[id] || 0)];
  const mejor = (x, y) => x[0] - y[0] || x[1] - y[1];
  const top = ids.map(k).reduce((a, b) => mejor(a, b) >= 0 ? a : b);
  return { ids: ids.filter(id => mejor(k(id), top) === 0) };
}
function respaldoViejo() {
  let t = 0; try { t = +localStorage.getItem('favoritos-ultimo-respaldo') || 0; } catch {}
  return Date.now() - t > 7 * 864e5;
}
const nombresFigura = ids => new Intl.ListFormat('es-CL').format(ids.map(pName));
function stats(ms = S.matches) {
  const st = {};
  const P = id => st[id] ??= { pj: 0, pg: 0, pe: 0, pp: 0, g: 0, a: 0, mvp: 0, ns: 0, nc: 0, pn: 0, gf: 0, gc: 0, forma: [] };
  S.players.forEach(p => P(p.id));
  for (const m of [...ms].sort(byFecha)) {
    const ga = +m.golesA || 0, gb = +m.golesB || 0;
    for (const [team, gf, gc] of [[m.equipoA || [], ga, gb], [m.equipoB || [], gb, ga]])
      for (const id of team) { const s = P(id), r = gf > gc ? 'G' : gf < gc ? 'P' : 'E'; s.pj++; s.gf += gf; s.gc += gc; s[{ G: 'pg', E: 'pe', P: 'pp' }[r]]++; s.forma.push(r); }
    for (const [id, n] of Object.entries(m.goles || {})) P(id).g += +n || 0;
    for (const [id, n] of Object.entries(m.asist || {})) P(id).a += +n || 0;
    for (const id of figuras(m).ids) P(id).mvp++;
  }
  const ids = ms === S.matches ? null : new Set(ms.map(m => m.id));
  for (const n of S.notasRes) if (conocido(n.id) && (!ids || ids.has(n.matchId))) { const s = P(n.id); s.ns += +n.suma || 0; s.nc += +n.n || 0; s.pn++; }
  for (const s of Object.values(st)) { s.ga = s.g + s.a; s.nota = s.nc ? s.ns / s.nc : null; s.forma = s.forma.slice(-5); }
  return st;
}
// Puesto de alguien en un partido: el anotado ese día o, si falta, el de su ficha.
const posDe = (m, id) => m.posiciones?.[id] || conocido(id)?.posicion || '';
function statsPos(pos, ms = S.matches) {
  const st = {}, P = id => st[id] ??= { pj: 0, pg: 0, pe: 0, pp: 0, g: 0, a: 0, gc: 0, vallas: 0, ns: 0, nc: 0 };
  const notas = {}; for (const n of S.notasRes) (notas[n.matchId] ??= {})[n.id] = n;
  for (const m of ms) {
    const ga = +m.golesA || 0, gb = +m.golesB || 0;
    for (const [team, gf, gc] of [[m.equipoA || [], ga, gb], [m.equipoB || [], gb, ga]]) for (const id of team) {
      if (!pById(id) || posDe(m, id) !== pos) continue;
      const s = P(id); s.pj++; s[gf > gc ? 'pg' : gf < gc ? 'pp' : 'pe']++; s.gc += gc; if (!gc) s.vallas++;
      s.g += +m.goles?.[id] || 0; s.a += +m.asist?.[id] || 0;
      const n = notas[m.id]?.[id]; if (n) { s.ns += +n.suma || 0; s.nc += +n.n || 0; }
    }
  }
  for (const s of Object.values(st)) { s.nota = s.nc ? s.ns / s.nc : null; }
  return st;
}
function notasPartido(mid) {
  const out = {};
  for (const n of S.notasRes) if (n.matchId === mid && +n.n > 0) out[n.id] = { avg: n.suma / n.n, n: +n.n };
  return out;
}
const SORTS = {
  g: { l: 'Goles', f: s => [s.g, s.a, -s.pj] },
  a: { l: 'Asistencias', f: s => [s.a, s.g, -s.pj] },
  ga: { l: 'Goles + asistencias', f: s => [s.ga, s.g, -s.pj] },
  nota: { l: 'Mejor nota', f: s => [s.nota ?? -1, s.nc] },
  mvp: { l: 'Gatos', f: s => [s.mvp, s.ga] },
};
function ranked(st, key) {
  const f = SORTS[key].f;
  return S.players.map(p => ({ p, s: st[p.id] })).sort((x, y) => {
    const a = [x.s.pj > 0 ? 1 : 0, ...f(x.s)], b = [y.s.pj > 0 ? 1 : 0, ...f(y.s)];
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return b[i] - a[i];
    return (x.p.apodo || x.p.nombre).localeCompare(y.p.apodo || y.p.nombre);
  });
}

/* ---------- rivales ---------- */
// El rival se escribe a mano: "Los Tigres", "los tigres " y "LOS TIGRES" son el mismo.
const claveRival = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
function rivales() {
  const rs = Object.create(null); // sin propiedades heredadas: un rival se puede llamar "Constructor"
  for (const m of [...S.matches].sort(byFecha)) {
    const k = claveRival(m.rival), a = +m.golesA || 0, b = +m.golesB || 0;
    const r = rs[k] ??= { k, nombre: '', ms: [], pg: 0, pe: 0, pp: 0, gf: 0, gc: 0, forma: [] };
    r.nombre = k ? m.rival.trim() : 'Sin nombre'; // queda como lo escribieron la última vez
    const x = a > b ? 'G' : a < b ? 'P' : 'E';
    r.ms.push(m); r.gf += a; r.gc += b; r[{ G: 'pg', E: 'pe', P: 'pp' }[x]]++; r.forma.push(x);
  }
  return Object.values(rs).sort((x, y) => !x.k - !y.k || y.ms.length - x.ms.length || x.nombre.localeCompare(y.nombre));
}
const balance = r => r.pg > r.pp ? 'Vamos arriba' : r.pg < r.pp ? 'Van arriba ellos' : 'Vamos parejos';
const golesTxt = n => `${n} gol${n === 1 ? '' : 'es'}`;
function vRivales() {
  return `<div class="lista">${rivales().map(r => `<button class="it" data-rival="${esc(r.k)}"><span><span class="pname">${esc(r.nombre)}</span><br><span class="muted small num">${plural(r.ms.length, 'partido')}: ${plural(r.pg, 'ganado')}, ${plural(r.pe, 'empatado')}, ${plural(r.pp, 'perdido')}</span></span>${forma(r.forma.slice(-5))}</button>`).join('')}</div>
    ${mas('rivales', '¿Falta un partido en un rival?', 'Los partidos se juntan por el nombre del rival. Si uno quedó escrito distinto, corrígelo con "Editar partido".')}`;
}
function rivalSheet(k) {
  const r = rivales().find(x => x.k === k); if (!r) return;
  const g = {}; for (const m of r.ms) for (const [id, n] of Object.entries(m.goles || {})) if (pById(id) && +n > 0) g[id] = (g[id] || 0) + +n;
  const gol = Object.entries(g).sort((a, b) => b[1] - a[1]), tope = gol.filter(x => x[1] === gol[0][1]).map(x => x[0]);
  openSheet(`<h2>vs ${esc(r.nombre)}</h2><div class="small">${balance(r)}</div>`, `
    <div class="statgrid num">
      <div><div class="v">${r.ms.length}</div><div class="k">Jugados</div></div>
      <div><div class="v">${r.pg}-${r.pe}-${r.pp}</div><div class="k">Gan-Emp-Per</div></div>
      <div><div class="v">${r.gf}</div><div class="k">Goles nuestros</div></div>
      <div><div class="v">${r.gc}</div><div class="k">Goles de ellos</div></div>
    </div>
    ${gol.length ? `<p style="margin:0">Quien más les ha hecho: <strong>${esc(nombresFigura(tope))}</strong>, ${golesTxt(gol[0][1])}${tope.length > 1 ? ' cada uno' : ''}.</p>` : ''}
    <div><div class="lbl2" style="margin-bottom:6px">Todos los partidos</div><div class="lista">${[...r.ms].reverse().map(m => { const a = +m.golesA || 0, b = +m.golesB || 0; return `<button class="it" data-match="${esc(m.id)}"><span>${forma([a > b ? 'G' : a < b ? 'P' : 'E'])} ${esc(fmtFecha(m.fecha, { day: 'numeric', month: 'short', year: 'numeric' }))}</span><strong class="num">${a}-${b}</strong></button>`; }).join('')}</div></div>`, { type: 'rival' });
}

/* ---------- rachas y logros ---------- */
const RACHAS = {
  gol: { ico: 'partidos', l: 'Partidos seguidos haciendo goles', min: 2 },
  gana: { ico: 'copa', l: 'Partidos seguidos ganando', min: 2 },
  invicto: { ico: 'escudo', l: 'Partidos seguidos sin perder', min: 3 },
  falta: { ico: 'calendario', l: 'Partidos seguidos sin faltar', min: 3 },
};
// Por jugador, cada racha: hoy (la que lleva) y mejor (la más larga). Si no fue a un partido solo se corta la de no faltar.
function rachas() {
  const out = {}; for (const p of S.players) out[p.id] = Object.fromEntries(Object.keys(RACHAS).map(k => [k, { hoy: 0, mejor: 0 }]));
  for (const m of [...S.matches].sort(byFecha)) {
    const a = +m.golesA || 0, b = +m.golesB || 0;
    for (const [id, r] of Object.entries(out)) {
      const fue = (m.equipoA || []).includes(id);
      const sigue = (k, si) => { r[k].hoy = si ? r[k].hoy + 1 : 0; r[k].mejor = Math.max(r[k].mejor, r[k].hoy); };
      sigue('falta', fue); if (!fue) continue;
      sigue('gol', +m.goles?.[id] > 0); sigue('gana', a > b); sigue('invicto', a >= b);
    }
  }
  return out;
}
const LOGROS = [
  { ico: 'plantel', l: 'Partidos jugados', metas: [5, 10, 25, 50, 100], f: x => x.s.pj },
  { ico: 'partidos', l: 'Goles', metas: [5, 10, 25, 50, 100], f: x => x.s.g },
  { ico: 'pase', l: 'Asistencias', metas: [5, 10, 25, 50, 100], f: x => x.s.a },
  { ico: 'copa', l: 'Partidos ganados', metas: [5, 10, 25, 50, 100], f: x => x.s.pg },
  { ico: 'gato', l: 'Veces gato del partido', metas: [1, 3, 5, 10, 25], f: x => x.s.mvp },
  { ico: 'estrella', l: 'Partidos con 3 goles o más', metas: [1, 3, 5, 10], f: x => x.tripletas },
  { ico: 'mano', l: 'Vallas invictas de arquero o defensa', metas: [1, 3, 5, 10, 25], f: x => x.vallas },
  { ico: 'fuego', l: 'Partidos seguidos haciendo goles', metas: [3, 5, 10], f: x => x.r.gol.mejor },
  { ico: 'calendario', l: 'Partidos seguidos sin faltar', metas: [5, 10, 20, 40], f: x => x.r.falta.mejor },
];
function logros(id, s, r) {
  const x = { s, r, tripletas: 0, vallas: 0 };
  for (const m of S.matches) if ((m.equipoA || []).includes(id)) {
    if (+m.goles?.[id] >= 3) x.tripletas++;
    if (!(+m.golesB) && ['POR', 'DEF'].includes(posDe(m, id))) x.vallas++;
  }
  return LOGROS.map(L => { const v = L.f(x), i = L.metas.filter(n => v >= n).length; return { ...L, v, nivel: i, lograda: L.metas[i - 1], sigue: L.metas[i] }; });
}
// Lo mejor que está pasando ahora: una línea por racha, con quienes la llevan más larga.
function vRachas() {
  const rs = Object.entries(rachas()).filter(([id]) => pById(id));
  const filas = Object.entries(RACHAS).map(([k, R]) => {
    const n = Math.max(0, ...rs.map(([, r]) => r[k].hoy)); if (n < R.min) return '';
    const ids = rs.filter(([, r]) => r[k].hoy === n).map(([id]) => id);
    const quien = ids.length > 3 ? `${ids.slice(0, 3).map(pName).join(', ')} y ${ids.length - 3} más` : nombresFigura(ids);
    return `<div class="it"><span class="con-ic">${ic(R.ico)}<span><span class="pname">${esc(quien)}</span><br><span class="muted small">${R.l}</span></span></span><span class="nota-res num">${n}</span></div>`;
  }).join('');
  return filas ? `<div class="sec-h"><h2>Rachas de ahora</h2></div><div class="lista">${filas}</div>` : '';
}
function vLogros(id, s) {
  const r = rachas()[id], ls = logros(id, s, r), si = ls.filter(x => x.nivel), sigue = ls.filter(x => x.sigue && x.v > 0).sort((a, b) => b.v / b.sigue - a.v / a.sigue).slice(0, 2);
  const act = Object.entries(RACHAS).filter(([k, R]) => r[k].hoy >= R.min).map(([k, R]) => `<li>${ic(R.ico)}<span>${R.l}${r[k].hoy === r[k].mejor ? ' <span class="muted small">(su mejor racha)</span>' : ''}</span><strong class="num">${r[k].hoy}</strong></li>`).join('');
  if (!s.pj) return '';
  return `${act ? `<div><div class="lbl2">Rachas de ahora</div><ul class="rachas">${act}</ul></div>` : ''}
    <div><div class="lbl2">Logros</div>${si.length ? `<div class="logros">${si.map(x => `<div class="logro"><span class="medalla">${ic(x.ico)}<b class="num">${x.lograda}</b></span><span>${x.l}</span></div>`).join('')}</div>` : '<p class="muted small" style="margin:4px 0 0">Todavía no consigue ninguno.</p>'}
    ${sigue.length ? `<p class="muted small" style="margin:16px 0 0">Lo más cerca: ${sigue.map(x => `${x.l.toLowerCase()} (lleva ${x.v} de ${x.sigue})`).join(' y ')}.</p>` : ''}</div>`;
}

/* ---------- ficha comparada ---------- */
function compararSheet(a, b) {
  const ps = [...S.players].sort((x, y) => (x.apodo || x.nombre).localeCompare(y.apodo || y.nombre));
  const st = stats(), ra = rachas(), me = myPlayer();
  if (!pById(b) || b === a) b = me && me.id !== a ? me.id : ps.filter(p => p.id !== a).sort((x, y) => st[y.id].pj - st[x.id].pj)[0]?.id;
  if (!pById(a) || !b) { toast('Falta otro jugador para comparar.'); return; }
  const A = st[a], B = st[b], por = (n, s) => s.pj ? +(n / s.pj).toFixed(1) : null;
  const ent = n => n ?? '-', filas = [
    ['Nota', A.nota == null ? null : +A.nota.toFixed(1), B.nota == null ? null : +B.nota.toFixed(1), fmt1], ['Partidos jugados', A.pj, B.pj, ent],
    ['Goles', A.g, B.g, ent], ['Goles por partido', por(A.g, A), por(B.g, B), fmt1], ['Asistencias', A.a, B.a, ent], ['Goles + asistencias', A.ga, B.ga, ent], ['Veces gato', A.mvp, B.mvp, ent],
    ['Mejor racha con goles', ra[a].gol.mejor, ra[b].gol.mejor, ent],
  ];
  const sel = (id, v, otro, txt) => `<select id="${id}" aria-label="${txt}">${ps.filter(p => p.id !== otro).map(p => `<option value="${esc(p.id)}" ${p.id === v ? 'selected' : ''}>${esc(p.apodo || p.nombre)}</option>`).join('')}</select>`;
  const gana = (x, y) => x != null && (y == null || x > y) ? ' class="mejor"' : '';
  const j = { n: 0, G: 0, E: 0, P: 0 };
  for (const m of S.matches) if ((m.equipoA || []).includes(a) && (m.equipoA || []).includes(b)) { const x = +m.golesA || 0, y = +m.golesB || 0; j.n++; j[x > y ? 'G' : x < y ? 'P' : 'E']++; }
  openSheet('<h2>Comparar</h2>', `
    <table class="comparar num"><thead><tr><th>${sel('cmp-a', a, b, 'Primer jugador')}</th><th></th><th>${sel('cmp-b', b, a, 'Segundo jugador')}</th></tr></thead>
    <tbody>${filas.map(([l, x, y, f]) => `<tr><td${gana(x, y)}>${f(x)}</td><th scope="row">${l}</th><td${gana(y, x)}>${f(y)}</td></tr>`).join('')}</tbody></table>
    <p class="small" style="margin:0">${j.n ? `Juntos han jugado <strong>${j.n}</strong> partido${j.n === 1 ? '' : 's'}: ${j.G} ganado${j.G === 1 ? '' : 's'}, ${j.E} empatado${j.E === 1 ? '' : 's'} y ${j.P} perdido${j.P === 1 ? '' : 's'}.` : 'Todavía no juegan juntos ningún partido.'}</p>
    <p class="muted small" style="margin:0">En verde, el que va mejor en cada cosa. Cuenta todos los partidos cargados.</p>`, { type: 'comparar', a, b });
}

/* ---------- avisos al celular ---------- */
// La suscripción la da el navegador; la base de datos la guarda junto al jugador y manda los avisos.
const pushSirve = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
let pushSub = null, pushListo = false, pushGuardada = '';
const llaveBytes = t => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const mismaLlave = sub => { const k = sub.options?.applicationServerKey; return !k || !S.pushClave || String(new Uint8Array(k)) === String(llaveBytes(S.pushClave)); };
const pushOculto = () => { try { return localStorage.getItem('favoritos-sin-push') === '1'; } catch { return false; } };
async function guardarSub(sub) {
  const { endpoint, keys } = sub.toJSON(), quien = SES.jugador;
  const r = await rpc('push_suscribir', { a: auth(), p_sub: { endpoint, p256dh: keys.p256dh, auth: keys.auth } });
  if (r?.ok) pushGuardada = quien + '|' + endpoint;
  return r;
}
// Al abrir la app: mira si este celular ya tiene avisos y los deja a nombre del jugador que está usando la app.
async function revisarPush() {
  if (!pushSirve() || !S.pushClave || !SES.jugador) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration(); if (!reg) return;
    let sub = await reg.pushManager.getSubscription(); const antes = pushListo ? !!pushSub : null;
    // solo cuenta como activado si usa nuestra llave y quedó guardado en la base
    if (sub && (!mismaLlave(sub) || Notification.permission !== 'granted')) sub = null;
    if (sub && SES.jugador && pushGuardada !== SES.jugador + '|' + sub.endpoint && !(await guardarSub(sub))?.ok) sub = null;
    pushSub = sub; pushListo = true;
    if (antes !== !!sub && S.pantalla === 'app') render();
  } catch {}
}
async function activarPush() {
  if (!myPlayer()) { quienEres(); return; }
  if (await Notification.requestPermission() !== 'granted') { toast('El celular no dio permiso. Actívalo en los ajustes de notificaciones de la app.'); render(); return; }
  try {
    const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => setTimeout(no, 10000))]);
    let sub = await reg.pushManager.getSubscription();
    if (sub && !mismaLlave(sub)) { await sub.unsubscribe(); sub = null; }
    sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: llaveBytes(S.pushClave) });
    const r = await guardarSub(sub);
    if (!r?.ok) { await sub.unsubscribe(); pushSub = null; manejarError(r?.error); return; }
    pushSub = sub; pushListo = true; toast('Listo. Este celular va a recibir los avisos.');
  } catch { toast('No se pudieron activar los avisos. Revisa tu señal e inténtalo de nuevo.'); }
  if (sheetCtx?.type === 'cuenta') cuentaSheet();
  render();
}
// Da de baja este celular en el navegador y en la base. Basta con que una de las dos resulte: si solo
// resulta la del navegador, el próximo aviso rebota y la base lo borra sola.
async function apagarPush() {
  const sub = pushSub, a = auth(); pushSub = null; pushGuardada = '';
  if (!sub) return true;
  const [nav, base] = await Promise.all([sub.unsubscribe().catch(() => false), rpc('push_baja', { a, p_endpoint: sub.endpoint }).then(r => !!r?.ok, () => false)]);
  if (!nav && !base) { pushSub = sub; return false; }
  return true;
}
function bannerPush() {
  if (!S.pushClave || !myPlayer() || !pushSirve() || !pushListo || pushSub || pushOculto() || Notification.permission === 'denied') return '';
  return `<div class="note cta aviso"><span class="con-ic"><strong>Activa los avisos</strong> Fecha nueva, cupos que faltan y notas por poner.</span><span class="row"><button class="btn pri" data-act="push-on">Activar</button><button class="x-aviso" data-act="push-no" aria-label="Ocultar aviso">${ic('x')}</button></span></div>`;
}
function cuentaPush() {
  if (!S.pushClave || !myPlayer()) return '';
  const txt = !pushSirve() ? (esIOS() && !yaInstalada() ? 'En iPhone, primero agrega la app a tu pantalla de inicio y ábrela desde ahí.' : 'Este navegador no permite avisos. Prueba con Chrome o con la app instalada.')
    : Notification.permission === 'denied' ? 'Están bloqueados en este celular. Permite las notificaciones de Los Favoritos en los ajustes y vuelve aquí.'
    : pushSub ? 'Activados en este celular: fecha de la pichanga, cupos que faltan y notas por poner.' : 'Te avisamos cuando haya fecha, falten jugadores o toque poner notas.';
  const btn = !pushSirve() || Notification.permission === 'denied' ? '' : pushSub ? '<button class="btn" data-act="push-off">Apagar avisos</button>' : '<button class="btn pri" data-act="push-on">Activar avisos</button>';
  return `<div><div class="lbl2">Avisos al celular</div><p style="margin:4px 0 8px">${txt}</p>${btn}</div>`;
}

/* ---------- pantallas de entrada ---------- */
function vConfigFalta() {
  return `<div class="puerta"><h2>Falta un paso</h2><p class="muted">La app todavía no está conectada a su base de datos. Hay que completar <strong>config.js</strong> con los datos de Supabase.</p></div>`;
}
function vSetup() {
  return `<form class="puerta" id="f-setup"><h2>Primera vez</h2>
    <p class="muted">Elige dos claves. La del <strong>grupo</strong> se la das a todos los amigos para entrar. La de <strong>administrador</strong> es solo tuya, para corregir cosas y cambiar PIN olvidados.</p>
    <div class="field"><label for="su-grupo">Clave del grupo (mínimo 6 caracteres)</label><input id="su-grupo" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" minlength="6" required></div>
    <div class="field"><label for="su-admin">Clave de administrador (mínimo 6, distinta)</label><input id="su-admin" type="password" autocomplete="new-password" minlength="6" required></div>
    <button class="btn pri full" type="submit">Guardar y entrar</button>
    <p class="hint">Anótalas en un lugar seguro. Si las pierdes, no se pueden recuperar desde la app.</p></form>`;
}
function vGrupo() {
  return `${bannerInstalar(true)}<form class="puerta" id="f-grupo"><h2>Entrar</h2>
    <p class="muted">Escribe la clave del grupo. Te la tiene que pasar alguien de Los Favoritos.</p>
    <div class="field"><label for="g-clave">Clave del grupo</label><input id="g-clave" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" required></div>
    <button class="btn pri full" type="submit">Entrar</button></form>`;
}

/* ---------- render principal ---------- */
function render() {
  if (arrastre?.fantasma && !arrastre.solto) return;
  const enApp = S.pantalla === 'app';
  $('#nav').hidden = !enApp; $('#prox-band').hidden = !enApp; $('#btn-cuenta').hidden = !enApp;
  const main = $('#main'); document.body.classList.toggle('en-app', enApp);
  if (S.pantalla === 'config') { main.innerHTML = vConfigFalta(); return; }
  if (S.pantalla === 'setup') { main.innerHTML = vSetup(); return; }
  if (S.pantalla === 'grupo') { main.innerHTML = vGrupo(); return; }
  if (S.pantalla === 'bloqueado') { main.innerHTML = `<div class="note empty"><h3>Entrada bloqueada un rato</h3><p>Hubo demasiados intentos con una clave equivocada. Espera unos minutos y vuelve a probar.</p><p><button class="btn pri" data-act="reintentar">Reintentar</button></p></div>`; return; }
  if (S.pantalla === 'error') { main.innerHTML = `<div class="note empty"><h3>No hay conexión</h3><p>No pudimos conectarnos. Revisa tu señal.</p><p><button class="btn pri" data-act="reintentar">Reintentar</button></p></div>`; return; }
  if (!enApp) { main.innerHTML = `<div class="note empty"><h3>Cargando…</h3></div>`; return; }

  document.querySelectorAll('.tab').forEach(t => t.setAttribute('aria-selected', String(t.dataset.v === S.view)));
  const me = myPlayer();
  $('#btn-cuenta').innerHTML = `${ic('plantel')}<span>${esc(me ? (me.apodo || me.nombre) : 'Entrar')}${esAdmin() ? ' (admin)' : ''}</span>`;
  renderBand();
  let html = '';
  if (hayNueva) html += `<div class="note cta nueva"><span><strong>Hay una versión nueva de la app.</strong></span><button class="btn pri" data-act="actualizar">Toca aquí para actualizar</button></div>`;
  else if (S.sinRed) html += `<div class="note">Sin conexión. Lo que ves puede no estar al día.</div>`;
  else html += unAviso(me);
  html += ({ ranking: vRanking, partidos: vPartidos, plantel: vPlantel, proxima: vProxima }[S.view])();
  const scrollTabla = $('.tbl-wrap')?.scrollLeft || 0; // que la actualización automática no mueva la tabla
  const abiertos = [...main.querySelectorAll('.mas[open]')].map(x => x.dataset.mas);
  main.innerHTML = html;
  main.querySelectorAll('.mas').forEach(x => x.open = abiertos.includes(x.dataset.mas));
  const tw = $('.tbl-wrap'); if (tw) tw.scrollLeft = scrollTabla;
}
// Un solo aviso a la vez, el que más importa: al resolverlo o cerrarlo aparece el siguiente.
// Elegir jugador y votar salen en todas las secciones; lo demás, solo en Ranking.
function unAviso(me) {
  if (!me && S.players.length) return `<div class="note cta"><span><strong>¿Quién eres?</strong> Elige tu jugador para anotarte, cargar partidos y poner notas.</span><button class="btn pri" data-act="quien">Elegir</button></div>`;
  const voto = avisoVoto(me);
  if (voto || S.view !== 'ranking') return voto;
  return bannerInstalar(false) || bannerPush() || avisoGato()
    || (esAdmin() && respaldoViejo() ? `<div class="note cta"><span><strong>Haz un respaldo.</strong> Pasó más de una semana desde el último. No lo mandes al grupo.</span><button class="btn pri" data-act="respaldo">Descargar</button></div>` : '');
}
function renderBand() {
  const pr = S.proxima, n = S.anotados.length, el = $('#prox-band');
  if (!pr || !pr.fecha) { el.innerHTML = `<span class="dia">${ic('calendario')}</span><span><span class="val">Sin fecha todavía</span><br><span class="sub">${n ? plural(n, 'anotado') : 'Toca aquí para ponerla'}</span></span>`; return; }
  const m = new Date(); m.setDate(m.getDate() + 1);
  const cuando = pr.fecha === today() ? 'Hoy' : pr.fecha === ymd(m) ? 'Mañana' : fmtFecha(pr.fecha, { weekday: 'long' });
  el.innerHTML = `<span class="dia num"><b>${+pr.fecha.slice(8)}</b><span>${esc(fmtFecha(pr.fecha, { month: 'short' }))}</span></span>
    <span><span class="val num">${esc(cuando)}${pr.hora ? ' a las ' + esc(pr.hora) : ''}</span><br><span class="sub">${esc(pr.lugar || 'Cancha por definir')}</span></span>
    <span class="van num"><b><span class="rueda"><i>${n}</i></span>${pr.cupos ? '/' + esc(pr.cupos) : ''}</b><span>anotados</span></span>`;
  rodar(el.querySelector('.rueda'), nAntes, n); nAntes = n;
}
const posTag = p => (p.posicion ? `<span class="ptag">${esc(POS_CORTO[p.posicion] || p.posicion)}</span>` : '') + parcheTag(p);
const parcheTag = p => p.parche ? '<span class="ptag parche">Parche</span>' : '';
const meTag = p => p.id === SES.jugador ? `<span class="me-tag">Tú</span>` : '';
const forma = f => `<span class="forma">${f.map(r => `<i class="${r}" title="${{ G: 'Ganó', E: 'Empató', P: 'Perdió' }[r]}">${r}</i>`).join('')}</span>`;

// Periodo del ranking: '' = todo, 'A2026' = un año, 'M2026-11' = un mes.
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const nombrePeriodo = p => !p ? 'Histórico' : p[0] === 'A' ? 'Año ' + p.slice(1) : MESES[+p.slice(6) - 1] + ' ' + p.slice(1, 5);
const partidosDe = p => !p ? S.matches : S.matches.filter(m => (m.fecha || '').startsWith(p.slice(1)));
function periodos() {
  const meses = [...new Set(S.matches.map(m => (m.fecha || '').slice(0, 7)).filter(Boolean))].sort().reverse();
  const anios = [...new Set(meses.map(x => x.slice(0, 4)))];
  return ['', ...anios.flatMap(a => ['A' + a, ...meses.filter(x => x.startsWith(a)).map(x => 'M' + x)])];
}
// Gato del mes / del año: el de mejor nota promedio en esos partidos. Para competir hay que tener nota
// en al menos la mitad de los partidos del mes o del año (los que ya tienen notas).
// Si empatan, gana quien fue más veces gato del partido y después quien sumó más goles + asistencias.
// Tabla de la carrera por el gato de un periodo: los que cumplen el mínimo, de mejor a peor.
function carrera(p) {
  const ms = partidosDe(p); if (!ms.length) return null;
  const conNotas = new Set(S.notasRes.map(n => n.matchId)), nn = ms.filter(m => conNotas.has(m.id)).length;
  const min = Math.max(1, Math.ceil(nn / 2));
  const st = stats(ms), k = s => [Math.round(s.nota * 10), s.mvp, s.g + s.a]; // a 1 decimal, como se ve en pantalla
  const cmp = (x, y) => { for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
  // un mes o año ya terminado conserva a su gato aunque después lo eliminen
  const cerrado = p.slice(1) < today().slice(0, p.length - 1);
  const lista = Object.entries(st).filter(([id, s]) => (cerrado ? conocido(id) : pById(id)) && s.nota != null && s.pn >= min)
    .map(([id, s]) => ({ id, nota: s.nota, pn: s.pn, k: k(s) })).sort((a, b) => cmp(b.k, a.k));
  return { lista, min, nn, st, cmp };
}
function gatoDe(p) {
  const c = carrera(p); if (!c) return null;
  if (!c.lista.length) return { ids: [], min: c.min };
  const ids = c.lista.filter(x => c.cmp(x.k, c.lista[0].k) === 0).map(x => x.id);
  return { ids, nota: c.lista[0].nota, pn: c.lista[0].pn, min: c.min };
}
const puesto = (c, x) => c.lista.findIndex(y => c.cmp(y.k, x.k) === 0);
const enDias = d => d === 0 ? 'se elige hoy' : `se elige en ${d} día${d === 1 ? '' : 's'}`;
const diasHasta = fin => Math.max(0, Math.round((new Date(fin + 'T12:00:00') - new Date(today() + 'T12:00:00')) / 864e5)); // días de calendario
const finDeMes = ym => { const [y, m] = ym.split('-').map(Number); return `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`; };
// "Así va la pelea": top 3 del mes y del año en curso, dónde vas tú y cuándo se eligen.
function vPelea() {
  const mes = hoyMes(), anio = mes.slice(0, 4), cm = carrera('M' + mes), ca = carrera('A' + anio);
  if (!cm && !ca) return '';
  const me = myPlayer();
  const top = (c, cuando) => !c ? '<p class="muted small" style="margin:2px 0 0">Todavía no hay partidos.</p>'
    : !c.lista.length ? `<p class="muted small" style="margin:2px 0 0">Nadie llega al mínimo todavía.</p>`
    : `<ol class="pelea">${c.lista.slice(0, 3).map(x => `<li><span class="num">${puesto(c, x) + 1}</span><span>${esc(pName(x.id))}</span><span class="num">${fmt1(x.nota)}</span></li>`).join('')}</ol>`;
  const yo = (c, txt) => { if (!me || !c) return '';
    const i = c.lista.findIndex(x => x.id === me.id), s = c.st[me.id];
    if (i >= 0) return `<p class="small" style="margin:4px 0 0">Tú vas <strong>${puesto(c, c.lista[i]) + 1}°</strong> en ${txt} con ${fmt1(c.lista[i].nota)}.</p>`;
    const falta = c.min - (s?.pn || 0);
    return falta > 0 ? `<p class="small" style="margin:4px 0 0">Te falta nota en ${falta} partido${falta === 1 ? '' : 's'} más para competir en ${txt}.</p>` : ''; };
  const dm = diasHasta(finDeMes(mes)), da = diasHasta(anio + '-12-31');
  const minimo = (c, txt) => c && c.nn ? `${txt}: nota en al menos ${c.min} de ${plural(c.nn, 'partido')}. ` : '';
  return `<div class="pelea-card">${ic('gato')}<div class="row spread"><h3>La pelea por el gato</h3><button class="btn" data-act="compartir-pelea">${ic('compartir')}Compartir</button></div>
    <div class="pelea-cols"><div><h4>${MESES[+mes.slice(5) - 1].replace(/^./, l => l.toUpperCase())}</h4><div class="muted small">${enDias(dm).replace(/^./, l => l.toUpperCase())}</div>${top(cm)}${yo(cm, 'el mes')}</div>
    <div><h4>Año ${anio}</h4><div class="muted small">${enDias(da).replace(/^./, l => l.toUpperCase())}</div>${top(ca)}${yo(ca, 'el año')}</div></div>
    ${mas('pelea', 'Cómo se elige', `Los gatos se eligen solos con las notas: el del mes, el último día del mes; el del año, el 31 de diciembre. Para competir hay que tener nota en al menos la mitad de los partidos. ${minimo(cm, 'Este mes')}${minimo(ca, 'Este año')}`)}</div>`;
}
// Texto para mandar al grupo de WhatsApp.
function textoPelea() {
  const mes = hoyMes(), anio = mes.slice(0, 4);
  const linea = c => !c || !c.lista.length ? 'Nadie todavía' : c.lista.slice(0, 3).map(x => `${puesto(c, x) + 1}. ${pName(x.id)} (${fmt1(x.nota)})`).join('\n');
  const dm = diasHasta(finDeMes(mes));
  return `🐱 Así va la pelea en Los Favoritos\n\nGato de ${MESES[+mes.slice(5) - 1]} (${enDias(dm)}):\n${linea(carrera('M' + mes))}\n\nGato del año ${anio}:\n${linea(carrera('A' + anio))}\n\n¡Pongan sus notas en la app! ${location.origin}`;
}
async function compartirPelea() {
  const text = textoPelea();
  if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener');
}
// Avisos de arriba: votar un partido pendiente, se acaba el mes, y el gato del mes pasado.
const avisoVisto = k => { try { return localStorage.getItem('favoritos-aviso-' + k) === '1'; } catch { return false; } };
const cerrarAviso = k => `<button class="x-aviso" data-aviso="${esc(k)}" aria-label="Ocultar aviso">${ic('x')}</button>`;
function avisoVoto(me) {
  if (me) {
    const h = new Date(Date.now() - 10 * 864e5), hace10 = h.getFullYear() + '-' + String(h.getMonth() + 1).padStart(2, '0') + '-' + String(h.getDate()).padStart(2, '0'), votados = new Set(S.misVotos.map(v => v.matchId));
    const p = [...S.matches].sort(byFecha).reverse().find(m => m.fecha >= hace10 && (m.equipoA || []).includes(me.id) && !votados.has(m.id) && (m.equipoA || []).length > 1 && !avisoVisto('voto-' + m.id));
    if (p) return (`<div class="note cta aviso"><span><strong>Te falta poner notas</strong> Contra ${esc(rivalDe(p))}, ${esc(fmtFecha(p.fecha))}.</span><span class="row"><button class="btn pri" data-votar="${esc(p.id)}">Votar</button>${cerrarAviso('voto-' + p.id)}</span></div>`);
  }
  return '';
}
function avisoGato() {
  const mes = hoyMes(), dm = diasHasta(finDeMes(mes)), lider = gatoDe('M' + mes);
  if (dm <= 5 && lider?.ids.length && !avisoVisto('fin-' + mes)) return (`<div class="note cta aviso"><span><strong>${dm ? (dm === 1 ? 'Queda 1 día' : `Quedan ${dm} días`) + ' para elegir al' : 'Hoy se elige al'} gato de ${MESES[+mes.slice(5) - 1]}</strong> Va ganando ${esc(nombresFigura(lider.ids))} (${fmt1(lider.nota)}).</span>${cerrarAviso('fin-' + mes)}</div>`);
  const d = new Date(); d.setDate(0); const ant = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'), ganador = gatoDe('M' + ant);
  if (+today().slice(8) <= 5 && ganador?.ids.length && !avisoVisto('ganador-' + ant)) return (`<div class="note cta aviso"><span><strong>${esc(nombresFigura(ganador.ids))}, gato de ${MESES[+ant.slice(5) - 1]}</strong> Con nota ${fmt1(ganador.nota)}. Ya empezó la pelea de ${MESES[+mes.slice(5) - 1]}.</span>${cerrarAviso('ganador-' + ant)}</div>`);
  return '';
}
const hoyMes = () => today().slice(0, 7);
function vGatos() {
  const anio = S.periodo ? S.periodo.slice(1, 5) : (S.matches.map(m => (m.fecha || '').slice(0, 4)).sort().pop() || today().slice(0, 4));
  const meses = [...new Set(S.matches.map(m => (m.fecha || '').slice(0, 7)).filter(x => x.startsWith(anio)))].sort().reverse();
  if (!meses.length) return '';
  const fila = (p, enCurso) => { const g = gatoDe(p);
    return `<div class="it"><span><span class="pname">${MESES[+p.slice(6) - 1].replace(/^./, l => l.toUpperCase())}</span>${enCurso ? ' <span class="muted small">(en curso)</span>' : ''}</span>
      <span class="small">${g?.ids.length ? `<strong>${esc(nombresFigura(g.ids))}</strong> <span class="muted num">${fmt1(g.nota)}</span>` : '<span class="muted">Sin gato todavía</span>'}</span></div>`; };
  const anual = gatoDe('A' + anio), cerrado = anio < today().slice(0, 4);
  return `<div class="sec-h"><h2>Gatos ${anio}</h2></div>
    <div class="lista"><div class="it gato-anio"><span><span class="pname">${cerrado ? 'Gato del año' : 'Va ganando el año'}</span></span><span class="small">${anual?.ids.length ? `<strong>${esc(nombresFigura(anual.ids))}</strong> <span class="num">${fmt1(anual.nota)}</span> <span class="muted">en ${plural(anual.pn, 'partido')}</span>` : 'Nadie todavía'}</span></div>${meses.map(m => fila('M' + m, m === hoyMes())).join('')}</div>
    ${S.periodo ? mas('gatos', 'Cómo se eligen', `El gato del mes es el de mejor nota promedio del mes y el del año, el de mejor promedio del año. Para competir hay que tener nota en al menos la mitad de los partidos de ese mes o año. Los promedios se van acumulando con cada partido.`) : ''}`;
}
const selPeriodo = () => `<label>Periodo <select id="periodo">${periodos().map(p => `<option value="${p}" ${S.periodo === p ? 'selected' : ''}>${esc(nombrePeriodo(p))}</option>`).join('')}</select></label>`;
const selOrden = (op, v) => `<label>Ordenar por <select id="orden">${op.map(([k, l]) => `<option value="${k}" ${v === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;
const vistasRank = orden => `<div class="vistas"><button class="chip" data-rpos="" aria-pressed="${!S.rankPos}">Todos</button>${Object.keys(POS).map(p => `<button class="chip" data-rpos="${p}" aria-pressed="${S.rankPos === p}">${POS[p]}s</button>`).join('')}</div><div class="filtros">${selPeriodo()}${orden}</div>`;
const POS_COLS = {
  POR: [['Vallas', s => s.vallas, 'Partidos sin recibir goles'], ['GC/PJ', s => fmt1(s.gc / s.pj), 'Goles recibidos por partido']],
  DEF: [['Vallas', s => s.vallas, 'Partidos sin recibir goles'], ['GC/PJ', s => fmt1(s.gc / s.pj), 'Goles recibidos por partido'], ['Goles', s => s.g]],
  MED: [['Goles', s => s.g], ['Asist.', s => s.a], ['G+A', s => s.g + s.a, 'Goles más asistencias']],
  DEL: [['Goles', s => s.g], ['Asist.', s => s.a], ['G/PJ', s => fmt1(s.g / s.pj), 'Goles por partido']],
};
const POS_STAT = { POR: 'Vallas invictas', DEF: 'Vallas invictas', MED: 'Goles + asistencias', DEL: 'Goles' };
const POS_ORDEN = { POR: s => [s.vallas, -s.gc / s.pj], DEF: s => [s.vallas, -s.gc / s.pj, s.g], MED: s => [s.g + s.a, s.g], DEL: s => [s.g, s.a] };
function vRankingPos(pos) {
  const st = statsPos(pos, partidosDe(S.periodo)), cols = POS_COLS[pos];
  const rk = Object.entries(st).map(([id, s]) => ({ p: pById(id), s })).sort((x, y) => {
    const k = s => S.posSort === 'nota' ? [s.nota ?? -1, ...POS_ORDEN[pos](s), s.pj] : [...POS_ORDEN[pos](s), s.nota ?? -1, s.pj];
    const a = k(x.s), b = k(y.s);
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return b[i] - a[i];
    return (x.p.apodo || x.p.nombre).localeCompare(y.p.apodo || y.p.nombre);
  });
  const tabla = rk.length ? `<div class="tbl-wrap"><table><thead><tr><th>#</th><th class="l">Jugador</th><th title="Partidos jugados de ${POS[pos].toLowerCase()}">PJ</th>${cols.map(c => `<th${c[2] ? ` title="${c[2]}"` : ''}>${c[0]}</th>`).join('')}<th title="Promedio de las notas en esos partidos">Nota</th></tr></thead>
    <tbody>${rk.map(({ p, s }, i) => `<tr data-player="${esc(p.id)}" class="${i === 0 ? 'top1' : ''}${p.id === SES.jugador ? ' soy' : ''}"><td class="pos"><span>${i + 1}</span></td><td class="l"><span class="pname">${esc(p.apodo || p.nombre)}</span>${parcheTag(p)}${meTag(p)}</td><td class="num">${s.pj}</td>${cols.map(c => `<td class="num">${c[1](s)}</td>`).join('')}<td class="num${S.posSort === 'nota' ? ' hl' : ''}">${fmt1(s.nota)}</td></tr>`).join('')}</tbody></table></div>`
    : `<div class="note empty"><h3>Nadie ha jugado de ${POS[pos].toLowerCase()} todavía</h3><p>Cuando carguen partidos marcando dónde jugó cada uno, aparece aquí.</p></div>`;
  return `${vistasRank(selOrden([['nota', 'Nota'], ['stat', POS_STAT[pos]]], S.posSort))}<div class="sec-h"><h2>Mejores ${POS[pos].toLowerCase()}s</h2></div>${tabla}
    ${mas('puesto', 'Cómo se calcula', `Cuenta solo los partidos jugados de ${POS[pos].toLowerCase()}: si alguien rota, cada puesto lleva su propia cuenta. Si en un partido no se anotó el puesto, se usa el de su ficha. La nota es el promedio que le pusieron en esos partidos.`)}`;
}
// Los que mandan, cada uno con su camiseta. Si uno lidera en varias cosas sale una sola vez, con todo lo suyo.
function vLideres(xs) {
  const por = new Map(); xs.forEach(([id, t]) => por.set(id, [...(por.get(id) || []), t]));
  if (!por.size) return '';
  return `<div class="lideres${por.size === 1 ? ' solo' : ''}">${[...por].map(([id, ts]) => { const el = pById(id) ? 'button' : 'div';
    return `<${el} class="lider"${el === 'button' ? ` data-player="${esc(id)}"` : ''}>${polera(conocido(id))}<span><span class="nm">${esc(pName(id))}</span>${ts.map(t => `<span class="por num">${t}</span>`).join('')}</span></${el}>`; }).join('')}</div>`;
}
function vRanking() {
  if (!S.players.length) return emptyPlayers();
  if (S.periodo && !periodos().includes(S.periodo)) S.periodo = '';
  if (S.rankPos) return vRankingPos(S.rankPos);
  const ms = partidosDe(S.periodo), st = stats(ms), rk = ranked(st, S.sort);
  const best = k => ranked(st, k)[0];
  const gol = best('g'), asi = best('a'), nota = best('nota');
  const gp = S.periodo ? gatoDe(S.periodo) : null;
  const enCurso = S.periodo[0] === 'M' ? S.periodo.slice(1) === hoyMes() : S.periodo.slice(1) === today().slice(0, 4);
  const pod = ms.length ? vLideres([
    gol.s.g && [gol.p.id, `<b>${gol.s.g}</b> ${gol.s.g === 1 ? 'gol' : 'goles'}`],
    asi.s.a && [asi.p.id, `<b>${asi.s.a}</b> ${asi.s.a === 1 ? 'asistencia' : 'asistencias'}`],
    ...(gp ? gp.ids.map(id => [id, `${enCurso ? 'Va de gato' : 'Gato'} con <b>${fmt1(gp.nota)}</b>`]) : [nota.s.nota != null && [nota.p.id, `Mejor nota: <b>${fmt1(nota.s.nota)}</b>`]]),
  ].filter(Boolean)) : '';
  // La columna por la que se ordena va primero, para verla sin mover la tabla. Tocar otra columna ordena por ella.
  const COLS = { g: ['Goles', s => s.g, 'Goles'], a: ['Asist.', s => s.a, 'Asistencias'], ga: ['G+A', s => s.ga, 'Goles más asistencias'], nota: ['Nota', s => fmt1(s.nota), 'Promedio de las notas que le pusieron'], mvp: ['Gatos', s => s.mvp, 'Veces que fue el de mejor nota del partido'] };
  const resto = Object.keys(COLS).filter(k => k !== S.sort);
  const th = k => `<th class="${k === S.sort ? 'hl' : ''}" title="${COLS[k][2]}"${k === S.sort ? ' aria-sort="descending"' : ''}><button data-sort="${k}">${COLS[k][0]}</button></th>`;
  const lead = s => s.pj > 0 && SORTS[S.sort].f(s)[0] > 0;
  const rows = rk.map(({ p, s }, i) => `<tr data-player="${esc(p.id)}" class="${i === 0 && lead(s) ? 'top1' : ''}${p.id === SES.jugador ? ' soy' : ''}">
    <td class="pos num">${i + 1}</td><td class="l"><span class="pname">${esc(p.apodo || p.nombre)}</span>${parcheTag(p)}</td>
    <td class="num hl">${COLS[S.sort][1](s)}</td>
    ${resto.map(k => `<td class="num">${COLS[k][1](s)}</td>`).join('')}<td class="num">${s.pj}</td></tr>`).join('');
  return `${vistasRank(selOrden(Object.entries(SORTS).map(([k, v]) => [k, v.l]), S.sort))}${pod}
  <div class="tbl-wrap"><table><thead><tr><th aria-label="Puesto"></th><th class="l">Jugador</th>${th(S.sort)}${resto.map(th).join('')}<th title="Partidos jugados">PJ</th></tr></thead><tbody>${rows}</tbody></table></div>
  ${mas('tabla', 'Cómo se calcula', 'G+A son los goles más las asistencias, y PJ los partidos jugados. Si hay empate en goles, va primero el que tiene más asistencias. Las notas van del 1 al 10, las ponen los demás después de cada partido y nadie se pone nota a sí mismo.')}
  ${S.periodo ? '' : vPelea() + vRachas()}
  ${vGatos()}`;
}
function emptyPlayers() {
  return `<div class="note empty"><h3>Todavía no hay nadie en el plantel</h3><p>Parte anotándote tú y después agrega al resto.</p><p><button class="btn pri" data-act="nuevo-yo">Anotarme</button></p></div>`;
}
function scorersLine(m) {
  const g = Object.entries(m.goles || {}).filter(([, n]) => +n > 0).sort((a, b) => b[1] - a[1]).map(([id, n]) => esc(pName(id)) + (n > 1 ? ` (${n})` : ''));
  return g.length ? g.join(', ') : 'Sin goleadores anotados';
}
function vPartidos() {
  const head = `<div class="sec-h"><h2>Partidos</h2>${S.players.length ? `<button class="btn pri" data-act="new-match">Cargar resultado</button>` : ''}</div>`;
  if (!S.players.length) return head + emptyPlayers();
  if (!S.matches.length) return head + `<div class="note empty"><h3>Sin partidos cargados</h3><p>Después de cada partido, carga el marcador contra el rival, quiénes jugaron y quién hizo los goles. La tabla se arma sola.</p></div>`;
  const vistas = `<div class="vistas"><button class="chip" data-vpart="" aria-pressed="${!S.verRivales}">Por fecha</button><button class="chip" data-vpart="1" aria-pressed="${S.verRivales}">Contra cada rival</button></div>`;
  if (S.verRivales) return head + vistas + vRivales();
  const ms = [...S.matches].sort(byFecha).reverse();
  const porMes = Object.entries(ms.reduce((o, m) => ((o['m' + (m.fecha || '').slice(0, 7)] ??= []).push(m), o), {}));
  return head + vistas + porMes.map(([k, xs]) => `<h3 class="mes">${k.length > 1 ? `${MESES[+k.slice(6) - 1]} ${k.slice(1, 5)}` : 'Sin fecha'}</h3><div class="lista">${xs.map(m => { const a = +m.golesA || 0, b = +m.golesB || 0, f = figuras(m).ids; return `<button class="match" data-match="${esc(m.id)}">
    <span class="cuando num"><b>${+(m.fecha || '').slice(8) || '-'}</b>${esc(fmtFecha(m.fecha, { weekday: 'short' }))}</span>
    <span><span class="vs">${esc(rivalDe(m))}</span><br><span class="scorers">${m.lugar ? esc(m.lugar) + '<br>' : ''}${scorersLine(m)}${f.length ? `<br>${ic('gato')} ${esc(nombresFigura(f))}` : ''}</span></span>
    <span class="marcador num ${a > b ? 'G' : a < b ? 'P' : 'E'}" aria-label="${resultado(a, b)} ${a} a ${b}">${a}-${b}</span></button>`; }).join('')}</div>`).join('');
}
function vPlantel() {
  const st = stats();
  const head = `<div class="sec-h"><h2>Plantel <span class="num">${S.players.filter(p => !p.parche).length}</span></h2><button class="btn pri" data-act="${myPlayer() ? 'new-player' : 'nuevo-yo'}">${myPlayer() ? 'Agregar jugador' : 'Anotarme'}</button></div>`;
  if (!S.players.length) return head + emptyPlayers();
  const dn = p => p.numero == null || p.numero === '' ? 99 : +p.numero;
  const ps = [...S.players].sort((a, b) => dn(a) - dn(b) || (a.apodo || a.nombre).localeCompare(b.apodo || b.nombre));
  const fichas = xs => `<div class="squad">${xs.map(p => { const s = st[p.id]; return `<button class="ficha${p.parche ? ' es-parche' : ''}" data-player="${esc(p.id)}">
    ${polera(p)}
    <span class="nm">${esc(p.apodo || p.nombre)}${meTag(p)}</span>
    <span class="ps">${esc(POS[p.posicion] || 'Sin posición')}${p.posicion2 ? ' y ' + esc((POS[p.posicion2] || p.posicion2).toLowerCase()) : ''}</span>
    <span class="ps num">${plural(s.pj, 'partido')}, ${plural(s.g, 'gol', 'goles')}</span>
    <span class="nota num">Nota <b>${fmt1(s.nota)}</b></span></button>`; }).join('')}</div>`;
  const parches = ps.filter(p => p.parche);
  return head + fichas(ps.filter(p => !p.parche)) + `<div class="sec-h"><h2>Parches <span class="num">${parches.length}</span></h2><button class="btn" data-act="new-parche">Agregar parche</button></div>
    ${parches.length ? fichas(parches) : '<p class="muted small" style="margin:0">Los parches son jugadores esporádicos: juegan, reciben notas y tienen sus estadísticas, pero no entran a la app ni votan.</p>'}`;
}
function vProxima() {
  const pr = S.proxima || {}, voy = new Set(S.anotados.map(a => a.id)), cup = +pr.cupos || 0, n = voy.size;
  const info = `<div class="sec-h"><h2>¿Quién va?</h2><button class="btn" data-act="edit-prox">${pr.fecha ? 'Cambiar datos' : 'Poner fecha'}</button></div>
   <div class="row">${cup ? `<div class="cupo" aria-hidden="true"><i style="width:${Math.min(100, n / cup * 100)}%"></i></div>` : ''}<span class="num small"><b>${n}</b>${cup ? ' de ' + cup : ''} anotados${cup && n >= cup ? ', completo' : ''}</span></div>`;
  if (!S.players.length) return info + emptyPlayers();
  const me = myPlayer();
  const ps = [...S.players].sort((a, b) => (voy.has(b.id) - voy.has(a.id)) || ((b.id === me?.id) - (a.id === me?.id)) || (a.apodo || a.nombre).localeCompare(b.apodo || b.nombre));
  const lista = `<div class="lista">${ps.map(p => `<div class="it"><span><span class="pname">${esc(p.apodo || p.nombre)}</span>${posTag(p)}${meTag(p)}</span>
    <button class="btn voy" data-voy="${esc(p.id)}" aria-pressed="${voy.has(p.id)}" aria-label="${esc(p.apodo || p.nombre)}: ${voy.has(p.id) ? 'voy' : 'anotar'}">${voy.has(p.id) ? tic(p.id) + 'Voy' : 'Anotar'}</button></div>`).join('')}</div>`;
  const al = alin(), eq = al || n ? vAlineacion(al) : ''; // la cancha se ve apenas hay anotados
  return info + (n ? `<div class="row"><button class="btn" data-act="armar">${al ? 'Reubicar por posición' : 'Ubicar por posición'}</button><button class="btn warn" data-act="limpiar">Vaciar lista</button></div>` : '') + eq + lista;
}
// Alineación de la próxima pichanga (queda guardada para todos), como en el FIFA: una formación
// de fútbol 6 o fútbol 5 con una casilla por titular; los demás anotados son suplentes (la banca).
// x, y: dónde va cada casilla en la cancha, en % (nuestro arco abajo).
const FORMACIONES = {
  '6:2-2-1': [['POR', 50, 87], ['DEF', 28, 66], ['DEF', 72, 66], ['MED', 28, 42], ['MED', 72, 42], ['DEL', 50, 17]],
  '6:2-1-2': [['POR', 50, 87], ['DEF', 28, 66], ['DEF', 72, 66], ['MED', 50, 43], ['DEL', 28, 18], ['DEL', 72, 18]],
  '6:1-2-2': [['POR', 50, 87], ['DEF', 50, 66], ['MED', 24, 44], ['MED', 76, 44], ['DEL', 30, 18], ['DEL', 70, 18]],
  '6:3-1-1': [['POR', 50, 87], ['DEF', 18, 64], ['DEF', 50, 67], ['DEF', 82, 64], ['MED', 50, 42], ['DEL', 50, 17]],
  '5:2-1-1': [['POR', 50, 87], ['DEF', 28, 65], ['DEF', 72, 65], ['MED', 50, 42], ['DEL', 50, 17]],
  '5:1-2-1': [['POR', 50, 87], ['DEF', 50, 66], ['MED', 24, 43], ['MED', 76, 43], ['DEL', 50, 17]],
  '5:2-2': [['POR', 50, 87], ['DEF', 28, 63], ['DEF', 72, 63], ['DEL', 28, 27], ['DEL', 72, 27]],
};
const FORM_DEF = '6:2-2-1';
let formElegida = FORM_DEF; // formación de la cancha vacía, antes de ubicar a nadie
// Reparte jugadores en las casillas de una formación: primero por su puesto, después por el segundo
// puesto y al final al que sobre (el arco queda vacío si no hay arquero). Los que no caben van a la banca.
function ubicar(f, ids, pref = {}) {
  const forma = FORMACIONES[f], slots = forma.map(() => null), libres = [...ids];
  const p1 = id => pref[id] || pById(id)?.posicion || 'MED';
  const llenar = cumple => forma.forEach(([p], i) => { if (slots[i]) return; const j = libres.findIndex(id => cumple(id, p)); if (j >= 0) slots[i] = libres.splice(j, 1)[0]; });
  llenar((id, p) => p1(id) === p);
  llenar((id, p) => pById(id)?.posicion === p);
  llenar((id, p) => pById(id)?.posicion2 === p);
  llenar((id, p) => p !== 'POR' && p1(id) !== 'POR');
  llenar((id, p) => p !== 'POR');
  return slots;
}
function alin() {
  const x = S.proxima?.alineacion; if (!x) return null;
  const f = FORMACIONES[x.formacion] ? x.formacion : FORM_DEF;
  let slots = Array.isArray(x.slots) && x.slots.length === FORMACIONES[f].length ? x.slots.map(id => id && pById(id) ? id : null)
    : Array.isArray(x.A) ? ubicar(f, x.A.filter(pById), x.pos || {}) : null; // alineación guardada antes de las formaciones
  if (!slots) return null;
  const vistos = new Set(); slots = slots.map(id => id && !vistos.has(id) ? (vistos.add(id), id) : null);
  return slots.some(Boolean) ? { formacion: f, slots } : null;
}
const titulares = al => (al?.slots || []).filter(Boolean);
const posAlin = al => Object.fromEntries((al?.slots || []).map((id, i) => [id, FORMACIONES[al.formacion][i][0]]).filter(([id]) => id));
const suplentes = al => S.anotados.map(a => a.id).filter(id => pById(id) && !titulares(al).includes(id));
const paraGuardar = al => al && al.slots.some(Boolean) ? { formacion: al.formacion, slots: al.slots, A: titulares(al), B: [], pos: posAlin(al) } : null;
let selJug = null, arrastre = null; // jugador elegido con un toque / arrastre en curso en la cancha
function guardarAlin(al, msg) {
  selJug = null;
  const d = paraGuardar(al);
  if (al) formElegida = al.formacion;
  S.proxima = { ...(S.proxima || {}), alineacion: d }; render(); // se ve al tiro; después se guarda
  guardarAlinCola(d, msg);
}
// Mueve a un jugador a una casilla ("slot:3") o a la banca. Si la casilla tenía a otro, se cambian de lugar.
function moverJugador(id, zona) {
  if (!necesitaJugador()) return;
  const al = alin() || { formacion: formElegida, slots: FORMACIONES[formElegida].map(() => null) };
  const desde = al.slots.indexOf(id);
  if (zona === 'banca') { if (desde < 0) { selJug = null; render(); return; } al.slots[desde] = null; }
  else {
    const i = +zona.split(':')[1]; if (!(i >= 0 && i < al.slots.length)) return;
    if (i === desde) { selJug = null; render(); return; }
    const otro = al.slots[i]; al.slots[i] = id;
    if (desde >= 0) al.slots[desde] = otro; // si venía de otra casilla, el otro toma su lugar; si venía de la banca, el otro va a la banca
  }
  guardarAlin(al, null);
}
function cambiarFormacion(f) {
  if (!FORMACIONES[f]) return;
  const al = alin();
  if (!al) { formElegida = f; render(); return; }
  if (!necesitaJugador()) return;
  guardarAlin({ formacion: f, slots: ubicar(f, titulares(al), posAlin(al)) }, null);
}
// Guarda los movimientos en orden (si mueves varios rápido, ninguno se pierde) y recién al final refresca.
let alinPend, alinMsg = null, alinGuardando = false;
async function guardarAlinCola(d, msg) {
  alinPend = d; alinMsg = msg || null; if (alinGuardando) return; alinGuardando = true;
  let bien = true;
  try {
    while (alinPend !== undefined) {
      const x = alinPend; alinPend = undefined; let r;
      try { r = await rpc('guardar_alineacion', { a: auth(), d: x }); } catch { toast('Sin conexión. No se guardó el cambio.'); bien = false; break; }
      if (!r.ok) { manejarError(r.error); bien = false; break; }
    }
  } finally { alinGuardando = false; alinPend = undefined; }
  if (bien && alinMsg) toast(alinMsg);
  alinMsg = null; refrescar();
}
function vAlineacion(al) {
  const f = al?.formacion || formElegida, forma = FORMACIONES[f], slots = al?.slots || forma.map(() => null);
  const voy = new Set(S.anotados.map(a => a.id)), tit = slots.filter(Boolean);
  const sobran = tit.filter(id => !voy.has(id)), banca = S.anotados.map(a => a.id).filter(id => pById(id) && !tit.includes(id));
  const st = stats();
  const carta = (id, p) => `<button type="button" class="jug carta${selJug === id ? ' sel' : ''}${sobran.includes(id) ? ' fuera' : ''}${id === SES.jugador ? ' yo' : ''}" data-jug="${esc(id)}">
    ${polera(pById(id))}${st[id]?.nota != null ? `<span class="c-nota num">${fmt1(st[id].nota)}</span>` : ''}<span class="c-nom">${esc(pName(id))}</span><span class="c-pos">${POS_CORTO[p]}</span></button>`;
  const casilla = ([p, x, y], i) => `<div class="slot" data-zona="slot:${i}" style="left:${x}%;top:${y}%">${slots[i] ? carta(slots[i], p) : `<span class="vacio">${ic('mas')}${POS_CORTO[p]}</span>`}</div>`;
  const fmt = f[0];
  return `<div class="sec-h"><h2>Alineación</h2>${tit.length ? '<button class="btn pri" data-act="usar-equipos">Usar en el partido</button>' : ''}</div>
    <div class="vistas"><button class="chip" data-fmt="6" aria-pressed="${fmt === '6'}">Fútbol 6</button><button class="chip" data-fmt="5" aria-pressed="${fmt === '5'}">Fútbol 5</button>
      <span style="flex:none;width:10px"></span>${Object.keys(FORMACIONES).filter(k => k[0] === fmt).map(k => `<button class="chip" data-form="${k}" aria-pressed="${k === f}">${k.slice(2)}</button>`).join('')}</div>
    ${sobran.length ? `<div class="note small">${esc(sobran.map(pName).join(', '))} ya no está${sobran.length > 1 ? 'n' : ''} anotado${sobran.length > 1 ? 's' : ''}. Llévalo${sobran.length > 1 ? 's' : ''} a la banca.</div>` : ''}
    <div class="cancha2"><span class="ln-circulo"></span><span class="ln-area"></span><span class="ln-chica"></span><span class="ln-media-luna"></span><span class="ln-penal"></span>
      ${forma.map(casilla).join('')}</div>
    <div class="row spread small"><span><strong>${tit.length} de ${forma.length} en cancha</strong>${tit.length && !slots[0] ? ', falta el arquero' : ''}</span><span class="muted">En amarillo, su nota</span></div>
    <div class="zona banca" data-zona="banca"><span class="zl">Banca</span>${banca.map(id => `<button type="button" class="jug${selJug === id ? ' sel' : ''}" data-jug="${esc(id)}">${esc(pName(id))}</button>`).join('') || '<span class="muted small">Arrastra aquí a los suplentes</span>'}</div>
    <div class="row spread"><p class="muted small" style="margin:0">${selJug ? `Ahora toca dónde va <strong>${esc(pName(selJug))}</strong> (si hay alguien, se cambian de lugar).` : (tit.length ? 'Arrastra a cada jugador a una casilla, o tócalo y después toca dónde va. Si la casilla tiene a alguien, se cambian. Los suplentes quedan en la banca.' : 'Toca "Ubicar por posición" o arrastra a cada uno desde la banca a una casilla.')}</p>${tit.length ? '<button class="btn" data-act="alin-borrar">Borrar alineación</button>' : ''}</div>`;
}
// Ubica a los anotados en la formación según la posición de su ficha; los que no caben quedan en la banca.
function armar() {
  if (!necesitaJugador()) return;
  const f = alin()?.formacion || formElegida;
  guardarAlin({ formacion: f, slots: ubicar(f, S.anotados.map(a => a.id).filter(pById)) }, 'Listo: cada uno en su posición. Ajusta con el dedo si hace falta.');
}

/* ---------- hojas ---------- */
let sheetCtx = null;
function openSheet(title, body, ctx) {
  sheetCtx = ctx || null;
  $('#sheet-card').innerHTML = `<div class="sheet-head"><div>${title}</div><button class="x" data-act="close" aria-label="Cerrar">${ic('x')}</button></div><div class="sheet-body" id="sheet-body">${body}</div>`;
  $('#sheet').hidden = false; document.body.style.overflow = 'hidden';
}
function closeSheet() { $('#sheet').hidden = true; document.body.style.overflow = ''; sheetCtx = null; }
// Para acciones que necesitan saber quién eres.
function necesitaJugador() { if (myPlayer() || esAdmin()) return true; quienEres(); return false; }

function quienEres() {
  const ps = S.players.filter(p => !p.parche).sort((a, b) => (a.apodo || a.nombre).localeCompare(b.apodo || b.nombre));
  openSheet(`<h2>¿Quién eres?</h2>`, `
    ${ps.length ? `<div class="lista">${ps.map(p => `<button class="it" data-elegir="${esc(p.id)}"><span><span class="pname">${esc(p.apodo || p.nombre)}</span>${posTag(p)}</span><span class="muted small">${esc(p.nombre !== (p.apodo || p.nombre) ? p.nombre : '')}</span></button>`).join('')}</div>` : '<p class="muted">Todavía no hay jugadores.</p>'}
    <button class="btn pri full" data-act="nuevo-yo">No estoy en la lista: anotarme</button>`, { type: 'quien' });
}
function pedirPin(id) {
  const p = pById(id); if (!p) return;
  openSheet(`<h2>${esc(p.apodo || p.nombre)}</h2>`, `<form id="f-pin" class="stack">
    <div class="field"><label for="pin-in">Tu PIN de 4 números</label><input id="pin-in" class="pin num" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off" required></div>
    <button class="btn pri full" type="submit">Entrar</button>
    <p class="hint">¿Se te olvidó? El administrador te lo puede cambiar.</p></form>`, { type: 'pin', id });
  $('#pin-in')?.focus(); // sin espera, para que el iPhone abra el teclado
}
async function entrarJugador() {
  const pin = $('#pin-in').value.trim();
  if (!/^\d{4}$/.test(pin)) { toast(ERRORES.pin_formato); return; }
  let r;
  try { r = await rpc('entrar', { a: { grupo: SES.grupo, jugador: sheetCtx.id, pin } }); }
  catch { toast('Sin conexión. Inténtalo de nuevo.'); return; }
  if (!r.ok) { if (r.error === 'grupo' || r.error === 'clave_cambiada') manejarError(r.error); else toast(ERRORES[r.error] || 'No se pudo entrar.'); return; }
  S.misVotos = []; SES.jugador = sheetCtx.id; SES.pin = pin; guardarSes();
  closeSheet(); toast('¡Listo! Entraste como ' + pName(SES.jugador)); await refrescar();
}

function cuentaSheet() {
  const me = myPlayer();
  const ios = esIOS(), instalada = yaInstalada();
  openSheet(`<h2>Tu cuenta</h2>`, `
    <div class="stack">
      <div><div class="lbl2">Jugador</div><p style="margin:4px 0 8px">${me ? `Entraste como <strong>${esc(me.apodo || me.nombre)}</strong>.` : 'Todavía no eliges tu jugador.'}</p>
        <div class="row">${me ? `<button class="btn" data-act="edit-player" data-id="${esc(me.id)}">Editar mi ficha o PIN</button><button class="btn" data-act="salir-jugador">Cambiar de jugador</button>` : `<button class="btn pri" data-act="quien">Elegir mi jugador</button>`}</div></div>
      <div><div class="lbl2">Administrador</div>
        ${esAdmin() ? `<p style="margin:4px 0 8px">Estás en modo administrador: puedes editar cualquier ficha, cambiar PIN y eliminar jugadores (toca a un jugador en Plantel).</p>
          <div class="row"><button class="btn" data-act="respaldo">Descargar respaldo</button><button class="btn" data-act="papelera">Papelera</button><button class="btn" data-act="claves">Cambiar claves</button></div>
          <p class="small" style="margin:10px 0 6px">Registro de jugadores nuevos: <strong>${S.registroAbierto ? 'abierto' : 'cerrado'}</strong>. ${S.registroAbierto ? 'Cualquiera con la clave del grupo puede anotarse.' : 'Solo tú puedes agregar jugadores.'}</p>
          <div class="row"><button class="btn" data-act="registro">${S.registroAbierto ? 'Cerrar registro' : 'Abrir registro'}</button><button class="btn" data-act="salir-admin">Salir del modo administrador</button></div>
          <p class="hint">Cuando termines, sal del modo administrador: mientras esté activo, tu clave queda guardada en este celular.</p>`
        : `<p class="small muted" style="margin:4px 0 0">Para eliminar jugadores y parches, cambiar un PIN o abrir la papelera.</p><form id="f-admin" class="row" style="margin-top:6px"><div class="field"><label for="adm-in">Clave de administrador</label><input id="adm-in" type="password" autocomplete="current-password" required></div><button class="btn" type="submit" style="align-self:flex-end">Activar</button></form>`}</div>
      ${cuentaPush()}
      ${instalada ? '' : `<div><div class="lbl2">Instalar en tu celular</div>
        ${instalarEvt ? `<p style="margin:4px 0 8px">Agrega Los Favoritos a tu pantalla de inicio como una app.</p><button class="btn pri" data-act="instalar">Instalar app</button>`
        : ios ? `<p style="margin:4px 0 0">En <strong>Safari</strong>, toca el botón Compartir (el cuadrado con flecha) y elige <strong>Agregar a inicio</strong>.</p>`
        : `<p style="margin:4px 0 0">En <strong>Chrome</strong>, abre el menú (tres puntos) y elige <strong>Instalar app</strong> o <strong>Agregar a pantalla principal</strong>.</p>`}
        <p class="hint">Si abriste el link desde WhatsApp, primero ábrelo en Safari o Chrome.</p></div>`}
      <div class="row spread"><span class="hint">Las claves quedan guardadas solo en este celular. Versión ${VERSION.slice(1)}.</span><button class="btn warn" data-act="salir-grupo">Cerrar sesión</button></div>
    </div>`, { type: 'cuenta' });
}
function registroOk() {
  if (S.registroAbierto || esAdmin()) return true;
  toast(ERRORES.registro_cerrado); return false;
}
function clavesForm() {
  openSheet(`<h2>Cambiar claves</h2>`, `<form id="f-claves" class="stack">
    <p class="muted small" style="margin:0">Deja en blanco la que no quieras cambiar. Si cambias la del grupo, todos tendrán que escribir la nueva: pásasela por interno.</p>
    <div class="field"><label for="cl-grupo">Nueva clave del grupo (mínimo 6)</label><input id="cl-grupo" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" minlength="6"></div>
    <div class="field"><label for="cl-admin">Nueva clave de administrador (mínimo 6)</label><input id="cl-admin" type="password" autocomplete="new-password" minlength="6"></div>
    <div class="row" style="justify-content:flex-end"><button class="btn pri" type="submit">Guardar claves</button></div></form>`, { type: 'claves' });
}
async function guardarClaves() {
  const g = $('#cl-grupo').value.trim(), ad = $('#cl-admin').value;
  if (!g && !ad) { toast('Escribe al menos una clave nueva.'); return; }
  let r; // sin accion(): refrescaría con la clave vieja antes de guardar la nueva
  try { r = await rpc('cambiar_claves', { a: auth(), p_grupo: g, p_admin: ad }); } catch { toast('Sin conexión. Inténtalo de nuevo.'); return; }
  if (!r.ok) { manejarError(r.error); return; }
  if (g) SES.grupo = g; if (ad) SES.admin = ad; guardarSes();
  closeSheet(); toast('Claves cambiadas'); refrescar();
}
async function descargarRespaldo() {
  let r;
  try { r = await rpc('respaldo', { a: auth() }); } catch { toast('Sin conexión. Inténtalo de nuevo.'); return; }
  if (!r.ok) { manejarError(r.error); return; }
  const nombre = 'los-favoritos-respaldo-' + today() + '.json';
  const archivo = new File([JSON.stringify(r, null, 1)], nombre, { type: 'application/json' });
  const listo = () => { try { localStorage.setItem('favoritos-ultimo-respaldo', String(Date.now())); } catch {} };
  if (navigator.canShare?.({ files: [archivo] })) {
    try { await navigator.share({ files: [archivo], title: nombre }); listo(); toast('Respaldo listo. Guárdalo en un lugar privado.'); render(); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(archivo), a = document.createElement('a');
  a.href = url; a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  listo(); toast('Respaldo descargado. Guárdalo en un lugar privado.'); render();
}
async function verPapelera(seguir) { // seguir: solo si no la cerraron mientras tanto
  let r;
  try { r = await rpc('papelera', { a: auth() }); } catch { toast('Sin conexión. Inténtalo de nuevo.'); return; }
  if (seguir && sheetCtx?.type !== 'papelera') return;
  if (!r.ok) { manejarError(r.error); return; }
  const ps = r.partidos || [], js = r.jugadores || [];
  openSheet(`<h2>Papelera</h2>`, `<div class="lbl2">Jugadores</div>
    ${js.length ? `<div class="lista">${js.map(p => `<div class="it"><span class="pname">${esc(p.apodo || p.nombre)}</span><button class="btn" data-act="restaurar-jugador" data-id="${esc(p.id)}">Recuperar</button></div>`).join('')}</div>` : '<p class="muted" style="margin:0">No hay jugadores eliminados.</p>'}
    <div class="lbl2" style="margin-top:16px">Partidos</div>
    ${ps.length ? `<div class="lista">${ps.map(m => `<div class="it"><span><span class="num">${esc(fmtFecha(m.fecha, { day: 'numeric', month: 'short', year: 'numeric' }))} <strong>${+m.golesA}-${+m.golesB}</strong> vs ${esc(rivalDe(m))}</span> <span class="muted small">${esc(m.lugar || '')}</span></span><button class="btn" data-act="restaurar" data-id="${esc(m.id)}">Recuperar</button></div>`).join('')}</div>` : '<p class="muted" style="margin:0">No hay partidos borrados.</p>'}
    <p class="hint">Todo se recupera como estaba: los jugadores con su PIN y sus estadísticas, y los partidos con sus notas.</p>`, { type: 'papelera' });
}
// Eliminar pide la clave ahí mismo a quien todavía no entró como administrador.
function eliminarSheet(id) {
  const p = pById(id); if (!p) return; const n = esc(p.apodo || p.nombre);
  openSheet(`<h2>Eliminar a ${n}</h2>`, `<form id="f-eliminar" class="stack">
    <p style="margin:0">Sale del plantel, del ranking y de los avisos. Los partidos que jugó no cambian, y se puede recuperar en Tu cuenta, Papelera.</p>
    <div class="field"><label for="adm-del">Clave de administrador</label><input id="adm-del" type="password" autocomplete="current-password" required></div>
    <button class="btn warn full" type="submit">Eliminar ${p.parche ? 'parche' : 'jugador'}</button>
    <p class="hint" style="margin:0">No es la clave del grupo ni tu PIN: es la que se creó al configurar la app. Se usa solo para esto y no queda guardada.</p></form>`, { type: 'eliminar', id });
}
// Con "clave" se usa solo en esta llamada: no se guarda en el celular.
async function eliminarJugador(id, clave) {
  const hoja = sheetCtx;
  if (await accion('borrar_jugador', { p_id: id, ...(clave ? { a: { ...auth(), admin: clave } } : {}) }, 'Eliminado. El administrador lo puede recuperar en la papelera.') && sheetCtx === hoja) closeSheet();
}
async function activarAdmin() {
  const clave = $('#adm-in').value;
  let r;
  try { r = await rpc('entrar', { a: { grupo: SES.grupo, admin: clave } }); }
  catch { toast('Sin conexión. Inténtalo de nuevo.'); return; }
  if (!r.ok) { if (r.error === 'grupo' || r.error === 'clave_cambiada') manejarError(r.error); else toast(ERRORES[r.error] || 'No se pudo activar.'); return; }
  SES.admin = clave; marcarAdmin(); guardarSes(); closeSheet(); toast('Modo administrador activado'); render();
}

function playerForm(p, paraMi, esParche) {
  const me = myPlayer(); esParche = esParche || !!p?.parche;
  const opt = sel => `<option value="">Sin definir</option>` + Object.entries(POS).map(([k, l]) => `<option value="${k}" ${sel === k ? 'selected' : ''}>${l}</option>`).join('');
  const nuevo = !p, puedePin = esParche ? !nuevo && esAdmin() : nuevo || esAdmin() || p.id === me?.id;
  const titulo = esParche ? (nuevo ? 'Nuevo parche' : 'Editar parche') : p ? 'Editar jugador' : paraMi ? 'Anotarme' : 'Nuevo jugador';
  const pinTxt = esParche ? 'PIN para pasarlo a jugador del grupo (déjalo vacío para que siga de parche)' : nuevo ? (paraMi ? 'Elige tu PIN de 4 números' : 'PIN de 4 números para él (díselo)') : 'Nuevo PIN (déjalo vacío para no cambiarlo)';
  openSheet(`<h2>${titulo}</h2>`, `
   <form id="f-player" class="stack">
    ${esParche && nuevo ? '<p class="muted small" style="margin:0">Un parche juega, recibe notas y tiene estadísticas, pero no necesita PIN: no entra a la app ni vota.</p>' : ''}
    <div class="row"><div class="field"><label for="pf-nombre">Nombre</label><input id="pf-nombre" required maxlength="40" value="${esc(p?.nombre || '')}"></div>
      <div class="field"><label for="pf-apodo">Apodo (opcional)</label><input id="pf-apodo" maxlength="24" value="${esc(p?.apodo || '')}" placeholder="Así sale en la tabla"></div></div>
    <div class="row"><div class="field"><label for="pf-pos">Posición</label><select id="pf-pos">${opt(p?.posicion)}</select></div>
      <div class="field"><label for="pf-pos2">También juega de</label><select id="pf-pos2">${opt(p?.posicion2)}</select></div></div>
    <div class="row"><div class="field"><label for="pf-num">Número de camiseta</label><input id="pf-num" type="number" min="0" max="99" inputmode="numeric" value="${esc(p?.numero ?? '')}"></div>
      <div class="field"><label for="pf-pie">Pie hábil</label><select id="pf-pie">${['', 'Derecho', 'Izquierdo', 'Los dos'].map(v => `<option value="${v}" ${p?.pie === v ? 'selected' : ''}>${v || 'Sin definir'}</option>`).join('')}</select></div></div>
    ${puedePin ? `<div class="field"><label for="pf-pin">${pinTxt}</label><input id="pf-pin" class="pin num" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off" ${nuevo ? 'required' : ''}></div>` : ''}
    <div class="row spread">${p && esAdmin() ? `<button type="button" class="btn warn" data-act="del-player" data-id="${esc(p.id)}">Eliminar</button>` : '<span></span>'}<button class="btn pri" type="submit">Guardar</button></div>
   </form>`, { type: 'player', id: p?.id, paraMi: !!paraMi, parche: esParche });
}
async function savePlayer() {
  const v = id => $('#' + id)?.value.trim() || '';
  const nombre = v('pf-nombre'); if (!nombre) { toast('Falta el nombre'); return; }
  const d = { nombre, apodo: v('pf-apodo'), posicion: v('pf-pos'), posicion2: v('pf-pos2'), numero: v('pf-num'), pie: v('pf-pie') };
  const pin = v('pf-pin');
  if (pin && !/^\d{4}$/.test(pin)) { toast(ERRORES.pin_formato); return; }
  if (sheetCtx.parche && !sheetCtx.id) {
    const r = await accion('crear_parche', { d }, 'Parche agregado');
    if (r) closeSheet();
    return;
  }
  if (sheetCtx.id) {
    if (sheetCtx.parche && pin) d.parche = false; // el admin lo pasa a jugador del grupo
    const r = await accion('editar_jugador', { p_id: sheetCtx.id, d, p_pin_nuevo: pin }, sheetCtx.parche && pin ? 'Ahora es jugador del grupo' : 'Jugador actualizado');
    if (r) { if (pin && sheetCtx.id === SES.jugador) { SES.pin = pin; guardarSes(); } closeSheet(); }
  } else {
    if (!pin) { toast(ERRORES.pin_formato); return; }
    const paraMi = sheetCtx.paraMi;
    const r = await accion('crear_jugador', { d, p_pin: pin }, paraMi ? '¡Te anotaste!' : 'Jugador agregado');
    if (r) { if (paraMi) { SES.jugador = r.id; SES.pin = pin; guardarSes(); render(); } closeSheet(); }
  }
}
function playerSheet(id) {
  const p = pById(id); if (!p) return; const s = stats()[id];
  const hist = [...S.matches].filter(m => (m.equipoA || []).includes(id) || (m.equipoB || []).includes(id)).sort(byFecha).reverse().slice(0, 8);
  const rows = hist.map(m => {
    const inA = (m.equipoA || []).includes(id), gf = inA ? +m.golesA || 0 : +m.golesB || 0, gc = inA ? +m.golesB || 0 : +m.golesA || 0, r = gf > gc ? 'G' : gf < gc ? 'P' : 'E', np = notasPartido(m.id)[id];
    return `<div class="prow"><span class="nm">${forma([r])} ${esc(fmtFecha(m.fecha))} <span class="num">${gf}-${gc}</span> <span class="muted small">vs ${esc(rivalDe(m))}</span></span><span class="small muted num">${+m.goles?.[id] ? plural(+m.goles[id], 'gol', 'goles') + ' ' : ''}${+m.asist?.[id] ? +m.asist[id] + ' asist. ' : ''}${figuras(m).ids.includes(id) ? ic('gato') + ' ' : ''}${np ? `Nota ${fmt1(np.avg)}` : ''}</span></div>`;
  }).join('');
  const puedeEditar = esAdmin() || id === SES.jugador || (p.parche && !!myPlayer());
  openSheet(`<div class="quien">${polera(p)}<div><h2>${esc(p.apodo || p.nombre)}${p.parche ? ' <span class="me-tag">Parche</span>' : ''}</h2><div class="small">${p.apodo && p.apodo !== p.nombre ? esc(p.nombre) + '<br>' : ''}${esc(POS[p.posicion] || 'Sin posición')}${p.posicion2 ? ' y ' + esc((POS[p.posicion2] || p.posicion2).toLowerCase()) : ''}${p.pie ? ', pie ' + esc(p.pie.toLowerCase()) : ''}</div></div></div>`, `
    <div class="statgrid num">
     <div><div class="v">${s.g}</div><div class="k">Goles</div></div>
     <div><div class="v">${s.a}</div><div class="k">Asistencias</div></div>
     <div><div class="v">${s.pj}</div><div class="k">Jugados</div></div>
     <div><div class="v">${fmt1(s.nota)}</div><div class="k">Nota (${plural(s.nc, 'voto')})</div></div>
     <div><div class="v">${s.pj ? (s.g / s.pj).toFixed(1).replace('.', ',') : '-'}</div><div class="k">Goles por partido</div></div>
     <div><div class="v">${s.pj ? (s.a / s.pj).toFixed(1).replace('.', ',') : '-'}</div><div class="k">Asist. por partido</div></div>
     <div><div class="v">${s.ga}</div><div class="k">Goles + asist.</div></div>
     <div><div class="v">${s.mvp}</div><div class="k">Gatos</div></div>
    </div>
    ${(c => Object.keys(c).length ? `<p class="small muted" style="margin:0">Ha jugado de ${new Intl.ListFormat('es-CL').format(Object.entries(c).sort((x, y) => y[1] - x[1]).map(([k, n]) => `${esc((POS[k] || k).toLowerCase())} (${n})`))}.</p>` : '')(S.matches.reduce((c, m) => { if ((m.equipoA || []).includes(id) || (m.equipoB || []).includes(id)) { const k = posDe(m, id); if (k) c[k] = (c[k] || 0) + 1; } return c; }, {}))}
    ${S.players.length > 1 ? `<button class="btn full" data-act="comparar" data-id="${esc(id)}">Comparar con otro jugador</button>` : ''}
    ${vLogros(id, s)}
    <div><div class="lbl2">Últimos partidos</div>${rows || '<p class="muted">Todavía no juega ningún partido cargado.</p>'}</div>
    ${puedeEditar || esAdmin() || fueAdmin() ? `<div class="row">${puedeEditar ? `<button class="btn" data-act="edit-player" data-id="${esc(id)}">Editar datos${esAdmin() ? ' o PIN' : ''}</button>` : ''}${esAdmin() || fueAdmin() ? `<button class="btn warn" data-act="del-player" data-id="${esc(id)}">Eliminar ${p.parche ? 'parche' : 'jugador'}</button>` : ''}</div>` : ''}${esAdmin() ? '<p class="hint" style="margin:0">Si lo eliminas, sale del plantel, del ranking y de los avisos. Los partidos que jugó no cambian, y lo puedes recuperar en Tu cuenta, Papelera.</p>' : ''}`, { type: 'pview', id });
}

/* formulario de partido */
let draft = null;
function matchForm(m, pre) {
  draft = m ? { id: m.id, fecha: m.fecha, lugar: m.lugar || '', asign: {}, goles: { ...m.goles }, asist: { ...m.asist }, golesA: +m.golesA || 0, golesB: +m.golesB || 0, mvp: m.mvp || '', pos: { ...(m.posiciones || {}) }, rival: m.rival || '', tocado: false }
    : { fecha: (pre && S.proxima?.fecha) || today(), lugar: S.proxima?.lugar || '', asign: {}, goles: {}, asist: {}, golesA: 0, golesB: 0, mvp: '', pos: {}, rival: '', tocado: false };
  if (m) {
    (m.equipoA || []).forEach(id => draft.asign[id] = 'A');
    const ga = draft.golesA; syncScore();
    if (draft.golesA !== ga) { draft.golesA = ga; draft.tocado = true; }
  }
  if (pre) { pre.A.forEach(id => draft.asign[id] = 'A'); Object.assign(draft.pos, pre.pos || {}); }
  for (const id of Object.keys(draft.asign)) draft.pos[id] ||= conocido(id)?.posicion || '';
  const voy = new Set(S.anotados.map(a => a.id));
  draft.orden = [...S.players, ...S.eliminados.filter(p => draft.asign[p.id])].sort((a, b) => (!!draft.asign[b.id] - !!draft.asign[a.id]) || (voy.has(b.id) - voy.has(a.id)) || (a.apodo || a.nombre).localeCompare(b.apodo || b.nombre)).map(p => p.id);
  openSheet(`<h2>${m ? 'Editar partido' : 'Cargar resultado'}</h2>`, `<div id="mf"></div>`, { type: 'match' });
  renderMatchForm();
}
function renderMatchForm() {
  const d = draft;
  const ps = d.orden.map(conocido).filter(Boolean);
  $('#mf').innerHTML = `<div class="stack">
   <div class="row"><div class="field"><label for="mf-fecha">Fecha</label><input id="mf-fecha" type="date" value="${esc(d.fecha)}"></div>
    <div class="field"><label for="mf-lugar">Cancha</label><input id="mf-lugar" maxlength="50" value="${esc(d.lugar)}" placeholder="Ej: Club Ñuñoa, cancha 3"></div></div>
   <div class="field"><label for="mf-rival">Rival</label><input id="mf-rival" maxlength="40" list="mf-rivales" autocomplete="off" value="${esc(d.rival)}" placeholder="Nombre del otro equipo (opcional)"><datalist id="mf-rivales">${rivales().filter(r => r.k).map(r => `<option value="${esc(r.nombre)}"></option>`).join('')}</datalist></div>
   <div class="bigscore"><div class="side"><span>${NOSOTROS}</span><input id="mf-ga" class="num" type="number" min="0" max="99" inputmode="numeric" value="${d.golesA}" aria-label="Goles nuestros"></div>
    <span class="raya">-</span>
    <div class="side"><span>${esc(d.rival || 'Rival')}</span><input id="mf-gb" class="num" type="number" min="0" max="99" inputmode="numeric" value="${d.golesB}" aria-label="Goles del rival"></div></div>
   <div><div class="lbl2">Quiénes jugaron</div><p class="muted small" style="margin:2px 0 4px">Marca quién jugó, en qué puesto y sus goles y asistencias. Nuestro marcador se suma solo; el del rival lo pones tú.</p>
   ${ps.map(p => { const t = d.asign[p.id] || ''; return `<div class="prow"><span class="nm">${esc(p.apodo || p.nombre)}${t ? ` <select class="possel" data-pos="${esc(p.id)}" aria-label="Puesto de ${esc(p.apodo || p.nombre)}"><option value="">Puesto</option>${Object.keys(POS).map(k => `<option value="${k}" ${d.pos[p.id] === k ? 'selected' : ''}>${POS_CORTO[k]}</option>`).join('')}</select>` : posTag(p)}</span>
     <span class="row" style="gap:8px">${t ? `<span class="step">Gol<button type="button" data-st="goles" data-id="${esc(p.id)}" data-d="-1" aria-label="Quitar gol">${ic('menos')}</button><b class="num">${+d.goles[p.id] || 0}</b><button type="button" data-st="goles" data-id="${esc(p.id)}" data-d="1" aria-label="Sumar gol">${ic('mas')}</button></span>
       <span class="step">Asist.<button type="button" data-st="asist" data-id="${esc(p.id)}" data-d="-1" aria-label="Quitar asistencia">${ic('menos')}</button><b class="num">${+d.asist[p.id] || 0}</b><button type="button" data-st="asist" data-id="${esc(p.id)}" data-d="1" aria-label="Sumar asistencia">${ic('mas')}</button></span>` : ''}
     <span class="seg"><button type="button" class="b" data-asig="A" data-id="${esc(p.id)}" aria-pressed="${!!t}">Jugó</button><button type="button" data-asig="" data-id="${esc(p.id)}" aria-pressed="${!t}">No</button></span></span></div>`; }).join('')}</div>
   <div class="row spread">${d.id ? `<button type="button" class="btn warn" data-act="del-match">Borrar partido</button>` : '<span></span>'}<button type="button" class="btn pri" data-act="save-match">Guardar partido</button></div></div>`;
}
function syncScore() {
  if (draft.tocado) return;
  const sum = t => Object.entries(draft.goles).filter(([id]) => draft.asign[id] === t).reduce((s, [, n]) => s + (+n || 0), 0);
  draft.golesA = sum('A'); // los goles del rival se ponen a mano
}
function keepInputs() {
  const g = id => $('#' + id); if (!g('mf-fecha')) return;
  draft.fecha = g('mf-fecha').value; draft.lugar = g('mf-lugar').value; draft.rival = g('mf-rival').value; draft.golesB = +g('mf-gb').value || 0;
  if (draft.tocado) draft.golesA = +g('mf-ga').value || 0;
}
async function saveMatch() {
  const d = draft;
  d.fecha = $('#mf-fecha').value || today(); d.lugar = $('#mf-lugar').value.trim(); d.rival = $('#mf-rival').value.trim();
  d.golesA = Math.max(0, +$('#mf-ga').value || 0); d.golesB = Math.max(0, +$('#mf-gb').value || 0);
  const A = Object.keys(d.asign).filter(id => d.asign[id] === 'A');
  if (!A.length) { toast(ERRORES.equipos); return; }
  if (A.reduce((s, id) => s + (+d.goles[id] || 0), 0) > d.golesA) { toast(ERRORES.goles); return; }
  const limpio = o => Object.fromEntries(Object.entries(o).filter(([id, n]) => +n > 0 && d.asign[id]));
  const datos = { fecha: d.fecha, lugar: d.lugar, rival: d.rival, equipoA: A, equipoB: [], golesA: d.golesA, golesB: d.golesB, goles: limpio(d.goles), asist: limpio(d.asist), mvp: d.asign[d.mvp] ? d.mvp : '',
    posiciones: Object.fromEntries(Object.entries(d.pos).filter(([id, v]) => v && d.asign[id])) };
  const r = await accion('guardar_partido', { p_id: d.id || null, d: datos }, 'Partido guardado. La tabla ya se actualizó.');
  if (r) { closeSheet(); S.view = 'partidos'; render(); }
}

/* detalle de partido + notas */
let myRates = {}, rateCtx = null;
function matchSheet(id) {
  const m = S.matches.find(x => x.id === id); if (!m) return;
  const a = +m.golesA || 0, b = +m.golesB || 0, np = notasPartido(id), me = myPlayer();
  const mine = me ? S.misVotos.find(n => n.matchId === id) : null;
  const nv = +S.votantes[id] || 0;
  const fig = figuras(m);
  const team = ids => `<div class="team"><div class="lbl2">Los que jugaron</div><ul>${ids.map(pid => `<li><span>${esc(pName(pid))}${fig.ids.includes(pid) ? ` <span class="me-tag">${ic('gato')}Gato</span>` : ''}</span><span class="small muted num">${+m.goles?.[pid] ? plural(+m.goles[pid], 'gol', 'goles') + ' ' : ''}${+m.asist?.[pid] ? +m.asist[pid] + ' asist. ' : ''}${np[pid] ? `<span class="badge-n">${fmt1(np[pid].avg)}</span>` : ''}</span></li>`).join('')}</ul></div>`;
  const votables = [...(m.equipoA || []), ...(m.equipoB || [])].filter(pid => conocido(pid) && pid !== me?.id);
  myRates = Object.fromEntries(Object.entries(mine?.notas || {}).filter(([pid]) => votables.includes(pid)));
  rateCtx = { mid: id, votables, existia: !!mine };
  const puestas = votables.filter(pid => myRates[pid]);
  openSheet(`<h2>${resultado(a, b)} <span class="num">${a}-${b}</span></h2><div class="small">Contra ${esc(rivalDe(m))}<br>${esc(fmtFecha(m.fecha, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}${m.lugar ? ', ' + esc(m.lugar) : ''}</div>`, `
   <div class="teams">${team(m.equipoA || [])}</div>
   <p class="muted small" style="margin:0">Votaron ${nv}. Los votos son secretos: la nota de cada uno, en amarillo, aparece cuando lo califican al menos ${S.minVotos}. El de mejor nota es el gato.</p>
   ${me && S.errorJugador === 'bloqueado' ? `<div class="note small">Tu PIN quedó bloqueado unos minutos por intentos fallidos. Vuelve a abrir el partido más rato para votar.</div>`
    : me && !jugo(id, me.id) ? `<div class="note small">Solo ponen notas los que jugaron este partido.</div>`
    : me && !votables.length ? '<p class="muted">No hay a quién ponerle nota.</p>'
    : me ? `<div class="votar-cta"><button class="btn pri full grande" data-act="votar">${puestas.length ? 'Cambiar mis notas' : 'Votar a mis compañeros'}</button>
      <p class="muted small" style="margin:6px 0 0">${puestas.length ? `Ya pusiste nota a ${puestas.length} de ${votables.length}: ${puestas.map(pid => `${esc(pName(pid))} <b class="num">${myRates[pid]}</b>`).join(', ')}.` : `Son ${votables.length} compañeros, uno por uno. Toma menos de un minuto. El de mejor promedio es el gato.`}</p></div>`
    : `<div class="note cta small"><span>Para poner notas, primero elige tu jugador.</span><button class="btn pri" data-act="quien">Elegir</button></div>`}
   <div class="row"><button class="btn" data-act="edit-match" data-id="${esc(id)}">Editar partido</button></div>`, { type: 'mview', id });
}
// Votar paso a paso: un compañero por pantalla, con lo que hizo en el partido; al tocar la nota pasa al siguiente.
let pasoVoto = 0, alResumen = false; // alResumen: se entró a corregir a uno desde el resumen
function votoSheet(i = 0) {
  const antes = sheetCtx?.type === 'voto' ? pasoVoto : null;
  pintarVoto(i);
  if (antes === null || antes === pasoVoto) return;
  const n = rateCtx.votables.length;
  mover($('.voto-jugador'), [{ transform: `translateX(${pasoVoto > antes ? 36 : -36}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }]);
  mover($('.voto-barra i'), [{ transform: `scaleX(${antes / n})` }, { transform: `scaleX(${pasoVoto / n})` }], 260);
}
function pintarVoto(i) {
  const m = S.matches.find(x => x.id === rateCtx?.mid); if (!m) return;
  const ids = rateCtx.votables, n = ids.length; pasoVoto = Math.max(0, Math.min(i, n));
  const barra = `<div class="voto-barra"><i style="transform:scaleX(${(pasoVoto / n).toFixed(3)})"></i></div>`;
  if (pasoVoto === n) { // resumen
    const listas = ids.filter(pid => myRates[pid]).length;
    openSheet(`<h2>Tus notas</h2><div class="small">Contra ${esc(rivalDe(m))}, ${listas} de ${n} con nota</div>`, `${barra}
      <div class="lista">${ids.map((pid, k) => `<button class="it" data-paso="${k}"><span class="pname">${esc(pName(pid))}</span><span class="nota-res num">${myRates[pid] || '-'}</span></button>`).join('')}</div>
      <p class="muted small" style="margin:8px 0">Toca a alguien para cambiar su nota. Los que quedan con "-" no cuentan. Tus notas son secretas.</p>
      <button class="btn pri full grande" data-act="save-rates">Guardar mis notas</button>`, { type: 'voto' });
    return;
  }
  const pid = ids[pasoVoto], p = conocido(pid) || {}, puesto = posDe(m, pid), g = +m.goles?.[pid] || 0, a = +m.asist?.[pid] || 0, cur = +myRates[pid] || 0;
  const hizo = [puesto ? POS[puesto] : '', g ? plural(g, 'gol', 'goles') : '', a ? plural(a, 'asistencia') : ''].filter(Boolean).join(', ');
  openSheet(`<h2>Votar <span class="num">${pasoVoto + 1} de ${n}</span></h2><div class="small">Contra ${esc(rivalDe(m))}, ${esc(fmtFecha(m.fecha))}</div>`, `${barra}
    <div class="voto-jugador">${polera(p)}
      <div><div class="voto-nombre">${esc(p.apodo || p.nombre || '')}${p.parche ? ' <span class="ptag parche">Parche</span>' : ''}</div><div class="muted small">${hizo || 'Sin goles ni asistencias'}</div></div></div>
    <p class="voto-pregunta">¿Qué nota le pones? <span class="muted small">${cur ? '(toca la misma para quitarla)' : ''}</span></p>
    <div class="voto-numeros">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(k => `<button type="button" class="vn" data-nota="${k}" aria-pressed="${cur === k}">${k}</button>`).join('')}</div>
    <div class="row spread" style="margin-top:10px"><button class="btn" data-paso="${pasoVoto - 1}" ${pasoVoto ? '' : 'disabled'}>${ic('izq')}Atrás</button><button class="btn" data-paso="${alResumen ? n : pasoVoto + 1}">${alResumen ? 'Volver al resumen' : (cur ? 'Siguiente' : 'Saltar') + ic('der')}</button></div>`, { type: 'voto' });
}
function abrirVoto() {
  const me = myPlayer();
  if (!me || !rateCtx || !rateCtx.votables.length || !jugo(rateCtx.mid, me.id) || S.errorJugador === 'bloqueado') return; // la hoja del partido ya explica por qué
  alResumen = false;
  const k = rateCtx.votables.findIndex(pid => !myRates[pid]);
  votoSheet(k < 0 ? rateCtx.votables.length : k);
}
async function saveRates() {
  if (!myPlayer()) { quienEres(); return; }
  const notas = Object.fromEntries(Object.entries(myRates).filter(([pid, n]) => +n >= 1 && +n <= 10 && rateCtx.votables.includes(pid)));
  const vacio = !Object.keys(notas).length;
  if (vacio && !rateCtx.existia) { toast('Pon al menos una nota'); return; }
  const r = await accion('votar', { p_match: rateCtx.mid, p_notas: notas }, vacio ? 'Borraste tus notas de este partido' : 'Notas guardadas. El de mejor promedio es el gato.');
  if (r) closeSheet();
}

function proxForm() {
  const pr = S.proxima || {};
  openSheet(`<h2>Próxima pichanga</h2>`, `<form id="f-prox" class="stack">
   <div class="row"><div class="field"><label for="px-fecha">Fecha</label><input id="px-fecha" type="date" value="${esc(pr.fecha || '')}"></div>
    <div class="field"><label for="px-hora">Hora</label><input id="px-hora" type="time" value="${esc(pr.hora || '')}"></div></div>
   <div class="row"><button type="button" class="chip" data-dia="0">Hoy</button><button type="button" class="chip" data-dia="1">Mañana</button></div>
   <div class="row"><div class="field"><label for="px-lugar">Cancha</label><input id="px-lugar" maxlength="50" value="${esc(pr.lugar || '')}"></div>
    <div class="field"><label for="px-cupos">Cupos</label><input id="px-cupos" type="number" min="0" max="40" inputmode="numeric" value="${esc(pr.cupos || '')}" placeholder="Ej: 10"></div></div>
   <div class="row" style="justify-content:flex-end"><button class="btn pri" type="submit">Guardar</button></div></form>`, { type: 'prox' });
}
async function saveProx() {
  const d = { fecha: $('#px-fecha').value, hora: $('#px-hora').value, lugar: $('#px-lugar').value.trim(), cupos: $('#px-cupos').value };
  const r = await accion('guardar_proxima', { d }, 'Datos de la pichanga guardados');
  if (r) closeSheet();
}

/* ---------- eventos ---------- */
let armedDel = null, armedTxt = '', armedT, busy = false;
function disarm() { if (armedDel) { armedDel.classList.remove('on'); armedDel.textContent = armedTxt; armedDel = null; } }
function arm(t, msg) { disarm(); armedDel = t; armedTxt = t.textContent; t.classList.add('on'); t.textContent = msg; clearTimeout(armedT); armedT = setTimeout(disarm, 4000); }
// Evita guardar dos veces si tocan el botón seguido.
async function once(fn) { if (busy) return; busy = true; try { await fn(); } finally { busy = false; } }

document.addEventListener('click', async e => {
  if (arrastre?.solto) { arrastre = null; return; } // el clic que sigue a soltar un arrastre
  const jz = e.target.closest('[data-jug],[data-zona]');
  if (jz?.dataset.jug) {
    const otro = jz.dataset.jug;
    if (!selJug || selJug === otro) { selJug = selJug ? null : otro; render(); return; }
    const slots = alin()?.slots || [], en = id => slots.indexOf(id);
    if (en(selJug) < 0 && en(otro) < 0) { selJug = otro; render(); return; } // los dos en la banca: cambia el elegido
    if (en(otro) >= 0) moverJugador(selJug, 'slot:' + en(otro)); // a la casilla del otro (se cambian)
    else moverJugador(otro, 'slot:' + en(selJug)); // titular elegido + suplente: entra el suplente
    return;
  }
  if (jz && selJug) { moverJugador(selJug, jz.dataset.zona); return; }
  const t = e.target.closest('button,[data-player],[data-match]');
  if (armedDel && t !== armedDel) disarm();
  if (e.target.id === 'sheet') { closeSheet(); return; }
  if (!t) return;
  const ds = t.dataset;
  if (t.classList.contains('tab')) { S.view = ds.v; try { localStorage.setItem('favoritos-vista', S.view); } catch {} render(); window.scrollTo(0, 0); return; }
  if (ds.ir) { S.view = ds.ir; try { localStorage.setItem('favoritos-vista', S.view); } catch {} render(); window.scrollTo(0, 0); return; }
  if (ds.sort) { S.sort = ds.sort; render(); { const t = $('.tbl-wrap'); if (t) t.scrollLeft = 0; } return; }
  if (ds.rpos !== undefined) { S.rankPos = ds.rpos; render(); return; }
  if (ds.aviso) { try { localStorage.setItem('favoritos-aviso-' + ds.aviso, '1'); } catch {} plegar(t.closest('.note'), 16).then(render); return; }
  if (ds.fmt) { const f = alin()?.formacion || formElegida; if (f[0] !== ds.fmt) cambiarFormacion(Object.keys(FORMACIONES).find(k => k[0] === ds.fmt)); return; }
  if (ds.form) { if (ds.form !== (alin()?.formacion || formElegida)) cambiarFormacion(ds.form); return; }
  if (ds.vpart !== undefined) { S.verRivales = !!ds.vpart; render(); return; }
  if (ds.rival !== undefined) { rivalSheet(ds.rival); return; }
  if (ds.dia) { const d = new Date(); d.setDate(d.getDate() + +ds.dia); $('#px-fecha').value = ymd(d); return; }
  if (ds.elegir) { pedirPin(ds.elegir); return; }
  if (ds.voy) { if (!necesitaJugador()) return; const on = t.getAttribute('aria-pressed') === 'true'; once(async () => { recienVoy = on ? '' : ds.voy; try { await accion('anotar', { p_player: ds.voy, p_voy: !on }); } finally { recienVoy = ''; } }); return; }
  if (ds.asig !== undefined && draft) {
    keepInputs();
    if (ds.asig) { draft.asign[ds.id] = ds.asig; draft.pos[ds.id] ||= conocido(ds.id)?.posicion || ''; }
    else { delete draft.asign[ds.id]; delete draft.pos[ds.id]; delete draft.goles[ds.id]; delete draft.asist[ds.id]; if (draft.mvp === ds.id) draft.mvp = ''; }
    syncScore(); renderMatchForm(); return;
  }
  if (ds.st && draft) { keepInputs(); const o = draft[ds.st]; o[ds.id] = Math.max(0, (+o[ds.id] || 0) + (+ds.d)); if (ds.st === 'goles') syncScore(); renderMatchForm(); return; }
  if (ds.nota && rateCtx) {
    const pid = rateCtx.votables[pasoVoto];
    if (+myRates[pid] === +ds.nota) { delete myRates[pid]; votoSheet(pasoVoto); return; } // tocar la misma nota la quita
    myRates[pid] = +ds.nota;
    votoSheet(alResumen || rateCtx.votables.every(x => myRates[x]) ? rateCtx.votables.length : pasoVoto + 1); return;
  }
  if (ds.votar) { matchSheet(ds.votar); if (rateCtx?.mid === ds.votar) abrirVoto(); return; }
  if (ds.paso !== undefined && rateCtx) { alResumen = t.closest('.lista') ? true : alResumen && +ds.paso < rateCtx.votables.length; votoSheet(+ds.paso); return; }
  if (ds.player && !ds.act) { playerSheet(ds.player); return; }
  if (ds.match) { matchSheet(ds.match); return; }
  switch (ds.act) {
    case 'close': closeSheet(); break;
    case 'reintentar': boot(); break;
    case 'cuenta': cuentaSheet(); break;
    case 'quien': quienEres(); break;
    case 'nuevo-yo': if (registroOk()) playerForm(null, true); break;
    case 'new-player': if (registroOk()) playerForm(null, false); break;
    case 'new-parche': if (necesitaJugador()) playerForm(null, false, true); break;
    case 'claves': clavesForm(); break;
    case 'registro': once(async () => { if (await accion('registro', { p_abierto: !S.registroAbierto }, S.registroAbierto ? 'Registro cerrado: solo tú puedes agregar jugadores' : 'Registro abierto')) cuentaSheet(); }); break;
    case 'respaldo': once(descargarRespaldo); break;
    case 'papelera': once(verPapelera); break;
    case 'restaurar': once(async () => { if (await accion('restaurar_partido', { p_id: ds.id }, 'Partido recuperado')) { await plegar(t.closest('.it')); verPapelera(true); } }); break;
    case 'restaurar-jugador': once(async () => { if (await accion('restaurar_jugador', { p_id: ds.id }, 'Jugador recuperado')) { await plegar(t.closest('.it')); verPapelera(true); } }); break;
    case 'edit-player': playerForm(pById(ds.id)); break;
    case 'del-player':
      if (!esAdmin()) { eliminarSheet(ds.id); return; }
      if (armedDel !== t) { arm(t, '¿Seguro? Toca otra vez'); return; }
      disarm(); once(() => eliminarJugador(ds.id)); break;
    case 'new-match': if (necesitaJugador()) matchForm(null); break;
    case 'edit-match': if (necesitaJugador()) matchForm(S.matches.find(m => m.id === ds.id)); break;
    case 'save-match': once(saveMatch); break;
    case 'del-match':
      if (armedDel !== t) { arm(t, '¿Seguro? Toca otra vez'); return; }
      disarm(); once(async () => { if (await accion('borrar_partido', { p_id: draft.id }, 'Partido borrado. El administrador lo puede recuperar.')) closeSheet(); }); break;
    case 'save-rates': once(saveRates); break;
    case 'votar': abrirVoto(); break;
    case 'edit-prox': if (necesitaJugador()) proxForm(); break;
    case 'armar': armar(); break;
    case 'usar-equipos': { const al = alin(); if (al && necesitaJugador()) matchForm(null, { A: [...titulares(al), ...suplentes(al)], pos: posAlin(al) }); } break;
    case 'alin-borrar': if (necesitaJugador()) { if (armedDel !== t) { arm(t, '¿Borrar? Toca otra vez'); return; } disarm(); guardarAlin(null, 'Alineación borrada'); } break;
    case 'actualizar': location.reload(); break;
    case 'comparar': compararSheet(ds.id); break;
    case 'push-on': once(activarPush); break;
    case 'push-off': once(async () => { if (!await apagarPush()) { toast('No se pudieron apagar. Revisa tu señal e inténtalo de nuevo.'); return; } try { localStorage.setItem('favoritos-sin-push', '1'); } catch {} toast('Avisos apagados en este celular'); cuentaSheet(); render(); }); break;
    case 'push-no': try { localStorage.setItem('favoritos-sin-push', '1'); } catch {} plegar(t.closest('.note'), 16).then(render); break;
    case 'compartir-pelea': compartirPelea(); break;
    case 'limpiar':
      if (!necesitaJugador()) return;
      if (armedDel !== t) { arm(t, '¿Vaciar? Toca otra vez'); return; }
      disarm(); once(() => accion('vaciar_anotados', {}, 'Lista vaciada')); break;
    case 'salir-jugador': olvidarJugador(); closeSheet(); render(); quienEres(); break;
    case 'salir-admin': marcarAdmin(); delete SES.admin; guardarSes(); closeSheet(); toast('Saliste del modo administrador'); render(); break;
    case 'salir-grupo': apagarPush(); SES = {}; guardarSes(); closeSheet(); S.pantalla = 'grupo'; render(); break;
    case 'instalar': if (instalarEvt) {
      const ev = instalarEvt; instalarEvt = null; bannerOculto = true; closeSheet(); refrescarBanner();
      ev.prompt(); ev.userChoice.then(c => { if (c.outcome === 'accepted') recienInstalada = true; }).catch(() => {});
    } break;
    case 'no-instalar': sinBanner = true; try { localStorage.setItem('favoritos-sin-banner', '1'); } catch {} plegar(t.closest('.note'), 16).then(refrescarBanner); break;
  }
});
document.addEventListener('change', e => {
  if (e.target.id === 'cmp-a') { compararSheet(e.target.value, sheetCtx.b); return; }
  if (e.target.id === 'cmp-b') { compararSheet(sheetCtx.a, e.target.value); return; }
  if (e.target.id === 'orden') { if (S.rankPos) S.posSort = e.target.value; else S.sort = e.target.value; render(); const t = $('.tbl-wrap'); if (t) t.scrollLeft = 0; return; }
  if (e.target.id === 'periodo') { S.periodo = e.target.value; render(); }
});
document.addEventListener('input', e => {
  if (!draft) return;
  if (e.target.dataset?.pos) { draft.pos[e.target.dataset.pos] = e.target.value; return; }
  if (e.target.id === 'mf-gb') { draft.golesB = +e.target.value || 0; return; }
  if (e.target.id === 'mf-rival') { draft.rival = e.target.value; const l = e.target.closest('.stack')?.querySelector('.bigscore .side:last-child span'); if (l) l.textContent = e.target.value.trim() || 'Rival'; return; }
  if (e.target.id === 'mf-ga') { draft.tocado = true; draft.golesA = +e.target.value || 0; }
});
document.addEventListener('submit', async e => {
  e.preventDefault();
  const id = e.target.id;
  if (id === 'f-player') once(savePlayer);
  else if (id === 'f-prox') once(saveProx);
  else if (id === 'f-pin') once(entrarJugador);
  else if (id === 'f-admin') once(activarAdmin);
  else if (id === 'f-eliminar') once(() => eliminarJugador(sheetCtx.id, $('#adm-del').value));
  else if (id === 'f-claves') once(guardarClaves);
  else if (id === 'f-grupo') once(entrarGrupo);
  else if (id === 'f-setup') once(configurar);
});
document.addEventListener('pointerdown', e => {
  if (arrastre?.solto) arrastre = null;
  if (arrastre) return; // otro dedo mientras se arrastra
  const j = e.target.closest('[data-jug]'); if (!j || e.button > 0) return;
  arrastre = { id: j.dataset.jug, x: e.clientX, y: e.clientY, el: j, pid: e.pointerId, fantasma: null };
});
window.addEventListener('pointermove', e => {
  const a = arrastre; if (!a || a.solto || e.pointerId !== a.pid) return;
  if (!a.fantasma) {
    if (Math.hypot(e.clientX - a.x, e.clientY - a.y) < 8) return;
    a.fantasma = a.el.cloneNode(true); a.fantasma.classList.add('fantasma'); document.body.appendChild(a.fantasma); a.el.classList.add('origen');
  }
  e.preventDefault();
  a.fantasma.style.left = e.clientX + 'px'; a.fantasma.style.top = e.clientY + 'px';
  if (e.clientY < 70) window.scrollBy(0, -14); else if (e.clientY > innerHeight - 70) window.scrollBy(0, 14); // la cancha no cabe entera en el celular
  const z = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-zona]');
  document.querySelectorAll('[data-zona].drop').forEach(x => x !== z && x.classList.remove('drop')); z?.classList.add('drop');
}, { passive: false });
function terminarArrastre(e, soltar) {
  const a = arrastre; if (!a || a.solto || e.pointerId !== a.pid) return;
  if (!a.fantasma) { arrastre = null; return; } // fue un toque: lo maneja el clic
  a.fantasma.remove(); a.el.classList.remove('origen'); document.querySelectorAll('[data-zona].drop').forEach(x => x.classList.remove('drop'));
  a.solto = true; setTimeout(() => { if (arrastre === a) arrastre = null; }, 400);
  const z = soltar && document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-zona]');
  if (z) moverJugador(a.id, z.dataset.zona); else render();
  mover(document.querySelector(`[data-jug="${CSS.escape(a.id)}"]`), [{ transform: 'scale(1.08)' }, { transform: 'none' }], 180);
}
window.addEventListener('pointerup', e => terminarArrastre(e, true));
document.addEventListener('contextmenu', e => { if (e.target.closest('[data-jug]')) e.preventDefault(); });
window.addEventListener('pointercancel', e => terminarArrastre(e, false));
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#sheet').hidden) closeSheet(); });

async function entrarGrupo() {
  const clave = $('#g-clave').value.trim(); if (!clave) return;
  let r;
  try { r = await rpc('entrar', { a: { grupo: clave } }); }
  catch { toast('Sin conexión. Inténtalo de nuevo.'); return; }
  if (!r.ok) { toast(ERRORES[r.error] || 'No se pudo entrar.'); return; }
  SES = { grupo: clave }; guardarSes();
  await refrescar();
  if (!myPlayer()) S.players.length ? quienEres() : playerForm(null, true);
}
async function configurar() {
  const grupo = $('#su-grupo').value.trim(), admin = $('#su-admin').value;
  let r;
  try { r = await rpc('configurar', { p_grupo: grupo, p_admin: admin }); }
  catch { toast('Sin conexión. Inténtalo de nuevo.'); return; }
  if (!r.ok) {
    toast({ grupo_corto: 'La clave del grupo debe tener al menos 6 caracteres.', admin_corto: 'La clave de administrador debe tener al menos 6 caracteres.', iguales: 'Las dos claves tienen que ser distintas.', ya_configurado: 'La app ya estaba configurada. Entra con la clave del grupo.' }[r.error] || 'No se pudo guardar.');
    if (r.error === 'ya_configurado') { S.pantalla = 'grupo'; render(); }
    return;
  }
  SES = { grupo, admin }; guardarSes();
  await refrescar();
  playerForm(null, true);
}

/* ---------- instalación y arranque ---------- */
let instalarEvt = null;
let sinBanner = false, bannerOculto = false, recienInstalada = false; // bannerOculto: solo hasta recargar
try { sinBanner = localStorage.getItem('favoritos-sin-banner') === '1'; } catch {}
const esIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (/macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const yaInstalada = () => recienInstalada || matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
// Aviso visible para instalar, solo en celulares (en el computador queda en Tu cuenta).
function bannerInstalar(puerta) {
  const movil = esIOS() || /android/i.test(navigator.userAgent);
  if (yaInstalada() || sinBanner || bannerOculto || !movil) return puerta ? `<div id="instalar-slot"></div>` : '';
  const como = instalarEvt ? 'Queda con su ícono, como cualquier app.'
    : esIOS() ? 'En <strong>Safari</strong>, toca Compartir (el cuadrado con flecha) y elige <strong>Agregar a inicio</strong>.'
    : 'En <strong>Chrome</strong>, abre el menú (tres puntos) y elige <strong>Instalar app</strong> o <strong>Agregar a pantalla principal</strong>.';
  const ojo = instalarEvt ? '' : `<span class="hint">Si no ves esa opción, abre el link en ${esIOS() ? 'Safari' : 'Chrome'} (no dentro de WhatsApp).</span>`;
  const antes = puerta && esIOS() ? ' Hazlo antes de entrar: la app instalada te pide la clave de nuevo.' : '';
  return `<div id="instalar-slot" class="note cta instalar${puerta ? ' en-puerta' : ''}">
    <span><strong>Instala Los Favoritos en tu celular.</strong> ${como}${antes} ${ojo}</span>
    <span class="row">${instalarEvt ? '<button class="btn pri" data-act="instalar">Instalar app</button>' : ''}<button class="btn" data-act="no-instalar">Ahora no</button></span></div>`;
}
function refrescarBanner() {
  if (S.pantalla === 'app') { render(); return; }
  const slot = $('#instalar-slot');
  if (slot) slot.outerHTML = bannerInstalar(S.pantalla === 'grupo');
}
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); instalarEvt = e; refrescarBanner(); });
window.addEventListener('appinstalled', () => { instalarEvt = null; recienInstalada = true; refrescarBanner(); });
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
  navigator.serviceWorker.addEventListener('message', e => { if (VISTAS.includes(e.data?.ver)) { S.view = e.data.ver; closeSheet(); if (S.pantalla === 'app') { render(); refrescar(); } } }); // tocó un aviso con la app abierta
}
// Avisa cuando hay una versión publicada más nueva que la que está corriendo.
let hayNueva = false;
async function revisarVersion() {
  if (hayNueva) return;
  try {
    const r = await fetch('/version.json', { cache: 'no-store' }); if (!r.ok) return;
    const v = (await r.json()).v;
    if (v && v !== VERSION) { hayNueva = true; if (S.pantalla === 'app') render(); }
  } catch {}
}
setInterval(() => { if (document.visibilityState === 'visible') revisarVersion(); }, 5 * 60000);

async function boot() {
  document.querySelectorAll('.tab').forEach(t => t.insertAdjacentHTML('afterbegin', ic(t.dataset.v + '_l', 'linea') + ic(t.dataset.v, 'lleno')));
  revisarVersion();
  try { const v = localStorage.getItem('favoritos-vista'); if (VISTAS.includes(v)) S.view = v; } catch {}
  const ver = new URLSearchParams(location.search).get('ver'); // abrió desde un aviso
  if (VISTAS.includes(ver)) S.view = ver;
  if (ver) history.replaceState(null, '', '/');
  if (CONFIG.supabaseUrl.includes('TU-PROYECTO')) { S.pantalla = 'config'; render(); return; }
  if (SES.grupo) {
    S.pantalla = 'cargando'; render(); await refrescar();
    if (S.pantalla === 'cargando') { S.pantalla = 'error'; render(); }
    return;
  }
  try { S.pantalla = (await rpc('configurado')) ? 'grupo' : 'setup'; }
  catch { S.pantalla = 'error'; }
  render();
}
setInterval(() => { if (document.visibilityState === 'visible' && S.pantalla === 'app') refrescar(); }, 20000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { revisarVersion(); if (S.pantalla === 'app') refrescar(); } });
boot();
