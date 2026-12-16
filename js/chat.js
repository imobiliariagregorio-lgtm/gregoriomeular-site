// Chat do assistente virtual "André" — Gregório | Meu Lar Imóveis.
// Fala com a edge function site-chat (Supabase). Só pede nome e WhatsApp quando a pessoa quer conversar/falar com corretor.
(function () {
  'use strict';
  if (window.__mlChat) return; window.__mlChat = true;

  var API = 'https://yiyhspddvrypifxfzzdm.supabase.co/functions/v1/site-chat';
  var WA = '5541997883718';
  var WA_TXT = 'Olá! Vim pelo site da Gregório | Meu Lar e gostaria de atendimento.';
  var KEY = 'ml_chat_sessao';
  var $ = function (s, r) { return (r || document).querySelector(s); };

  var st = { sessao: null, ident: false, pendente: '', busy: false, estado: 'ia', ultimo: null, poll: null, aberto: false, montado: false };
  var el = {};

  function novaSessao() {
    var a = new Uint8Array(16); crypto.getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  function lerSessao() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function gravarSessao(s) { try { s ? localStorage.setItem(KEY, s) : localStorage.removeItem(KEY); } catch (e) {} }
  function waUrl(t) { return 'https://wa.me/' + WA + '?text=' + encodeURIComponent(t || WA_TXT); }
  function brl(v) { return Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }); }
  function slug(t) { return (t || 'imovel').toString().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'imovel'; }
  function mk(tag, cls, txt) { var n = document.createElement(tag); if (cls) n.className = cls; if (txt != null) n.textContent = txt; return n; }
  function scroll() { el.body.scrollTop = el.body.scrollHeight; }

  async function api(method, body, qs) {
    var ctl = new AbortController(); var t = setTimeout(function () { ctl.abort(); }, 45000);
    try {
      var r = await fetch(API + (qs || ''), method === 'POST'
        ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal }
        : { signal: ctl.signal });
      var j = await r.json().catch(function () { return {}; });
      return { ok: r.ok, status: r.status, j: j };
    } finally { clearTimeout(t); }
  }

  // ---------- UI ----------
  function montar() {
    if (st.montado) return; st.montado = true;
    var L = mk('button', 'mlc-launcher'); L.type = 'button'; L.setAttribute('aria-label', 'Abrir chat com o André, assistente virtual');
    L.innerHTML = '<span class="mlc-av"><img src="/assets/chat-icone.png" alt="" width="26" height="26"></span><span class="mlc-lt"><strong>Fale com o André</strong><small>Assistente virtual · online</small></span>';
    L.addEventListener('click', abrir);
    var P = mk('section', 'mlc-panel'); P.hidden = true; P.setAttribute('role', 'dialog'); P.setAttribute('aria-label', 'Chat com o André, assistente virtual');
    P.innerHTML =
      '<header class="mlc-head"><span class="mlc-av"><img src="/assets/chat-icone.png" alt="" width="26" height="26"></span>' +
      '<div class="mlc-ht"><strong>André</strong><small>Assistente virtual · online</small></div>' +
      '<button type="button" class="mlc-x" aria-label="Fechar chat">&times;</button></header>' +
      '<div class="mlc-body" aria-live="polite"></div>' +
      '<footer class="mlc-foot"><div class="mlc-row"><textarea rows="1" maxlength="1000" placeholder="Digite sua mensagem..." aria-label="Mensagem"></textarea>' +
      '<button type="button" class="mlc-send" aria-label="Enviar"><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M3 20.5v-6.8l9-1.7-9-1.7V3.5L22 12z"/></svg></button></div>' +
      '<a class="mlc-wa" target="_blank" rel="noopener">Continuar pelo WhatsApp (41) 99788-3718</a>' +
      '<p class="mlc-aviso">Assistente virtual com IA, não é uma pessoa: um corretor confirma valores e condições. <a href="/politica-de-privacidade" target="_blank" rel="noopener">Privacidade</a></p></footer>';
    document.body.appendChild(L); document.body.appendChild(P);
    el.launcher = L; el.panel = P; el.body = $('.mlc-body', P); el.input = $('textarea', P); el.send = $('.mlc-send', P); el.wa = $('.mlc-wa', P);
    el.wa.href = waUrl();
    $('.mlc-x', P).addEventListener('click', fechar);
    el.send.addEventListener('click', enviarDoInput);
    el.input.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); enviarDoInput(); } });
    el.input.addEventListener('input', function () { el.input.style.height = 'auto'; el.input.style.height = Math.min(el.input.scrollHeight, 96) + 'px'; });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && st.aberto) fechar(); });
  }

  function msg(de, texto) { var m = mk('div', 'mlc-m ' + (de === 'user' ? 'user' : 'bot'), texto); el.body.appendChild(m); scroll(); return m; }
  function chips(lista) {
    var w = mk('div', 'mlc-chips');
    lista.forEach(function (c) {
      var b;
      if (c.href) { b = mk('a', 'mlc-chip', c.t); b.href = c.href; if (c.href.indexOf('http') === 0) { b.target = '_blank'; b.rel = 'noopener'; } else if (c.fecha) b.addEventListener('click', fechar); }
      else { b = mk('button', 'mlc-chip', c.t); b.type = 'button'; b.addEventListener('click', function () { w.remove(); c.fn(); }); }
      w.appendChild(b);
    });
    el.body.appendChild(w); scroll(); return w;
  }
  function digitando(on) {
    var t = $('.mlc-typing', el.body);
    if (on && !t) { t = mk('div', 'mlc-typing'); t.innerHTML = '<i></i><i></i><i></i>'; t.setAttribute('aria-label', 'André está digitando'); el.body.appendChild(t); scroll(); }
    if (!on && t) t.remove();
  }
  function falhaWhats(texto) {
    msg('bot', texto || 'Não consegui responder agora. Fale com a gente pelo WhatsApp, é rápido:');
    chips([{ t: 'Abrir WhatsApp', href: waUrl() }]);
  }

  // ---------- cards de imóvel ----------
  function cardsImoveis(lista) {
    if (!lista || !lista.length) return;
    var w = mk('div', 'mlc-cards');
    lista.forEach(function (i) {
      var a = mk('a', 'mlc-card'); a.href = '/imovel/' + slug(i.titulo) + '-' + i.id; a.target = '_blank'; a.rel = 'noopener';
      var f = Array.isArray(i.fotos) && i.fotos.length ? i.fotos[0] : null;
      var ph = mk('div', 'ph'); if (f) ph.style.backgroundImage = 'url("' + String(f).replace(/"/g, '%22') + '")'; a.appendChild(ph);
      var tx = mk('div', 'tx'); tx.appendChild(mk('b', '', i.titulo || 'Imóvel'));
      tx.appendChild(mk('span', '', [i.bairro, i.cidade].filter(Boolean).join(', ')));
      var loc = i.finalidade === 'locacao';
      var v = loc ? i.valor_locacao : i.valor_venda;
      if (v) tx.appendChild(mk('em', '', (loc ? '' : (i.situacao === 'lancamento' ? 'a partir de ' : '')) + brl(v) + (loc ? '/mês' : '')));
      a.appendChild(tx); w.appendChild(a);
    });
    el.body.appendChild(w); scroll();
  }
  async function buscarDestaques(fin) {
    if (typeof supabase === 'undefined' || !supabase.from) return [];
    var q = supabase.from('imoveis').select('id,codigo,titulo,finalidade,situacao,bairro,cidade,valor_venda,valor_locacao,fotos')
      .eq('publicado', true).eq('status', 'disponivel').order('criado_em', { ascending: false }).limit(4);
    q = fin === 'locacao' ? q.in('finalidade', ['locacao', 'venda_locacao']) : q.in('finalidade', ['venda', 'venda_locacao']);
    var r = await q; return r.data || [];
  }
  async function cardsPorCodigo(texto) {
    var cod = (texto.match(/\b(?:VEN|LOC)-\d{3}\b/g) || []).filter(function (c, i, a) { return a.indexOf(c) === i; }).slice(0, 4);
    if (!cod.length || typeof supabase === 'undefined') return;
    var r = await supabase.from('imoveis').select('id,codigo,titulo,finalidade,situacao,bairro,cidade,valor_venda,valor_locacao,fotos')
      .eq('publicado', true).eq('status', 'disponivel').in('codigo', cod);
    cardsImoveis(r.data);
  }

  // ---------- fluxo anônimo (sem criar lead) ----------
  function boasVindas() {
    msg('bot', 'Oi! Eu sou o André, assistente virtual da Gregório | Meu Lar. Posso te mostrar imóveis ou chamar um corretor. Como posso ajudar?');
    menu();
  }
  function menu() {
    chips([
      { t: 'Quero comprar um imóvel', fn: function () { msg('user', 'Quero comprar um imóvel'); mostrar('venda'); } },
      { t: 'Quero alugar', fn: function () { msg('user', 'Quero alugar'); mostrar('locacao'); } },
      { t: 'Quero colocar meu imóvel para locação', fn: function () { captar('locacao'); } },
      { t: 'Quero vender meu imóvel', fn: function () { captar('venda'); } },
      { t: 'Simular um financiamento', fn: function () {
          msg('user', 'Simular um financiamento');
          msg('bot', 'Use o simulador do site para ter uma ideia da parcela. É só uma estimativa: um corretor confirma valores e condições.');
          chips([{ t: 'Abrir simulador', href: '#simulador', fecha: true }, { t: 'Falar com um corretor', fn: pedirDados.bind(null, 'Quero simular um financiamento') }]);
        } },
      { t: 'Falar com um corretor', fn: function () { msg('user', 'Falar com um corretor'); pedirDados('Quero falar com um corretor'); } }
    ]);
  }
  async function mostrar(fin) {
    digitando(true);
    var l = []; try { l = await buscarDestaques(fin); } catch (e) {}
    digitando(false);
    if (l.length) { msg('bot', fin === 'locacao' ? 'Alguns imóveis para alugar disponíveis agora:' : 'Alguns imóveis à venda disponíveis agora:'); cardsImoveis(l); }
    else msg('bot', 'Não consegui carregar os imóveis agora, mas posso te ajudar por aqui.');
    chips([
      { t: 'Ver todos no site', href: '#imoveis', fecha: true },
      { t: 'Conversar sobre o que procuro', fn: pedirDados.bind(null, fin === 'locacao' ? 'Quero alugar um imóvel' : 'Quero comprar um imóvel') }
    ]);
  }

  function captar(tipo) {
    var loc = tipo === 'locacao';
    msg('user', loc ? 'Quero colocar meu imóvel para locação' : 'Quero vender meu imóvel');
    msg('bot', 'Que bom! Eu faço o primeiro atendimento e um corretor da equipe continua com você. Para registrar, preciso do seu nome e WhatsApp. Valores, prazos e avaliação do imóvel quem confirma é o corretor.');
    st.captacao = true;
    pedirDados(loc ? 'Quero colocar meu imóvel para locação. Sou proprietário e quero anunciar o meu imóvel para alugar.' : 'Quero vender meu imóvel. Sou proprietário e quero anunciar o meu imóvel para venda.', true);
  }
  function pedirDados(primeira, semIntro) {
    st.pendente = primeira || st.pendente;
    if (el.body.querySelector('.mlc-form')) return;
    if (!semIntro) st.captacao = false;
    if (!semIntro) msg('bot', 'Para o André continuar a conversa e um corretor poder te acompanhar, me diga seu nome e WhatsApp.');
    var f = mk('form', 'mlc-form'); f.noValidate = true;
    f.innerHTML = '<label>Seu nome<input name="nome" autocomplete="name" maxlength="80" required></label>' +
      '<label>WhatsApp com DDD<input name="telefone" type="tel" inputmode="tel" autocomplete="tel" placeholder="(41) 99999-9999" maxlength="20" required></label>' +
      (st.captacao ? '<label>Como prefere ser contatado?<select name="pref"><option value="">Tanto faz</option><option value="WhatsApp">WhatsApp</option><option value="ligação">Ligação</option></select></label>' : '') +
      '<input class="hp" name="site" tabindex="-1" autocomplete="off" aria-hidden="true">' +
      '<p class="lgpd">Usamos seu nome e telefone só para atendimento sobre imóveis, conforme a <a href="/politica-de-privacidade" target="_blank" rel="noopener">Política de Privacidade</a>. Ao continuar, você concorda com esse uso.</p>' +
      '<p class="mlc-err" role="alert" hidden></p><button class="mlc-btn" type="submit">Continuar</button>';
    f.addEventListener('submit', function (e) { e.preventDefault(); iniciar(f); });
    el.body.appendChild(f); scroll(); f.nome.focus({ preventScroll: true });
  }
  async function iniciar(f) {
    var err = $('.mlc-err', f), btn = $('.mlc-btn', f);
    var nome = f.nome.value.trim(), tel = f.telefone.value.replace(/\D/g, '');
    if (nome.length < 2) { err.textContent = 'Informe seu nome.'; err.hidden = false; return; }
    if (tel.length < 10 || tel.length > 13) { err.textContent = 'Informe o WhatsApp com DDD, ex.: (41) 99999-9999.'; err.hidden = false; return; }
    err.hidden = true; btn.disabled = true; btn.textContent = 'Conectando...';
    if (!st.sessao) { st.sessao = novaSessao(); gravarSessao(st.sessao); }
    try {
      var r = await api('POST', { acao: 'iniciar', sessao: st.sessao, nome: nome, telefone: tel, pagina: location.host + location.pathname, site: f.site.value });
      if (!r.ok || !(r.j && r.j.ok)) { err.textContent = (r.j && r.j.erro) || 'Não foi possível iniciar agora. Tente pelo WhatsApp.'; err.hidden = false; btn.disabled = false; btn.textContent = 'Continuar'; return; }
    } catch (e) { err.textContent = 'Sem conexão com o chat agora. Tente pelo WhatsApp.'; err.hidden = false; btn.disabled = false; btn.textContent = 'Continuar'; return; }
    st.ident = true; f.remove();
    msg('bot', 'Prazer, ' + nome.split(' ')[0] + '! Já pode me contar o que você procura.');
    if (st.pendente) {
      var p = st.pendente; st.pendente = '';
      if (st.captacao && f.pref && f.pref.value) p += ' Prefiro ser contatado por ' + f.pref.value + '.';
      st.captacao = false; enviar(p, true);
    }
  }

  // ---------- conversa com a IA ----------
  function enviarDoInput() {
    var t = el.input.value.trim(); if (!t || st.busy) return;
    el.input.value = ''; el.input.style.height = 'auto';
    msg('user', t);
    if (!st.ident) { pedirDados(t); return; }
    enviar(t, true);
  }
  async function enviar(texto, jaMostrada) {
    if (!jaMostrada) msg('user', texto);
    st.busy = true; el.send.disabled = true; digitando(true);
    try {
      var r = await api('POST', { acao: 'enviar', sessao: st.sessao, texto: texto });
      digitando(false);
      if (r.status === 404 && r.j && r.j.reiniciar) { st.ident = false; st.sessao = null; gravarSessao(null); pedirDados(texto); return; }
      if (r.status === 429) { falhaWhats((r.j && r.j.erro) || 'Muitas mensagens por aqui. Continue pelo WhatsApp:'); return; }
      if (!r.ok) { falhaWhats(); return; }
      if (r.j.desligado) { falhaWhats('O chat está fora do ar agora. Fale com a gente pelo WhatsApp:'); return; }
      if (r.j.resposta) { msg('bot', r.j.resposta); cardsPorCodigo(r.j.resposta).catch(function () {}); }
      if (r.j.estado === 'corretor') { st.estado = 'corretor'; cartao(r.j.corretor); iniciarPolling(); }
    } catch (e) { digitando(false); falhaWhats(); }
    finally { st.busy = false; el.send.disabled = false; }
  }
  var cartaoMostrado = false;
  function cartao(c) {
    if (cartaoMostrado) return; cartaoMostrado = true;
    msg('bot', c && c.nome ? 'Um corretor assumiu a conversa: ' + c.nome + (c.creci ? ' (CRECI ' + c.creci + ')' : '') + '. Pode continuar escrevendo por aqui.' : 'Um corretor da equipe vai continuar o atendimento. Pode seguir escrevendo por aqui.');
  }
  function iniciarPolling() {
    if (st.poll) return;
    st.poll = setInterval(async function () {
      if (document.hidden || !st.sessao) return;
      try {
        var qs = '?acao=novas&sessao=' + st.sessao + (st.ultimo ? '&desde=' + encodeURIComponent(st.ultimo) : '');
        var r = await api('GET', null, qs);
        (r.j.mensagens || []).forEach(function (m) {
          st.ultimo = m.em;
          if (m.de === 'assistente' && !el.body.querySelector('[data-id="' + m.id + '"]')) { var n = msg('bot', m.texto); n.dataset.id = m.id; }
        });
      } catch (e) {}
    }, 7000);
  }

  // ---------- abrir/fechar ----------
  async function abrir() {
    montar(); st.aberto = true; el.panel.hidden = false; el.launcher.hidden = true;
    var a = $('#atendimento24h'); if (a) a.style.visibility = 'hidden';
    if (el.body.childElementCount) { el.input.focus({ preventScroll: true }); return; }
    var s = lerSessao();
    if (s) {
      try {
        var r = await api('GET', null, '?acao=historico&sessao=' + s);
        if (r.ok && r.j.existe && (r.j.mensagens || []).length) {
          st.sessao = s; st.ident = true; st.estado = r.j.estado;
          r.j.mensagens.forEach(function (m) { var n = msg(m.de === 'visitante' ? 'user' : 'bot', m.texto); n.dataset.id = m.id; st.ultimo = m.em; });
          msg('bot', 'Que bom te ver de novo! Como posso continuar te ajudando?');
          if (r.j.estado === 'corretor') { cartaoMostrado = true; iniciarPolling(); }
          return;
        }
      } catch (e) {}
      gravarSessao(null);
    }
    boasVindas();
  }
  function fechar() {
    st.aberto = false; el.panel.hidden = true; el.launcher.hidden = false;
    var a = $('#atendimento24h'); if (a) a.style.visibility = '';
  }

  function start() { montar(); }
  if ('requestIdleCallback' in window) requestIdleCallback(start, { timeout: 2500 }); else setTimeout(start, 1200);
  window.mlChatAbrir = abrir;
})();
