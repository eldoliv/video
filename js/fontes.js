'use strict';
// ===================== fontes: Drive e pastas do aparelho, títulos, episódios, legendas e capas =====================
// Um "nó" é um arquivo ou pasta de qualquer fonte: { fonte, nome, pasta, id, ref, tamanho, caminho }
//   Drive: id = ID do arquivo no Drive
//   Pasta do aparelho: id = "l:<fonte>/<caminho>"
const nos = new Map();
const titulos = new Map();
const cacheLista = new Map();
let fontesLocais = [];  // pastas escolhidas com showDirectoryPicker (guardadas no IndexedDB): [{fonte, handle, permitido}]
const fontesTemp = [];  // pastas escolhidas pelo <input> (navegadores sem showDirectoryPicker): valem só nesta sessão
const IGNORAR = /^(\.|desktop\.ini$|thumbs\.db$|estado-leitor\.json$|estado-video\.json$|__macosx$)/i;

function novoNo(fonte, nome, pasta, id, ref, tamanho, caminho) {
  const n = { fonte, nome, pasta, id, ref, tamanho: Number(tamanho) || 0, caminho };
  nos.set(id, n); return n;
}
function filhoLocal(f, pai, nome, pasta, ref, tamanho) {
  const caminho = pai.caminho ? pai.caminho + '/' + nome : nome;
  return novoNo(f, nome, pasta, `l:${f.id}/${caminho}`, ref, tamanho, caminho);
}
async function listar(no, fresco) {
  if (!fresco && cacheLista.has(no.id)) return cacheLista.get(no.id);
  const f = no.fonte; let itens = [];
  if (f.tipo === 'drive') {
    itens = (await listarDrive(`'${no.ref}' in parents and trashed = false`)).map(x => novoNo(f, x.name, x.mimeType === PASTA_MIME, x.id, x.id, x.size));
  } else if (f.tipo === 'local') {
    for await (const [nome, h] of no.ref.entries()) itens.push(filhoLocal(f, no, nome, h.kind === 'directory', h));
  } else {
    for (const x of no.ref.filhos.values()) itens.push(filhoLocal(f, no, x.nome, !!x.filhos, x.filhos ? x : x.file, x.file && x.file.size));
  }
  itens = itens.filter(n => !IGNORAR.test(n.nome));
  cacheLista.set(no.id, itens);
  return itens;
}
async function obterBlob(no) {
  if (no.fonte.tipo === 'drive') return (await driveFetch(`${API}/files/${no.ref}?alt=media&supportsAllDrives=true`)).blob();
  if (no.fonte.tipo === 'local') return no.ref.getFile();
  return no.ref;
}
// vídeo/áudio do Drive tocam por streaming pelo service worker (sw.js); sem ele, baixa o arquivo inteiro
function urlStream(no) {
  if (no.fonte.tipo !== 'drive' || !navigator.serviceWorker || !navigator.serviceWorker.controller || !tokenValido()) return null;
  return new URL(`__drive/${no.ref}?t=${encodeURIComponent(token.valor)}`, location.href).href;
}

// ---------- fontes ----------
function raizDe(x) {
  const f = x.fonte;
  if (f.tipo === 'drive') return novoNo(f, f.nome, true, f.pastaId, f.pastaId);
  return novoNo(f, f.nome, true, `l:${f.id}/`, f.tipo === 'local' ? x.handle : x.arvore, 0, '');
}
function fontesAtivas() {
  return [
    ...(tokenValido() ? estado.fontes.map(f => ({ fonte: f })) : []),
    ...fontesLocais.filter(x => x.permitido),
    ...fontesTemp,
  ];
}
function listaFontes() {
  return [
    ...estado.fontes.map(f => ({ fonte: f, situacao: tokenValido() ? 'ok' : 'login' })),
    ...fontesLocais.map(x => ({ fonte: x.fonte, situacao: x.permitido ? 'ok' : 'permissao', item: x })),
    ...fontesTemp.map(x => ({ fonte: x.fonte, situacao: 'temp' })),
  ];
}
async function carregarFontesLocais() {
  const todos = (await idb.todos('fontes')) || [];
  fontesLocais = await Promise.all(todos.map(async x => {
    let permitido = false;
    try { permitido = (await x.handle.queryPermission({ mode: 'read' })) === 'granted'; } catch {}
    return { ...x, permitido };
  }));
}
async function permitirLocal(item) {
  try { item.permitido = (await item.handle.requestPermission({ mode: 'read' })) === 'granted'; } catch { item.permitido = false; }
  return item.permitido;
}
function idFonteLocal(nome) {
  const base = 'pc-' + (semAcento(nome).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'pasta');
  const usados = new Set([...fontesLocais, ...fontesTemp].map(x => x.fonte.id));
  let id = base, i = 2;
  while (usados.has(id)) id = base + '-' + i++;
  return id;
}
// nome que aparece na tela: o apelido dado pelo usuário ou o nome da pasta (busca a versão atual da fonte)
function nomeFonte(f) {
  const atual = [...estado.fontes, ...fontesLocais.map(x => x.fonte), ...fontesTemp.map(x => x.fonte)].find(y => y.id === f.id) || f;
  return atual.apelido || atual.nome;
}
const fonteAtual = f => [...estado.fontes, ...fontesLocais.map(x => x.fonte), ...fontesTemp.map(x => x.fonte)].find(y => y.id === f.id) || f;
// opções da fonte: categoria padrão das obras e "subpastas são coleções"
async function ajustarFonte(fonte, campos) {
  const alvo = fonteAtual(fonte);
  for (const [k, v] of Object.entries(campos)) { if (v) alvo[k] = v; else delete alvo[k]; }
  if (alvo.tipo === 'drive') { estado.fontesAtualizado = Date.now(); mudou(); }
  else { const x = fontesLocais.find(y => y.fonte.id === alvo.id); if (x) await idb.set('fontes', alvo.id, { fonte: x.fonte, handle: x.handle }); }
}
async function renomearFonte(fonte, apelido) {
  apelido = (apelido || '').trim();
  if (fonte.tipo === 'drive') {
    const f = estado.fontes.find(y => y.id === fonte.id);
    if (f) { if (apelido) f.apelido = apelido; else delete f.apelido; estado.fontesAtualizado = Date.now(); mudou(); }
  } else {
    if (apelido) fonte.apelido = apelido; else delete fonte.apelido;
    const x = fontesLocais.find(y => y.fonte.id === fonte.id);
    if (x) await idb.set('fontes', fonte.id, { fonte: x.fonte, handle: x.handle });
  }
}
async function adicionarFonteDrive() {
  if (!tokenValido()) await pedirToken();
  try { await carregarEstado(); } catch {}
  const r = await escolherPastaDrive();
  if (!r) return false;
  if (estado.fontes.some(f => f.pastaId === r.pastaId)) { aviso('Essa pasta já está na biblioteca'); return false; }
  const nova = { id: 'd' + Date.now().toString(36), tipo: 'drive', pastaId: r.pastaId, nome: r.nome };
  const iguais = listaFontes().filter(x => semAcento(nomeFonte(x.fonte)).startsWith(semAcento(r.nome))).length;
  if (iguais) nova.apelido = `${r.nome} (${iguais + 1})`; // duas fontes com o mesmo nome: numera para distinguir
  estado.fontes.push(nova);
  estado.fontesAtualizado = Date.now(); mudou();
  return true;
}
async function adicionarFonteLocal() {
  if (window.showDirectoryPicker) {
    let h;
    try { h = await showDirectoryPicker({ id: 'videos', mode: 'read' }); } catch { return false; }
    for (const x of fontesLocais) if (await x.handle.isSameEntry(h).catch(() => false)) { x.permitido = true; aviso('Essa pasta já está na biblioteca'); return true; }
    const fonte = { id: idFonteLocal(h.name), tipo: 'local', nome: h.name };
    await idb.set('fontes', fonte.id, { fonte, handle: h });
    fontesLocais.push({ fonte, handle: h, permitido: true });
    return true;
  }
  return new Promise(ok => {
    const inp = $('#inpPasta'); inp.value = '';
    inp.onchange = () => ok(montarTemp(inp.files));
    inp.oncancel = () => ok(false);
    inp.click();
  });
}
function montarTemp(files) {
  if (!files || !files.length) return false;
  const raizNome = (files[0].webkitRelativePath || '').split('/')[0] || 'Pasta';
  const raiz = { nome: raizNome, filhos: new Map() };
  for (const f of files) {
    const partes = (f.webkitRelativePath || f.name).split('/').slice(1);
    let n = raiz;
    partes.forEach((p, i) => {
      if (i === partes.length - 1) n.filhos.set(p, { nome: p, file: f });
      else { if (!n.filhos.has(p)) n.filhos.set(p, { nome: p, filhos: new Map() }); n = n.filhos.get(p); }
    });
  }
  fontesTemp.push({ fonte: { id: idFonteLocal(raizNome), tipo: 'temp', nome: raizNome }, arvore: raiz });
  return true;
}
async function removerFonte(fonte) {
  if (fonte.tipo === 'drive') { estado.fontes = estado.fontes.filter(f => f.id !== fonte.id); estado.fontesAtualizado = Date.now(); mudou(); await idb.del('capas', 'catalogo:' + fonte.id); }
  else if (fonte.tipo === 'local') { fontesLocais = fontesLocais.filter(x => x.fonte.id !== fonte.id); await idb.del('fontes', fonte.id); }
  else { const i = fontesTemp.findIndex(x => x.fonte.id === fonte.id); if (i >= 0) fontesTemp.splice(i, 1); }
  for (const [id, t] of titulos) if (t.fonte.id === fonte.id) titulos.delete(id);
}

// ---------- títulos ----------
// Na raiz de cada fonte: pastas com nome de categoria ("Séries", "Filmes", "Cursos", "Vídeos") agrupam obras daquela
// categoria; as demais pastas e os vídeos soltos são obras. Se a raiz já tem vídeos soltos e nada mais, cada um é uma obra.
const ehTitulo = n => n.pasta || RX.video.test(n.nome);
function criarTitulo(no, catPasta, irmaos) {
  if (irmaos) no.paiLista = irmaos; // filme solto: a pasta onde está (para achar a legenda)
  const t = { id: no.id, nome: no.pasta ? no.nome : semExt(no.nome), no, fonte: no.fonte, catPasta };
  titulos.set(t.id, t); return t;
}
async function restaurarCatalogoDrive(f) {
  const opc = fonteAtual(f);
  if (opc.modo === 'unica') {
    const raiz = raizDe({ fonte: f });
    criarTitulo(raiz, null).nome = nomeFonte(opc);
    return;
  }
  const salvo = await idb.get('capas', 'catalogo:' + f.id);
  if (!Array.isArray(salvo)) return;
  for (const item of salvo) {
    const no = novoNo(f, item.noNome || item.nome, item.pasta, item.id, item.ref, item.tamanho);
    const t = { id: item.id, nome: item.nome, no, fonte: f, catPasta: item.catPasta };
    if (item.colecao) t.colecao = item.colecao;
    titulos.set(t.id, t);
  }
}
let escaneado = false;
async function escanear(fresco) {
  if (fresco) cacheLista.clear();
  titulos.clear();
  const falhas = [];
  await Promise.all(fontesAtivas().map(async x => {
    try {
      const raiz = raizDe(x);
      const opc = fonteAtual(x.fonte);
      // "a pasta inteira é uma obra só": a fonte vira um título (ex.: um curso com módulos, cursos e aulas)
      if (opc.modo === 'unica') { criarTitulo(raiz, null).nome = nomeFonte(opc); }
      else {
        const filhos = await listar(raiz, fresco);
        await Promise.all(filhos.map(async n => {
          const cat = n.pasta && categoriaDaPasta(n.nome);
          if (cat) { const dentro = await listar(n, fresco); for (const m of dentro) if (ehTitulo(m)) criarTitulo(m, cat, dentro); }
          // fonte com "subpastas são coleções": cada pasta da raiz agrupa obras (ex.: módulo de um curso -> cursos)
          else if (n.pasta && (opc.modo === 'colecoes' || opc.colecoes)) { const dentro = await listar(n, fresco); for (const m of dentro) if (ehTitulo(m)) criarTitulo(m, null, dentro).colecao = n.nome; }
          else if (ehTitulo(n)) criarTitulo(n, null, filhos);
        }));
      }
      if (x.fonte.tipo === 'drive') {
        const daFonte = [...titulos.values()].filter(t => t.fonte.id === x.fonte.id).map(t => ({
          id: t.id, nome: t.nome, noNome: t.no.nome, pasta: t.no.pasta, ref: t.no.ref, tamanho: t.no.tamanho,
          catPasta: t.catPasta, colecao: t.colecao || null,
        }));
        idb.set('capas', 'catalogo:' + x.fonte.id, daFonte);
      }
    } catch (e) {
      falhas.push({ fonte: x.fonte, erro: e });
      if (x.fonte.tipo === 'drive') await restaurarCatalogoDrive(x.fonte);
    }
  }));
  if (!tokenValido()) {
    await Promise.all(estado.fontes.map(f => restaurarCatalogoDrive(f)));
  }
  escaneado = true;
  return falhas;
}
async function resolverNo(id) {
  if (nos.has(id)) return nos.get(id);
  const m = /^l:([^/]+)\/(.*)$/.exec(id);
  if (m) {
    const x = [...fontesLocais.filter(y => y.permitido), ...fontesTemp].find(y => y.fonte.id === m[1]);
    if (!x) throw new Error('A pasta do aparelho deste vídeo não está disponível aqui. Abra-a de novo em Configurações.');
    let no = raizDe(x);
    for (const parte of m[2].split('/').filter(Boolean)) {
      no = (await listar(no)).find(n => n.nome === parte);
      if (!no) throw new Error('Arquivo não encontrado na pasta do aparelho.');
    }
    return no;
  }
  const f = await (await driveFetch(`${API}/files/${encodeURIComponent(id)}?fields=id,name,mimeType,size&supportsAllDrives=true`)).json();
  return novoNo(estado.fontes[0] || { id: 'drive', tipo: 'drive', nome: 'Drive' }, f.name, f.mimeType === PASTA_MIME, f.id, f.id, f.size);
}
async function obterTitulo(id) {
  if (!escaneado) { try { await escanear(); } catch {} }
  return titulos.get(id) || criarTitulo(await resolverNo(id), null);
}
// categoria: a escolhida pelo usuário > a da pasta ("Séries", "Filmes"...) > automática (arquivo solto = filme, pasta = série)
function categoriaDe(t) {
  const p = estado.titulos[t.id];
  if (p && p.categoria) return p.categoria;
  if (t.catPasta) return t.catPasta;
  const f = fonteAtual(t.fonte);
  if (f.categoria) return f.categoria; // categoria padrão escolhida para a fonte
  return t.no.pasta ? 'serie' : 'filme';
}

// ---------- episódios ----------
// Vídeos soltos na pasta da obra vêm primeiro; cada subpasta vira um grupo (temporada, módulo...), até 4 níveis.
// Cada episódio guarda a lista da pasta onde está, para achar a legenda com o mesmo nome.
function limitador(n) {
  let ativos = 0; const fila = [];
  const prox = () => {
    if (ativos >= n || !fila.length) return;
    ativos++; const [fn, ok, falha] = fila.shift();
    fn().then(ok, falha).finally(() => { ativos--; prox(); });
  };
  return fn => new Promise((ok, falha) => { fila.push([fn, ok, falha]); prox(); });
}
const filaListas = limitador(8);
async function episodiosAoVivo(t) {
  const cat = categoriaDe(t);
  if (!t.no.pasta) {
    const pai = t.no.paiLista || [];
    return [{ id: t.no.id, nome: t.no.nome, rotulo: t.nome, curto: t.nome, grupo: null, no: t.no, irmaos: pai, titulo: t }];
  }
  // cada nível devolve a sua própria lista (as subpastas são listadas em paralelo e juntadas na ordem certa)
  const pastasVistas = [];
  async function andar(no, grupo, nivel) {
    const filhos = await filaListas(() => listar(no));
    if (grupo) { const capa = filhos.find(n => !n.pasta && CAPA_RX.test(n.nome)); pastasVistas.push({ grupo, id: no.id, capa: capa ? capa.id : null }); }
    // ordena pelo nome exibido: "2" (Temporada 2) fica depois de "Temporada 1"
    const lista = ordenar(filhos.filter(n => !n.pasta && RX.video.test(n.nome)).map(n => {
      const curto = rotuloEp(n.nome, cat);
      return { id: n.id, nome: n.nome, curto, rotulo: grupo ? `${grupo} · ${curto}` : curto, grupo, no: n, irmaos: filhos, titulo: t };
    }), 'curto');
    if (nivel < 4) { // obra > módulo > curso > submódulo
      const pastas = ordenar(filhos.filter(n => n.pasta).map(n => ({ no: n, r: rotuloGrupo(n.nome, cat) })), 'r');
      const subs = await Promise.all(pastas.map(p => andar(p.no, grupo ? `${grupo} · ${p.r}` : p.r, nivel + 1)));
      for (const sub of subs) lista.push(...sub);
    }
    return lista;
  }
  const eps = await andar(t.no, null, 1);
  eps.pastas = pastasVistas;
  return eps;
}
// A lista de episódios de obras do Drive fica guardada no aparelho (um curso grande leva vários segundos para
// listar): abre na hora com a cópia guardada e atualiza em segundo plano; o botão ↻ força a lista nova.
const epsMem = new Map();
async function episodios(t, fresco) {
  if (!fresco && epsMem.has(t.id)) return epsMem.get(t.id);
  if (t.fonte.tipo !== 'drive' || !t.no.pasta) { const e = await episodiosAoVivo(t); epsMem.set(t.id, e); return e; }
  const chave = 'eps:' + t.id;
  const guardar = eps => { epsMem.set(t.id, eps); idb.set('capas', chave, { quando: Date.now(), pastas: eps.pastas || [], eps: eps.map(e => ({ id: e.id, nome: e.nome, curto: e.curto, rotulo: e.rotulo, grupo: e.grupo, legs: (e.irmaos || []).filter(n => RX.legenda.test(n.nome)).map(n => ({ id: n.id, nome: n.nome })) })) }); return eps; };
  if (!fresco) {
    const c = await idb.get('capas', chave);
    if (c && c.eps) {
      const eps = c.eps.map(x => ({ ...x, titulo: t, no: nos.get(x.id) || novoNo(t.fonte, x.nome, false, x.id, x.id), irmaos: x.legs.map(l => nos.get(l.id) || novoNo(t.fonte, l.nome, false, l.id, l.id)) }));
      eps.pastas = c.pastas || [];
      epsMem.set(t.id, eps);
      if (Date.now() - c.quando > 10 * 60e3) episodiosAoVivo(t).then(guardar).catch(() => {});
      return eps;
    }
  }
  return guardar(await episodiosAoVivo(t));
}
// legendas: "Nome.srt", "Nome.pt-BR.srt", "Nome.en.vtt" ao lado de "Nome.mp4"
function legendasDe(ep) {
  const base = semAcento(semExt(ep.nome));
  return (ep.irmaos || []).filter(n => !n.pasta && RX.legenda.test(n.nome) && semAcento(n.nome).startsWith(base)).map(n => {
    const meio = semExt(n.nome).slice(semExt(ep.nome).length).replace(/^[.\s_-]+/, '');
    return { no: n, rotulo: meio || 'Legenda', idioma: (/^[a-z]{2}(-[a-z]{2})?$/i.test(meio) ? meio : 'pt') };
  });
}
function srtParaVtt(txt) {
  return 'WEBVTT\n\n' + txt.replace(/\r/g, '').replace(/^\uFEFF/, '').replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2').replace(/^\d+\n(?=\d{2}:\d{2})/gm, '');
}
async function urlLegenda(leg) {
  const buf = await (await obterBlob(leg.no)).arrayBuffer();
  let txt = new TextDecoder('utf-8').decode(buf);
  if ((txt.match(/\uFFFD/g) || []).length > 3) txt = new TextDecoder('windows-1252').decode(buf);
  if (!/^\uFEFF?WEBVTT/.test(txt)) txt = srtParaVtt(txt);
  return URL.createObjectURL(new Blob([txt], { type: 'text/vtt' }));
}
// endereço tocável: streaming pelo service worker (Drive) ou o próprio arquivo (pasta do aparelho)
async function srcVideo(no, baixarSeNaoDer) {
  const s = urlStream(no);
  if (s) return { src: s, temporario: false };
  if (no.fonte.tipo !== 'drive' || baixarSeNaoDer) return { src: URL.createObjectURL(await obterBlob(no)), temporario: true };
  return null;
}

// ---------- capas (cache no IndexedDB) ----------
// prioridade: poster/capa/cover/folder na pasta da obra > outra imagem > miniatura do Drive > quadro do próprio vídeo
const filaCapas = limitador(3);
const capasMem = new Map();
async function capaDe(t) {
  if (capasMem.has(t.id)) return capasMem.get(t.id);
  const p = (async () => {
    const c = await idb.get('capas', t.id);
    if (c instanceof Blob) return c;
    if (c === 'nada') return null;
    const b = await filaCapas(() => gerarCapa(t));
    await idb.set('capas', t.id, b || 'nada');
    return b;
  })().catch(e => { capasMem.delete(t.id); if (!e.login) console.warn('capa', t.nome, e); return null; });
  capasMem.set(t.id, p);
  return p;
}
async function gerarCapa(t) {
  let video = t.no.pasta ? null : t.no;
  if (t.no.pasta) {
    const filhos = await listar(t.no);
    const imgs = ordenar(filhos.filter(n => !n.pasta && RX.img.test(n.nome)));
    const img = imgs.find(n => CAPA_RX.test(n.nome)) || imgs[0];
    if (img) return reduzir(await obterBlob(img));
    video = (await episodios(t))[0];
    video = video && video.no;
  }
  return video ? miniatura(video) : null;
}
// miniatura de um vídeo: a que o Drive gera; senão um quadro do próprio vídeo
async function miniatura(video, largura = 480) {
  if (video.fonte.tipo === 'drive') {
    try {
      const f = await (await driveFetch(`${API}/files/${video.ref}?fields=thumbnailLink&supportsAllDrives=true`)).json();
      if (f.thumbnailLink) {
        const r = await fetch(f.thumbnailLink.replace(/=s\d+$/, '=s' + largura), { headers: { Authorization: 'Bearer ' + token.valor } });
        if (r.ok) return reduzir(await r.blob(), largura);
      }
    } catch (e) { if (e.login) throw e; }
  }
  const s = await srcVideo(video, false);
  if (!s) return null;
  try { return await quadroDoVideo(s.src); } finally { if (s.temporario) URL.revokeObjectURL(s.src); }
}
// capa de uma subpasta (temporada, módulo, curso): capa.jpg/poster.jpg dentro dela; senão a miniatura do 1º vídeo dela
const capasGrupoMem = new Map();
function capaGrupo(t, caminho) {
  const k = t.id + '|' + caminho;
  if (!capasGrupoMem.has(k)) capasGrupoMem.set(k, (async () => {
    const eps = await episodios(t);
    const pasta = (eps.pastas || []).find(p => p.grupo === caminho);
    const chave = 'g:' + (pasta ? pasta.id : k);
    const c = await idb.get('capas', chave);
    if (c instanceof Blob) return c;
    if (c === 'nada') return null;
    const b = await filaCapas(async () => {
      if (pasta && pasta.capa) return reduzir(await obterBlob(nos.get(pasta.capa) || novoNo(t.fonte, 'capa', false, pasta.capa, pasta.capa)), 360);
      const ep = eps.find(e => e.grupo === caminho) || eps.find(e => (e.grupo || '').startsWith(caminho + ' · '));
      return ep ? miniatura(ep.no, 360) : null;
    });
    await idb.set('capas', chave, b || 'nada');
    return b;
  })().catch(e => { capasGrupoMem.delete(k); if (!e.login) console.warn('capa do grupo', caminho, e); return null; }));
  return capasGrupoMem.get(k);
}
function quadroDoVideo(src) {
  return new Promise((ok, falha) => {
    const v = document.createElement('video');
    v.muted = true; v.preload = 'metadata'; v.playsInline = true;
    const limpar = () => { clearTimeout(espera); v.removeAttribute('src'); v.load(); };
    const espera = setTimeout(() => { limpar(); falha(new Error('o vídeo demorou para abrir')); }, 25000);
    v.onloadedmetadata = () => { v.currentTime = Math.min((v.duration || 10) * 0.12, 240); };
    v.onseeked = () => {
      const esc = Math.min(1, 480 / (v.videoWidth || 480));
      const c = document.createElement('canvas'); c.width = Math.round((v.videoWidth || 480) * esc); c.height = Math.round((v.videoHeight || 270) * esc);
      c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
      c.toBlob(b => { limpar(); b ? ok(b) : falha(new Error('quadro vazio')); }, 'image/jpeg', 0.8);
    };
    v.onerror = () => { limpar(); ok(null); }; // formato que o navegador não abre: fica sem capa
    v.src = src;
  });
}
async function reduzir(blob, largura = 480) {
  let fonte;
  try { fonte = await createImageBitmap(blob); }
  catch { fonte = await new Promise((ok, falha) => { const i = new Image(); i.onload = () => ok(i); i.onerror = falha; i.src = URL.createObjectURL(blob); }); }
  const w = fonte.width, h = fonte.height, esc = Math.min(1, largura / w);
  const c = document.createElement('canvas'); c.width = Math.round(w * esc); c.height = Math.round(h * esc);
  c.getContext('2d').drawImage(fonte, 0, 0, c.width, c.height);
  if (fonte.close) fonte.close(); else URL.revokeObjectURL(fonte.src);
  return new Promise(ok => c.toBlob(b => ok(b || blob), 'image/jpeg', 0.82));
}
// ---------- escolher pasta do Drive ----------
// aceita o link da pasta (drive.google.com/drive/folders/<id>, …?id=<id>, /u/1/folders/<id>) ou só o ID
function idDaPastaDrive(texto) {
  const t = (texto || '').trim();
  const m = /\/folders\/([-\w]{10,})/.exec(t) || /[?&]id=([-\w]{10,})/.exec(t) || /^([-\w]{10,})$/.exec(t);
  return m ? m[1] : null;
}
function escolherPastaDrive() {
  return new Promise(ok => {
    const dlg = $('#dlgDrive');
    const trilha = [{ id: 'root', nome: 'Meu Drive' }];
    // resolve na hora (não espera o evento 'close', que o navegador pode atrasar com a aba em segundo plano)
    let feito = false;
    const fim = r => { if (feito) return; feito = true; dlg.onclose = null; if (dlg.open) dlg.close(); ok(r); };
    async function mostrar() {
      const atual = trilha[trilha.length - 1];
      $('#drvTrilha').replaceChildren(...trilha.map((p, i) => el('button', { type: 'button', onclick: () => { trilha.length = i + 1; mostrar(); } }, p.nome)));
      $('#drvUsar').disabled = atual.id === 'compartilhados';
      const ul = $('#drvLista');
      ul.replaceChildren(el('li', {}, el('div', { class: 'abrir muted' }, 'Carregando…')));
      try {
        const q = atual.id === 'compartilhados'
          ? `sharedWithMe and mimeType = '${PASTA_MIME}' and trashed = false`
          : `'${atual.id}' in parents and mimeType = '${PASTA_MIME}' and trashed = false`;
        const pastas = ordenar((await listarDrive(q, 'id,name')).map(x => ({ id: x.id, nome: x.name })));
        if (atual.id === 'root') pastas.unshift({ id: 'compartilhados', nome: 'Compartilhados comigo', virtual: true });
        if (trilha[trilha.length - 1] !== atual) return;
        ul.replaceChildren(...pastas.map(p => el('li', {}, el('button', { class: 'abrir', type: 'button', onclick: () => { trilha.push(p); mostrar(); } },
          el('span', {}, p.virtual ? '👥' : '📁'), el('span', { class: 't' }, p.nome)))));
        if (!pastas.length) ul.replaceChildren(el('li', {}, el('div', { class: 'abrir muted' }, 'Sem subpastas. Use esta pasta ou volte.')));
      } catch (e) { ul.replaceChildren(el('li', {}, el('div', { class: 'abrir' }, e.message))); }
    }
    const msg = t => { $('#drvMsg').hidden = !t; $('#drvMsg').textContent = t || ''; };
    msg(''); $('#drvLink').value = '';
    $('#drvForm').onsubmit = async e => {
      e.preventDefault();
      const id = idDaPastaDrive($('#drvLink').value);
      if (!id) return msg('Não reconheci esse link. Copie o endereço da pasta no Google Drive (ex.: drive.google.com/drive/folders/…).');
      msg('Abrindo a pasta…');
      try {
        const f = await (await driveFetch(`${API}/files/${id}?fields=id,name,mimeType&supportsAllDrives=true`)).json();
        if (f.mimeType !== PASTA_MIME) return msg('Esse link é de um arquivo, não de uma pasta.');
        fim({ pastaId: f.id, nome: f.name });
      } catch (err) {
        msg(err.login ? err.message : 'Não consegui abrir essa pasta. Se ela é de outra conta, precisa estar compartilhada com a sua (ou com “qualquer pessoa com o link”).');
      }
    };
    $('#drvUsar').onclick = () => { const a = trilha[trilha.length - 1]; fim({ pastaId: a.id, nome: a.nome }); };
    $('#drvCancelar').onclick = () => fim(null);
    dlg.onclose = () => fim(null);
    dlg.showModal();
    mostrar();
  });
}
