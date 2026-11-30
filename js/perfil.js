'use strict';
// Perfil: foto, capa, nome, frase e "sobre mim" (Caderno/perfil.md + imagens em Caderno/imagens/),
// vitrine no estilo de perfil de jogo (nível, selos em destaque, números, favoritos) e o gráfico de
// equilíbrio (saúde, estudo, diversão, socialização) usado também no Início.
App.perfil = (() => {
  const { el } = App;
  const ARQUIVO = 'Caderno/perfil.md';
  const PASTA_IMG = 'Caderno/imagens';
  const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif' };
  const DIAS = 30;

  const doc = () => App.store.obter(ARQUIVO);
  const dados = () => ({ nome: '', frase: '', foto: null, capa: null, ...(doc()?.meta || {}) });

  // ---------------- imagens ----------------
  function imagem(caminho, alt, classe) {
    if (!caminho) return null;
    const img = el('img', { class: classe, alt, decoding: 'async' });
    img.addEventListener('error', () => img.remove(), { once: true });
    App.store.urlArquivo(String(caminho)).then(u => { img.src = u; }).catch(() => img.remove());
    return img;
  }
  // Sem foto: círculo com a inicial do nome (ou um ícone).
  function avatar(classe = 'avatar') {
    const p = dados();
    const inicial = String(p.nome || '').trim().charAt(0).toUpperCase();
    const caixa = el('span', { class: classe + ' sem-foto', 'aria-hidden': 'true' }, inicial || App.icone('pessoa'));
    const img = imagem(p.foto, '', classe);
    if (!img) return caixa;
    img.addEventListener('error', () => img.replaceWith(caixa), { once: true });
    return img;
  }

  async function trocarImagem(campo, arquivo) {
    if (!/^image\//.test(arquivo.type)) throw new Error(`"${arquivo.name}" não é uma imagem`);
    const ext = EXT[arquivo.type] || (String(arquivo.name).match(/\.(\w{3,4})$/)?.[1] || 'jpg').toLowerCase();
    const caminho = await App.store.gravarBinario(PASTA_IMG, campo, ext, arquivo);
    const antiga = dados()[campo];
    await salvar({ [campo]: caminho });
    if (antiga && antiga !== caminho && await App.store.existe(antiga)) await App.store.moverParaLixeira(antiga, { avisar: false });
  }
  async function tirarImagem(campo) {
    const antiga = dados()[campo];
    await salvar({ [campo]: null });
    if (antiga && await App.store.existe(antiga)) await App.store.moverParaLixeira(antiga, { avisar: false });
  }

  function salvar(patch, corpo) {
    return App.store.alterar(ARQUIVO, d => ({
      meta: { tipo: 'perfil', nome: '', frase: '', foto: null, capa: null, ...(d?.meta || {}), ...patch, atualizado: App.hoje() },
      corpo: corpo ?? d?.corpo ?? '',
    }));
  }

  // ---------------- equilíbrio (gráfico de radar) ----------------
  // Cada eixo vai de 0 a 100% e olha os últimos 30 dias (a partir do primeiro check-in).
  function diasDaJanela() {
    const hoje = App.hoje();
    const primeiro = App.store.listar({ pasta: 'Diario', tipo: 'diario' }).map(d => String(d.meta.data || d.nome)).sort()[0];
    if (!primeiro) return [];
    return Array.from({ length: DIAS }, (_, i) => App.somarDias(hoje, -i)).filter(d => d >= primeiro);
  }
  // Cada área é a média das suas partes (0 a 1). Todo hábito e métrica entra na área escolhida em
  // Hábitos (fração dos dias em que foi feito); "Socializar" mantém a meta de 3 dias por semana.
  function equilibrio() {
    const dias = diasDaJanela();
    if (!dias.length) return null;
    const media = l => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : 0);
    const limitar = x => Math.max(0, Math.min(1, x));
    const semanas = Math.max(1, dias.length / 7);
    const ini = dias[dias.length - 1];
    const partes = { saude: [], estudo: [], diversao: [], social: [] };

    // Saúde: sono de 7 h ou mais (e registros na Dieta, se você usa a página).
    partes.saude.push({ nome: 'Sono de 7 h ou mais', v: media(dias.map(d => { const h = Number(App.diario.meta(d).sono_horas); return h >= 7 ? 1 : h >= 6 ? 0.5 : 0; })) });
    if (App.store.listar({ pasta: 'Dieta/Registros' }).length) partes.saude.push({ nome: 'Dias com registro na Dieta', v: media(dias.map(d => (App.store.obter(`Dieta/Registros/${d}.md`) ? 1 : 0))) });
    // Estudo: tempo cronometrado (meta de 1 h por dia) e livros (meta de 1 terminado por semana; meio ponto em andamento).
    partes.estudo.push({ nome: 'Tempo de estudo (meta 1 h/dia)', v: media(dias.map(d => limitar((Number(App.diario.meta(d).estudo_minutos) || 0) / 60))) });
    const livros = App.livros.todos();
    partes.estudo.push({ nome: 'Livros lidos e em leitura', v: limitar((livros.filter(x => x.meta.status === 'lido' && String(x.meta.fim || '') >= ini).length + livros.filter(x => x.meta.status === 'lendo').length * 0.5) / semanas) });
    // Diversão: filmes, séries e animes (meta de 1 terminado por semana; meio ponto em andamento).
    const telas = App.entretenimento.todos();
    partes.diversao.push({ nome: 'Filmes, séries e animes', v: limitar((telas.filter(x => x.meta.status === 'visto' && String(x.meta.fim || '') >= ini).length + telas.filter(x => x.meta.status === 'vendo').length * 0.5) / semanas) });
    // Hábitos e métricas, cada um na sua área.
    for (const h of [...App.diario.habitos(), ...App.diario.metricas()]) {
      const ar = App.diario.area(h);
      if (!partes[ar]) continue;
      const feitos = dias.filter(d => App.diario.fez(d, h)).length;
      const v = App.slug(h) === 'socializar' ? limitar(feitos / ((dias.length * 3) / 7)) : feitos / dias.length;
      partes[ar].push({ nome: h, v });
    }

    const pct = x => Math.round(x * 100);
    const eixo = (id, nome) => ({ id, nome, valor: pct(media(partes[id].map(x => x.v))), partes: partes[id].map(x => ({ nome: x.nome, valor: pct(x.v) })) });
    return { dias: dias.length, eixos: [eixo('saude', 'Saúde'), eixo('estudo', 'Estudo'), eixo('diversao', 'Diversão'), eixo('social', 'Socialização')] };
  }

  // Radar em 3D (SVG com projeção feita à mão): o losango externo é 100%, anéis a cada 25%,
  // a área sai do chão como um bloco e tudo gira devagar. Passar o mouse, focar (Tab) ou clicar numa
  // área pausa o giro e mostra, por cima do gráfico, o que entrou na conta.
  function radar() {
    const r = equilibrio();
    if (!r) return el('p', { class: 'vazio', text: 'Faça o primeiro check-in em Hábitos para o gráfico aparecer.' });
    const NS = 'http://www.w3.org/2000/svg';
    const no = (tag, at = {}, ...filhos) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(at)) n.setAttribute(k, v); n.append(...filhos); return n; };
    const C = 150; const CY = 140; const R = 100; const n = r.eixos.length;
    const INCL = Math.cos(1.0); const ALT = 26; // inclinação da vista e altura do bloco
    const frac = i => Math.max(0.04, r.eixos[i].valor / 100);
    let giro = 0;
    // (i, f, z) → ponto na tela. z = altura (0 no chão).
    const proj = (i, f, z = 0) => { const ang = -Math.PI / 2 + (i * 2 * Math.PI) / n + giro; return [C + Math.cos(ang) * R * f, CY + Math.sin(ang) * R * f * INCL - z, Math.sin(ang)]; };
    const pts = l => l.map(q => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join(' ');
    const descricao = `Equilíbrio dos últimos ${r.dias} dias: ` + r.eixos.map(e => `${e.nome} ${e.valor}%`).join(', ') + '.';
    const svg = no('svg', { viewBox: '-70 10 440 250', class: 'radar radar-3d', role: 'group', 'aria-label': descricao });
    const aneis = [0.25, 0.5, 0.75, 1].map(f => no('polygon', { class: 'radar-anel' + (f === 1 ? ' externo' : '') }));
    const eixos = r.eixos.map(() => no('line', { class: 'radar-eixo' }));
    const base = no('polygon', { class: 'radar-base' });
    const lados = r.eixos.map(() => no('polygon', { class: 'radar-lado' }));
    const grupoLados = no('g');
    const topo = no('polygon', { class: 'radar-area' });
    svg.append(...aneis, ...eixos, base, grupoLados, topo);

    const detalhe = el('div', { class: 'radar-detalhe', role: 'status', 'aria-live': 'polite', hidden: true });
    let fixo = null; let sobre = null;
    const itens = r.eixos.map((e, i) => {
      const alvo = no('circle', { r: 14, class: 'radar-alvo' });
      const ponto = no('circle', { r: 5, class: 'radar-ponto' });
      const nome = no('tspan', { class: 'radar-nome' }, e.nome);
      const valor = no('tspan', { class: 'radar-valor', dx: 6 }, `${e.valor}%`);
      const texto = no('text', { class: 'radar-rotulo' }, nome, valor);
      const g = no('g', { class: 'radar-item', tabindex: 0, role: 'button', 'aria-label': `${e.nome}: ${e.valor}%. Ver detalhes` }, alvo, ponto, texto);
      svg.append(g);
      return { g, alvo, ponto, texto };
    });

    function desenhar() {
      aneis.forEach((a, k) => a.setAttribute('points', pts(r.eixos.map((_, i) => proj(i, (k + 1) / 4)))));
      eixos.forEach((l, i) => { const [x, y] = proj(i, 1); l.setAttribute('x1', C); l.setAttribute('y1', CY); l.setAttribute('x2', x); l.setAttribute('y2', y); });
      const chao = r.eixos.map((_, i) => proj(i, frac(i)));
      const alto = r.eixos.map((_, i) => proj(i, frac(i), ALT));
      base.setAttribute('points', pts(chao));
      topo.setAttribute('points', pts(alto));
      // paredes: as de trás primeiro (profundidade = seno do ângulo médio)
      const ordem = lados.map((l, i) => { const j = (i + 1) % n; l.setAttribute('points', pts([chao[i], chao[j], alto[j], alto[i]])); return [l, chao[i][2] + chao[j][2]]; })
        .sort((x, y) => x[1] - y[1]).map(x => x[0]);
      grupoLados.replaceChildren(...ordem);
      itens.forEach((it, i) => {
        const [x, y] = proj(i, frac(i), ALT);
        it.alvo.setAttribute('cx', x); it.alvo.setAttribute('cy', y);
        it.ponto.setAttribute('cx', x); it.ponto.setAttribute('cy', y);
        const [lx, ly] = proj(i, 1.22);
        const ancora = Math.abs(lx - C) < 30 ? 'middle' : lx > C ? 'start' : 'end';
        it.texto.setAttribute('x', lx.toFixed(1)); it.texto.setAttribute('y', (ly + (ly > CY ? 14 : -2)).toFixed(1));
        it.texto.setAttribute('text-anchor', ancora);
      });
    }

    const mostrar = i => {
      itens.forEach((it, j) => it.g.classList.toggle('ativo', j === i));
      if (i == null) { detalhe.hidden = true; return; }
      const e = r.eixos[i];
      detalhe.hidden = false;
      detalhe.replaceChildren(el('strong', { text: `${e.nome} · ${e.valor}%` }),
        e.partes.length ? el('ul', {}, e.partes.map(x => el('li', {}, el('span', { text: x.nome }), el('span', { class: 'radar-detalhe-barra' }, el('span', { style: `width:${x.valor}%` })), el('span', { class: 'dica', text: `${x.valor}%` }))))
          : el('p', { class: 'dica', text: 'Nada conta nesta área ainda. Em Hábitos, escolha a área dos seus hábitos.' }));
    };
    itens.forEach((it, i) => {
      it.g.addEventListener('mouseenter', () => { sobre = i; mostrar(i); });
      it.g.addEventListener('mouseleave', () => { sobre = null; mostrar(fixo); });
      it.g.addEventListener('focus', () => { sobre = i; mostrar(i); });
      it.g.addEventListener('blur', () => { sobre = null; mostrar(fixo); });
      const alternar = () => { fixo = fixo === i ? null : i; mostrar(fixo ?? i); };
      it.g.addEventListener('click', alternar);
      it.g.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); alternar(); } });
    });

    desenhar();
    // Giro contínuo (uma volta a cada 40 s); para quando o gráfico sai da tela ou com movimento reduzido.
    if (!App.animacao.reduzido()) {
      let antes = null;
      const passo = t => {
        if (!svg.isConnected && antes !== null) return;
        if (antes !== null && sobre == null && fixo == null) { giro += ((t - antes) / 40000) * 2 * Math.PI; desenhar(); }
        antes = t;
        requestAnimationFrame(passo);
      };
      requestAnimationFrame(passo);
    }
    return el('figure', { class: 'radar-figura' }, svg, detalhe);
  }

  // ---------------- vitrine ----------------
  function numeros() {
    const livros = App.livros.todos(); const ent = App.entretenimento.todos();
    const p = App.gamificacao.progresso();
    const agora = new Date();
    const r = App.diario.resumoMes(agora.getFullYear(), agora.getMonth());
    return [
      { valor: p.diasAtivos, rotulo: 'dias com hábitos' },
      { valor: p.sequencia, rotulo: 'dias seguidos' },
      { valor: livros.filter(d => d.meta.status === 'lido').length, rotulo: 'livros lidos' },
      { valor: ent.filter(d => d.meta.status === 'visto').length, rotulo: 'filmes e séries vistos' },
      { valor: r.socialDias, rotulo: 'dias socializando no mês' },
      { valor: App.tarefas.todas().filter(d => d.meta.status === 'feita').length, rotulo: 'tarefas feitas' },
    ];
  }

  function favoritos() {
    const melhores = l => l.filter(d => Number(d.meta.nota) >= 5).sort((a, b) => Number(b.meta.nota) - Number(a.meta.nota) || String(b.meta.fim || '').localeCompare(String(a.meta.fim || '')));
    return [...melhores(App.livros.todos()), ...melhores(App.entretenimento.todos())].slice(0, 6);
  }

  // ---------------- edição ----------------
  function editar() {
    const p = dados();
    const nome = el('input', { type: 'text', value: p.nome || '', autocomplete: 'nickname' });
    const frase = el('input', { type: 'text', value: p.frase || '', placeholder: 'ex.: Um dia de cada vez' });
    const escolher = (campo, rotulo) => {
      const entrada = el('input', { type: 'file', accept: 'image/*', class: 'sr', id: 'perfil-' + campo,
        onchange: async e => {
          const f = e.target.files?.[0]; if (!f) return;
          if (await App.tentar(async () => { await trocarImagem(campo, f); return true; }, 'Não foi possível guardar a imagem')) App.toast(`${rotulo} atualizada.`);
        } });
      return el('div', { class: 'acoes' }, entrada,
        el('label', { for: 'perfil-' + campo, class: 'botao secundario' }, App.icone('imagem'), ` Escolher ${rotulo.toLowerCase()}`),
        dados()[campo] ? el('button', { type: 'button', class: 'secundario', text: `Tirar ${rotulo.toLowerCase()}`, onclick: async () => { if (await App.tentar(async () => { await tirarImagem(campo); return true; })) App.toast(`${rotulo} removida.`); } }) : null);
    };
    const dlg = App.dialogo('Editar perfil', el('div', { class: 'grade-form' },
      App.campo('Nome', nome, { voz: false }),
      App.campo('Frase do perfil', frase),
      el('div', { class: 'campo largo' }, el('span', { class: 'rotulo', text: 'Foto de perfil' }), escolher('foto', 'Foto')),
      el('div', { class: 'campo largo' }, el('span', { class: 'rotulo', text: 'Imagem de capa (fundo do perfil)' }), escolher('capa', 'Capa')),
      el('p', { class: 'dica largo', text: 'As imagens são copiadas para Caderno/imagens/ na sua pasta. Nada vai para a internet.' })), [
      el('span', { class: 'espaco' }),
      el('button', { type: 'button', class: 'secundario', text: 'Cancelar', onclick: () => dlg.close() }),
      el('button', { type: 'button', text: 'Salvar', onclick: async () => {
        const ok = await App.tentar(async () => { await salvar({ nome: nome.value.trim(), frase: frase.value.trim() }); return true; }, 'Não foi possível salvar o perfil');
        if (ok) { dlg.close(); App.toast('Perfil salvo.'); }
      } }),
    ]);
    nome.focus();
  }

  // ---------------- telas ----------------
  // Cartão de retrato do Início (foto grande, nome e nível).
  function retrato() {
    const p = dados();
    const n = App.gamificacao.progresso();
    return el('a', { class: 'retrato', href: '#/perfil', 'aria-label': `Abrir perfil${p.nome ? ' de ' + p.nome : ''}` },
      el('span', { class: 'retrato-nivel' }, App.icone('estrela'), `Nível ${n.nivel}`),
      p.foto ? avatar('retrato-foto') : el('span', { class: 'retrato-foto sem-foto' }, App.icone('pessoa'), el('span', { class: 'dica', text: 'Adicionar foto no perfil' })),
      el('span', { class: 'retrato-texto' }, el('strong', { text: p.nome || 'Seu perfil' }), p.frase ? el('span', { text: p.frase }) : null));
  }

  function render(container) {
    if (/^#\/perfil\/selos/.test(location.hash)) { App.selos.render(container); return; }
    const p = dados();
    const n = App.gamificacao.progresso();
    const todosSelos = App.selos.todos();
    const capa = imagem(p.capa, '', 'perfil-capa-img');
    const andamento = [...App.livros.todos().filter(d => d.meta.status === 'lendo'), ...App.entretenimento.todos().filter(d => d.meta.status === 'vendo')];
    const capinha = d => el('li', { class: 'vitrine-item' }, App.catalogo.capa(d.meta.capa, d.meta.titulo || d.nome, 'capa'),
      el('span', { class: 'dica', text: d.meta.titulo || d.nome }));

    container.replaceChildren(
      el('section', { class: 'perfil-capa' + (capa ? ' com-imagem' : ''), 'aria-label': 'Perfil' },
        capa,
        el('div', { class: 'perfil-identidade' },
          avatar('avatar avatar-grande'),
          el('div', { class: 'perfil-nome' },
            el('h1', { text: p.nome || 'Seu perfil' }),
            p.frase ? el('p', { text: p.frase }) : el('p', { class: 'dica', text: 'Clique em "Editar perfil" para pôr nome, frase, foto e capa.' })),
          el('div', { class: 'perfil-nivel' },
            el('span', { class: 'perfil-nivel-num' }, 'Nível ', el('strong', { text: n.nivel })),
            el('button', { type: 'button', class: 'secundario', onclick: editar }, App.icone('lapis'), ' Editar perfil')))),
      el('div', { class: 'perfil-colunas' },
        el('div', { class: 'perfil-principal' },
          el('section', { class: 'caixa', 'aria-labelledby': 'perfil-equilibrio' }, el('h2', { id: 'perfil-equilibrio', text: 'Equilíbrio' }), radar()),
          el('section', { class: 'caixa', 'aria-labelledby': 'perfil-destaques' },
            el('div', { class: 'caixa-cabecalho' }, el('h2', { id: 'perfil-destaques', text: 'Selos em destaque' }),
              el('div', { class: 'acoes' },
                el('button', { type: 'button', class: 'secundario', onclick: App.selos.escolherDestaque }, App.icone('estrela'), ' Escolher destaques'),
                el('a', { class: 'botao secundario', href: '#/perfil/selos', text: 'Todos os selos' }))),
            App.selos.vitrine()),
          el('section', { class: 'caixa', 'aria-labelledby': 'perfil-favoritos' }, el('h2', { id: 'perfil-favoritos', text: 'Favoritos' }),
            favoritos().length ? el('ul', { class: 'vitrine' }, favoritos().map(capinha)) : el('p', { class: 'vazio', text: 'Livros, filmes e séries com nota 5 aparecem aqui.' })),
          andamento.length ? el('section', { class: 'caixa', 'aria-labelledby': 'perfil-agora' }, el('h2', { id: 'perfil-agora', text: 'Agora' }),
            el('ul', { class: 'vitrine' }, andamento.slice(0, 6).map(capinha))) : null),
        el('aside', { class: 'perfil-lateral' },
          el('section', { class: 'caixa', 'aria-label': 'Nível e XP' }, App.gamificacao.cartao({ compacto: true })),
          el('section', { class: 'caixa', 'aria-labelledby': 'perfil-numeros' }, el('h2', { id: 'perfil-numeros', text: 'Números' }),
            el('dl', { class: 'perfil-numeros' }, numeros().map(x => el('div', {}, el('dt', { text: x.rotulo }), el('dd', { text: x.valor }))))),
          el('section', { class: 'caixa', 'aria-labelledby': 'perfil-selos' }, el('h2', { id: 'perfil-selos', text: 'Selos' }),
            el('p', { class: 'perfil-selos-conta' }, el('strong', { text: todosSelos.filter(x => x.ok).length }), ` de ${todosSelos.length} conquistados`),
            el('a', { class: 'botao secundario', href: '#/perfil/selos', text: 'Ver todos os selos' })))));
  }

  // Botão do cabeçalho (canto superior direito) com a foto.
  function desenharBotao() {
    const area = document.getElementById('perfil-topo');
    if (!area) return;
    if (!App.store.conectado()) { area.hidden = true; return; }
    area.hidden = false;
    const p = dados();
    area.setAttribute('aria-label', p.nome ? `Perfil de ${p.nome}` : 'Perfil');
    area.title = 'Perfil';
    area.toggleAttribute('aria-current', location.hash.startsWith('#/perfil'));
    area.replaceChildren(avatar('avatar avatar-topo'));
  }
  App.on('dados', () => desenharBotao());

  return { render, radar, equilibrio, retrato, avatar, editar, desenharBotao, salvar };
})();
