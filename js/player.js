'use strict';
// ===================== player: vídeo, legendas, velocidade, pular abertura, próximo episódio =====================
const ICONE_ESTRELA = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z"/></svg>';
const ICONE_ESTRELA_VAZIA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z"/></svg>';
const VELOCIDADES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const P = { t: null, eps: [], idx: 0, gen: 0, video: null, modoAudio: false, inicio: 0, trocando: false, urls: [], capaUrl: null, ultimoSalvo: 0, contagem: null, ocultar: null };
const player = $('#player'), palco = $('#palco');
const enc = encodeURIComponent;
const rotaPlayer = (tid, epId, tempo) => `#/v/${enc(tid)}/${enc(epId)}/${tempo ? Math.floor(tempo) : ''}`;
function assistir(tid, epId, tempo) { location.hash = rotaPlayer(tid, epId, tempo); }
const epAtual = () => P.eps[P.idx];

async function telaPlayer(tid, epId, tempo) {
  P.t = await obterTitulo(tid);
  P.eps = await episodios(P.t);
  P.idx = Math.max(0, P.eps.findIndex(e => e.id === epId));
  player.classList.add('aberto'); document.body.style.overflow = 'hidden';
  await carregarEpisodio(tempo);
}
function destruirMidia() {
  if (P.video) {
    P.trocando = true;
    P.video.pause();
    P.video.removeAttribute('src');
    P.video.load();
    P.video = null;
  }
  if (P.capaUrl) { URL.revokeObjectURL(P.capaUrl); P.capaUrl = null; }
  palco.replaceChildren();
  if ('mediaSession' in navigator) {
    try { navigator.mediaSession.playbackState = 'none'; } catch {}
  }
}
function prepararTroca() {
  P.gen++;
  P.trocando = true;
  cancelarContagem();
  while (P.urls.length) URL.revokeObjectURL(P.urls.pop());
  palco.querySelectorAll('.fim-ep, .spinner-sobre, .centro').forEach(e => e.remove());
  $('#pPular').hidden = true;
}
function fecharPlayer() {
  if (P.video && !P.trocando) salvarTempo(true);
  P.gen++;
  cancelarContagem();
  while (P.urls.length) URL.revokeObjectURL(P.urls.pop());
  destruirMidia();
  $('#pPular').hidden = true;
  player.classList.remove('aberto', 'oculto'); document.body.style.overflow = '';
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  salvarEstado();
}
function criarMidia(soAudio) {
  const v = P.video = el(soAudio ? 'audio' : 'video', soAudio
    ? { controls: true, preload: 'metadata' }
    : { controls: true, playsinline: true, preload: 'metadata' });
  P.modoAudio = soAudio;
  v.addEventListener('loadedmetadata', () => {
    P.trocando = false;
    if (P.inicio > 3 && P.inicio < v.duration - 10) v.currentTime = P.inicio;
    P.inicio = 0;
    v.playbackRate = pref.velocidade;
    atualizarPosicaoMediaSession();
  });
  v.addEventListener('timeupdate', () => {
    if (P.trocando) return;
    if (Date.now() - P.ultimoSalvo > 5000) { salvarTempo(); atualizarPosicaoMediaSession(); }
    atualizarPular();
  });
  v.addEventListener('pause', () => {
    if (!P.trocando && v.readyState > 0) salvarTempo(true);
    mostrarBarras();
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'paused';
    atualizarPosicaoMediaSession();
  });
  v.addEventListener('play', () => {
    P.trocando = false;
    mostrarBarras();
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'playing';
    atualizarPosicaoMediaSession();
  });
  v.addEventListener('seeked', atualizarPosicaoMediaSession);
  v.addEventListener('ratechange', () => {
    $('#pVel').textContent = +v.playbackRate.toFixed(2) + 'x';
    atualizarPosicaoMediaSession();
  });
  v.addEventListener('ended', fimDoEpisodio);
  v.addEventListener('error', () => {
    if (!v.getAttribute('src')) return;
    erroPlayer(new Error('Não consegui tocar este vídeo. Se faz mais de uma hora que você entrou, entre de novo com o Google. Alguns formatos (.mkv com H.265, .avi) não tocam em todos os navegadores.'));
  });
  if (soAudio) {
    const capa = el('div', { class: 'capa', id: 'pAudioCapa' }, ICONE_CAT[categoriaDe(P.t)]);
    const box = el('div', { class: 'audio-palco' },
      capa,
      el('h3', { id: 'pAudioEp' }, ''),
      el('div', { class: 'sub', id: 'pAudioSub' }, ''),
      v);
    palco.replaceChildren(box);
  } else {
    palco.replaceChildren(v);
  }
  return v;
}
async function carregarCapaPlayer(ep, g) {
  try {
    const b = (ep.grupo && await capaGrupo(P.t, ep.grupo)) || await capaDe(P.t);
    if (!b || g !== P.gen) return;
    if (P.capaUrl) URL.revokeObjectURL(P.capaUrl);
    P.capaUrl = URL.createObjectURL(b);
    const c = $('#pAudioCapa');
    if (c) c.replaceChildren(el('img', { src: P.capaUrl, alt: '' }));
    mediaSession(ep);
  } catch {}
}
async function carregarEpisodio(tempo) {
  prepararTroca();
  const g = P.gen, ep = epAtual(), soAudio = !!pref.soAudio;
  $('#pTitulo').textContent = P.eps.length > 1 ? `${P.t.nome} · ${ep.rotulo}` : P.t.nome;
  $('#pAnt').disabled = P.idx === 0; $('#pProx').disabled = P.idx >= P.eps.length - 1;
  $('#pAnt').hidden = $('#pProx').hidden = P.eps.length < 2;
  $('#pVel').textContent = pref.velocidade + 'x';
  $('#pTela').hidden = soAudio;
  if (!P.video || P.modoAudio !== soAudio) {
    destruirMidia();
    palco.replaceChildren(el('div', { class: 'centro' }, el('div', { class: 'spinner' })));
  } else {
    palco.append(el('div', { class: 'spinner-sobre' }, el('div', { class: 'spinner' })));
  }
  mostrarBarras();
  try {
    if (tokenValido() && !urlStream(ep.no) && ep.no.fonte.tipo === 'drive') aviso('Baixando o vídeo inteiro antes de tocar (o streaming ainda não está ativo)…');
    const s = await srcVideo(ep.no, true);
    if (g !== P.gen) { if (s.temporario) URL.revokeObjectURL(s.src); return; }
    if (s.temporario) P.urls.push(s.src);
    const legs = soAudio ? [] : legendasDe(ep);
    const tracks = [];
    for (const [i, leg] of legs.entries()) {
      try {
        const u = await urlLegenda(leg); P.urls.push(u);
        tracks.push(el('track', { kind: 'subtitles', label: leg.rotulo, srclang: leg.idioma, src: u, default: i === 0 && pref.legenda ? '' : null }));
      } catch (e) { console.warn('legenda', leg.no.nome, e); }
    }
    if (g !== P.gen) return;
    const v = P.video || criarMidia(soAudio);
    palco.querySelectorAll('.spinner-sobre, .centro').forEach(e => e.remove());
    v.querySelectorAll('track').forEach(t => t.remove());
    for (const tr of tracks) v.append(tr);
    if (soAudio) {
      const epEl = $('#pAudioEp'), subEl = $('#pAudioSub');
      if (epEl) epEl.textContent = ep.rotulo;
      if (subEl) subEl.textContent = ep.grupo ? `${P.t.nome} · ${ep.grupo}` : P.t.nome;
    }
    const p = estado.titulos[P.t.id] || {};
    P.inicio = tempo != null && tempo !== '' ? Number(tempo) : (p.episodio === ep.id ? p.tempo : 0);
    P.trocando = true;
    v.src = s.src;
    v.playbackRate = pref.velocidade;
    v.play().catch(() => {});
    mediaSession(ep);
    carregarCapaPlayer(ep, g);
  } catch (e) { if (g === P.gen) erroPlayer(e); }
}
function erroPlayer(e) {
  const t = P.video && P.video.currentTime;
  destruirMidia();
  if (e && e.login) {
    palco.replaceChildren(el('div', { class: 'fim-ep' },
      el('p', {}, 'Sua sessão do Google expirou.'),
      el('button', { class: 'btn', onclick: async () => {
        if (await garantirTokenNoClique(P.t && P.t.fonte)) carregarEpisodio(t);
      } }, 'Reconectar e continuar')));
    return;
  }
  palco.replaceChildren(el('div', { class: 'fim-ep' }, el('p', {}, String(e && e.message || e)), el('button', { class: 'btn', onclick: async () => {
    if (P.t && P.t.fonte.tipo === 'drive' && !tokenValido()) {
      if (!(await garantirTokenNoClique(P.t.fonte))) return;
    }
    carregarEpisodio(t);
  } }, 'Tentar de novo')));
}
function salvarTempo(forcar) {
  const v = P.video;
  if (!v || !v.duration || !isFinite(v.duration) || (v.currentTime < 1 && !forcar)) return;
  P.ultimoSalvo = Date.now();
  registrarTempo(P.t, epAtual(), v.currentTime, v.duration);
  history.replaceState(null, '', rotaPlayer(P.t.id, epAtual().id, v.currentTime));
}
async function irEpisodio(delta, porClique = true) {
  const n = P.idx + delta;
  if (n < 0 || n >= P.eps.length) return;
  if (porClique && P.t && P.t.fonte.tipo === 'drive' && !tokenValido()) {
    if (!(await garantirTokenNoClique(P.t.fonte))) return;
  }
  if (P.video && !P.trocando) salvarTempo(true);
  P.idx = n;
  history.replaceState(null, '', rotaPlayer(P.t.id, epAtual().id, ''));
  carregarEpisodio(0);
}

// ---------- fim do episódio: marca como visto e conta 8 s para o próximo (ou passa direto em segundo plano) ----------
function fimDoEpisodio() {
  const v = P.video;
  registrarTempo(P.t, epAtual(), v.duration, v.duration);
  const prox = P.eps[P.idx + 1];
  if (!prox) { palco.append(el('div', { class: 'fim-ep sobre' }, el('p', {}, P.eps.length > 1 ? 'Você chegou ao último episódio.' : 'Fim.'), el('button', { class: 'btn sec', onclick: () => { location.hash = '#/t/' + enc(P.t.id); } }, 'Voltar'))); return; }
  if (!pref.autoProximo) { palco.append(el('div', { class: 'fim-ep sobre' }, el('button', { class: 'btn', onclick: () => irEpisodio(1) }, `Próximo: ${prox.rotulo}`))); return; }
  if (document.hidden) { irEpisodio(1, false); return; }
  let s = 8;
  const txt = el('p', {}, '');
  const caixa = el('div', { class: 'fim-ep sobre' }, txt,
    el('div', { class: 'acoes', style: 'justify-content:center' },
      el('button', { class: 'btn', onclick: () => irEpisodio(1) }, 'Assistir agora'),
      el('button', { class: 'btn sec', onclick: () => { cancelarContagem(); caixa.remove(); } }, 'Cancelar')));
  const tique = () => { txt.textContent = `${prox.rotulo} em ${s} s`; if (s-- <= 0) irEpisodio(1, false); };
  tique();
  P.contagem = setInterval(tique, 1000);
  palco.append(caixa);
}
function cancelarContagem() { clearInterval(P.contagem); P.contagem = null; }

// ---------- pular abertura: a obra guarda até onde vai a abertura ----------
function atualizarPular() {
  const v = P.video, p = estado.titulos[P.t.id] || {};
  $('#pPular').hidden = !(p.pular > 0 && v && v.currentTime > 1 && v.currentTime < p.pular - 2);
}
$('#pPular').onclick = () => { const p = estado.titulos[P.t.id] || {}; if (P.video && p.pular) P.video.currentTime = p.pular; $('#pPular').hidden = true; };
$('#pMarcarAbertura').onclick = () => {
  if (!P.video) return;
  const t = P.video.currentTime;
  if (t < 5) return aviso('Pare no fim da abertura e toque de novo.');
  definirPular(P.t, t);
  aviso(`Abertura até ${fmtTempo(t)}: nos próximos episódios aparece “Pular abertura”.`);
};

// ---------- barras, teclas e controles ----------
function mostrarBarras() {
  player.classList.remove('oculto');
  clearTimeout(P.ocultar);
  if (P.video && !P.video.paused && !P.modoAudio) P.ocultar = setTimeout(() => player.classList.add('oculto'), 3000);
}
player.addEventListener('mousemove', mostrarBarras);
player.addEventListener('touchstart', mostrarBarras, { passive: true });
function mudarVelocidade(d) {
  const i = VELOCIDADES.indexOf(pref.velocidade);
  pref.velocidade = d ? VELOCIDADES[Math.min(VELOCIDADES.length - 1, Math.max(0, (i < 0 ? 2 : i) + d))] : VELOCIDADES[((i < 0 ? 2 : i) + 1) % VELOCIDADES.length];
  salvarPref();
  if (P.video) P.video.playbackRate = pref.velocidade;
  $('#pVel').textContent = pref.velocidade + 'x';
  aviso(`Velocidade ${pref.velocidade}x`);
}
$('#pVel').onclick = () => mudarVelocidade(0);
$('#pFechar').onclick = () => { location.hash = '#/t/' + enc(P.t.id); };
$('#pAnt').onclick = () => irEpisodio(-1);
$('#pProx').onclick = () => irEpisodio(1);
$('#pTela').onclick = () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else player.requestFullscreen().catch(() => { if (P.video && P.video.webkitEnterFullscreen) P.video.webkitEnterFullscreen(); }); };
document.addEventListener('keydown', e => {
  if (!player.classList.contains('aberto') || e.target.closest('input, textarea')) return;
  const v = P.video;
  const k = e.key;
  if (k === 'Escape' && !document.fullscreenElement) return $('#pFechar').click();
  if (!v) return;
  if (k === ' ' || k === 'k') { e.preventDefault(); v.paused ? v.play() : v.pause(); }
  else if (k === 'ArrowRight' || k === 'l') { e.preventDefault(); v.currentTime = Math.min(v.duration || 0, v.currentTime + 10); }
  else if (k === 'ArrowLeft' || k === 'j') { e.preventDefault(); v.currentTime = Math.max(0, v.currentTime - 10); }
  else if (k === 'f' && !P.modoAudio) $('#pTela').click();
  else if (k === 'n' || k === 'N') irEpisodio(1);
  else if (k === 'p' || k === 'P') irEpisodio(-1);
  else if (k === '>') mudarVelocidade(1);
  else if (k === '<') mudarVelocidade(-1);
  else if (k === 's' && !$('#pPular').hidden) $('#pPular').click();
  else return;
  mostrarBarras();
});
// controles na tela de bloqueio / fones (Media Session)
function atualizarPosicaoMediaSession() {
  const v = P.video;
  if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState || !v || !v.duration || !isFinite(v.duration)) return;
  try {
    navigator.mediaSession.setPositionState({
      duration: v.duration,
      playbackRate: v.playbackRate || 1,
      position: Math.min(v.duration, Math.max(0, v.currentTime || 0)),
    });
  } catch {}
}
function mediaSession(ep) {
  if (!('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: ep.rotulo,
      artist: P.t.nome,
      album: ep.grupo || '',
      artwork: P.capaUrl ? [{ src: P.capaUrl }] : [],
    });
    navigator.mediaSession.setActionHandler('play', () => { if (P.video) P.video.play().catch(() => {}); });
    navigator.mediaSession.setActionHandler('pause', () => { if (P.video) P.video.pause(); });
    navigator.mediaSession.setActionHandler('seekto', d => {
      if (P.video && d.seekTime != null) { P.video.currentTime = d.seekTime; atualizarPosicaoMediaSession(); }
    });
    navigator.mediaSession.setActionHandler('seekforward', d => {
      if (P.video) { P.video.currentTime = Math.min(P.video.duration || 0, P.video.currentTime + (d.seekOffset || 10)); atualizarPosicaoMediaSession(); }
    });
    navigator.mediaSession.setActionHandler('seekbackward', d => {
      if (P.video) { P.video.currentTime = Math.max(0, P.video.currentTime - (d.seekOffset || 10)); atualizarPosicaoMediaSession(); }
    });
    navigator.mediaSession.setActionHandler('nexttrack', P.idx < P.eps.length - 1 ? () => irEpisodio(1, false) : null);
    navigator.mediaSession.setActionHandler('previoustrack', P.idx > 0 ? () => irEpisodio(-1, false) : null);
  } catch {}
}
