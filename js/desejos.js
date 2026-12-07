'use strict';
// Lista de desejos (aba de Finanças): coisas que a pessoa quer comprar, com foto, nome e preço.
// Um arquivo por item: Financeiro/Desejos/<slug>.md; fotos em Financeiro/Desejos/imagens/.
// Campos: tipo (desejo), titulo, preco, imagem (caminho na pasta) ou imagem_url, link, comprado, criado.
App.desejos = (() => {
  const { el } = App;
  const PASTA = 'Financeiro/Desejos';
  const PASTA_IMG = `${PASTA}/imagens`;
  const brl = v => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const CHAVE_ORDEM = 'bitlife.desejos.ordem';
  const ORDENS = { desc: 'Mais recentes primeiro', asc: 'Mais antigos primeiro', 'preco-desc': 'Maior preço primeiro', 'preco-asc': 'Menor preço primeiro' };
  const lerOrdem = () => { try { const o = localStorage.getItem(CHAVE_ORDEM); return o in ORDENS ? o : 'desc'; } catch { return 'desc'; } };
  const porData = (a, b) => String(a.meta.criado || '').localeCompare(String(b.meta.criado || ''));
  const porPreco = (a, b) => (Number(a.meta.preco) || 0) - (Number(b.meta.preco) || 0);
  // Comprados sempre por último; dentro de cada grupo, pela ordem escolhida (data adicionada ou preço).
  const todos = (ordem = lerOrdem()) => App.store.listar({ pasta: PASTA, tipo: 'desejo' })
    .sort((a, b) => Number(!!a.meta.comprado) - Number(!!b.meta.comprado)
      || (ordem === 'asc' ? porData(a, b) : ordem === 'desc' ? porData(b, a)
        : (ordem === 'preco-asc' ? porPreco(a, b) : porPreco(b, a)) || porData(b, a)));

  function foto(meta) {
    const img = el('img', { alt: '', loading: 'lazy' });
    if (meta.imagem) App.store.urlArquivo(String(meta.imagem)).then(u => { img.src = u; }).catch(() => img.replaceWith(semFoto()));
    else if (meta.imagem_url) { img.src = meta.imagem_url; img.referrerPolicy = 'no-referrer'; img.onerror = () => img.replaceWith(semFoto()); }
    else return semFoto();
    return img;
  }
  const semFoto = () => el('div', { class: 'desejo-sem-foto' }, App.icone('imagem'));

  function editar(doc) {
    const m = doc ? doc.meta : {};
    let arquivo = null;
    const f = {
      titulo: el('input', { type: 'text', value: m.titulo || '', required: true }),
      preco: el('input', { type: 'number', min: '0', step: '0.01', inputmode: 'decimal', value: m.preco ?? '' }),
      link: el('input', { type: 'url', value: m.link || '', placeholder: 'https://… (opcional)' }),
      imagem_url: el('input', { type: 'url', value: m.imagem_url || '', placeholder: 'ou cole o link de uma imagem' }),
    };
    const previa = el('div', { class: 'desejo-previa' }, foto(m));
    const escolher = el('input', { type: 'file', accept: 'image/*', id: 'desejo-foto', class: 'sr',
      onchange: e => {
        arquivo = e.target.files?.[0] || null; if (!arquivo) return;
        previa.replaceChildren(el('img', { alt: '', src: URL.createObjectURL(arquivo) }));
      } });
    f.imagem_url.addEventListener('change', () => { if (!arquivo && f.imagem_url.value) previa.replaceChildren(foto({ imagem_url: f.imagem_url.value })); });
    const corpo = el('div', { class: 'grade-form' },
      el('div', { class: 'campo largo desejo-foto-campo' }, previa,
        el('div', { class: 'acoes' }, escolher, el('label', { for: 'desejo-foto', class: 'botao secundario' }, App.icone('imagem'), ' Escolher foto'))),
      App.campo('Imagem por link', f.imagem_url, { largo: true, voz: false }),
      App.campo('Nome', f.titulo, { largo: true }),
      App.campo('Preço (R$)', f.preco, { voz: false }),
      App.campo('Onde comprar (link)', f.link, { voz: false }));

    const salvar = async () => {
      const t = f.titulo.value.trim();
      if (!t) { f.titulo.focus(); App.toast('Dê um nome ao item.', 'erro'); return; }
      const ok = await App.tentar(async () => {
        const meta = { ...(doc ? doc.meta : {}), tipo: 'desejo', titulo: t, preco: Number(f.preco.value) || 0,
          link: f.link.value.trim() || null, imagem_url: f.imagem_url.value.trim() || null, comprado: !!m.comprado, criado: m.criado || App.hoje() };
        if (arquivo) {
          if (!/^image\//.test(arquivo.type)) throw new Error(`"${arquivo.name}" não é uma imagem`);
          const ext = (arquivo.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg').replace('svg+xml', 'svg');
          const antiga = m.imagem;
          meta.imagem = await App.store.gravarBinario(PASTA_IMG, App.slug(t) || 'item', ext, arquivo);
          meta.imagem_url = null;
          if (antiga && await App.store.existe(antiga)) await App.store.moverParaLixeira(antiga, { avisar: false });
        }
        return doc ? App.store.gravar(doc.caminho, meta, doc.corpo) : App.store.criar(PASTA, t, meta, '');
      }, 'Não foi possível salvar');
      if (ok) { dlg.close(); App.toast('Item salvo na lista de desejos.'); }
    };
    const excluir = async () => {
      if (!App.confirmar(`Mover "${m.titulo}" para a lixeira?`)) return;
      const ok = await App.tentar(async () => {
        if (m.imagem && await App.store.existe(m.imagem)) await App.store.moverParaLixeira(m.imagem, { avisar: false });
        await App.store.moverParaLixeira(doc.caminho); return true;
      }, 'Não foi possível excluir');
      if (ok) { dlg.close(); App.toast('Item movido para .lixeira/'); }
    };
    const dlg = App.dialogo(doc ? 'Editar desejo' : 'Novo desejo', corpo, [
      doc ? el('button', { type: 'button', class: 'perigo', text: 'Excluir', onclick: excluir }) : null,
      el('span', { class: 'espaco' }),
      el('button', { type: 'button', class: 'secundario', text: 'Cancelar', onclick: () => dlg.close() }),
      el('button', { type: 'button', text: 'Salvar', onclick: salvar }),
    ]);
    f.titulo.focus();
  }

  const marcar = (doc, comprado) => App.tentar(() => App.store.gravar(doc.caminho, { ...doc.meta, comprado }, doc.corpo), 'Não foi possível salvar');

  function cartao(doc) {
    const m = doc.meta;
    return el('li', { class: 'desejo' + (m.comprado ? ' comprado' : '') },
      el('button', { type: 'button', class: 'desejo-capa', 'aria-label': `Editar ${m.titulo}`, onclick: () => editar(doc) }, foto(m)),
      el('div', { class: 'desejo-info' },
        el('strong', { class: 'desejo-nome', text: m.titulo || doc.nome }),
        el('span', { class: 'desejo-preco', text: brl(m.preco) }),
        el('div', { class: 'acoes' },
          el('label', { class: 'opcao' }, el('input', { type: 'checkbox', checked: !!m.comprado, onchange: e => marcar(doc, e.target.checked) }), ' Comprado'),
          m.link ? el('a', { href: m.link, target: '_blank', rel: 'noopener noreferrer', text: 'Ver loja' }) : null)));
  }

  // Conteúdo da aba (lista de elementos para a página de Finanças).
  function secao() {
    const docs = todos();
    const falta = docs.filter(d => !d.meta.comprado);
    const total = falta.reduce((s, d) => s + (Number(d.meta.preco) || 0), 0);
    const lista = el('ul', { class: 'lista-desejos' }, docs.map(cartao));
    return [el('section', { class: 'caixa', 'aria-labelledby': 'titulo-desejos' },
      el('div', { class: 'caixa-cabecalho' },
        el('div', {}, el('h2', { id: 'titulo-desejos', text: 'Lista de desejos' }),
          el('p', { class: 'dica', text: falta.length ? `${falta.length} item(ns) para comprar · total ${brl(total)}` : 'Coloque aqui o que você quer comprar.' })),
        el('div', { class: 'acoes' },
          docs.length > 1 ? el('select', { 'aria-label': 'Ordenar lista de desejos', onchange: e => {
            try { localStorage.setItem(CHAVE_ORDEM, e.target.value); } catch {}
            lista.replaceChildren(...todos(e.target.value).map(cartao));
          } },
            Object.entries(ORDENS).map(([v, r]) => el('option', { value: v, text: r, selected: v === lerOrdem() }))) : null,
          el('button', { type: 'button', onclick: () => editar(null) }, App.icone('mais'), ' Novo item'))),
      docs.length ? lista : el('p', { class: 'vazio', text: 'Nenhum item ainda.' }))];
  }

  return { secao, todos, editar };
})();
