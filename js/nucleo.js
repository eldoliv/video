'use strict';
// ===================== núcleo: utilidades, login Google, Drive, estado sincronizado =====================
// Mesmo cliente OAuth do leitor (eldoliv.github.io/reader): o login é partilhado, o estado não.
const CLIENT_ID = '107559956738-fa5bms1qaoicgd8fojm9bsk09p0igute.apps.googleusercontent.com';
const ESCOPOS = 'https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.appdata';
const API = 'https://www.googleapis.com/drive/v3';
const PASTA_MIME = 'application/vnd.google-apps.folder';
const ARQ_ESTADO = 'estado-video.json'; // no appDataFolder; o leitor usa estado-leitor.json

// ---------- tipos de arquivo ----------
const RX = {
  video: /\.(mp4|m4v|webm|mkv|mov|ogv|avi|ts|m2ts)$/i,
  legenda: /\.(srt|vtt)$/i,
  img: /\.(jpe?g|png|webp|avif)$/i,
};
const CAPA_RX = /^(poster|capa|cover|folder|thumb|fanart)\.(jpe?g|png|webp|avif)$/i;
const CATEGORIAS = { serie: 'Série', filme: 'Filme', curso: 'Curso', video: 'Vídeo' };
const ROTULO_FILTRO = { serie: 'Séries', filme: 'Filmes', curso: 'Cursos', video: 'Vídeos' };
const ICONE_CAT = { serie: '📺', filme: '🎬', curso: '🎓', video: '📼' };
const CAT_PASTA = [
  [/^(series?|animes?|doramas?|desenhos?|tv|shows?)$/, 'serie'],
  [/^(filmes?|movies?|cinema)$/, 'filme'],
  [/^(cursos?|aulas?|treinamentos?|courses?)$/, 'curso'],
  [/^(videos?|clipes?|gravacoes|gravacao|outros)$/, 'video'],
];
const categoriaDaPasta = nome => { const n = semAcento(nome).trim(); for (const [rx, c] of CAT_PASTA) if (rx.test(n)) return c; return null; };

// ---------- utilidades ----------
const $ = s => document.querySelector(s);
const semAcento = s => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
// ordenação natural própria (não depende do Intl do navegador): "2" < "10" < "10.5" < "100"
function natural(a, b) {
  const re = /\d+(?:[.,]\d+)?|\D+/g;
  const pa = String(a).match(re) || [], pb = String(b).match(re) || [];
  for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
    const x = pa[i], y = pb[i], nx = /^\d/.test(x), ny = /^\d/.test(y);
    if (nx && ny) {
      const d = parseFloat(x.replace(',', '.')) - parseFloat(y.replace(',', '.'));
      if (d) return d;
      if (x.length !== y.length) return x.length - y.length;
    } else if (nx !== ny) return nx ? -1 : 1;
    else { const sx = semAcento(x), sy = semAcento(y); if (sx !== sy) return sx < sy ? -1 : 1; }
  }
  return pa.length - pb.length;
}
const ordenar = (lista, campo = 'nome') => lista.sort((a, b) => natural(a[campo], b[campo]));
const semExt = n => n.replace(/\.[^./]{1,9}$/, '');
// "05" -> "Episódio 5" / "Aula 5"; "S01E03 - Nome" fica como está
function rotuloEp(nome, cat) {
  const n = semExt(nome).trim();
  if (/^\d+([.,]\d+)?$/.test(n)) return ({ curso: 'Aula ', filme: 'Parte ' }[cat] || 'Episódio ') + n.replace(/^0+(?=\d)/, '');
  return n;
}
function rotuloGrupo(nome, cat) {
  const n = nome.trim();
  if (/^\d+$/.test(n)) return (cat === 'curso' ? 'Módulo ' : 'Temporada ') + n.replace(/^0+(?=\d)/, '');
  return n;
}
const fmtTempo = s => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), ss = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`; };
function el(tag, attrs = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v; else if (k === 'html') e.innerHTML = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v != null && v !== false) e.setAttribute(k, v);
  }
  for (const f of filhos) if (f != null && f !== false) e.append(f);
  return e;
}
function aviso(msg) { const a = el('div', { class: 'aviso' }, msg); document.body.append(a); setTimeout(() => a.remove(), 2200); }
// localStorage é do domínio inteiro (o leitor está no mesmo); token e login_email são partilhados de propósito
const ls = {
  get(k, d) { try { const v = localStorage.getItem(k === 'token' || k === 'login_email' ? k : 'video:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k === 'token' || k === 'login_email' ? k : 'video:' + k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(k === 'token' || k === 'login_email' ? k : 'video:' + k); } catch {} },
};

// ---------- preferências (por aparelho) ----------
const pref = Object.assign({ tema: 'auto', filtro: 'todos', velocidade: 1, autoProximo: true, legenda: true, soAudio: false }, ls.get('pref', {}));
const salvarPref = () => ls.set('pref', pref);
function aplicarTema() { if (pref.tema === 'auto') document.documentElement.removeAttribute('data-theme'); else document.documentElement.dataset.theme = pref.tema; }
aplicarTema();

// ---------- login Google e persistência ----------
let token = ls.get('token', null);
const tokenValido = () => !!(token && token.expira > Date.now() + 60000);
let renovandoPromessa = null;

function notificarServiceWorkerToken() {
  if (navigator.serviceWorker && navigator.serviceWorker.controller && token && token.valor) {
    navigator.serviceWorker.controller.postMessage({ tipo: 'token', valor: token.valor });
  }
}

async function salvarEmailUsuario() {
  try {
    if (!tokenValido()) return;
    const r = await fetch(`${API}/about?fields=user(emailAddress)`, {
      headers: { Authorization: 'Bearer ' + token.valor }
    });
    if (r.ok) {
      const j = await r.json();
      if (j.user && j.user.emailAddress) ls.set('login_email', j.user.emailAddress);
    }
  } catch (e) {
    console.warn('Não foi possível obter email do usuário:', e);
  }
}

function pedirToken(silencioso = false) {
  if (silencioso && tokenValido()) return Promise.resolve(token);
  if (renovandoPromessa) return renovandoPromessa;
  renovandoPromessa = new Promise((ok, falha) => {
    if (!window.google || !google.accounts) {
      renovandoPromessa = null;
      return falha(new Error('O login do Google ainda está carregando. Tente de novo.'));
    }
    const email = ls.get('login_email', null);
    const client = google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: ESCOPOS,
      callback: async r => {
        renovandoPromessa = null;
        if (r.error) {
          if (r.error !== 'access_denied') ls.del('login_email');
          return falha(new Error(r.error));
        }
        token = { valor: r.access_token, expira: Date.now() + (Number(r.expires_in) || 3600) * 1000 };
        ls.set('token', token);
        notificarServiceWorkerToken();
        if (!email) await salvarEmailUsuario();
        ok(token);
      },
      error_callback: e => {
        renovandoPromessa = null;
        falha(new Error(e.type === 'popup_closed' ? 'login cancelado' : (e.type || 'login cancelado')));
      },
    });

    const opts = { prompt: '' };
    if (email) opts.login_hint = email;
    client.requestAccessToken(opts);
  });
  return renovandoPromessa;
}

function garantirTokenNoClique(fonte) {
  if (tokenValido()) return Promise.resolve(true);
  if (fonte && fonte.tipo !== 'drive') return Promise.resolve(true);
  if (!estado.fontes.length) return Promise.resolve(true);
  return pedirToken(false).then(() => true, e => {
    aviso('Não foi possível reconectar: ' + e.message);
    return false;
  });
}

const erroLogin = () => Object.assign(new Error('Entre com o Google para ver as pastas do Drive.'), { login: true });

async function driveFetch(url, opcoes = {}) {
  if (!tokenValido()) throw erroLogin();
  const r = await fetch(url, { ...opcoes, headers: { ...(opcoes.headers || {}), Authorization: 'Bearer ' + token.valor } });
  if (r.status === 401) { token = null; ls.del('token'); throw erroLogin(); }
  if (!r.ok) throw new Error(`O Drive respondeu ${r.status}`);
  return r;
}
async function listarDrive(q, campos = 'id,name,mimeType,size,modifiedTime', espaco) {
  const itens = []; let pagina = '';
  do {
    const extra = espaco ? '&spaces=' + espaco : '&supportsAllDrives=true&includeItemsFromAllDrives=true&corpora=allDrives';
    const j = await (await driveFetch(`${API}/files?q=${encodeURIComponent(q)}&fields=nextPageToken,files(${campos})&pageSize=1000${extra}${pagina ? '&pageToken=' + pagina : ''}`)).json();
    itens.push(...j.files); pagina = j.nextPageToken || '';
  } while (pagina);
  return itens;
}

// ---------- IndexedDB: capas em cache e pastas locais autorizadas ----------
const idb = (() => {
  let db = null;
  const abrir = () => db || (db = new Promise(ok => {
    try {
      const r = indexedDB.open('video-app', 1);
      r.onupgradeneeded = () => { for (const s of ['capas', 'fontes']) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); };
      r.onsuccess = () => ok(r.result); r.onerror = () => ok(null);
    } catch { ok(null); }
  }));
  const op = (loja, modo, fn) => abrir().then(d => d && new Promise(ok => { try { const t = d.transaction(loja, modo); const req = fn(t.objectStore(loja)); t.oncomplete = () => ok(req && req.result); t.onerror = () => ok(null); } catch { ok(null); } }));
  return {
    get: (loja, k) => op(loja, 'readonly', s => s.get(k)),
    set: (loja, k, v) => op(loja, 'readwrite', s => s.put(v, k)),
    del: (loja, k) => op(loja, 'readwrite', s => s.delete(k)),
    todos: (loja) => op(loja, 'readonly', s => s.getAll()),
    limpar: (loja) => op(loja, 'readwrite', s => s.clear()),
  };
})();

// ---------- estado sincronizado (appDataFolder do Drive + cópia local) ----------
// estado = { versao, fontes: [{id, tipo:'drive', pastaId, nome, apelido?}], fontesAtualizado, titulos: { [id]: {...} } }
// titulos[id] = { nome, episodio, epNome, tempo, duracao, assistido, vistos[], categoria, favorito, terminado, pular, atualizado }
let estado = ls.get('estado', null) || { versao: 1, fontes: [], fontesAtualizado: 0, titulos: {} };
let estadoArqId = null, estadoCarregado = false, salvarTimer = null;
const est = id => (estado.titulos[id] = estado.titulos[id] || { vistos: [] });

function mesclar(remoto) {
  if (!remoto) return;
  for (const [id, r] of Object.entries(remoto.titulos || {})) {
    if (!r || typeof r !== 'object') continue;
    const l = estado.titulos[id];
    const vistos = [...new Set([...(l && l.vistos || []), ...(r.vistos || [])])];
    const base = (!l || (r.atualizado || 0) > (l.atualizado || 0)) ? r : l;
    estado.titulos[id] = { ...base, vistos };
  }
  if (remoto.fontes && (remoto.fontesAtualizado || 0) > (estado.fontesAtualizado || 0)) { estado.fontes = remoto.fontes; estado.fontesAtualizado = remoto.fontesAtualizado; }
  ls.set('estado', estado);
}
async function carregarEstado() {
  if (estadoCarregado || !tokenValido()) return;
  const achados = await listarDrive(`name = '${ARQ_ESTADO}' and trashed = false`, 'id', 'appDataFolder');
  if (achados.length) { estadoArqId = achados[0].id; mesclar(await (await driveFetch(`${API}/files/${estadoArqId}?alt=media`)).json()); }
  estadoCarregado = true;
}
function mudou() { ls.set('estado', estado); clearTimeout(salvarTimer); salvarTimer = setTimeout(salvarEstado, 2500); }
async function salvarEstado() {
  clearTimeout(salvarTimer);
  if (!tokenValido()) return;
  try {
    if (estadoArqId) { try { mesclar(await (await driveFetch(`${API}/files/${estadoArqId}?alt=media`)).json()); } catch {} }
    const corpo = JSON.stringify(estado);
    if (estadoArqId) {
      await driveFetch(`https://www.googleapis.com/upload/drive/v3/files/${estadoArqId}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: corpo });
    } else {
      const fr = 'xx' + Math.random().toString(36).slice(2);
      const meta = JSON.stringify({ name: ARQ_ESTADO, parents: ['appDataFolder'], mimeType: 'application/json' });
      const body = `--${fr}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${fr}\r\nContent-Type: application/json\r\n\r\n${corpo}\r\n--${fr}--`;
      estadoArqId = (await (await driveFetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + fr }, body })).json()).id;
    }
  } catch (e) { console.warn('estado não salvo no Drive', e); }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') salvarEstado(); });

// ---------- progresso, categoria, favorito, assistido ----------
const LIMITE_VISTO = 0.9; // a partir de 90% o episódio conta como assistido
function registrarTempo(t, ep, tempo, duracao) {
  const p = est(t.id);
  Object.assign(p, { nome: t.nome, episodio: ep.id, epNome: ep.rotulo, tempo, duracao, assistido: Date.now(), atualizado: Date.now() });
  if (duracao && tempo / duracao >= LIMITE_VISTO && !p.vistos.includes(ep.id)) p.vistos.push(ep.id);
  mudou();
}
function alternarVisto(t, ep) {
  const p = est(t.id); p.nome = t.nome;
  const i = p.vistos.indexOf(ep.id);
  if (i >= 0) p.vistos.splice(i, 1); else p.vistos.push(ep.id);
  p.atualizado = Date.now(); mudou();
  return i < 0;
}
function definirCategoria(t, c) { const p = est(t.id); p.nome = t.nome; p.categoria = c; p.atualizado = Date.now(); mudou(); }
function alternarFavorito(t) { const p = est(t.id); p.nome = t.nome; p.favorito = !p.favorito; p.atualizado = Date.now(); mudou(); return p.favorito; }
function alternarTerminado(t) { const p = est(t.id); p.nome = t.nome; p.terminado = !p.terminado; p.atualizado = Date.now(); mudou(); return p.terminado; }
function definirPular(t, seg) { const p = est(t.id); p.nome = t.nome; p.pular = Math.max(0, Math.round(seg) || 0); p.atualizado = Date.now(); mudou(); }
function textoProgresso(p) {
  if (!p || !p.epNome) return null;
  const pos = p.duracao ? `${fmtTempo(p.tempo)} de ${fmtTempo(p.duracao)}` : fmtTempo(p.tempo);
  return p.epNome === p.nome ? pos : `${p.epNome} · ${pos}`;
}
const fracaoProgresso = p => p && p.duracao ? Math.min(1, p.tempo / p.duracao) : null;
