'use strict';
// ===================== telas: biblioteca, obra, configurações e rotas =====================
const conteudo = $('#conteudo');
const ICONE_X = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const ICONE_LAPIS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>';
const ICONE_CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const origemDe = t => (t.fonte.tipo === 'drive' ? '☁️ ' : '💻 ') + nomeFonte(t.fonte);
let rotaGen = 0, falhasEscaneamento = [], buscaTexto = '';

function topo(titulo, voltar) { $('#titulo').textContent = titulo; document.title = titulo; $('#voltar').hidden = !voltar; $('#btnAtualizar').hidden = !listaFontes().length; }
function carregando(msg) { conteudo.replaceChildren(el('div', { class: 'centro' }, el('div', {}, el('div', { class: 'spinner', style: 'margin:0 auto 12px' }), el('div', { class: 'muted' }, msg || 'Carregando…')))); }
async function entrarGoogle(botao) {
  if (botao) botao.disabled = true;
  try {
    await pedirToken(false);
    estadoCarregado = false; escaneado = false;
    await carregarEstado();
    rotear();
  } catch (e) { if (botao) botao.disabled = false; aviso('Não foi possível entrar: ' + e.message); }
}
function telaLogin(msg) {
  topo('Vídeos');
  conteudo.replaceChildren(el('div', { class: 'centro' }, el('div', {},
    el('div', { style: 'font-size:3rem' }, '🎬'),
    el('h2', {}, 'Seus vídeos'),
    el('p', { class: 'muted' }, msg || 'Séries, filmes, cursos e vídeos das suas pastas do Google Drive ou deste aparelho.'),
    el('div', { class: 'acoes', style: 'justify-content:center' },
      el('button', { class: 'btn', onclick: e => entrarGoogle(e.currentTarget) }, 'Entrar com Google'),
      el('button', { class: 'btn sec', onclick: async () => { if (await adicionarFonteLocal()) { escaneado = false; rotear(); } } }, 'Usar pasta deste aparelho')))));
}
function telaSemFontes() {
  topo('Vídeos');
  conteudo.replaceChildren(el('div', { class: 'centro' }, el('div', {},
    el('div', { style: 'font-size:3rem' }, '📁'),
    el('h2', {}, 'Escolha onde estão seus vídeos'),
    el('p', { class: 'muted' }, 'Uma pasta do Google Drive (pode colar o link) ou deste aparelho. Subpastas chamadas “Séries”, “Filmes”, “Cursos” ou “Vídeos” separam as categorias. Dá para usar várias.'),
    el('div', { class: 'acoes', style: 'justify-content:center' },
      el('button', { class: 'btn', onclick: () => adicionarFonteDrive().then(ok => { if (ok) { escaneado = false; rotear(); } }, e => aviso(e.message)) }, 'Pasta do Google Drive'),
      el('button', { class: 'btn sec', onclick: () => adicionarFonteLocal().then(ok => { if (ok) { escaneado = false; rotear(); } }) }, 'Pasta deste aparelho')))));
}
function telaErro(e) {
  if (e && e.login) return telaLogin('Sua sessão do Google expirou. Entre de novo para continuar.');
  conteudo.replaceChildren(el('div', { class: 'erro' }, String(e && e.message || e)), el('button', { class: 'btn sec', onclick: () => rotear(true) }, 'Tentar de novo'));
}
const capasUrl = new Map();
function observarCapas(raiz) {
  const io = new IntersectionObserver(ents => ents.forEach(async en => {
    if (!en.isIntersecting) return;
    io.unobserve(en.target);
    const id = en.target.dataset.id, t = titulos.get(id);
    if (!t) return;
    let u = capasUrl.get(id);
    if (!u) { const b = await capaDe(t); if (!b) return; u = URL.createObjectURL(b); capasUrl.set(id, u); }
    en.target.replaceChildren(el('img', { src: u, alt: '' }));
  }), { rootMargin: '300px' });
  raiz.querySelectorAll('.capa[data-id]').forEach(c => io.observe(c));
}

// ---------- biblioteca ----------
function cartao(t, p, cat, origem, extra) {
  const fr = fracaoProgresso(p);
  const fav = el('button', { class: 'fav-btn', 'aria-label': 'Favorito', 'aria-pressed': String(!!(p && p.favorito)), html: p && p.favorito ? ICONE_ESTRELA : ICONE_ESTRELA_VAZIA,
    onclick: e => { e.stopPropagation(); const f = alternarFavorito(t); e.currentTarget.setAttribute('aria-pressed', String(f)); e.currentTarget.innerHTML = f ? ICONE_ESTRELA : ICONE_ESTRELA_VAZIA; aviso(f ? 'Adicionado aos favoritos' : 'Removido dos favoritos'); } });
  const ir = async () => {
    if (t.fonte.tipo === 'drive' && !tokenValido()) {
      if (!(await garantirTokenNoClique(t.fonte))) return;
      carregarEstado().catch(() => {});
    }
    if (extra && extra.ir) extra.ir();
    else location.hash = '#/t/' + enc(t.id);
  };
  const sub = p && p.terminado ? el('div', { class: 'sub fim' }, '✓ Assistido') : el('div', { class: 'sub' }, textoProgresso(p) || 'Não iniciado');
  if (t.colecao && !origem) origem = '📁 ' + t.colecao;
  const card = el('div', { class: 'card', role: 'link', tabindex: '0', onclick: ir, onkeydown: e => { if (e.key === 'Enter') ir(); } },
    el('div', { class: 'capa', 'data-id': t.id }, el('span', { class: 'muted' }, ICONE_CAT[cat])),
    el('span', { class: 'cat' }, CATEGORIAS[cat]),
    fav,
    fr != null && !(p && p.terminado) ? el('div', { class: 'barra' }, el('i', { style: `width:${Math.min(100, fr * 100)}%` })) : null,
    el('div', { class: 'info' }, el('div', { class: 'nome' }, t.nome), origem ? el('div', { class: 'origem' }, origem) : null, sub));
  card._t = t;
  return card;
}
async function telaBiblioteca(forcar, g) {
  topo('Vídeos');
  if (!listaFontes().length) return tokenValido() ? telaSemFontes() : telaLogin();
  if (forcar || !escaneado) { carregando('Lendo suas pastas…'); falhasEscaneamento = await escanear(forcar); }
  if (g !== rotaGen) return;
  // obras de coleções ficam juntas e na ordem da coleção (módulo 01, 02...)
  const lista = [...titulos.values()].sort((a, b) => natural(a.colecao || '', b.colecao || '') || natural(a.nome, b.nome));
  const contagem = new Map();
  for (const t of lista) contagem.set(semAcento(t.nome), (contagem.get(semAcento(t.nome)) || 0) + 1);
  const origemSe = t => contagem.get(semAcento(t.nome)) > 1 ? origemDe(t) : null;
  const cats = new Map(lista.map(t => [t.id, categoriaDe(t)]));
  const frag = document.createDocumentFragment();

  const driveSemLogin = estado.fontes.length && !tokenValido();
  if (driveSemLogin) {
    const msgFaixa = lista.length
      ? 'Sessão do Google expirada — toque em qualquer vídeo ou em Reconectar.'
      : `Entre com o Google para ver ${estado.fontes.length === 1 ? 'a pasta' : 'as ' + estado.fontes.length + ' pastas'} do Drive.`;
    frag.append(el('div', { class: 'faixa' }, el('span', {}, msgFaixa), el('button', { class: 'btn', onclick: e => entrarGoogle(e.currentTarget) }, lista.length ? 'Reconectar' : 'Entrar')));
  }
  for (const x of fontesLocais.filter(y => !y.permitido)) {
    frag.append(el('div', { class: 'faixa' }, el('span', {}, `Permitir de novo o acesso à pasta “${nomeFonte(x.fonte)}”.`), el('button', { class: 'btn', onclick: async () => { if (await permitirLocal(x)) { escaneado = false; rotear(); } } }, 'Permitir')));
  }
  for (const f of falhasEscaneamento) if (!f.erro.login) frag.append(el('div', { class: 'erro' }, `${nomeFonte(f.fonte)}: ${f.erro.message}`));

  // continuar assistindo: até 12, do mais recente para o mais antigo, sem os marcados como assistidos
  const recentes = lista.map(t => [t, estado.titulos[t.id]]).filter(([, p]) => p && p.episodio && !p.terminado)
    .sort((a, b) => (b[1].assistido || 0) - (a[1].assistido || 0)).slice(0, 12);
  if (recentes.length) {
    frag.append(el('h3', { class: 'secao' }, 'Continuar assistindo'));
    frag.append(el('div', { class: 'linha' }, ...recentes.map(([t, p]) => cartao(t, p, cats.get(t.id), origemSe(t), { ir: () => assistir(t.id, p.episodio, p.tempo) }))));
  }

  const busca = el('input', { type: 'search', placeholder: 'Pesquisar pelo nome', value: buscaTexto, 'aria-label': 'Pesquisar pelo nome', enterkeyhint: 'search' });
  frag.append(el('div', { class: 'busca' }, el('span', { html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>' }), busca));
  const presentes = Object.keys(ROTULO_FILTRO).filter(c => [...cats.values()].includes(c));
  if (!['todos', 'favoritos', 'terminados'].includes(pref.filtro) && !presentes.includes(pref.filtro)) pref.filtro = 'todos';
  const filtros = [['todos', 'Todos'], ...presentes.map(c => [c, ROTULO_FILTRO[c]]), ['favoritos', '★ Favoritos'], ['terminados', '✓ Assistidos']];
  const chips = el('div', { class: 'chips', role: 'toolbar', 'aria-label': 'Filtrar' }, ...filtros.map(([v, rot]) => el('button', { class: 'chip', 'data-v': v, 'aria-pressed': String(pref.filtro === v) }, rot)));
  frag.append(chips);

  const grade = el('div', { class: 'grade' });
  const vazio = el('div', { class: 'centro', hidden: true }, el('p', { class: 'muted' }, ''));
  const cards = lista.map(t => cartao(t, estado.titulos[t.id], cats.get(t.id), origemSe(t)));
  grade.append(...cards);
  frag.append(grade, vazio);

  function aplicar() {
    const q = semAcento(buscaTexto.trim());
    let n = 0;
    for (const c of cards) {
      const t = c._t, p = estado.titulos[t.id] || {};
      const okBusca = !q || semAcento(t.nome).includes(q);
      const okFiltro = pref.filtro === 'todos' || (pref.filtro === 'favoritos' ? !!p.favorito : pref.filtro === 'terminados' ? !!p.terminado : cats.get(t.id) === pref.filtro);
      c.hidden = !(okBusca && okFiltro); if (!c.hidden) n++;
    }
    vazio.hidden = n > 0;
    vazio.firstChild.textContent = !lista.length
      ? (driveSemLogin ? 'Entre com o Google para ver os vídeos do Drive.' : 'Nenhum vídeo encontrado. Crie uma pasta por série, filme ou curso (temporadas e módulos em subpastas). Pastas chamadas “Séries”, “Filmes”, “Cursos” ou “Vídeos” separam as categorias.')
      : pref.filtro === 'favoritos' && !q ? 'Nenhum favorito ainda. Toque na ☆ para favoritar.'
      : pref.filtro === 'terminados' && !q ? 'Nada marcado como assistido. Na página da série ou filme, toque em “Marcar assistido”.' : 'Nada encontrado.';
    chips.querySelectorAll('.chip').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === pref.filtro)));
  }
  busca.addEventListener('input', () => { buscaTexto = busca.value; aplicar(); });
  chips.addEventListener('click', e => { const b = e.target.closest('.chip'); if (b) { pref.filtro = b.dataset.v; salvarPref(); aplicar(); } });
  aplicar();
  conteudo.replaceChildren(frag);
  observarCapas(conteudo);
}

// ---------- obra ----------
async function telaTitulo(id, g, forcar) {
  carregando('Carregando a lista…');
  const t = await obterTitulo(id);
  const eps = await episodios(t, forcar);
  if (g !== rotaGen) return;
  topo(t.nome, true);
  const p = estado.titulos[id] || { vistos: [] };
  const vistos = new Set(p.vistos || []);
  const cat = categoriaDe(t);
  const umSo = eps.length === 1;
  const atualIdx = eps.findIndex(e => e.id === p.episodio);
  // próximo: o episódio em andamento; se já foi visto, o seguinte; senão o primeiro não visto
  let proximo = atualIdx >= 0 ? (vistos.has(p.episodio) && eps[atualIdx + 1] ? eps[atualIdx + 1] : eps[atualIdx]) : (eps.find(e => !vistos.has(e.id)) || eps[0]);
  const tempoDe = e => e.id === p.episodio && !vistos.has(e.id) ? p.tempo : 0;

  const segCat = el('span', { class: 'seg', role: 'group', 'aria-label': 'Categoria' }, ...Object.entries(CATEGORIAS).map(([v, rot]) => el('button', { 'data-v': v, 'aria-pressed': String(cat === v) }, rot)));
  segCat.addEventListener('click', e => { const v = e.target.dataset.v; if (!v) return; definirCategoria(t, v); segCat.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === v))); aviso(`Categoria: ${CATEGORIAS[v]}`); });
  const fav = el('button', { class: 'btn-fav', 'aria-pressed': String(!!p.favorito), html: (p.favorito ? ICONE_ESTRELA : ICONE_ESTRELA_VAZIA) + '<span>Favorito</span>' });
  fav.onclick = () => { const f = alternarFavorito(t); fav.setAttribute('aria-pressed', String(f)); fav.innerHTML = (f ? ICONE_ESTRELA : ICONE_ESTRELA_VAZIA) + '<span>Favorito</span>'; };
  const rotuloFim = () => '<span>' + (p.terminado ? 'Assistido' : 'Marcar assistido') + '</span>';
  const fimBtn = el('button', { class: 'btn-fav ok', 'aria-pressed': String(!!p.terminado), html: ICONE_CHECK + rotuloFim() });
  fimBtn.onclick = () => { const f = alternarTerminado(t); p.terminado = f; fimBtn.setAttribute('aria-pressed', String(f)); fimBtn.innerHTML = ICONE_CHECK + rotuloFim(); aviso(f ? '✓ Marcado como assistido' : 'Desmarcado'); };

  const palavra = cat === 'curso' ? 'aulas' : cat === 'filme' ? 'partes' : 'episódios';
  const resumo = umSo ? (textoProgresso(p) || (cat === 'filme' ? 'Filme' : 'Vídeo')) : `${eps.length} ${palavra} · ${eps.filter(e => vistos.has(e.id)).length} assistidos`;
  const rotuloBotao = atualIdx >= 0 ? (p.terminado ? 'Assistir de novo' : 'Continuar') : 'Assistir';

  // pular abertura: até onde vai a abertura nesta série (0 = desligado)
  const pularTxt = () => p.pular ? `Abertura até ${fmtTempo(p.pular)}` : 'Pular abertura: desligado';
  const pularRot = el('span', {}, pularTxt());
  const pularCfg = el('div', { class: 'pular-cfg' }, el('span', {}, '⏭'), pularRot,
    el('button', { class: 'btn sec', style: 'padding:6px 12px', onclick: () => {
      const r = prompt('Até que tempo vai a abertura? (ex.: 1:30). Vazio desliga.\nDica: no player, toque em ⏯ no fim da abertura para marcar o tempo exato.', p.pular ? fmtTempo(p.pular) : '');
      if (r == null) return;
      const partes = r.trim().split(':').map(Number);
      const seg = r.trim() ? partes.reduce((a, b) => a * 60 + (b || 0), 0) : 0;
      if (Number.isNaN(seg)) return aviso('Use o formato 1:30');
      definirPular(t, seg); p.pular = seg; pularRot.textContent = pularTxt();
    } }, 'Alterar'));

  const assistirComLogin = async (epId, tempo) => {
    if (t.fonte.tipo === 'drive' && !tokenValido()) {
      if (!(await garantirTokenNoClique(t.fonte))) return;
    }
    assistir(id, epId, tempo);
  };
  const cab = el('div', { class: 'cab-titulo' },
    el('div', { class: 'capa', 'data-id': id }, ICONE_CAT[cat]),
    el('div', { style: 'min-width:0' },
      el('h2', {}, t.nome),
      el('div', { class: 'muted', style: 'font-size:.9rem' }, resumo),
      t.colecao ? el('div', { class: 'muted', style: 'font-size:.8rem' }, '📁 ' + t.colecao) : null,
      listaFontes().length > 1 ? el('div', { class: 'muted', style: 'font-size:.8rem' }, origemDe(t)) : null,
      el('div', { class: 'acoes' }, proximo ? el('button', { class: 'btn', onclick: () => assistirComLogin(proximo.id, tempoDe(proximo)) }, '▶ ' + rotuloBotao + (umSo ? '' : ` · ${proximo.curto}`)) : null, fav, fimBtn),
      el('div', { class: 'acoes' }, segCat),
      umSo ? null : pularCfg));
  const partes = [cab];
  if (!eps.length) partes.push(el('p', { class: 'muted' }, 'Esta pasta não tem vídeos que eu saiba abrir.'));

  if (!umSo && eps.length) {
    const itemEp = e => {
      const atual = e.id === p.episodio;
      const visto = vistos.has(e.id);
      const vis = el('button', { class: 'vis', 'aria-label': visto ? 'Desmarcar assistido' : 'Marcar assistido', 'aria-pressed': String(visto), html: ICONE_CHECK });
      const li = el('li', { class: (visto ? 'lido ' : '') + (atual ? 'atual' : '') },
        el('button', { class: 'abrir', onclick: () => assistirComLogin(e.id, tempoDe(e)) },
          el('span', { class: 't' }, e.curto,
            atual && p.duracao && !visto ? el('span', { class: 'sub-ep' }, `${fmtTempo(p.tempo)} de ${fmtTempo(p.duracao)}`) : null,
            atual && p.duracao && !visto ? el('div', { class: 'ep-prog' }, el('i', { style: `width:${Math.min(100, p.tempo / p.duracao * 100)}%` })) : null)),
        vis);
      vis.onclick = () => { const v = alternarVisto(t, e); vis.setAttribute('aria-pressed', String(v)); li.classList.toggle('lido', v); };
      return li;
    };
    // Pastas viram blocos com capa que abrem e fecham (temporada/módulo e, dentro, curso);
    // do 3º nível em diante, só subtítulos. Com muitas aulas, só fica aberto o caminho da aula atual.
    const segs = e => e.grupo ? e.grupo.split(' · ') : [];
    const atualSegs = atualIdx >= 0 ? segs(eps[atualIdx]) : segs(eps[0]);
    function nivelHtml(lista, nivel) {
      const saida = [];
      let ul = null, subAnterior = null;
      const blocos = [];
      for (const e of lista) {
        const seg = segs(e)[nivel];
        let b = blocos[blocos.length - 1];
        if (!b || b.seg !== seg) blocos.push(b = { seg, eps: [] });
        b.eps.push(e);
      }
      for (const b of blocos) {
        if (b.seg == null) { // aulas soltas neste nível
          ul = el('ul', { class: 'lista' }); saida.push(ul);
          b.eps.forEach(e => ul.append(itemEp(e)));
          continue;
        }
        const caminho = segs(b.eps[0]).slice(0, nivel + 1).join(' · ');
        if (nivel >= 2) { saida.push(el('h3', { class: 'secao' }, b.seg), ...nivelHtml(b.eps, nivel + 1)); continue; }
        const vistosN = b.eps.filter(e => vistos.has(e.id)).length;
        const noCaminho = atualSegs.slice(0, nivel + 1).join(' · ') === caminho;
        const aberto = lista.length <= 60 || noCaminho;
        const mini = el('span', { class: 'mini', 'data-grupo': caminho }, ICONE_CAT[cat]);
        saida.push(el('details', { class: 'grupo' + (nivel ? ' n2' : ''), open: aberto ? '' : null },
          el('summary', {}, mini, el('span', { class: 't' }, b.seg), el('span', { class: 'marca' }, `${vistosN}/${b.eps.length}`)),
          ...nivelHtml(b.eps, nivel + 1)));
      }
      return saida;
    }
    if (!eps.some(e => e.grupo)) partes.push(el('h3', { class: 'secao' }, cat === 'curso' ? 'Aulas' : 'Episódios'));
    partes.push(...nivelHtml(eps, 0));
  }
  conteudo.replaceChildren(...partes);
  observarCapas(conteudo);
  const io = new IntersectionObserver(ents => ents.forEach(async en => {
    if (!en.isIntersecting) return;
    io.unobserve(en.target);
    const b = await capaGrupo(t, en.target.dataset.grupo);
    if (b) en.target.replaceChildren(el('img', { src: URL.createObjectURL(b), alt: '' }));
  }), { rootMargin: '200px' });
  conteudo.querySelectorAll('.mini[data-grupo]').forEach(m => io.observe(m));
  const atualEl = conteudo.querySelector('.lista .atual');
  if (atualEl) atualEl.scrollIntoView({ block: 'center' });
}

// ---------- configurações e fontes ----------
let fontesMudaram = false;
function marcarSeg(id, v) { document.querySelectorAll(`#${id} button`).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === v))); }
function desenharFontes() {
  const ul = $('#cfgFontes');
  const SIT = { login: 'entre no Google', permissao: 'sem permissão', temp: 'só nesta sessão' };
  const itens = listaFontes().map(x => el('li', {},
    el('div', { class: 'abrir' }, el('span', {}, x.fonte.tipo === 'drive' ? '☁️' : '💻'), el('span', { class: 't' }, nomeFonte(x.fonte), x.fonte.apelido ? el('span', { class: 'muted', style: 'font-size:.8rem' }, ` · pasta ${x.fonte.nome}`) : null), SIT[x.situacao] ? el('span', { class: 'marca' }, SIT[x.situacao]) : null),
    x.situacao === 'permissao' ? el('button', { class: 'btn sec', style: 'padding:6px 12px', onclick: async () => { if (await permitirLocal(x.item)) { fontesMudaram = true; desenharFontes(); } } }, 'Permitir') : null,
    el('button', { class: 'icone-btn', 'aria-label': 'Dar um apelido a ' + nomeFonte(x.fonte), html: ICONE_LAPIS, onclick: async () => { const novo = prompt('Apelido desta fonte (deixe vazio para usar o nome da pasta):', x.fonte.apelido || ''); if (novo == null) return; await renomearFonte(x.fonte, novo); fontesMudaram = true; desenharFontes(); } }),
    el('button', { class: 'icone-btn', 'aria-label': 'Remover ' + nomeFonte(x.fonte), html: ICONE_X, onclick: async () => { if (!confirm(`Tirar “${nomeFonte(x.fonte)}” da lista? Os arquivos não são apagados.`)) return; await removerFonte(x.fonte); fontesMudaram = true; desenharFontes(); } }),
    opcoesFonte(x.fonte)));
  ul.replaceChildren(...(itens.length ? itens : [el('li', {}, el('div', { class: 'abrir muted' }, 'Nenhuma pasta ainda.'))]));
}
function opcoesFonte(fonte) {
  const f = fonteAtual(fonte);
  const cat = el('select', { 'aria-label': 'Categoria das obras desta fonte', onchange: async e => { await ajustarFonte(f, { categoria: e.target.value }); fontesMudaram = true; } },
    el('option', { value: '' }, 'Categoria: automática'), ...Object.entries(CATEGORIAS).map(([v, r]) => el('option', { value: v, selected: f.categoria === v ? '' : null }, 'Categoria: ' + r)));
  const modoAtual = f.modo || (f.colecoes ? 'colecoes' : '');
  const modo = el('select', { 'aria-label': 'Como organizar esta fonte', onchange: async e => { await ajustarFonte(f, { modo: e.target.value, colecoes: null }); fontesMudaram = true; } },
    ...[['', 'Cada subpasta é uma obra'], ['colecoes', 'Subpastas são coleções de obras'], ['unica', 'A pasta inteira é uma obra só']].map(([v, r]) => el('option', { value: v, selected: modoAtual === v ? '' : null }, r)));
  return el('div', { class: 'fonte-opc' }, cat, modo);
}
$('#btnConfig').onclick = () => {
  marcarSeg('segTema', pref.tema); marcarSeg('segAuto', pref.autoProximo ? 'sim' : 'nao'); marcarSeg('segLeg', pref.legenda ? 'sim' : 'nao'); marcarSeg('segAudio', pref.soAudio ? 'sim' : 'nao');
  $('#cfgSair').hidden = !tokenValido();
  const nota = $('#cfgLocalAviso');
  nota.hidden = false;
  nota.textContent = window.showDirectoryPicker
    ? 'Uma pasta deste aparelho só aparece neste navegador. Para ver no celular, use pastas do Google Drive.'
    : 'Neste navegador a pasta do aparelho vale só até fechar a página. No Chrome ou Edge do computador ela fica guardada.';
  fontesMudaram = false;
  desenharFontes();
  $('#dlgConfig').showModal();
};
$('#cfgAddDrive').onclick = async () => { try { if (await adicionarFonteDrive()) { fontesMudaram = true; desenharFontes(); } } catch (e) { aviso(e.message); } };
$('#cfgAddLocal').onclick = async () => { if (await adicionarFonteLocal()) { fontesMudaram = true; desenharFontes(); } };
$('#segTema').onclick = e => { const v = e.target.dataset.v; if (v) { pref.tema = v; salvarPref(); aplicarTema(); marcarSeg('segTema', v); } };
$('#segAuto').onclick = e => { const v = e.target.dataset.v; if (v) { pref.autoProximo = v === 'sim'; salvarPref(); marcarSeg('segAuto', v); } };
$('#segLeg').onclick = e => { const v = e.target.dataset.v; if (v) { pref.legenda = v === 'sim'; salvarPref(); marcarSeg('segLeg', v); } };
$('#segAudio').onclick = e => { const v = e.target.dataset.v; if (v) { pref.soAudio = v === 'sim'; salvarPref(); marcarSeg('segAudio', v); } };
function fecharConfig() { $('#dlgConfig').close(); if (fontesMudaram) { fontesMudaram = false; escaneado = false; rotear(); } }
$('#dlgConfig').addEventListener('close', () => { if (fontesMudaram) { fontesMudaram = false; escaneado = false; rotear(); } });
$('#cfgOk').onclick = fecharConfig;
$('#cfgSair').onclick = () => {
  salvarEstado();
  try { if (token) google.accounts.oauth2.revoke(token.valor); } catch {}
  token = null; ls.del('token'); ls.del('login_email'); estadoCarregado = false; fontesMudaram = true;
  fecharConfig();
};
$('#voltar').onclick = () => { location.hash = '#/'; };
// ↻: relê as pastas e refaz capas e listas guardadas (para pegar capa.jpg nova, aulas novas etc.)
$('#btnAtualizar').onclick = async () => {
  if (estado.fontes.length && !tokenValido()) {
    if (!(await garantirTokenNoClique())) return;
    await carregarEstado().catch(() => {});
  }
  await idb.limpar('capas');
  capasMem.clear(); capasGrupoMem.clear(); epsMem.clear();
  for (const u of capasUrl.values()) URL.revokeObjectURL(u);
  capasUrl.clear();
  rotear(true);
};

// ---------- rotas: #/  #/t/<obra>  #/v/<obra>/<episódio>/<segundos> ----------
let iniciado = false;
async function iniciar() {
  await carregarFontesLocais();
  if (tokenValido()) {
    if (!ls.get('login_email')) salvarEmailUsuario();
    try { await carregarEstado(); } catch (e) { if (!e.login) console.warn(e); }
  }
  iniciado = true;
}
async function rotear(forcar) {
  const g = ++rotaGen;
  const partes = location.hash.replace(/^#\/?/, '').split('/').map(s => { try { return decodeURIComponent(s); } catch { return s; } });
  if (partes[0] !== 'v' && player.classList.contains('aberto')) fecharPlayer();
  try {
    if (!iniciado) { carregando('Abrindo seus vídeos…'); await iniciar(); }
    if (forcar && partes[0] !== '') { falhasEscaneamento = await escanear(true); }
    if (partes[0] === 't' && partes[1]) return await telaTitulo(partes[1], g, forcar);
    if (partes[0] === 'v' && partes[1]) return await telaPlayer(partes[1], partes[2], partes[3]);
    return await telaBiblioteca(forcar, g);
  } catch (e) { if (g === rotaGen) { if (player.classList.contains('aberto')) erroPlayer(e); else telaErro(e); } }
}
window.addEventListener('hashchange', () => rotear());
window.addEventListener('load', () => rotear());
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(() => notificarServiceWorkerToken()).catch(e => console.warn('service worker', e));
}
