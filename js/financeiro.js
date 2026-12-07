'use strict';
// Página Finanças: o que entra, sai e é guardado, os gastos planejados por data e a aba Investimentos.
//   Financeiro/AAAA-MM.md   um mês; totais no frontmatter, lançamentos numa tabela no corpo.
// Tipo: "entrada", "saida" ou "poupanca" (dinheiro guardado/investido; sai do caixa e vai para Investimentos).
// Situação "feito" = já aconteceu (conta no saldo); "previsto" = planejado para a data.
// Pagamento (só para saídas): débito, cartão de crédito (a prazo), carnê ou Pix/dinheiro.
App.financeiro = (() => {
  const { el } = App;
  const PASTA = 'Financeiro';
  const CABECALHO = '| Data | Tipo | Descrição | Categoria | Valor (R$) | Situação | Pagamento |';
  const CATEGORIAS = {
    saida: ['Moradia', 'Contas da casa', 'Internet e celular', 'Mercado', 'Alimentação fora', 'Transporte', 'Carro: combustível',
      'Carro: manutenção', 'Carro: IPVA, seguro e licenciamento', 'Carro: parcela', 'Estacionamento e pedágio', 'Saúde', 'Farmácia',
      'Plano de saúde', 'Academia e esporte', 'Educação', 'Livros e cursos', 'Dízimo e ofertas', 'Doações', 'Lazer', 'Viagem',
      'Restaurantes e delivery', 'Assinaturas', 'Roupas e calçados', 'Beleza e cuidados', 'Casa e decoração', 'Eletrônicos',
      'Presentes', 'Pets', 'Filhos', 'Impostos e taxas', 'Tarifas bancárias', 'Dívidas e empréstimos', 'Compras', 'Outros'],
    entrada: ['Salário', 'Adiantamento (vale)', '13º salário', 'Férias', 'Freelance', 'Vendas', 'Reembolso', 'Presente', 'Rendimentos', 'Outros'],
    poupanca: ['Reserva de emergência', 'Tesouro Selic', 'Tesouro Prefixado', 'Tesouro IPCA+', 'CDB', 'LCI / LCA', 'Poupança',
      'Ações', 'Fundos imobiliários (FIIs)', 'Fundos', 'Previdência', 'Criptomoedas', 'Objetivo (viagem, carro…)', 'Outros'],
  };
  // Investimento fora do mercado financeiro (cartas Pokémon, colecionáveis, arte…): o usuário escreve o nome,
  // que vira a categoria. Na aba Investimentos aparecem à parte, como "Colecionáveis e outros".
  const OUTRO = 'Outro (escrever o nome)';
  const ehAlternativo = i => i.tipo === 'poupanca' && !CATEGORIAS.poupanca.includes(i.categoria);
  const TIPOS = { saida: 'Saída (gasto)', entrada: 'Entrada (recebi)', poupanca: 'Poupança (guardei / investi)' };
  const PAGAMENTOS = { debito: 'Débito', credito: 'Cartão de crédito (a prazo)', carne: 'Carnê', pix: 'Pix / dinheiro' };
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const DIAS_PLANEJADOS = 30;
  // Cores das fatias (categóricas, distintas nos dois temas).
  const CORES = ['#c8102e', '#1d5fa8', '#0d7a48', '#c2410c', '#7e22ce', '#0f766e', '#be185d', '#a16207', '#4b5563', '#0891b2', '#65a30d', '#9333ea'];
  const estado = { mes: App.hoje().slice(0, 7), aba: 'caixa', grafico: 'categoria', fatia: null };

  const caminho = mes => `${PASTA}/${mes}.md`;
  const centavos = v => Math.round(v * 100) / 100;
  const brl = v => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const nomeMes = mes => { const [a, m] = mes.split('-').map(Number); return `${MESES[m - 1]} de ${a}`; };
  const somarMeses = (mes, n) => { const [a, m] = mes.split('-').map(Number); const d = new Date(a, m - 1 + n, 1); return App.dataISO(d).slice(0, 7); };
  const salvarErro = p => App.tentar(() => p, 'Não foi possível salvar');
  const soma = l => centavos(l.reduce((a, i) => a + i.valor, 0));

  // Aceita "1234.56", "1.234,56", "R$ 50" e "-20".
  function valorDeTexto(s) {
    let t = String(s ?? '').replace(/[R$\s]/g, '');
    if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
    const n = Number(t);
    return t === '' || isNaN(n) ? null : n;
  }
  const semAcento = t => String(t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const normalizarTipo = t => { const s = semAcento(t); return /^entr/.test(s) ? 'entrada' : /^poup|^invest|^guard/.test(s) ? 'poupanca' : 'saida'; };
  const normalizarSituacao = s => (/^prev|^plan/i.test(String(s)) ? 'previsto' : 'feito');
  const normalizarPagamento = p => { const s = semAcento(p); return /^deb/.test(s) ? 'debito' : /^cred|^cart|prazo/.test(s) ? 'credito' : /^carn/.test(s) ? 'carne' : /^pix|^dinh/.test(s) ? 'pix' : ''; };

  // ---- arquivo do mês ----
  function lerMes(doc) {
    const itens = []; const outras = [];
    for (const l of String(doc?.corpo || '').split('\n')) {
      const t = l.trim();
      if (t.startsWith('|') && !/^\|\s*-/.test(t) && !/^\|\s*Data\s*\|/i.test(t)) {
        const c = t.replace(/^\||\|$/g, '').split('|').map(x => x.trim());
        const valor = valorDeTexto(c[4]);
        if (c.length >= 6 && /^\d{4}-\d{2}-\d{2}$/.test(c[0]) && valor != null) {
          itens.push({ data: c[0], tipo: normalizarTipo(c[1]), descricao: c[2], categoria: c[3], valor: Math.abs(valor), situacao: normalizarSituacao(c[5]), pagamento: normalizarPagamento(c[6] || '') });
          continue;
        }
      }
      if (/^\|/.test(t) || /^## Lançamentos\s*$/.test(t)) continue; // cabeçalho da tabela, refeito ao gravar
      outras.push(l);
    }
    return { itens, outras };
  }

  function totais(itens) {
    const s = (tipo, sit) => soma(itens.filter(i => i.tipo === tipo && i.situacao === sit));
    const entradas = s('entrada', 'feito'); const saidas = s('saida', 'feito'); const poupanca = s('poupanca', 'feito');
    return { entradas, saidas, poupanca, saldo: centavos(entradas - saidas - poupanca),
      previsto_entradas: s('entrada', 'previsto'), previsto_saidas: s('saida', 'previsto'), previsto_poupanca: s('poupanca', 'previsto') };
  }

  function montarMes(mes, doc, itens, outras) {
    const limpo = s => String(s ?? '').replace(/\|/g, '/').trim();
    const ordenados = itens.slice().sort((a, b) => a.data.localeCompare(b.data));
    const tabela = ordenados.length ? ['## Lançamentos', '', CABECALHO, '|---|---|---|---|---:|---|---|',
      ...ordenados.map(i => `| ${i.data} | ${i.tipo} | ${limpo(i.descricao)} | ${limpo(i.categoria)} | ${i.valor.toFixed(2)} | ${i.situacao} | ${i.pagamento || ''} |`)].join('\n') : '';
    const corpo = [tabela, outras.join('\n').trim()].filter(Boolean).join('\n\n');
    return { meta: { tipo: 'financeiro_mes', mes, ...(doc?.meta || {}), ...totais(itens) }, corpo };
  }

  function alterarMes(mes, fn) {
    return App.store.alterar(caminho(mes), doc => {
      const { itens, outras } = lerMes(doc);
      return montarMes(mes, doc, fn(itens), outras);
    }, { inline: true });
  }

  const igual = (a, b) => a.data === b.data && a.tipo === b.tipo && a.descricao === b.descricao && a.valor === b.valor && a.situacao === b.situacao;
  const semUm = (itens, alvo) => { const i = itens.findIndex(x => igual(x, alvo)); return i < 0 ? itens : itens.filter((_, j) => j !== i); };

  // Mesma data em meses seguintes (dia 31 vira o último dia do mês).
  function dataMaisMeses(iso, n) {
    const [a, m, d] = iso.split('-').map(Number);
    const ultimo = new Date(a, m - 1 + n + 1, 0).getDate();
    return App.dataISO(new Date(a, m - 1 + n, Math.min(d, ultimo)));
  }

  // repetir = quantas vezes no total (1 = só este mês). Com "numerar", a descrição ganha "(2/10)".
  async function adicionar(item, repetir = 1) {
    const { parcelar, ...base } = item;
    for (let i = 0; i < repetir; i++) {
      const data = dataMaisMeses(item.data, i);
      const descricao = repetir > 1 && parcelar ? `${base.descricao} (${i + 1}/${repetir})` : base.descricao;
      const novo = { ...base, descricao, data, situacao: i > 0 ? 'previsto' : base.situacao };
      await alterarMes(data.slice(0, 7), itens => [...itens, novo]);
    }
    App.gamificacao.registrarEvento('lancamento_financeiro', caminho(item.data.slice(0, 7)), { tipo: item.tipo });
  }
  const remover = alvo => alterarMes(alvo.data.slice(0, 7), itens => semUm(itens, alvo));
  const marcarFeito = alvo => alterarMes(alvo.data.slice(0, 7), itens => semUm(itens, alvo).concat({ ...alvo, situacao: 'feito' }));
  async function substituir(antigo, novo) {
    if (antigo.data.slice(0, 7) === novo.data.slice(0, 7)) return alterarMes(novo.data.slice(0, 7), itens => semUm(itens, antigo).concat(novo));
    await alterarMes(novo.data.slice(0, 7), itens => [...itens, novo]);
    return remover(antigo);
  }

  // ---- consultas (também usadas no Início, no briefing e no sino) ----
  const meses = () => App.store.listar({ pasta: PASTA, tipo: 'financeiro_mes' });
  const todos = () => meses().flatMap(d => lerMes(d).itens);
  const doMes = mes => lerMes(App.store.obter(caminho(mes))).itens;
  const saldoGeral = () => centavos(todos().filter(i => i.situacao === 'feito').reduce((a, i) => a + (i.tipo === 'entrada' ? i.valor : -i.valor), 0));
  // Planejados a partir de hoje (e os atrasados, que ficaram sem marcar).
  const planejados = () => todos().filter(i => i.situacao === 'previsto').sort((a, b) => a.data.localeCompare(b.data));
  function resumo() {
    const mes = App.hoje().slice(0, 7);
    const t = totais(doMes(mes));
    const prox = planejados().filter(i => i.tipo === 'saida');
    return { ...t, saldoGeral: saldoGeral(), proximos: prox, temDados: meses().length > 0 };
  }

  // ---- formulário ----
  function formulario(inicial, aoSalvar) {
    const i = inicial || {};
    const tipo = el('select', {}, Object.entries(TIPOS).map(([v, r]) => el('option', { value: v, text: r, selected: (i.tipo || 'saida') === v })));
    const descricao = el('input', { type: 'text', value: i.descricao || '', placeholder: 'ex.: Aluguel, Mercado, Salário' });
    const valor = el('input', { type: 'text', inputmode: 'decimal', value: i.valor != null ? String(i.valor).replace('.', ',') : '', placeholder: '0,00' });
    const data = el('input', { type: 'date', value: i.data || App.hoje() });
    const lista = el('datalist', { id: 'cats-' + Math.random().toString(36).slice(2, 7) });
    const categoria = el('input', { type: 'text', value: i.categoria || '', list: lista.id, placeholder: 'ex.: Moradia' });
    const nomeOutro = el('input', { type: 'text', value: '', placeholder: 'ex.: Cartas Pokémon, moedas antigas, tênis' });
    const campoOutro = App.campo('Nome do investimento', nomeOutro);
    const ajustarOutro = () => { campoOutro.hidden = !(tipo.value === 'poupanca' && categoria.value === OUTRO); };
    categoria.addEventListener('input', ajustarOutro);
    const pagamento = el('select', {}, el('option', { value: '', text: '—' }),
      Object.entries(PAGAMENTOS).map(([v, r]) => el('option', { value: v, text: r, selected: i.pagamento === v })));
    const campoPagamento = App.campo('Forma de pagamento', pagamento, { voz: false });
    const ajustarTipo = () => {
      const usadas = todos().filter(x => x.tipo === tipo.value).map(x => x.categoria).filter(Boolean);
      lista.replaceChildren(...[...new Set([...CATEGORIAS[tipo.value], ...(tipo.value === 'poupanca' ? [OUTRO] : []), ...usadas])].map(c => el('option', { value: c })));
      categoria.placeholder = tipo.value === 'poupanca' ? 'ex.: Tesouro Selic' : tipo.value === 'entrada' ? 'ex.: Salário' : 'ex.: Moradia';
      campoPagamento.hidden = tipo.value !== 'saida';
      ajustarOutro();
    };
    tipo.addEventListener('change', ajustarTipo); ajustarTipo();
    const previsto = el('input', { type: 'checkbox', id: 'fin-prev-' + lista.id, checked: i.situacao ? i.situacao === 'previsto' : false });
    data.addEventListener('change', () => { if (!inicial) previsto.checked = data.value > App.hoje(); });
    const repetir = el('input', { type: 'number', min: 1, max: 120, step: 1, value: 1, inputmode: 'numeric' });
    const parcelar = el('input', { type: 'checkbox', id: 'fin-parc-' + lista.id });
    const opcaoParcelar = el('div', { class: 'opcao largo', hidden: true }, parcelar, el('label', { for: parcelar.id, text: 'Numerar as vezes na descrição, ex.: (1/10)' }));
    repetir.addEventListener('input', () => { opcaoParcelar.hidden = !(Number(repetir.value) > 1); });

    const salvar = async () => {
      const v = valorDeTexto(valor.value);
      if (!descricao.value.trim()) { descricao.focus(); App.toast('Escreva o que é o lançamento.', 'erro'); return; }
      if (!v) { valor.focus(); App.toast('Digite um valor maior que zero.', 'erro'); return; }
      if (!data.value) { data.focus(); return; }
      const outro = tipo.value === 'poupanca' && categoria.value === OUTRO;
      if (outro && !nomeOutro.value.trim()) { nomeOutro.focus(); App.toast('Escreva o nome do investimento (ex.: Cartas Pokémon).', 'erro'); return; }
      const vezes = Math.round(Number(repetir.value));
      if (!inicial && (!vezes || vezes < 1 || vezes > 120)) { repetir.focus(); App.toast('Repetir: escolha de 1 a 120 vezes.', 'erro'); return; }
      const item = { data: data.value, tipo: tipo.value, descricao: descricao.value.trim(), categoria: outro ? nomeOutro.value.trim() : categoria.value.trim() || 'Outros',
        valor: centavos(Math.abs(v)), situacao: previsto.checked ? 'previsto' : 'feito', pagamento: tipo.value === 'saida' ? pagamento.value : '' };
      if (!inicial) item.parcelar = parcelar.checked;
      await aoSalvar(item, vezes || 1);
    };
    return {
      salvar,
      no: el('div', { class: 'grade-form form-financeiro' },
        App.campo('Tipo', tipo, { voz: false }),
        App.campo('Descrição', descricao),
        App.campo('Valor (R$)', valor, { voz: false }),
        App.campo('Data', data, { voz: false }),
        el('div', {}, App.campo('Categoria', categoria, { voz: false }), lista),
        campoOutro,
        campoPagamento,
        inicial ? null : App.campo('Repetir (quantas vezes, 1 por mês)', repetir, { voz: false }),
        inicial ? null : opcaoParcelar,
        el('div', { class: 'opcao largo' }, previsto, el('label', { for: previsto.id, text: 'Ainda vai acontecer (planejado para essa data)' }))),
    };
  }

  function editar(item) {
    const f = formulario(item, async novo => {
      if (await salvarErro(substituir(item, novo))) { dlg.close(); App.toast('Lançamento atualizado.'); }
    });
    const dlg = App.dialogo('Editar lançamento', f.no, [
      el('button', { type: 'button', class: 'perigo', text: 'Excluir', onclick: async () => {
        if (App.confirmar(`Excluir "${item.descricao}" (${brl(item.valor)})?`) && await salvarErro(remover(item))) dlg.close();
      } }),
      el('span', { class: 'espaco' }),
      el('button', { type: 'button', class: 'secundario', text: 'Cancelar', onclick: () => dlg.close() }),
      el('button', { type: 'button', text: 'Salvar', onclick: f.salvar }),
    ]);
  }

  const numero = (rotulo, valor, classe = '') => el('div', { class: 'kpi ' + classe }, el('span', { class: 'kpi-rotulo', text: rotulo }), el('strong', { class: 'kpi-valor', text: valor }));
  const SINAL = { entrada: '+ ', saida: '− ', poupanca: '→ ' };

  function linhaItem(item, redesenhar) {
    const n = App.diasAte(item.data);
    const atrasado = item.situacao === 'previsto' && n < 0;
    return el('li', { class: 'lancamento ' + item.tipo + (item.situacao === 'previsto' ? ' previsto' : '') },
      el('span', { class: 'lancamento-data', text: App.fmtData(item.data).slice(0, 5) }),
      el('span', { class: 'lancamento-info' },
        el('button', { type: 'button', class: 'link', text: item.descricao, onclick: () => editar(item) }),
        el('span', { class: 'selos' },
          el('span', { class: 'selo', text: item.categoria }),
          item.tipo === 'poupanca' ? el('span', { class: 'selo sucesso', text: 'guardado' }) : null,
          item.pagamento ? el('span', { class: 'selo pagamento', text: PAGAMENTOS[item.pagamento] }) : null,
          item.situacao === 'previsto' ? el('span', { class: 'selo ' + (atrasado ? 'perigo' : 'info'), text: atrasado ? 'atrasado' : n === 0 ? 'planejado · hoje' : 'planejado' }) : null)),
      el('strong', { class: 'lancamento-valor', text: SINAL[item.tipo] + brl(item.valor) }),
      el('span', { class: 'acoes' },
        item.situacao === 'previsto' ? el('button', { type: 'button', class: 'icone', title: 'Marcar como feito', 'aria-label': `Marcar ${item.descricao} como feito`,
          onclick: async () => { if (await salvarErro(marcarFeito(item))) redesenhar(); } }, App.icone('check')) : null,
        el('button', { type: 'button', class: 'icone', title: 'Excluir', 'aria-label': `Excluir ${item.descricao}`,
          onclick: async () => { if (App.confirmar(`Excluir "${item.descricao}" (${brl(item.valor)})?`) && await salvarErro(remover(item))) redesenhar(); } }, App.icone('lixeira'))));
  }

  // Lançamentos do mês em ordem de data, do início ao fim do mês.
  function listaDoMes(itens, redesenhar) {
    if (!itens.length) return el('p', { class: 'vazio', text: 'Nenhum lançamento neste mês.' });
    const ordenados = [...itens].sort((x, y) => x.data.localeCompare(y.data));
    return el('ul', { class: 'lista-lancamentos' }, ordenados.map(i => linhaItem(i, redesenhar)));
  }

  // ---- gráfico de pizza interativo ----
  // fatias: [{ nome, valor, itens }]. Passar o mouse ou focar mostra o valor no centro; clicar fixa e lista os lançamentos.
  function pizza(fatias, { vazio, titulo, aoEscolher, escolhida }) {
    if (!fatias.length) return el('p', { class: 'vazio', text: vazio });
    const total = fatias.reduce((a, f) => a + f.valor, 0);
    const NS = 'http://www.w3.org/2000/svg';
    const no = (tag, at = {}, ...filhos) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(at)) n.setAttribute(k, v); n.append(...filhos); return n; };
    const C = 110; const R = 100; const RI = 58;
    const svg = no('svg', { viewBox: '0 0 220 220', class: 'pizza', role: 'group', 'aria-label': titulo });
    const centroNome = no('text', { x: C, y: C - 6, class: 'pizza-centro-nome', 'text-anchor': 'middle' }, 'Total');
    const centroValor = no('text', { x: C, y: C + 16, class: 'pizza-centro-valor', 'text-anchor': 'middle' }, brl(total));
    const pt = (ang, r) => [C + r * Math.cos(ang), C + r * Math.sin(ang)];
    const fatiasSvg = []; const itensLegenda = [];
    const fixa = fatias.findIndex(f => f.nome === escolhida);
    const mostrar = i => {
      fatiasSvg.forEach((f, j) => f.classList.toggle('ativa', j === i));
      itensLegenda.forEach((f, j) => f.classList.toggle('ativa', j === i));
      if (i == null || i < 0) { centroNome.textContent = 'Total'; centroValor.textContent = brl(total); return; }
      const f = fatias[i];
      centroNome.textContent = `${f.nome.length > 14 ? f.nome.slice(0, 13) + '…' : f.nome} · ${Math.round((f.valor / total) * 100)}%`;
      centroValor.textContent = brl(f.valor);
    };
    const voltar = () => mostrar(fixa);
    const escolher = f => aoEscolher(f.nome === escolhida ? null : f.nome);
    let ang = -Math.PI / 2;
    fatias.forEach((f, i) => {
      const frac = f.valor / total; const fim = ang + frac * 2 * Math.PI;
      let d;
      if (frac >= 0.9999) {
        d = `M ${C} ${C - R} A ${R} ${R} 0 1 1 ${C - 0.01} ${C - R} L ${C - 0.01} ${C - RI} A ${RI} ${RI} 0 1 0 ${C} ${C - RI} Z`;
      } else {
        const grande = fim - ang > Math.PI ? 1 : 0;
        const [x1, y1] = pt(ang, R); const [x2, y2] = pt(fim, R); const [x3, y3] = pt(fim, RI); const [x4, y4] = pt(ang, RI);
        d = `M ${x1} ${y1} A ${R} ${R} 0 ${grande} 1 ${x2} ${y2} L ${x3} ${y3} A ${RI} ${RI} 0 ${grande} 0 ${x4} ${y4} Z`;
      }
      const meio = (ang + fim) / 2;
      const forma = no('path', { d, class: 'pizza-fatia', fill: CORES[i % CORES.length], tabindex: 0, role: 'button',
        'aria-label': `${f.nome}: ${brl(f.valor)}, ${Math.round(frac * 100)}%` });
      forma.style.setProperty('--dx', `${(Math.cos(meio) * 6).toFixed(2)}px`); forma.style.setProperty('--dy', `${(Math.sin(meio) * 6).toFixed(2)}px`);
      forma.addEventListener('mouseenter', () => mostrar(i));
      forma.addEventListener('focus', () => mostrar(i));
      forma.addEventListener('mouseleave', voltar);
      forma.addEventListener('blur', voltar);
      forma.addEventListener('click', () => escolher(f));
      forma.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); escolher(f); } });
      fatiasSvg.push(forma); svg.append(forma);
      ang = fim;
    });
    svg.append(centroNome, centroValor);
    const legenda = el('ul', { class: 'pizza-legenda' }, fatias.map((f, i) => {
      const li = el('li', {}, el('button', { type: 'button', class: 'pizza-legenda-item', 'aria-pressed': String(f.nome === escolhida),
        onmouseenter: () => mostrar(i), onmouseleave: voltar, onfocus: () => mostrar(i), onblur: voltar, onclick: () => escolher(f) },
        el('span', { class: 'pizza-cor', style: `background:${CORES[i % CORES.length]}`, 'aria-hidden': 'true' }),
        el('span', { class: 'pizza-legenda-nome', text: f.nome }),
        el('span', { class: 'dica', text: `${brl(f.valor)} · ${Math.round((f.valor / total) * 100)}%` })));
      itensLegenda.push(li); return li;
    }));
    mostrar(fixa);
    const detalhe = fixa >= 0 ? el('div', { class: 'pizza-detalhe' },
      el('h3', { text: `${fatias[fixa].nome} · ${fatias[fixa].itens.length} lançamento(s)` }),
      el('ul', { class: 'lista-simples' }, fatias[fixa].itens.map(i => el('li', {},
        el('span', { text: `${App.fmtData(i.data).slice(0, 5)} · ${i.descricao}` }), el('strong', { text: brl(i.valor) }))))) : null;
    return el('div', { class: 'pizza-area' }, el('div', { class: 'pizza-figura' }, svg, legenda), detalhe);
  }

  function agrupar(itens, chave) {
    const mapa = new Map();
    for (const i of itens) { const k = chave(i); const g = mapa.get(k) || { nome: k, valor: 0, itens: [] }; g.valor += i.valor; g.itens.push(i); mapa.set(k, g); }
    return [...mapa.values()].map(g => ({ ...g, valor: centavos(g.valor) })).sort((a, b) => b.valor - a.valor);
  }

  function paraOndeFoi(itens, redesenhar) {
    const gastos = itens.filter(i => i.tipo === 'saida' || i.tipo === 'poupanca');
    const chave = estado.grafico === 'pagamento'
      ? i => (i.tipo === 'poupanca' ? 'Guardado (poupança)' : PAGAMENTOS[i.pagamento] || 'Sem forma de pagamento')
      : i => (i.tipo === 'poupanca' ? 'Guardado (poupança)' : i.categoria || 'Outros');
    const opcoes = [['categoria', 'Por categoria'], ['pagamento', 'Por forma de pagamento']];
    return el('div', { class: 'para-onde' },
      el('div', { class: 'alternador', role: 'group', 'aria-label': 'Agrupar gráfico' }, opcoes.map(([v, r]) => el('button', {
        type: 'button', 'aria-pressed': String(estado.grafico === v), text: r, onclick: () => { estado.grafico = v; estado.fatia = null; redesenhar(); } }))),
      pizza(agrupar(gastos, chave), { vazio: 'Nenhum gasto neste mês.', titulo: 'Para onde foi o dinheiro neste mês',
        escolhida: estado.fatia, aoEscolher: nome => { estado.fatia = nome; redesenhar(); } }));
  }

  // ---- aba Investimentos ----
  // Simulador: juros compostos mês a mês com aporte mensal, IR regressivo, custódia do Tesouro (0,20% a.a.).
  const ATIVOS = {
    selic: { nome: 'Tesouro Selic', ir: true, custodia: 'selic' },
    prefixado: { nome: 'Tesouro Prefixado', ir: true, custodia: true },
    ipca: { nome: 'Tesouro IPCA+', ir: true, custodia: true },
    cdb: { nome: 'CDB', ir: true },
    lci: { nome: 'LCI / LCA (isento de IR)', ir: false },
    poupanca: { nome: 'Poupança (isenta de IR)', ir: false },
  };
  function taxaAnual(ativo, t) {
    switch (ativo) {
      case 'selic': return t.selic / 100;
      case 'prefixado': return t.prefixado / 100;
      case 'ipca': return (1 + t.ipca / 100) * (1 + t.real / 100) - 1;
      case 'cdb': case 'lci': return ((t.selic - 0.1) / 100) * (t.pctCdi / 100);
      case 'poupanca': return t.selic > 8.5 ? Math.pow(1.005, 12) - 1 : (0.7 * t.selic) / 100;
      default: return 0;
    }
  }
  const aliquotaIR = dias => (dias <= 180 ? 0.225 : dias <= 360 ? 0.2 : dias <= 720 ? 0.175 : 0.15);
  function simular(ativo, { inicial, mensal, meses: n }, t) {
    const info = ATIVOS[ativo];
    const im = Math.pow(1 + taxaAnual(ativo, t), 1 / 12) - 1;
    const cm = Math.pow(1.002, 1 / 12) - 1;
    let saldo = inicial; let investido = inicial; let custodia = 0;
    const serie = [{ mes: 0, saldo, investido }];
    for (let m = 1; m <= n; m++) {
      saldo *= 1 + im;
      if (info.custodia) {
        const base = info.custodia === 'selic' ? Math.max(0, saldo - 10000) : saldo; // Tesouro Selic: isento até R$ 10 mil
        const c = base * cm; custodia += c; saldo -= c;
      }
      if (m < n) { saldo += mensal; investido += mensal; } // aporte no fim de cada mês, menos no último
      serie.push({ mes: m, saldo, investido });
    }
    const rendimento = Math.max(0, saldo - investido);
    const ir = info.ir ? rendimento * aliquotaIR(n * 30) : 0;
    return { bruto: centavos(saldo), investido: centavos(investido), ir: centavos(ir), custodia: centavos(custodia),
      liquido: centavos(saldo - ir), ganho: centavos(saldo - ir - investido), taxa: taxaAnual(ativo, t), serie };
  }

  const sim = { ativo: 'selic', inicial: '1.000,00', mensal: '200,00', meses: 24, selic: 14.75, prefixado: 13.5, ipca: 4.5, real: 7.5, pctCdi: 100 };

  function graficoEvolucao(serie) {
    const NS = 'http://www.w3.org/2000/svg';
    const no = (tag, at = {}, ...filhos) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(at)) n.setAttribute(k, v); n.append(...filhos); return n; };
    const W = 520; const H = 180; const P = 8;
    const max = Math.max(...serie.map(s => s.saldo), 1); const n = Math.max(1, serie.length - 1);
    const x = i => P + (i / n) * (W - 2 * P); const y = v => H - P - (v / max) * (H - 2 * P);
    const linha = k => serie.map((s, i) => `${i ? 'L' : 'M'} ${x(i).toFixed(1)} ${y(s[k]).toFixed(1)}`).join(' ');
    const svg = no('svg', { viewBox: `0 0 ${W} ${H}`, class: 'evolucao', role: 'img', 'aria-label': `Evolução: de ${brl(serie[0].saldo)} para ${brl(serie[serie.length - 1].saldo)} em ${n} meses` },
      no('path', { d: linha('investido'), class: 'evolucao-investido' }),
      no('path', { d: linha('saldo'), class: 'grafico-linha' }));
    const marca = no('circle', { r: 4, class: 'grafico-ponto', visibility: 'hidden' });
    const dica = el('p', { class: 'dica', text: 'Passe o mouse no gráfico para ver mês a mês. Linha cheia: saldo bruto · tracejada: quanto você colocou.' });
    svg.append(marca);
    svg.addEventListener('mousemove', e => {
      const r = svg.getBoundingClientRect(); const i = Math.round((((e.clientX - r.left) / r.width) * W - P) / (W - 2 * P) * n);
      const s = serie[Math.max(0, Math.min(n, i))];
      marca.setAttribute('cx', x(s.mes)); marca.setAttribute('cy', y(s.saldo)); marca.setAttribute('visibility', 'visible');
      dica.textContent = `Mês ${s.mes}: saldo ${brl(s.saldo)} · investido ${brl(s.investido)} · rendeu ${brl(s.saldo - s.investido)}`;
    });
    return el('div', {}, svg, dica);
  }

  function simulador() {
    const area = el('div', {});
    const num = (k, at = {}) => el('input', { type: 'number', step: 'any', value: sim[k], inputmode: 'decimal', ...at, oninput: e => { sim[k] = Number(e.target.value) || 0; calcular(); } });
    const din = k => el('input', { type: 'text', inputmode: 'decimal', value: sim[k], oninput: e => { sim[k] = e.target.value; calcular(); } });
    const ativo = el('select', { onchange: e => { sim.ativo = e.target.value; mostrarTaxas(); calcular(); } },
      Object.entries(ATIVOS).map(([v, a]) => el('option', { value: v, text: a.nome, selected: sim.ativo === v })));
    const campos = {
      selic: App.campo('Selic / CDI (% ao ano)', num('selic')),
      prefixado: App.campo('Taxa prefixada (% ao ano)', num('prefixado')),
      ipca: App.campo('IPCA esperado (% ao ano)', num('ipca')),
      real: App.campo('Juro real do IPCA+ (% ao ano)', num('real')),
      pctCdi: App.campo('Rende quanto % do CDI', num('pctCdi')),
    };
    const usa = { selic: ['selic'], prefixado: ['prefixado'], ipca: ['ipca', 'real'], cdb: ['selic', 'pctCdi'], lci: ['selic', 'pctCdi'], poupanca: ['selic'] };
    const mostrarTaxas = () => { for (const [k, c] of Object.entries(campos)) c.hidden = !usa[sim.ativo].includes(k); };
    mostrarTaxas();

    function calcular() {
      const p = { inicial: Math.max(0, valorDeTexto(sim.inicial) || 0), mensal: Math.max(0, valorDeTexto(sim.mensal) || 0), meses: Math.max(1, Math.min(600, Math.round(sim.meses) || 1)) };
      const r = simular(sim.ativo, p, sim);
      const comparacao = Object.keys(ATIVOS).map(k => ({ k, ...simular(k, p, sim) })).sort((a, b) => b.liquido - a.liquido);
      const pct = x => `${(x * 100).toFixed(2).replace('.', ',')}%`;
      area.replaceChildren(
        el('section', { class: 'kpis', 'aria-label': 'Resultado da simulação' },
          numero('Você coloca', brl(r.investido)),
          numero('Valor bruto no fim', brl(r.bruto)),
          numero('Imposto de renda', brl(r.ir), r.ir ? 'negativo' : ''),
          r.custodia ? numero('Taxa de custódia (B3)', brl(r.custodia), 'negativo') : null,
          numero('Você recebe (líquido)', brl(r.liquido), 'destaque'),
          numero('Ganho líquido', `${brl(r.ganho)} (${r.investido ? pct(r.ganho / r.investido) : '0%'})`, 'positivo')),
        el('p', { class: 'dica', text: `Taxa usada: ${pct(r.taxa)} ao ano. ${ATIVOS[sim.ativo].ir ? `IR de ${pct(aliquotaIR(p.meses * 30))} sobre o rendimento (tabela regressiva pelo prazo).` : 'Sem imposto de renda.'}` }),
        graficoEvolucao(r.serie),
        el('h3', { text: 'Comparando com os mesmos valores' }),
        el('div', { class: 'rolagem-mes' }, el('table', { class: 'tabela-comparacao' },
          el('thead', {}, el('tr', {}, ['Investimento', 'Taxa a.a.', 'Líquido no fim', 'Ganho líquido'].map(t => el('th', { scope: 'col', text: t })))),
          el('tbody', {}, comparacao.map(c => el('tr', { class: c.k === sim.ativo ? 'atual' : null },
            el('th', { scope: 'row', text: ATIVOS[c.k].nome }),
            el('td', { text: pct(c.taxa) }),
            el('td', { text: brl(c.liquido) }),
            el('td', { text: brl(c.ganho) })))))));
    }
    calcular();
    return el('section', { class: 'caixa', 'aria-labelledby': 'titulo-simulador' },
      el('h2', { id: 'titulo-simulador', text: 'Simulador de rentabilidade' }),
      el('div', { class: 'grade-form' },
        App.campo('Investimento', ativo, { voz: false }),
        App.campo('Valor inicial (R$)', din('inicial')),
        App.campo('Aporte por mês (R$)', din('mensal')),
        App.campo('Prazo (meses)', num('meses', { step: 1, min: 1, max: 600 })),
        Object.values(campos)),
      el('p', { class: 'dica', text: 'As taxas vêm preenchidas como exemplo: ajuste para as do dia (site do Tesouro Direto ou do seu banco). É uma estimativa: não considera a TR da poupança nem mudanças das taxas no caminho.' }),
      area);
  }

  function investimentos(redesenhar) {
    const aportes = todos().filter(i => i.tipo === 'poupanca');
    const feitos = aportes.filter(i => i.situacao === 'feito');
    const previstos = aportes.filter(i => i.situacao === 'previsto').sort((a, b) => a.data.localeCompare(b.data));
    const ano = App.hoje().slice(0, 4);
    const destinos = agrupar(feitos, i => i.categoria || 'Outros');
    const recentes = feitos.slice().sort((a, b) => b.data.localeCompare(a.data)).slice(0, 12);
    const alternativos = agrupar(feitos.filter(ehAlternativo), i => i.categoria).sort((a, b) => b.valor - a.valor);
    return [
      el('section', { class: 'kpis', 'aria-label': 'Resumo dos investimentos' },
        numero('Total guardado', brl(soma(feitos)), 'destaque'),
        numero(`Guardado em ${ano}`, brl(soma(feitos.filter(i => i.data.startsWith(ano)))), 'positivo'),
        numero('Aportes planejados', brl(soma(previstos))),
        numero('Destinos', String(destinos.length))),
      el('div', { class: 'duas-colunas-largas' },
        el('section', { class: 'caixa', 'aria-labelledby': 'titulo-destinos' },
          el('h2', { id: 'titulo-destinos', text: 'Para onde está indo o investimento' }),
          pizza(destinos, { vazio: 'Nenhum aporte ainda. Na aba Caixa, lance com o tipo "Poupança" e escolha o destino (ex.: Tesouro Selic).',
            titulo: 'Total guardado por destino', escolhida: estado.fatia, aoEscolher: nome => { estado.fatia = nome; redesenhar(); } })),
        el('section', { class: 'caixa', 'aria-labelledby': 'titulo-aportes' },
          el('h2', { id: 'titulo-aportes', text: 'Últimos aportes' }),
          recentes.length ? el('ul', { class: 'lista-lancamentos' }, recentes.map(i => linhaItem(i, redesenhar)))
            : el('p', { class: 'vazio', text: 'Os lançamentos do tipo "Poupança" aparecem aqui.' }),
          previstos.length ? el('p', { class: 'dica', text: `Próximo aporte planejado: ${App.fmtData(previstos[0].data)} · ${brl(previstos[0].valor)}.` }) : null)),
      el('section', { class: 'caixa', 'aria-labelledby': 'titulo-alternativos' },
        el('h2', { id: 'titulo-alternativos', text: 'Colecionáveis e outros' }),
        alternativos.length ? el('ul', { class: 'lista-simples' }, alternativos.map(a => el('li', {},
          el('span', { text: `${a.nome} · ${a.itens.length} aporte(s)` }), el('strong', { text: brl(a.valor) }))))
          : el('p', { class: 'vazio', text: 'Nada aqui ainda. Para investir em algo fora do banco (cartas Pokémon, colecionáveis, arte), lance como "Poupança" e escolha a categoria "Outro (escrever o nome)".' }),
        el('p', { class: 'dica', text: 'Esses valores mostram quanto você colocou (preço de compra). Não têm rendimento automático: o simulador abaixo vale só para renda fixa.' })),
      simulador(),
    ];
  }

  // ---- aba Caixa ----
  function caixa(redesenhar) {
    const mes = estado.mes;
    const itens = doMes(mes).sort((a, b) => a.data.localeCompare(b.data));
    const t = totais(itens);
    const geral = saldoGeral();
    const projetado = centavos(t.saldo + t.previsto_entradas - t.previsto_saidas - t.previsto_poupanca);
    const hoje = App.hoje();
    const proximos = planejados().filter(i => i.data <= App.somarDias(hoje, DIAS_PLANEJADOS));
    const f = formulario(null, async (item, repetir) => {
      const ok = await App.tentar(() => adicionar(item, repetir).then(() => true), 'Não foi possível salvar');
      if (ok) { App.toast(repetir > 1 ? `Lançado e planejado para os próximos ${repetir - 1} mês(es).` : 'Lançamento salvo.'); redesenhar(); }
    });
    const somaTipo = tipo => brl(soma(proximos.filter(i => i.tipo === tipo)));
    return [
      el('section', { class: 'kpis', 'aria-label': 'Resumo do mês' },
        numero('Entrou no mês', brl(t.entradas), 'positivo'),
        numero('Saiu no mês', brl(t.saidas), 'negativo'),
        numero('Guardado no mês', brl(t.poupanca)),
        numero('Saldo do mês', brl(t.saldo), t.saldo < 0 ? 'negativo' : ''),
        numero('Saldo previsto no fim do mês', brl(projetado), projetado < 0 ? 'negativo' : ''),
        numero('Caixa total (tudo já feito)', brl(geral), geral < 0 ? 'negativo' : 'destaque')),
      el('div', { class: 'duas-colunas-largas' },
        el('section', { class: 'caixa', 'aria-labelledby': 'titulo-novo-lanc' },
          el('h2', { id: 'titulo-novo-lanc', text: 'Novo lançamento' }),
          f.no,
          el('div', { class: 'acoes' }, el('span', { class: 'espaco' }), el('button', { type: 'button', text: 'Adicionar', onclick: f.salvar }))),
        el('section', { class: 'caixa', 'aria-labelledby': 'titulo-lancamentos' },
          el('h2', { id: 'titulo-lancamentos', text: `Lançamentos de ${nomeMes(mes)}` }),
          listaDoMes(itens, redesenhar))),
      el('div', { class: 'duas-colunas-largas' },
        el('section', { class: 'caixa', 'aria-labelledby': 'titulo-planejados' },
          el('h2', { id: 'titulo-planejados', text: `Planejados (próximos ${DIAS_PLANEJADOS} dias)` }),
          proximos.length ? el('ul', { class: 'lista-lancamentos' }, proximos.slice(0, 12).map(i => linhaItem(i, redesenhar)))
            : el('p', { class: 'vazio', text: 'Nada planejado. Ao lançar com data futura, marque "Ainda vai acontecer".' }),
          proximos.length ? el('p', { class: 'dica', text: `Saídas planejadas: ${somaTipo('saida')} · Entradas planejadas: ${somaTipo('entrada')} · Para guardar: ${somaTipo('poupanca')}` }) : null),
        el('section', { class: 'caixa', 'aria-labelledby': 'titulo-categorias' },
          el('h2', { id: 'titulo-categorias', text: 'Para onde foi o dinheiro' }),
          paraOndeFoi(itens, redesenhar))),
    ];
  }

  // A Mente avisa quando a conversa muda (resposta chegou, lançamento gravado).
  let telaAtual = null;
  App.on('mente:mudou', () => { if (estado.aba === 'mente' && telaAtual?.isConnected) render(telaAtual); });

  function render(container) {
    telaAtual = container;
    const redesenhar = () => render(container);
    const mes = estado.mes;
    const hoje = App.hoje();
    const abas = [['caixa', 'Caixa'], ['investimentos', 'Investimentos'], ['desejos', 'Lista de desejos'], ['mente', 'Mente (IA)']];
    const irMes = m => { estado.mes = m; estado.fatia = null; redesenhar(); };
    container.replaceChildren(
      el('header', { class: 'cabecalho-tela' },
        el('div', {}, el('h1', { text: 'Finanças' }),
          el('p', { class: 'resumo', text: 'Anote o que entra, o que sai e o que você guarda, e planeje os gastos que vêm pela frente.' })),
        estado.aba === 'caixa' ? el('div', { class: 'acoes' },
          el('button', { type: 'button', class: 'icone', 'aria-label': 'Mês anterior', onclick: () => irMes(somarMeses(mes, -1)) }, App.icone('esquerda')),
          el('strong', { class: 'titulo-mes', text: nomeMes(mes) }),
          el('button', { type: 'button', class: 'icone', 'aria-label': 'Próximo mês', onclick: () => irMes(somarMeses(mes, 1)) }, App.icone('direita')),
          mes !== hoje.slice(0, 7) ? el('button', { type: 'button', class: 'secundario pequeno', text: 'Este mês', onclick: () => irMes(hoje.slice(0, 7)) }) : null) : null),
      el('div', { class: 'alternador abas-financas', role: 'group', 'aria-label': 'Abas de Finanças' }, abas.map(([v, r]) => el('button', {
        type: 'button', 'aria-pressed': String(estado.aba === v), text: r, onclick: () => { estado.aba = v; estado.fatia = null; redesenhar(); } }))),
      ...(estado.aba === 'investimentos' ? investimentos(redesenhar) : estado.aba === 'desejos' ? App.desejos.secao()
        : estado.aba === 'mente' ? App.mente.secao(redesenhar) : caixa(redesenhar)));
  }

  // Lançamentos de um dia (o Calendário mostra pagamentos e recebimentos).
  const doDia = iso => doMes(iso.slice(0, 7)).filter(i => i.data === iso);
  return { render, resumo, planejados, brl, doMes, doDia, editar, totais, todos, saldoGeral, adicionar, remover, CATEGORIAS };
})();
