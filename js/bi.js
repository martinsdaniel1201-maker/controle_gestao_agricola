/* ══════════════════════════════════════════════════════════════════════
   PAINEL BI — "Controles e Acompanhamentos" dentro do app  (tela de TESTE)

   Espelho das 5 abas do Power BI: O.S · LIBERAÇÃO · DIÁRIAS · OPERADORES · EQUIPAMENTOS.
   Arquivo independente: não altera nenhuma tela existente do app. Para tirar
   do app basta remover o card do hub, a <section id="central_bi"> e este arquivo
   (+ css/bi.css). Usa só o que o app já tem: _sbClient (Supabase), Chart.js,
   escapeHtml / emptyStateHTML / showToast e as variáveis de tema do style.css.

   Dados (todos agregados no servidor — a tela nunca baixa histórico bruto):
     O.S. e Liberação ... RPC bi_os_painel()          ~1,2 mil linhas + ~1,6 mil operações
     Diárias ............. RPC diarias_periodo(de,ate) ~80 linhas por consulta
     Operadores/Equip. ... RPC apont_resumo(de,ate)    1 linha por equipamento (~650)
   Script de criação das tabelas/funções: 01_supabase_novas_tabelas.sql
══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const BI = (window.BI = {});
  BI.tabs = {};
  BI.aba = 'os';

  // ── utilitários ────────────────────────────────────────────────────────
  const $ = id => document.getElementById(id);
  BI.$ = $;
  BI.esc = s => {
    s = s == null ? '' : String(s);
    return (typeof escapeHtml === 'function') ? escapeHtml(s)
      : s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  };
  BI.num = (v, d = 0) => (Number(v) || 0).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
  BI.n0 = v => BI.num(v, 0);
  BI.br = iso => { if (!iso) return '—'; const [a, m, d] = String(iso).slice(0, 10).split('-'); return `${d}/${m}/${a}`; };
  BI.brc = iso => { if (!iso) return '—'; const [, m, d] = String(iso).slice(0, 10).split('-'); return `${d}/${m}`; };
  BI.diasEntre = (de, ate) => Math.round((new Date(ate + 'T00:00:00') - new Date(de + 'T00:00:00')) / 86400000) + 1;
  BI.isoHoje = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  BI.dark = () => document.body.classList.contains('dark-mode');
  BI.vazio = (icon, title, msg) => (typeof emptyStateHTML === 'function')
    ? emptyStateHTML({ icon, title, msg })
    : `<div class="bi-vazio"><i class="fas ${icon}"></i><b>${BI.esc(title)}</b><span>${BI.esc(msg)}</span></div>`;
  BI.toast = (msg, tipo) => { if (typeof showToast === 'function') showToast(msg, tipo || 'info', 3200); };
  BI.ORDEM_UNID = ['MOC', 'DES', 'IAC', 'PAS'];            // ordem do slicer "Unidade" do BI
  BI.ordemUnid = (a, b) => {
    const ia = BI.ORDEM_UNID.indexOf(a), ib = BI.ORDEM_UNID.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || String(a).localeCompare(String(b));
  };
  BI.semAcento = s => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  // Chips (um valor selecionado). opcoes = [{v, l}]; fn = nome da função global (string) que recebe o valor.
  BI.chips = (opcoes, sel, fn) => opcoes.map(o =>
    `<button type="button" class="bi-chip${String(sel) === String(o.v) ? ' on' : ''}" data-v="${BI.esc(o.v)}" onclick="${fn}(this.dataset.v)">${o.dot ? `<i class="bi-dot" style="background:${o.dot}"></i>` : ''}${BI.esc(o.l)}</button>`).join('');

  // ── bloco de filtros recolhível (no celular começa fechado; lembra se foi aberto) ──
  BI._fo = {};
  BI.fdet = (id, inner) => `<details class="bi-fdet" id="${id}" ${(BI._fo[id] != null ? BI._fo[id] : window.innerWidth >= 760) ? 'open' : ''} ontoggle="BI._fo['${id}']=this.open">
      <summary><i class="fas fa-sliders"></i><span class="bi-fdet-t">Filtros</span><em id="${id}-s"></em><i class="fas fa-chevron-down bi-fdet-c"></i></summary>
      <div class="bi-filtros">${inner}</div></details>`;
  BI.fdetTxt = (id, txt) => { const e = BI.$(id + '-s'); if (e) e.textContent = txt; };

  // ── multi-seleção (equivalente ao slicer de lista do BI) ────────────────
  BI._ms = {};
  BI.msHtml = (id, rotulo, opcoes, sel, cb) => {
    BI._ms[id] = { opcoes: opcoes.slice(), sel: sel.slice(), cb, rotulo };
    return `<details class="bi-ms" id="${id}"><summary><span class="bi-ms-rot">${BI.esc(rotulo)}</span><span class="bi-ms-val" id="${id}-val"></span><i class="fas fa-chevron-down"></i></summary>
      <div class="bi-ms-pop"><input type="search" class="bi-ms-busca" placeholder="Buscar..." oninput="BI.msBusca('${id}', this.value)" autocomplete="off">
      <div class="bi-ms-lista" id="${id}-lista"></div>
      <div class="bi-ms-acoes"><button type="button" onclick="BI.msLimpar('${id}')">Limpar seleção</button></div></div></details>`;
  };
  BI.msPintar = (id, termo) => {
    const m = BI._ms[id]; if (!m) return;
    const t = BI.semAcento(termo || '');
    const lista = $(id + '-lista'), val = $(id + '-val');
    if (lista) lista.innerHTML = m.opcoes.map((o, i) => ({ o, i })).filter(x => !t || BI.semAcento(x.o).includes(t))
      .map(x => `<label class="bi-ms-op"><input type="checkbox" ${m.sel.includes(x.o) ? 'checked' : ''} onchange="BI.msToggle('${id}', ${x.i})"><span>${BI.esc(x.o)}</span></label>`).join('')
      || '<div class="bi-ms-nada">Nada encontrado</div>';
    if (val) val.textContent = m.sel.length === 0 ? 'Todos' : (m.sel.length === 1 ? m.sel[0] : `${m.sel.length} selecionados`);
    const d = $(id); if (d) d.classList.toggle('bi-ms-ativo', m.sel.length > 0);
  };
  BI.msToggle = (id, i) => {
    const m = BI._ms[id]; const v = m.opcoes[i]; const k = m.sel.indexOf(v);
    if (k >= 0) m.sel.splice(k, 1); else m.sel.push(v);
    BI.msPintar(id, $(id)?.querySelector('.bi-ms-busca')?.value);
    m.cb && m.cb(m.sel.slice());
  };
  BI.msLimpar = id => { const m = BI._ms[id]; m.sel = []; BI.msPintar(id, ''); const b = $(id)?.querySelector('.bi-ms-busca'); if (b) b.value = ''; m.cb && m.cb([]); };
  BI.msBusca = (id, q) => BI.msPintar(id, q);
  BI.msDefinir = (id, sel) => { if (BI._ms[id]) { BI._ms[id].sel = sel.slice(); BI.msPintar(id, ''); } };
  document.addEventListener('click', e => {
    document.querySelectorAll('details.bi-ms[open]').forEach(d => { if (!d.contains(e.target)) d.open = false; });
  });

  // ── gráficos (Chart.js que o app já carrega) ────────────────────────────
  BI._charts = {};
  BI.cores = () => BI.dark()
    ? { texto: '#B8C0D4', grade: 'rgba(255,255,255,.08)', fundo: '#1e1e1e' }
    : { texto: '#5B6478', grade: 'rgba(30,40,80,.08)', fundo: '#ffffff' };
  BI.chart = (canvasId, cfg) => {
    if (BI._charts[canvasId]) { try { BI._charts[canvasId].destroy(); } catch (e) { /* ok */ } delete BI._charts[canvasId]; }
    const el = $(canvasId);
    if (!el || typeof Chart === 'undefined') return null;
    BI._charts[canvasId] = new Chart(el.getContext('2d'), cfg);
    return BI._charts[canvasId];
  };

  // ── acesso ao Supabase ──────────────────────────────────────────────────
  BI.sb = () => (typeof _sbClient !== 'undefined' && _sbClient) ? _sbClient : null;
  BI.rpc = async (fn, args) => {
    const sb = BI.sb();
    if (!sb) throw new Error('Sem conexão com o Supabase.');
    const { data, error } = await sb.rpc(fn, args || {});
    if (error) throw error;
    return data;
  };
  BI.erroTela = (e, dica) => {
    console.error('[Painel BI]', e);
    return BI.vazio('fa-triangle-exclamation', 'Não consegui carregar',
      dica || 'Rode o script 01_supabase_novas_tabelas.sql no Supabase e confira se o sincronizador já enviou os dados.');
  };

  // ── casca da tela ───────────────────────────────────────────────────────
  const ABAS = [
    { k: 'os', l: 'O.S', i: 'fa-file-lines' },
    { k: 'lib', l: 'Liberação', i: 'fa-unlock-keyhole' },
    { k: 'dia', l: 'Diárias', i: 'fa-people-group' },
    { k: 'ope', l: 'Operadores', i: 'fa-user-gear' },
    { k: 'eqp', l: 'Equipamentos', i: 'fa-tractor' },
  ];
  BI.montar = () => {
    const root = $('bi-root');
    if (!root || root.dataset.pronto) return;
    root.dataset.pronto = '1';
    root.innerHTML = `
      <div class="bi-topo">
        <div class="bi-topo-txt"><b>Controles e Acompanhamentos</b><span id="bi-sub">espelho do Power BI · tela de teste</span></div>
        <button type="button" class="bi-btn-ic" id="bi-refresh" onclick="BI.atualizar()" aria-label="Atualizar"><i class="fas fa-rotate"></i></button>
      </div>
      <div class="bi-abas" role="tablist">${ABAS.map(a => `<button type="button" role="tab" class="bi-aba" data-k="${a.k}" onclick="BI.abrir('${a.k}')"><i class="fas ${a.i}"></i><span>${a.l}</span></button>`).join('')}</div>
      ${ABAS.map(a => `<div class="bi-pane" id="bi-pane-${a.k}" style="display:none"></div>`).join('')}`;
  };
  BI.abrir = k => {
    BI.aba = k;
    document.querySelectorAll('#bi-root .bi-aba').forEach(b => b.classList.toggle('on', b.dataset.k === k));
    ABAS.forEach(a => { const p = $('bi-pane-' + a.k); if (p) p.style.display = a.k === k ? '' : 'none'; });
    const t = BI.tabs[k];
    if (t && t.abrir) t.abrir().catch(e => { const p = $('bi-pane-' + k); if (p) p.innerHTML = BI.erroTela(e); });
    const bar = document.querySelector('#bi-root .bi-abas');
    const on = bar && bar.querySelector('.bi-aba.on');
    if (on && bar.scrollTo) bar.scrollTo({ left: on.offsetLeft - 12, behavior: 'smooth' });
  };
  BI.atualizar = async () => {
    const b = $('bi-refresh'); if (b) b.classList.add('girando');
    try { const t = BI.tabs[BI.aba]; if (t && t.atualizar) await t.atualizar(); }
    catch (e) { const p = $('bi-pane-' + BI.aba); if (p) p.innerHTML = BI.erroTela(e); }
    finally { if (b) b.classList.remove('girando'); }
  };
  BI.subtitulo = txt => { const s = $('bi-sub'); if (s) s.textContent = txt; };

  // Chamado pelo showTab() do app ao abrir a tela.
  window.biInit = () => { BI.montar(); BI.abrir(BI.aba || 'os'); };
})();
/* ══════════════ ABAS O.S e LIBERAÇÃO ══════════════
   BI "O.S":        O.S EM EXECUÇÃO (tabela) · OPERAÇÃO REALIZADA (tabela e pivot) · O.S x FUNCIONÁRIO (gráfico)
                    slicers: Empresa, Digitador, Status
   BI "LIBERAÇÃO":  LIBERAÇÃO EM EXECUÇÃO · FAZENDA TRABALHADA · OPERAÇÃO REALIZADA · LIBERAÇÃO x FUNCIONÁRIO
   STATUS_OS = mesma coluna calculada do BI:  0–7 dias "< 7" · 8–15 "> 7 e < 15" · > 15 "> 15" · negativo "PLANEJADO" */
(function () {
  'use strict';
  const BI = window.BI;

  const ST = [
    { k: '< 7', l: '< 7 dias', cor: '#2E7D32', cls: 'cosa-ok' },
    { k: '> 7 e < 15', l: '7 a 15 dias', cor: '#F9A825', cls: 'cosa-atencao' },
    { k: '> 15', l: '> 15 dias', cor: '#C62828', cls: 'cosa-critico' },
    { k: 'PLANEJADO', l: 'Planejado', cor: '#78909C', cls: 'cosa-neutro' },
  ];
  BI.STATUS = ST;
  const stInfo = k => ST.find(s => s.k === k) || ST[3];
  BI.statusDe = d => (d >= 0 && d <= 7) ? '< 7' : (d > 7 && d <= 15) ? '> 7 e < 15' : (d > 15) ? '> 15' : 'PLANEJADO';

  // ── dados: 1 chamada traz O.S., liberações e operações ──
  BI.painel = null; BI.painelTs = 0;
  BI.carregarPainel = async forcar => {
    if (!forcar && BI.painel && Date.now() - BI.painelTs < 120000) return BI.painel;
    const j = await BI.rpc('bi_os_painel');
    const mk = r => ({ layer: r.l, empresa: r.e || '—', os: r.o, tipo: r.t || '', dt: r.d || '', dig: r.g || '(sem digitador)',
      fzd: r.f, nfz: r.n || '', talhao: r.k, dias: Number(r.x) || 0, status: BI.statusDe(Number(r.x) || 0) });
    const ops = new Map();
    (j.oper || []).forEach(o => { if (!ops.has(o.l)) ops.set(o.l, []); ops.get(o.l).push({ o: o.o, n: o.n || '' }); });
    ops.forEach(a => a.sort((x, y) => (x.o || 0) - (y.o || 0)));
    BI.painel = { os: (j.os || []).map(mk), lib: (j.lib || []).map(mk), ops, at: j.at || '' };
    BI.painelTs = Date.now();
    if (BI.painel.at) {
      const d = new Date(BI.painel.at);
      if (!isNaN(d)) BI.subtitulo(`dados do Oracle de ${d.toLocaleDateString('pt-BR')} ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`);
    }
    return BI.painel;
  };

  // gráfico horizontal empilhado: funcionário × status (equivale ao clustered column do BI, que não cabe no celular)
  BI.graficoStatus = (canvasId, entidades, todos, limite) => {
    const por = new Map();
    entidades.forEach(e => { const o = por.get(e.dig) || { dig: e.dig, t: 0 }; o[e.status] = (o[e.status] || 0) + 1; o.t++; por.set(e.dig, o); });
    let lista = [...por.values()].sort((a, b) => b.t - a.t);
    const total = lista.length;
    if (!todos) lista = lista.slice(0, limite || 12);
    const c = BI.cores();
    const box = BI.$(canvasId + '-box');
    if (box) box.style.height = Math.max(160, lista.length * 30 + 56) + 'px';
    BI.chart(canvasId, {
      type: 'bar',
      data: { labels: lista.map(x => x.dig), datasets: ST.filter(s => lista.some(x => x[s.k])).map(s => ({ label: s.k, data: lista.map(x => x[s.k] || 0), backgroundColor: s.cor, borderRadius: 3, borderSkipped: false })) },
      options: { indexAxis: 'y', responsive: true, maintainAspectRatio: false, animation: { duration: 350 },
        plugins: { legend: { position: 'bottom', labels: { color: c.texto, boxWidth: 10, boxHeight: 10, font: { size: 11 } } } },
        scales: { x: { stacked: true, ticks: { color: c.texto, precision: 0 }, grid: { color: c.grade } }, y: { stacked: true, ticks: { color: c.texto, font: { size: 11 } }, grid: { display: false } } } },
    });
    return total;
  };

  const abreviaOps = (ops, n) => {
    if (!ops || !ops.length) return '<span class="bi-sem">sem operação lançada</span>';
    return ops.map(o => `<span class="bi-opchip"><b>${BI.esc(o.o)}</b>${BI.esc(o.n)}</span>`).join('');
  };

  // ── fábrica: gera a aba O.S ou a aba LIBERAÇÃO ──
  function criar(cfg) {
    const S = { emp: '', st: '', dig: [], q: '', lim: 40, todos: false };
    const T = { S };
    const pane = () => BI.$('bi-pane-' + cfg.k);
    const ref = 'BI.' + cfg.k;

    // O.S. = 1 linha por O.S. · Liberação = agrupa as linhas fazenda+talhão por liberação
    function entidades(painel) {
      if (cfg.k === 'os') return painel.os.map(r => Object.assign({}, r, { faz: [{ fzd: r.fzd, nome: r.nfz, talhoes: [] }] }));
      const m = new Map();
      painel.lib.forEach(r => {
        let e = m.get(r.layer);
        if (!e) { e = Object.assign({}, r, { faz: [] }); m.set(r.layer, e); }
        let f = e.faz.find(x => x.fzd === r.fzd);
        if (!f) { f = { fzd: r.fzd, nome: r.nfz, talhoes: [] }; e.faz.push(f); }
        if (r.talhao != null) f.talhoes.push(r.talhao);
      });
      m.forEach(e => { e.faz.sort((a, b) => (a.fzd || 0) - (b.fzd || 0)); e.faz.forEach(f => f.talhoes.sort((a, b) => a - b)); });
      return [...m.values()];
    }

    T.abrir = async () => {
      const p = pane();
      if (!p.dataset.pronto) p.innerHTML = BI.vazio('fa-spinner fa-spin', 'Carregando...', 'Buscando no Supabase.');
      const painel = await BI.carregarPainel(false);
      T.ents = entidades(painel); T.ops = painel.ops;
      if (!p.dataset.pronto) { p.dataset.pronto = '1'; T.montar(); }
      T.render();
    };
    T.atualizar = async () => {
      const painel = await BI.carregarPainel(true);
      T.ents = entidades(painel); T.ops = painel.ops;
      T.montar(); T.render(); BI.toast('Atualizado', 'success');
    };

    T.montar = () => {
      const emps = [...new Set(T.ents.map(e => e.empresa))].sort(BI.ordemUnid);
      const digs = [...new Set(T.ents.map(e => e.dig))].sort((a, b) => a.localeCompare(b));
      pane().innerHTML = BI.fdet('bi-' + cfg.k + '-fd', `
          <div class="bi-fl-l"><span>Empresa</span><div class="bi-chips">${BI.chips([{ v: '', l: 'Todas' }].concat(emps.map(e => ({ v: e, l: e }))), S.emp, ref + '.setEmp')}</div></div>
          <div class="bi-fl-l"><span>Status</span><div class="bi-chips" id="bi-${cfg.k}-st">${BI.chips([{ v: '', l: 'Todos' }].concat(ST.map(s => ({ v: s.k, l: s.k, dot: s.cor }))), S.st, ref + '.setSt')}</div></div>
          ${BI.msHtml('bi-' + cfg.k + '-dig', 'Digitador', digs, S.dig, sel => { S.dig = sel; S.lim = 40; T.render(); })}
          <input type="search" class="bi-busca" placeholder="${cfg.k === 'os' ? 'Buscar O.S., fazenda ou digitador...' : 'Buscar liberação, fazenda ou digitador...'}" value="${BI.esc(S.q)}" oninput="${ref}.busca(this.value)" autocomplete="off">`) + `<div id="bi-${cfg.k}-corpo"></div>`;
      T.resumo();
      BI.msPintar('bi-' + cfg.k + '-dig', '');
    };
    T.resumo = () => BI.fdetTxt('bi-' + cfg.k + '-fd', `${S.emp || 'Todas'} · ${S.st || 'Todos os status'}${S.dig.length ? ' · ' + S.dig.length + ' digitador(es)' : ''}${S.q ? ' · busca' : ''}`);
    T.setEmp = v => { S.emp = v; S.lim = 40; T.montar(); T.render(); };
    T.setSt = v => { S.st = (S.st === v ? '' : v); S.lim = 40; T.montar(); T.render(); };
    T.busca = v => { S.q = v; S.lim = 40; clearTimeout(T._t); T._t = setTimeout(T.render, 180); };
    T.mais = () => { S.lim += 40; T.render(); };
    T.todos = () => { S.todos = !S.todos; T.render(); };

    T.render = () => {
      const corpo = BI.$('bi-' + cfg.k + '-corpo'); if (!corpo) return;
      T.resumo();
      const q = BI.semAcento(S.q);
      const base = T.ents.filter(e => (!S.emp || e.empresa === S.emp) && (!S.dig.length || S.dig.includes(e.dig))
        && (!q || BI.semAcento([e.os, e.dig, e.empresa, e.tipo, e.faz.map(f => f.fzd + ' ' + f.nome).join(' ')].join(' ')).includes(q)));
      const rows = base.filter(e => !S.st || e.status === S.st).sort((a, b) => b.dias - a.dias || b.os - a.os);
      const cont = k => base.filter(e => e.status === k).length;

      // KPIs (tocar num status filtra, igual ao slicer)
      const kp = ST.filter(s => s.k !== 'PLANEJADO' || cont('PLANEJADO') > 0).map(s =>
        `<button type="button" class="cosa-kpi ${s.cls} bi-kpi-btn${S.st === s.k ? ' sel' : ''}" data-v="${BI.esc(s.k)}" onclick="${ref}.setSt(this.dataset.v)"><span class="cosa-kpi-val">${BI.n0(cont(s.k))}</span><span class="cosa-kpi-label">${s.l}</span></button>`).join('');
      let extra = '';
      if (cfg.k === 'lib') {
        const fz = new Set(); let tal = 0;
        base.forEach(e => e.faz.forEach(f => { fz.add(f.fzd); tal += f.talhoes.length; }));
        extra = `<div class="cosa-kpi"><span class="cosa-kpi-val">${BI.n0(fz.size)}</span><span class="cosa-kpi-label">Fazendas</span></div><div class="cosa-kpi"><span class="cosa-kpi-val">${BI.n0(tal)}</span><span class="cosa-kpi-label">Talhões</span></div>`;
      }

      // pivot "OPERAÇÃO REALIZADA": digitador → operação → O.S.
      const porDig = new Map();
      base.forEach(e => {
        const d = porDig.get(e.dig) || { dig: e.dig, n: 0, ops: new Map() }; d.n++;
        const ol = T.ops.get(e.layer) || [];
        (ol.length ? ol : [{ o: '', n: 'Sem operação lançada' }]).forEach(o => {
          const k = o.o + '|' + o.n; const x = d.ops.get(k) || { o: o.o, n: o.n, os: [] }; x.os.push(e.os); d.ops.set(k, x);
        });
        porDig.set(e.dig, d);
      });
      const pivot = [...porDig.values()].sort((a, b) => b.n - a.n).map(d => `
        <details class="bi-acc"><summary><span class="bi-acc-t">${BI.esc(d.dig)}</span><span class="bi-acc-n">${d.n} ${cfg.k === 'os' ? 'O.S.' : 'lib.'}</span><i class="fas fa-chevron-down"></i></summary>
          <div class="bi-acc-corpo">${[...d.ops.values()].sort((a, b) => b.os.length - a.os.length).map(x => `
            <div class="bi-op-linha"><span class="bi-op-nome">${x.o !== '' ? `<b>${BI.esc(x.o)}</b>` : ''}${BI.esc(x.n)}</span><span class="bi-op-qtd">${x.os.length}</span>
              <span class="bi-op-os">${x.os.slice(0, 10).map(BI.esc).join(' · ')}${x.os.length > 10 ? ` +${x.os.length - 10}` : ''}</span></div>`).join('')}</div>
        </details>`).join('');

      const mostrar = rows.slice(0, S.lim);
      const lista = mostrar.map(e => {
        const si = stInfo(e.status);
        const tal = e.faz.reduce((s, f) => s + f.talhoes.length, 0);
        const fazendas = cfg.k === 'os'
          ? `<div class="bi-card-l1">${BI.esc(e.fzd == null ? '—' : e.fzd)} · ${BI.esc(e.nfz || 'Sem fazenda')}</div>`
          : `<div class="bi-card-l1">${e.faz.length} ${e.faz.length === 1 ? 'fazenda' : 'fazendas'} · ${tal} ${tal === 1 ? 'talhão' : 'talhões'}</div>`;
        const detFaz = cfg.k === 'lib' ? `<details class="bi-det"><summary>Fazenda trabalhada</summary><div class="bi-det-c">${e.faz.map(f =>
          `<div class="bi-faz"><b>${BI.esc(f.fzd)}</b> ${BI.esc(f.nome)}<div class="bi-tal">${f.talhoes.map(t => `<span>${BI.esc(t)}</span>`).join('')}</div></div>`).join('')}</div></details>` : '';
        const ops = T.ops.get(e.layer);
        return `<div class="bi-card" style="--st:${si.cor}">
          <div class="bi-card-top"><b class="bi-os-n">${BI.esc(e.os)}</b><span class="bi-st"><i style="background:${si.cor}"></i>${e.dias} ${Math.abs(e.dias) === 1 ? 'dia' : 'dias'} · ${BI.esc(e.status)}</span></div>
          ${fazendas}
          <div class="bi-card-l2"><span><i class="fas fa-building"></i>${BI.esc(e.empresa)}</span>${e.tipo ? `<span><i class="fas fa-tag"></i>${BI.esc(e.tipo)}</span>` : ''}<span><i class="fas fa-user"></i>${BI.esc(e.dig)}</span><span><i class="fas fa-calendar"></i>${BI.br(e.dt)}</span></div>
          ${detFaz}
          <details class="bi-det"><summary>Operação realizada${ops ? ` (${ops.length})` : ''}</summary><div class="bi-det-c bi-ops">${abreviaOps(ops)}</div></details>
        </div>`;
      }).join('');

      corpo.innerHTML = `
        <div class="cosa-kpis bi-kpis">${kp}${extra}</div>
        <div class="bi-sec"><div class="bi-sec-h"><i class="fas fa-chart-column"></i><span>${cfg.k === 'os' ? 'O.S x FUNCIONÁRIO' : 'LIBERAÇÃO x FUNCIONÁRIO'}</span><button type="button" class="bi-mini" id="bi-${cfg.k}-vt" onclick="${ref}.todos()"></button></div>
          <div class="bi-chart" id="bi-${cfg.k}-cv-box"><canvas id="bi-${cfg.k}-cv"></canvas></div></div>
        <div class="bi-sec"><div class="bi-sec-h"><i class="fas fa-list-check"></i><span>${cfg.k === 'os' ? 'O.S EM EXECUÇÃO' : 'LIBERAÇÃO EM EXECUÇÃO'}</span><small>${BI.n0(rows.length)}</small></div>
          ${lista || BI.vazio('fa-circle-check', 'Nada por aqui', 'Nenhum registro com esses filtros.')}
          ${rows.length > mostrar.length ? `<button type="button" class="bi-mais" onclick="${ref}.mais()"><i class="fas fa-angles-down"></i> Mostrar mais (${rows.length - mostrar.length})</button>` : ''}</div>
        <div class="bi-sec"><div class="bi-sec-h"><i class="fas fa-gears"></i><span>OPERAÇÃO REALIZADA por digitador</span></div>${pivot || BI.vazio('fa-gears', 'Sem dados', 'Nenhuma operação para exibir.')}</div>`;

      const total = BI.graficoStatus(`bi-${cfg.k}-cv`, base, S.todos, 12);
      const bt = BI.$(`bi-${cfg.k}-vt`);
      if (bt) { bt.style.display = total > 12 ? '' : 'none'; bt.textContent = S.todos ? 'Ver top 12' : `Ver todos (${total})`; }
    };
    return T;
  }

  BI.os = criar({ k: 'os' });
  BI.lib = criar({ k: 'lib' });
  BI.tabs.os = BI.os;
  BI.tabs.lib = BI.lib;
})();
/* ══════════════ ABA DIÁRIAS ══════════════
   BI: slicer "Nº da semana" · pivot SEMANAL (Operação × Unidade) · pivot ACUMULADO até a semana
   QNT FUNC = contagem de linhas de rateio de funcionários (tabela diarias_dia).
   Semana = WEEKNUM(data, 1): a semana 1 contém 1º de janeiro e cada semana começa no DOMINGO. */
(function () {
  'use strict';
  const BI = window.BI;
  const S = { ano: 0, sem: 0, min: 1, max: 1, ultima: '', modo: 'semana', dados: { semana: [], acum: [] }, q: '', req: 0 };
  const T = { S };
  const pane = () => BI.$('bi-pane-dia');

  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const numSemana = s => { const d = new Date(s + 'T00:00:00'), j1 = new Date(d.getFullYear(), 0, 1); return Math.floor((Math.round((d - j1) / 86400000) + j1.getDay()) / 7) + 1; };
  const intervalo = (ano, n) => {
    const j1 = new Date(ano, 0, 1), ini = new Date(ano, 0, 1 - j1.getDay() + (n - 1) * 7), fim = new Date(ini); fim.setDate(fim.getDate() + 6);
    const lo = j1, hi = new Date(ano, 11, 31);
    return { de: iso(ini < lo ? lo : ini), ate: iso(fim > hi ? hi : fim), ini: iso(ini), fim: iso(fim) };
  };
  BI._numSemana = numSemana; BI._intervaloSemana = intervalo;   // usados nos testes

  T.abrir = async () => {
    const p = pane();
    if (p.dataset.pronto) return;
    p.innerHTML = BI.vazio('fa-spinner fa-spin', 'Carregando...', 'Buscando as diárias no Supabase.');
    const sb = BI.sb(); if (!sb) throw new Error('Sem conexão com o Supabase.');
    const [u, pr] = await Promise.all([
      sb.from('diarias_dia').select('data').order('data', { ascending: false }).limit(1),
      sb.from('diarias_dia').select('data').order('data', { ascending: true }).limit(1)]);
    if (u.error) throw u.error;
    if (!u.data || !u.data.length) { p.innerHTML = BI.vazio('fa-people-group', 'Sem diárias ainda', 'A tabela diarias_dia está vazia. Ligue SINCRONIZAR_DIARIAS no sincronizador ou importe o CSV.'); return; }
    S.ultima = String(u.data[0].data).slice(0, 10);
    const primeira = String(pr.data[0].data).slice(0, 10);
    S.ano = +S.ultima.slice(0, 4);
    S.max = numSemana(S.ultima);
    S.min = primeira.slice(0, 4) === String(S.ano) ? numSemana(primeira) : 1;
    if (!S.sem) S.sem = S.max;
    p.dataset.pronto = '1';
    let ops = '';
    for (let n = S.max; n >= S.min; n--) { const iv = intervalo(S.ano, n); ops += `<option value="${n}">Semana ${n} · ${BI.brc(iv.ini)} a ${BI.brc(iv.fim)}</option>`; }
    p.innerHTML = BI.fdet('bi-dia-fd', `
        <div class="bi-fl-l"><span>Nº da semana</span>
          <div class="bi-semana">
            <button type="button" class="bi-nav" id="bi-dia-prev" onclick="BI.dia.passo(-1)" aria-label="Semana anterior"><i class="fas fa-chevron-left"></i></button>
            <div class="bi-semana-box"><select id="bi-dia-sel" onchange="BI.dia.ir(this.value)" aria-label="Escolher semana">${ops}</select><small id="bi-dia-info"></small></div>
            <button type="button" class="bi-nav" id="bi-dia-next" onclick="BI.dia.passo(1)" aria-label="Próxima semana"><i class="fas fa-chevron-right"></i></button>
          </div></div>
        <div class="bi-fl-l"><span>Visão</span><div class="bi-chips" id="bi-dia-modo">${BI.chips([{ v: 'semana', l: 'Semanal' }, { v: 'acum', l: 'Acumulado até a semana' }], S.modo, 'BI.dia.modo')}</div></div>
        <input type="search" class="bi-busca" placeholder="Filtrar operação (código ou nome)..." oninput="BI.dia.busca(this.value)" autocomplete="off">`) + `<div id="bi-dia-corpo"></div>`;
    await T.carregar();
  };
  T.atualizar = async () => { const p = pane(); delete p.dataset.pronto; await T.abrir(); BI.toast('Atualizado', 'success'); };

  T.carregar = async () => {
    const req = ++S.req;
    const sel = BI.$('bi-dia-sel'); if (sel) sel.value = String(S.sem);
    const iv = intervalo(S.ano, S.sem);
    const [a, b] = await Promise.all([BI.rpc('diarias_periodo', { p_de: iv.de, p_ate: iv.ate }), BI.rpc('diarias_periodo', { p_de: `${S.ano}-01-01`, p_ate: iv.ate })]);
    if (req !== S.req) return;
    S.dados = { semana: a || [], acum: b || [] };
    T.render();
  };
  T.passo = d => { const n = S.sem + d; if (n < S.min || n > S.max) return; S.sem = n; T.carregar().catch(e => BI.toast('Falha ao carregar a semana', 'error')); };
  T.ir = v => { S.sem = parseInt(v, 10) || S.max; T.carregar().catch(e => BI.toast('Falha ao carregar a semana', 'error')); };
  T.modo = v => { S.modo = v; BI.$('bi-dia-modo').innerHTML = BI.chips([{ v: 'semana', l: 'Semanal' }, { v: 'acum', l: 'Acumulado até a semana' }], S.modo, 'BI.dia.modo'); T.render(); };
  T.busca = v => { S.q = v; clearTimeout(T._t); T._t = setTimeout(T.render, 160); };

  T.render = () => {
    const corpo = BI.$('bi-dia-corpo'); if (!corpo) return;
    const iv = intervalo(S.ano, S.sem);
    BI.fdetTxt('bi-dia-fd', `Semana ${S.sem} · ${S.modo === 'semana' ? 'Semanal' : 'Acumulado'}${S.q ? ' · busca' : ''}`);
    const q = BI.semAcento(S.q);
    const filtra = arr => arr.filter(r => !q || BI.semAcento(r.oper).includes(q));
    const soma = arr => arr.reduce((s, r) => s + (+r.qnt || 0), 0);
    const sem = filtra(S.dados.semana), ac = filtra(S.dados.acum);
    const ops = new Set(sem.filter(r => +r.qnt > 0).map(r => r.oper)).size;
    const fimEf = iv.ate < S.ultima ? iv.ate : S.ultima;
    const diasDado = Math.max(1, BI.diasEntre(iv.de, fimEf));
    const andamento = iv.ate > S.ultima;
    const info = BI.$('bi-dia-info'); if (info) info.innerHTML = `${BI.br(iv.ini)} a ${BI.br(iv.fim)}${andamento ? ' <em>· em andamento</em>' : ''}`;
    const pv = BI.$('bi-dia-prev'), nx = BI.$('bi-dia-next'); if (pv) pv.disabled = S.sem <= S.min; if (nx) nx.disabled = S.sem >= S.max;

    const dados = S.modo === 'semana' ? sem : ac;
    const unidades = [...new Set(S.dados.acum.concat(S.dados.semana).map(r => r.empresa))].sort(BI.ordemUnid);
    const por = {};
    dados.forEach(r => { const o = por[r.oper] || (por[r.oper] = { oper: r.oper, t: 0, u: {} }); o.u[r.empresa] = (o.u[r.empresa] || 0) + (+r.qnt || 0); o.t += +r.qnt || 0; });
    const linhas = Object.values(por).filter(o => o.t > 0).sort((a, b) => b.t - a.t);
    const maxCel = Math.max(1, ...linhas.flatMap(o => Object.values(o.u))), maxTot = Math.max(1, ...linhas.map(o => o.t));
    const totU = {}; linhas.forEach(o => unidades.forEach(u => { totU[u] = (totU[u] || 0) + (o.u[u] || 0); }));
    const totG = linhas.reduce((s, o) => s + o.t, 0);
    const parte = s => { const m = /^\s*(\d+)\s*-\s*(.*)$/.exec(s || ''); return m ? { c: m[1], n: m[2] } : { c: '', n: s || '—' }; };
    const cel = v => v ? `<td class="bi-n" style="background:rgba(46,125,50,${(0.07 + 0.35 * (v / maxCel)).toFixed(2)})">${BI.n0(v)}</td>` : `<td class="bi-n bi-z">·</td>`;

    const tabela = linhas.length ? `<div class="bi-scroll"><table class="bi-tab">
      <thead><tr><th class="bi-op">Operação</th>${unidades.map(u => `<th class="bi-n">${BI.esc(u)}</th>`).join('')}<th class="bi-n bi-tt">Total</th></tr></thead>
      <tbody>${linhas.map(o => { const p = parte(o.oper); return `<tr><td class="bi-op">${p.c ? `<span class="bi-cod">${BI.esc(p.c)}</span>` : ''}<span>${BI.esc(p.n)}</span></td>${unidades.map(u => cel(o.u[u] || 0)).join('')}<td class="bi-n bi-tt"><i style="width:${Math.round(o.t / maxTot * 100)}%"></i><b>${BI.n0(o.t)}</b></td></tr>`; }).join('')}</tbody>
      <tfoot><tr><td class="bi-op">Total geral</td>${unidades.map(u => `<td class="bi-n">${BI.n0(totU[u] || 0)}</td>`).join('')}<td class="bi-n bi-tt"><b>${BI.n0(totG)}</b></td></tr></tfoot></table></div>`
      : BI.vazio('fa-people-group', 'Sem lançamentos', 'Nenhuma diária neste período/filtro.');

    corpo.innerHTML = `
      <div class="cosa-kpis bi-kpis">
        <div class="cosa-kpi cosa-ok"><span class="cosa-kpi-val">${BI.n0(soma(sem))}</span><span class="cosa-kpi-label">Diárias na semana</span></div>
        <div class="cosa-kpi cosa-neutro"><span class="cosa-kpi-val">${BI.n0(soma(ac))}</span><span class="cosa-kpi-label">Acumulado até a semana</span></div>
        <div class="cosa-kpi"><span class="cosa-kpi-val">${ops}</span><span class="cosa-kpi-label">Operações na semana</span></div>
        <div class="cosa-kpi cosa-atencao"><span class="cosa-kpi-val">${BI.n0(soma(sem) / diasDado)}</span><span class="cosa-kpi-label">Média por dia</span></div>
      </div>
      <div class="bi-sec"><div class="bi-sec-h"><i class="fas fa-table-cells"></i><span>${S.modo === 'semana' ? 'SEMANAL' : 'ACUMULADO até a semana ' + S.sem} · Operação × Unidade</span></div>${tabela}</div>`;
  };

  BI.dia = T; BI.tabs.dia = T;
})();
/* ══════════════ ABAS OPERADORES e EQUIPAMENTOS ══════════════
   Mesma regra das medidas DAX do BI (função SQL apont_resumo):
     PLANEJADA = dias em que o equipamento existia no período (entre aquisição e desativação) × HORAS_DIA da planilha
     APONTADAS = soma das horas apontadas no Oracle no período        DIFERENÇA = PLANEJADA − APONTADAS
     DIFERENÇA GRAFICO = diferença só se > 0,05 h · só equipamentos ATIVOS (filtro oculto da página do BI)
   BI "OPERADORES":   KPI QNT. DIAS · gráfico por responsável · pivot RESPONSÁVEL / EQUIPAMENTO NÃO APONTADOS
   BI "EQUIPAMENTOS": pivot por responsável · origem dos apontamentos · EQUIP SEM EXCEL · pivot por equipamento */
(function () {
  'use strict';
  const BI = window.BI;
  const A = { unid: '', chip: 'tudo', de: '', ate: '', ultima: '', linhas: [], chave: '', req: 0, cacheDias: {} };
  BI.apt = A;

  const nResp = r => r.resp || 'Não informado';
  A.periodo = () => {
    const ate = A.ate || A.ultima; const de = A.de || (ate.slice(0, 4) + '-01-01');
    return de <= ate ? { de, ate } : { de: ate, ate: de };
  };

  A.iniciar = async () => {
    if (A.ultima) return;
    const sb = BI.sb(); if (!sb) throw new Error('Sem conexão com o Supabase.');
    const { data, error } = await sb.from('apont_horas_dia').select('data').order('data', { ascending: false }).limit(1);
    if (error) throw error;
    if (!data || !data.length) throw new Error('vazio');
    A.ultima = String(data[0].data).slice(0, 10);
  };

  A.carregar = async forcar => {
    const { de, ate } = A.periodo(); const chave = de + '|' + ate;
    if (!forcar && chave === A.chave && A.linhas.length) return;
    const req = ++A.req;
    const rows = await BI.rpc('apont_resumo', { p_de: de, p_ate: ate });
    if (req !== A.req) return;
    const n = v => Number(v) || 0;
    A.linhas = (rows || []).map(r => ({
      cod: String(r.cod_equip), empresa: r.empresa || '', unidade: r.unidade || r.empresa || '', cc: r.cc_equipamento || '', dsc: r.dsc_equip || '',
      resp: r.responsavel || '', sup: r.supervisor || '', origem: r.origem || '', hd: n(r.horas_dia), semXl: !!r.no_excel,
      aq: r.eqp_aquisicao ? String(r.eqp_aquisicao).slice(0, 10) : '', ds: r.eqp_dt_desati ? String(r.eqp_dt_desati).slice(0, 10) : '',
      dias: n(r.dias), plan: n(r.planejada), apont: n(r.apontadas), regs: n(r.registros), diasAp: n(r.dias_com_apont) }));
    A.chave = chave; A.cacheDias = {};
    BI.subtitulo(`horas apontadas até ${BI.br(A.ultima)} · ${BI.n0(A.linhas.length)} equipamentos`);
  };

  // ── filtros comuns (Unidade + Período + De/Até) ──
  A.unidades = () => [...new Set(A.linhas.filter(r => !r.semXl).map(r => r.unidade).filter(Boolean))].sort(BI.ordemUnid);
  A.filtrosHtml = () => `
    <div class="bi-fl-l"><span>Unidade</span><div class="bi-chips">${BI.chips([{ v: '', l: 'Todas' }].concat(A.unidades().map(u => ({ v: u, l: u }))), A.unid, 'BI.apt.setUnid')}</div></div>
    <div class="bi-fl-l"><span>Data analisada</span><div class="bi-chips">${BI.chips([{ v: 'tudo', l: 'Ano todo' }, { v: '7', l: '7 dias' }, { v: '30', l: '30 dias' }, { v: 'mes', l: 'Este mês' }], A.chip, 'BI.apt.setChip')}</div>
      <div class="bi-datas"><label>De<input type="date" id="bi-apt-de" value="${A.de}" onchange="BI.apt.setDatas()"></label><label>Até<input type="date" id="bi-apt-ate" value="${A.ate}" onchange="BI.apt.setDatas()"></label></div></div>`;
  A.resumo = (id, extra) => { const { de, ate } = A.periodo(); BI.fdetTxt(id, `${A.unid || 'Todas'} · ${BI.brc(de)} a ${BI.brc(ate)}${extra || ''}`); };
  A.setUnid = v => { A.unid = v; A.redesenhar(false); };
  A.setChip = v => {
    A.chip = v;
    if (v === 'tudo') { A.de = ''; A.ate = ''; }
    else {
      const f = new Date(A.ultima + 'T00:00:00'); let d = new Date(f);
      if (v === 'mes') d = new Date(f.getFullYear(), f.getMonth(), 1); else d.setDate(d.getDate() - (parseInt(v, 10) - 1));
      const iso = x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
      A.de = iso(d); A.ate = A.ultima;
    }
    A.redesenhar(true);
  };
  A.setDatas = () => { A.de = BI.$('bi-apt-de').value; A.ate = BI.$('bi-apt-ate').value; A.chip = ''; A.redesenhar(true); };
  A.redesenhar = async refaz => {
    const t = BI.tabs[BI.aba]; if (!t || !t.montar) return;
    try { if (refaz) await A.carregar(false); t.montar(); t.render(); }
    catch (e) { BI.$('bi-pane-' + BI.aba).innerHTML = BI.erroTela(e); }
  };

  // ── cálculos ──
  A.base = () => A.linhas.filter(r => !A.unid || r.unidade === A.unid);
  A.excel = (resps) => A.base().filter(r => !r.semXl && (!resps || !resps.length || resps.includes(nResp(r))));
  A.kpisHtml = (ex, de, ate) => {
    let plan = 0, ap = 0; ex.forEach(r => { plan += r.plan; ap += r.apont; });
    const dif = plan - ap, cob = plan > 0 ? Math.round(ap / plan * 100) : 0, dias = BI.diasEntre(de, ate);
    return `<div class="cosa-kpi cosa-neutro"><span class="cosa-kpi-val">${BI.n0(plan)}</span><span class="cosa-kpi-label">Planejada (h)</span></div>
      <div class="cosa-kpi cosa-ok"><span class="cosa-kpi-val">${BI.n0(ap)}</span><span class="cosa-kpi-label">Apontadas (h)</span></div>
      <div class="cosa-kpi ${dif > 0.05 ? 'cosa-critico' : 'cosa-ok'}"><span class="cosa-kpi-val">${BI.n0(dif)}</span><span class="cosa-kpi-label">Não apontadas (h)</span></div>
      <div class="cosa-kpi cosa-atencao"><span class="cosa-kpi-val">${cob}%</span><span class="cosa-kpi-label">Cobertura</span></div>
      <div class="cosa-kpi"><span class="cosa-kpi-val">${dias}</span><span class="cosa-kpi-label">Qnt. dias</span></div>
      <div class="cosa-kpi"><span class="cosa-kpi-val">${BI.n0(ex.filter(r => r.plan > 0).length)}</span><span class="cosa-kpi-label">Equipamentos</span></div>`;
  };
  A.porResp = ex => {
    const m = {};
    ex.forEach(r => { const o = m[nResp(r)] || (m[nResp(r)] = { nome: nResp(r), plan: 0, apont: 0, eq: [] }); o.plan += r.plan; o.apont += r.apont; o.eq.push(r); });
    return Object.values(m).sort((a, b) => (b.plan - b.apont) - (a.plan - a.apont));
  };
  const difCls = d => d > 0.05 ? 'bi-neg' : (d < -0.05 ? 'bi-pos' : 'bi-ok');
  const difTxt = d => (d > 0.05 ? '-' : (d < -0.05 ? '+' : '')) + BI.n0(Math.abs(d));

  // ── cartão de equipamento + dias sem apontar (busca só os dias dele, sob demanda) ──
  A.cardEquip = (r, de, ate) => {
    const dif = r.plan - r.apont;
    const ini = (r.aq && r.aq > de) ? r.aq : de, fim = (r.ds && r.ds < ate) ? r.ds : ate;
    let nota = '';
    if (r.aq && r.aq > de) nota = `<span><i class="fas fa-circle-plus"></i>Entrou em ${BI.brc(r.aq)} · ${r.dias} dias</span>`;
    else if (r.ds && r.ds < ate) nota = `<span><i class="fas fa-circle-minus"></i>Desativado em ${BI.brc(r.ds)}</span>`;
    let dias = '';
    if (dif > 0.05 && r.dias > 0 && r.hd > 0) {
      const vazios = Math.max(0, r.dias - r.diasAp);
      dias = `<details class="bi-det bi-dias" data-cod="${BI.esc(r.cod)}" data-hd="${r.hd}" data-ini="${ini}" data-fim="${fim}" data-cc="${BI.esc(r.cc || r.dsc)}" ontoggle="BI.apt.diasToggle(this)">
        <summary>${vazios > 0 ? `<b>${vazios}</b> ${vazios === 1 ? 'dia' : 'dias'} sem lançamento · ver dias` : 'Apontamento parcial · ver dias'}</summary><div class="bi-det-c"></div></details>`;
    }
    return `<div class="bi-card bi-eq">
      <div class="bi-card-top"><b class="bi-os-n">${BI.esc(r.cod)}</b><span class="bi-badge ${difCls(dif)}">${dif > 0.05 ? '-' : (dif < -0.05 ? '+' : '')}${BI.n0(Math.abs(dif))}h</span></div>
      <div class="bi-card-l1">${BI.esc(r.cc || r.dsc || '—')}${r.resp ? ` · ${BI.esc(r.resp)}` : ''}</div>
      <div class="bi-card-l2"><span><i class="fas fa-calendar-check"></i>Planejada ${BI.n0(r.plan)}h</span><span><i class="fas fa-circle-check"></i>Apontada ${BI.n0(r.apont)}h</span>${r.origem ? `<span><i class="fas fa-satellite"></i>${BI.esc(r.origem)}</span>` : ''}${nota}</div>${dias}</div>`;
  };
  A.diasToggle = async el => {
    if (!el.open || el.dataset.pronto) return;
    const corpo = el.querySelector('.bi-det-c'); corpo.innerHTML = '<div class="bi-load"><i class="fas fa-spinner fa-spin"></i> Buscando os dias...</div>';
    try {
      const { data, error } = await BI.sb().from('apont_horas_dia').select('data,horas').eq('cod_equip', el.dataset.cod)
        .gte('data', el.dataset.ini).lte('data', el.dataset.fim).limit(1000);
      if (error) throw error;
      const mapa = {}; (data || []).forEach(x => { const k = String(x.data).slice(0, 10); mapa[k] = (mapa[k] || 0) + (Number(x.horas) || 0); });
      const hd = Number(el.dataset.hd), falt = [];
      const d = new Date(el.dataset.ini + 'T00:00:00'), f = new Date(el.dataset.fim + 'T00:00:00');
      for (let i = 0; d <= f && i < 1000; i++) {
        const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const feito = mapa[k] || 0, falta = Math.round((hd - feito) * 100) / 100;
        if (falta > 0.001) falt.push({ k, falta, vazio: feito <= 0 });
        d.setDate(d.getDate() + 1);
      }
      A.cacheDias[el.dataset.cod] = { cc: el.dataset.cc, falt };
      const SEM = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'], MES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
      let h = '<div class="bi-leg"><span><i style="background:#C62828"></i>Sem lançamento</span><span><i style="background:#F9A825"></i>Parcial</span></div>', mes = '', aberto = false;
      falt.forEach(x => {
        const [a, m, dd] = x.k.split('-').map(Number), dt = new Date(a, m - 1, dd), rot = `${MES[m - 1]} ${a}`;
        if (rot !== mes) { if (aberto) h += '</div>'; h += `<div class="bi-mes">${rot}</div><div class="bi-dgrid">`; mes = rot; aberto = true; }
        h += `<span class="bi-dia-chip ${x.vazio ? 'v' : 'p'}"><small>${SEM[dt.getDay()]}</small><b>${String(dd).padStart(2, '0')}</b><em>-${BI.num(x.falta, 1)}h</em></span>`;
      });
      if (aberto) h += '</div>';
      if (!falt.length) h += '<div class="bi-load">Nenhum dia abaixo da meta.</div>';
      h += `<button type="button" class="bi-mini" onclick="BI.apt.copiar('${BI.esc(el.dataset.cod)}')"><i class="fas fa-copy"></i> Copiar lista</button>`;
      corpo.innerHTML = h; el.dataset.pronto = '1';
    } catch (e) { console.error(e); corpo.innerHTML = '<div class="bi-load">Não consegui buscar os dias. Feche e abra de novo.</div>'; }
  };
  A.copiar = cod => {
    const c = A.cacheDias[cod]; if (!c) return;
    const txt = `Equipamento ${cod}${c.cc ? ' (' + c.cc + ')' : ''} — horas não apontadas:\n` + c.falt.map(x => `${BI.brc(x.k)}: faltam ${BI.num(x.falta, 1)}h${x.vazio ? ' (sem lançamento)' : ''}`).join('\n');
    (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(() => BI.toast('Lista copiada', 'success')).catch(() => BI.toast('Não consegui copiar', 'error'));
  };

  // ═════════════ aba OPERADORES ═════════════
  const O = { todos: false };
  O.abrir = async () => {
    const p = BI.$('bi-pane-ope');
    if (!p.dataset.pronto) p.innerHTML = BI.vazio('fa-spinner fa-spin', 'Carregando...', 'Buscando no Supabase.');
    try { await A.iniciar(); await A.carregar(false); }
    catch (e) { p.innerHTML = e.message === 'vazio' ? BI.vazio('fa-clock', 'Sem horas ainda', 'A tabela apont_horas_dia está vazia. Importe o CSV ou rode o sincronizador.') : BI.erroTela(e); return; }
    p.dataset.pronto = '1'; O.montar(); O.render();
  };
  O.atualizar = async () => { await A.carregar(true); O.montar(); O.render(); BI.toast('Atualizado', 'success'); };
  O.montar = () => { BI.$('bi-pane-ope').innerHTML = BI.fdet('bi-ope-fd', A.filtrosHtml()) + `<div id="bi-ope-corpo"></div>`; A.resumo('bi-ope-fd'); };
  O.todosToggle = () => { O.todos = !O.todos; O.render(); };
  O.render = () => {
    const corpo = BI.$('bi-ope-corpo'); if (!corpo) return;
    const { de, ate } = A.periodo(); const ex = A.excel(); const resps = A.porResp(ex);
    const acc = resps.map(o => {
      const dif = o.plan - o.apont; const pend = o.eq.filter(r => r.plan - r.apont > 0.05).sort((a, b) => (b.plan - b.apont) - (a.plan - a.apont));
      return `<details class="bi-acc"><summary><span class="bi-acc-t">${BI.esc(o.nome)}<small>${o.eq.filter(r => r.plan > 0).length} equip. · ${pend.length} com horas não apontadas</small></span>
        <span class="bi-acc-v ${difCls(dif)}">${difTxt(dif)}</span><i class="fas fa-chevron-down"></i></summary>
        <div class="bi-acc-corpo"><div class="bi-acc-res"><span>Planejada <b>${BI.n0(o.plan)}h</b></span><span>Apontadas <b>${BI.n0(o.apont)}h</b></span><span>Cobertura <b>${o.plan > 0 ? Math.round(o.apont / o.plan * 100) : 0}%</b></span></div>
        ${pend.map(r => A.cardEquip(r, de, ate)).join('') || '<div class="bi-load">Tudo apontado para este responsável.</div>'}</div></details>`;
    }).join('');
    let plan = 0, ap = 0; ex.forEach(r => { plan += r.plan; ap += r.apont; });
    corpo.innerHTML = `
      <div class="cosa-kpis bi-kpis">${A.kpisHtml(ex, de, ate)}</div>
      <div class="bi-sec"><div class="bi-sec-h"><i class="fas fa-chart-column"></i><span>ACOMPANHAMENTO DO APONTAMENTO DE HORAS</span><button type="button" class="bi-mini" id="bi-ope-vt" onclick="BI.ope.todosToggle()"></button></div>
        <div class="bi-chart" id="bi-ope-cv-box"><canvas id="bi-ope-cv"></canvas></div></div>
      <div class="bi-sec"><div class="bi-sec-h"><i class="fas fa-user-tie"></i><span>RESPONSÁVEL / EQUIPAMENTO NÃO APONTADOS</span><small>${resps.length}</small></div>
        ${acc || BI.vazio('fa-user-slash', 'Sem dados', 'Nenhum responsável neste filtro.')}
        <div class="bi-total"><span>Total</span><span>${BI.n0(ap)} de ${BI.n0(plan)}h</span><b class="${difCls(plan - ap)}">${difTxt(plan - ap)}</b></div></div>`;
    // gráfico: Planejada × Apontadas × Diferença (só > 0,05 h, igual à medida DIFERENÇA GRAFICO)
    const lista = O.todos ? resps : resps.slice(0, 8), c = BI.cores();
    const box = BI.$('bi-ope-cv-box'); if (box) box.style.height = Math.max(180, lista.length * 58 + 60) + 'px';
    BI.chart('bi-ope-cv', { type: 'bar',
      data: { labels: lista.map(o => o.nome), datasets: [
        { label: 'Planejada', data: lista.map(o => Math.round(o.plan)), backgroundColor: '#4F6AB5', borderRadius: 3 },
        { label: 'Apontadas', data: lista.map(o => Math.round(o.apont)), backgroundColor: '#2E9E5B', borderRadius: 3 },
        { label: 'Diferença', data: lista.map(o => { const d = o.plan - o.apont; return d > 0.05 ? Math.round(d) : 0; }), backgroundColor: '#D32F2F', borderRadius: 3 }] },
      options: { indexAxis: 'y', responsive: true, maintainAspectRatio: false, animation: { duration: 350 },
        plugins: { legend: { position: 'bottom', labels: { color: c.texto, boxWidth: 10, boxHeight: 10, font: { size: 11 } } } },
        scales: { x: { ticks: { color: c.texto, callback: v => BI.n0(v) }, grid: { color: c.grade } }, y: { ticks: { color: c.texto, font: { size: 11 } }, grid: { display: false } } } } });
    const bt = BI.$('bi-ope-vt'); if (bt) { bt.style.display = resps.length > 8 ? '' : 'none'; bt.textContent = O.todos ? 'Ver top 8' : `Ver todos (${resps.length})`; }
  };
  BI.ope = O; BI.tabs.ope = O;

  // ═════════════ aba EQUIPAMENTOS ═════════════
  const E = { resp: [], lim: 40 };
  E.abrir = async () => {
    const p = BI.$('bi-pane-eqp');
    if (!p.dataset.pronto) p.innerHTML = BI.vazio('fa-spinner fa-spin', 'Carregando...', 'Buscando no Supabase.');
    try { await A.iniciar(); await A.carregar(false); }
    catch (e) { p.innerHTML = e.message === 'vazio' ? BI.vazio('fa-clock', 'Sem horas ainda', 'A tabela apont_horas_dia está vazia. Importe o CSV ou rode o sincronizador.') : BI.erroTela(e); return; }
    p.dataset.pronto = '1'; E.montar(); E.render();
  };
  E.atualizar = async () => { await A.carregar(true); E.montar(); E.render(); BI.toast('Atualizado', 'success'); };
  E.montar = () => {
    const resps = [...new Set(A.base().filter(r => !r.semXl).map(nResp))].sort((a, b) => a.localeCompare(b));
    E.resp = E.resp.filter(x => resps.includes(x));
    BI.$('bi-pane-eqp').innerHTML = BI.fdet('bi-eqp-fd', A.filtrosHtml() + BI.msHtml('bi-eqp-resp', 'Responsável', resps, E.resp, sel => { E.resp = sel; E.lim = 40; E.render(); })) + `<div id="bi-eqp-corpo"></div>`;
    BI.msPintar('bi-eqp-resp', ''); A.resumo('bi-eqp-fd');
  };
  E.mais = () => { E.lim += 60; E.render(); };
  E.render = () => {
    const corpo = BI.$('bi-eqp-corpo'); if (!corpo) return;
    const { de, ate } = A.periodo(); const ex = A.excel(E.resp); const resps = A.porResp(ex);
    A.resumo('bi-eqp-fd', E.resp.length ? ` · ${E.resp.length} responsável(is)` : '');
    let plan = 0, ap = 0; ex.forEach(r => { plan += r.plan; ap += r.apont; });

    const respHtml = resps.map(o => { const dif = o.plan - o.apont, pct = o.plan > 0 ? Math.min(100, Math.round(o.apont / o.plan * 100)) : 0;
      return `<div class="bi-lin"><div class="bi-lin-t"><span>${BI.esc(o.nome)}<small>${o.eq.filter(r => r.plan > 0).length} equip. · ${BI.n0(o.apont)} de ${BI.n0(o.plan)}h · ${pct}%</small></span><b class="${difCls(dif)}">${difTxt(dif)}</b></div><div class="bi-barra"><i style="width:${pct}%"></i></div></div>`; }).join('');

    const og = {}; ex.forEach(r => { const k = r.origem || 'Não informada'; const o = og[k] || (og[k] = { n: k, eq: 0, plan: 0, ap: 0, regs: 0 }); o.eq++; o.plan += r.plan; o.ap += r.apont; o.regs += r.regs; });
    const ogl = Object.values(og).sort((a, b) => b.regs - a.regs), mx = Math.max(1, ...ogl.map(o => o.regs));
    const origHtml = ogl.map(o => { const d = o.plan - o.ap;
      return `<div class="bi-lin"><div class="bi-lin-t"><span>${BI.esc(o.n)}<small>${BI.n0(o.eq)} equip. · ${BI.n0(o.regs)} registros · ${BI.n0(o.ap)}h</small></span><b class="${difCls(d)}">${difTxt(d)}</b></div><div class="bi-barra az"><i style="width:${Math.round(o.regs / mx * 100)}%"></i></div></div>`; }).join('');

    const sem = E.resp.length ? [] : A.base().filter(r => r.semXl).sort((a, b) => b.apont - a.apont);
    const semHtml = sem.length ? `<details class="bi-det bi-sem"><summary><b>${sem.length} equipamentos</b> apontando horas e fora da planilha · ${BI.n0(sem.reduce((s, r) => s + r.apont, 0))}h</summary>
      <div class="bi-det-c">${sem.map(r => `<div class="bi-sem-i"><b>${BI.esc(r.cod)}</b><span>${BI.esc(r.dsc || r.classe || '—')}</span><em>${BI.esc(r.empresa)}</em><strong>${BI.num(r.apont, 1)}h</strong></div>`).join('')}</div></details>`
      : '<div class="bi-load">Nenhum equipamento fora da planilha neste filtro.</div>';

    const eqs = ex.filter(r => r.plan > 0 || r.apont > 0).sort((a, b) => (b.plan - b.apont) - (a.plan - a.apont));
    const mostrar = eqs.slice(0, E.lim);
    corpo.innerHTML = `
      <div class="cosa-kpis bi-kpis">${A.kpisHtml(ex, de, ate)}</div>
      <div class="bi-sec"><div class="bi-sec-h"><i class="fas fa-user-tie"></i><span>RESPONSÁVEL / PLANEJADO E APONTADOS</span><small>${resps.length}</small></div>${respHtml || BI.vazio('fa-user-slash', 'Sem dados', 'Nenhum responsável.')}
        <div class="bi-total"><span>Total</span><span>${BI.n0(ap)} de ${BI.n0(plan)}h</span><b class="${difCls(plan - ap)}">${difTxt(plan - ap)}</b></div></div>
      <div class="bi-sec"><div class="bi-sec-h"><i class="fas fa-satellite"></i><span>ORIGEM DOS APONTAMENTOS</span></div>${origHtml || BI.vazio('fa-satellite', 'Sem dados', 'Nenhuma origem.')}</div>
      <div class="bi-sec"><div class="bi-sec-h"><i class="fas fa-file-circle-question"></i><span>EQUIP SEM EXCEL</span></div>${semHtml}</div>
      <div class="bi-sec"><div class="bi-sec-h"><i class="fas fa-tractor"></i><span>EQUIPAMENTOS</span><small>${BI.n0(eqs.length)}</small></div>
        ${mostrar.map(r => A.cardEquip(r, de, ate)).join('') || BI.vazio('fa-tractor', 'Nenhum equipamento', 'Nada neste filtro.')}
        ${eqs.length > mostrar.length ? `<button type="button" class="bi-mais" onclick="BI.eqp.mais()"><i class="fas fa-angles-down"></i> Mostrar mais (${eqs.length - mostrar.length})</button>` : ''}</div>`;
  };
  BI.eqp = E; BI.tabs.eqp = E;
})();
