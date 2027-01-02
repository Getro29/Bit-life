'use strict';
// Planejamento (aba de Finanças): objetivos com data, como comprar um carro ou viajar.
// Um arquivo por plano: Financeiro/Planejamento/<slug>.md; o corpo guarda as anotações.
// Campos: tipo (plano), titulo, data (AAAA-MM-DD), valor (quanto custa; 0 = não informado),
//   guardado (quanto já juntou), concluido, criado.
// O "guardado" é só do plano: não cria lançamento nem mexe no saldo do Caixa.
App.planejamento = (() => {
  const { el } = App;
  const PASTA = 'Financeiro/Planejamento';
  const brl = v => App.financeiro.brl(v);
  const centavos = v => Math.round(v * 100) / 100;
  const numero = v => Math.max(0, Number(v) || 0);
  const dataDe = d => String(d.meta.data || '').slice(0, 10);
  const todos = () => App.store.listar({ pasta: PASTA, tipo: 'plano' }).filter(d => !d.erro)
    .sort((a, b) => dataDe(a).localeCompare(dataDe(b)));

  function mesesAte(iso) {
    const [a, m, d] = iso.split('-').map(Number); const [ha, hm, hd] = App.hoje().split('-').map(Number);
    return Math.max(1, (a - ha) * 12 + m - hm + (d > hd ? 1 : 0));
  }
  function tempo(iso) {
    const n = App.diasAte(iso);
    if (n < 0) return n === -1 ? 'venceu ontem' : `venceu há ${-n} dias`;
    if (n === 0) return 'é hoje';
    if (n === 1) return 'falta 1 dia';
    if (n < 60) return `faltam ${n} dias`;
    const meses = Math.round(n / 30.44);
    if (meses < 24) return `faltam ${meses} meses`;
    const anos = Math.floor(meses / 12); const resto = meses % 12;
    return `faltam ${anos} anos` + (resto ? ` e ${resto} ${resto === 1 ? 'mês' : 'meses'}` : '');
  }

  // Campo de dinheiro vazio vale 0; texto que não é número devolve null.
  const lerValor = campo => (campo.value.trim() ? App.financeiro.valorDeTexto(campo.value) : 0);
  const campoDinheiro = v => el('input', { type: 'text', inputmode: 'decimal', value: numero(v) ? numero(v).toFixed(2).replace('.', ',') : '', placeholder: '0,00' });
  function conferir(campo) {
    const v = lerValor(campo);
    if (v == null || v < 0) { campo.focus(); App.toast('Digite um valor válido, como 1.500,00.', 'erro'); return null; }
    return centavos(v);
  }

  function editar(doc) {
    const m = doc ? doc.meta : {};
    const f = {
      titulo: el('input', { type: 'text', value: m.titulo || '', placeholder: 'ex.: Comprar um carro, Viajar para o Japão' }),
      data: el('input', { type: 'date', value: doc ? dataDe(doc) : '' }),
      valor: campoDinheiro(m.valor),
      guardado: campoDinheiro(m.guardado),
      notas: el('textarea', { rows: 4, value: doc ? String(doc.corpo || '').trim() : '' }),
    };
    const salvar = async () => {
      const titulo = f.titulo.value.trim();
      if (!titulo) { f.titulo.focus(); App.toast('Escreva qual é o plano.', 'erro'); return; }
      if (!f.data.value) { f.data.focus(); App.toast('Escolha até que dia.', 'erro'); return; }
      const valor = conferir(f.valor); if (valor == null) return;
      const guardado = conferir(f.guardado); if (guardado == null) return;
      const campos = { tipo: 'plano', titulo, data: f.data.value, valor, guardado };
      const ok = await App.tentar(async () => {
        if (doc) await App.store.gravar(doc.caminho, { ...doc.meta, ...campos }, f.notas.value.trim());
        else await App.store.criar(PASTA, titulo, { ...campos, concluido: false, criado: App.hoje() }, f.notas.value.trim());
        return true;
      }, 'Não foi possível salvar');
      if (ok) { dlg.close(); App.toast('Plano salvo.'); }
    };
    const excluir = async () => {
      if (!await App.confirmar(`Mover "${m.titulo}" para a lixeira?`)) return;
      if (await App.tentar(async () => { await App.store.moverParaLixeira(doc.caminho); return true; }, 'Não foi possível excluir')) dlg.close();
    };
    const dlg = App.dialogo(doc ? 'Editar plano' : 'Novo plano', el('div', { class: 'grade-form' },
      App.campo('O que você quer fazer', f.titulo, { largo: true }),
      App.campo('Até que dia', f.data, { voz: false }),
      App.campo('Quanto custa (R$, opcional)', f.valor, { voz: false }),
      App.campo('Quanto já guardou (R$, opcional)', f.guardado, { voz: false }),
      App.campo('Anotações', f.notas, { largo: true })), [
      doc ? el('button', { type: 'button', class: 'perigo', text: 'Excluir', onclick: excluir }) : null,
      el('span', { class: 'espaco' }),
      el('button', { type: 'button', class: 'secundario', text: 'Cancelar', onclick: () => dlg.close() }),
      el('button', { type: 'button', text: 'Salvar', onclick: salvar }),
    ]);
    f.titulo.focus();
  }

  const mudar = (doc, fn) => App.tentar(async () => {
    await App.store.alterar(doc.caminho, d => ({ meta: { ...d.meta, ...fn(d.meta) }, corpo: d.corpo || '' }));
    return true;
  }, 'Não foi possível salvar');

  function guardar(doc) {
    const valor = campoDinheiro(0);
    const salvar = async () => {
      const v = conferir(valor); if (v == null) return;
      if (!v) { valor.focus(); App.toast('Digite quanto você guardou.', 'erro'); return; }
      if (await mudar(doc, m => ({ guardado: centavos(numero(m.guardado) + v) }))) { dlg.close(); App.toast(`${brl(v)} somados ao plano.`); }
    };
    const dlg = App.dialogo(`Guardar para: ${doc.meta.titulo}`, el('div', { class: 'grade-form' },
      App.campo('Quanto você guardou agora (R$)', valor, { largo: true, voz: false }),
      el('p', { class: 'dica largo', text: 'Soma só neste plano. Não cria lançamento no Caixa.' })), [
      el('span', { class: 'espaco' }),
      el('button', { type: 'button', class: 'secundario', text: 'Cancelar', onclick: () => dlg.close() }),
      el('button', { type: 'button', text: 'Somar', onclick: salvar }),
    ]);
    valor.focus();
  }

  function cartao(doc) {
    const m = doc.meta; const data = dataDe(doc); const nome = String(m.titulo || doc.nome);
    const valor = numero(m.valor); const guardado = numero(m.guardado); const falta = centavos(Math.max(0, valor - guardado));
    const dias = data ? App.diasAte(data) : null;
    const pct = valor ? Math.min(100, Math.floor((guardado / valor) * 100)) : 0;
    let situacao = '';
    if (valor && !m.concluido) {
      situacao = !falta ? 'Você já juntou tudo.' : dias == null || dias < 0 ? `Faltam ${brl(falta)}.`
        : `Faltam ${brl(falta)}: guarde ${brl(Math.ceil(falta / mesesAte(data) * 100) / 100)} por mês para chegar lá.`;
    }
    return el('li', { class: 'caixa plano' + (m.concluido ? ' concluido' : '') },
      el('div', { class: 'plano-topo' },
        el('button', { type: 'button', class: 'link plano-nome', text: nome, onclick: () => editar(doc) }),
        m.concluido ? el('span', { class: 'selo sucesso', text: 'realizado' })
          : data ? el('span', { class: 'selo ' + (dias < 0 ? 'perigo' : dias <= 30 ? 'alerta' : 'info'), text: tempo(data) }) : null),
      el('p', { class: 'plano-data', text: data ? `Até ${App.fmtData(data)}` : 'Sem data' }),
      valor ? el('div', { class: 'desafio-barra plano-barra', role: 'progressbar', 'aria-label': `Guardado para ${nome}`, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pct },
        el('span', { style: `width:${pct}%` })) : null,
      valor ? el('p', { text: `${brl(guardado)} de ${brl(valor)} (${pct}%)` }) : guardado ? el('p', { text: `${brl(guardado)} guardados` }) : null,
      situacao ? el('p', { class: 'dica', text: situacao }) : null,
      doc.corpo?.trim() ? el('p', { class: 'plano-notas', text: doc.corpo.trim() }) : null,
      el('div', { class: 'acoes' },
        m.concluido ? null : el('button', { type: 'button', class: 'secundario pequeno', text: 'Guardei dinheiro', 'aria-label': `Guardei dinheiro para ${nome}`, onclick: () => guardar(doc) }),
        el('label', { class: 'opcao' }, el('input', { type: 'checkbox', checked: !!m.concluido, onchange: e => mudar(doc, () => ({ concluido: e.target.checked })) }), ' Realizado')));
  }

  function secao() {
    const lista = todos(); const abertos = lista.filter(d => !d.meta.concluido); const feitos = lista.filter(d => d.meta.concluido);
    return [
      el('div', { class: 'acoes plano-acoes' }, el('span', { class: 'espaco' }), el('button', { type: 'button', text: '+ Novo plano', onclick: () => editar(null) })),
      abertos.length ? el('ul', { class: 'lista-planos' }, abertos.map(cartao))
        : el('p', { class: 'vazio', text: 'Nenhum plano em aberto. Crie um com o que você quer fazer e até que dia, como comprar um carro ou viajar.' }),
      feitos.length ? el('details', { class: 'planos-feitos' }, el('summary', { text: `Realizados (${feitos.length})` }), el('ul', { class: 'lista-planos' }, feitos.map(cartao))) : null,
    ].filter(Boolean);
  }
  return { secao, todos, editar };
})();
