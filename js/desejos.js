'use strict';
// Lista de desejos (aba de Finanças): coisas que a pessoa quer comprar, com foto, nome e preço.
// Um arquivo por item: Financeiro/Desejos/<slug>.md; fotos em Financeiro/Desejos/imagens/.
// Campos: tipo (desejo), titulo, preco, imagem (caminho na pasta) ou imagem_url, link, comprado, criado,
//   favorito (posição na ordem de favoritos: 1 = o mais querido; arrastando os cartões no modo Favoritos).
// Itens sem preço ficam na aba "Aguardando precificação".
App.desejos = (() => {
  const { el } = App;
  const PASTA = 'Financeiro/Desejos';
  const PASTA_IMG = `${PASTA}/imagens`;
  const brl = v => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const CHAVE_ORDEM = 'bitlife.desejos.ordem';
  // Worker da Cloudflare que consulta o PSA 10 no PokemonPriceTracker (código em servidor/preco-carta/worker.js).
  // Vazio = botão "Atualizar preço" desligado.
  const URL_PRECO = 'https://preco-carta.getrocalebe2908.workers.dev/';
  const ehPriceCharting = l => /^https:\/\/(www\.)?pricecharting\.com\/([a-z]{2}\/)?game\//i.test(String(l || ''));

  // Cotação do dólar (AwesomeAPI, sem chave), guardada por 1 hora.
  let cotacaoCache = null;
  async function cotacaoDolar() {
    if (cotacaoCache && Date.now() - cotacaoCache.em < 3600e3) return cotacaoCache.valor;
    const r = await fetch('https://economia.awesomeapi.com.br/json/last/USD-BRL');
    if (!r.ok) throw new Error('não consegui a cotação do dólar');
    const valor = Number((await r.json())?.USDBRL?.bid);
    if (!(valor > 0)) throw new Error('cotação do dólar inválida');
    cotacaoCache = { valor, em: Date.now() };
    return valor;
  }
  // Grava o preço em dólar convertido para reais, sobre a versão mais recente do item.
  async function gravarDolar(doc, usd, extra = {}) {
    const cotacao = await cotacaoDolar();
    const atual = App.store.obter(doc.caminho) || doc;
    const meta = { ...atual.meta, ...extra, preco: Math.round(usd * cotacao * 100) / 100, preco_usd: usd,
      cotacao: Math.round(cotacao * 10000) / 10000, preco_atualizado: App.hoje() };
    await App.store.gravar(atual.caminho, meta, atual.corpo);
    return meta;
  }
  // Busca o PSA 10 em dólar pelo link do PriceCharting. carta_id guarda a carta achada: as próximas buscas gastam menos.
  async function atualizarPreco(doc) {
    const id = doc.meta.carta_id;
    const r = await fetch(`${URL_PRECO}?url=${encodeURIComponent(doc.meta.link)}${id ? `&id=${encodeURIComponent(id)}` : ''}`);
    const dados = await r.json().catch(() => ({}));
    const achada = dados.carta?.id ? String(dados.carta.id) : null;
    if (!r.ok || !dados.ok) {
      if (achada && achada !== String(id || '')) {
        const atual = App.store.obter(doc.caminho) || doc;
        await App.store.gravar(atual.caminho, { ...atual.meta, carta_id: achada }, atual.corpo);
      }
      throw Object.assign(new Error(dados.erro || `servidor respondeu ${r.status}`), { limite: r.status === 429 });
    }
    return gravarDolar(doc, dados.usd, achada ? { carta_id: achada } : {});
  }
  async function atualizarVarios(docs, botao) {
    if (!docs.length) { App.toast('Nenhum item com link do PriceCharting.'); return; }
    // Em lote: pula as já atualizadas hoje e começa pelas mais antigas, para o limite diário render.
    const fila = docs.length === 1 ? docs : docs.filter(d => d.meta.preco_atualizado !== App.hoje())
      .sort((a, b) => String(a.meta.preco_atualizado || '').localeCompare(String(b.meta.preco_atualizado || '')));
    if (!fila.length) { App.toast('As cartas já foram atualizadas hoje.'); return; }
    if (botao) botao.disabled = true;
    let ok = 0; const falhas = [];
    for (const [i, d] of fila.entries()) {
      try { await atualizarPreco(d); ok++; } catch (e) {
        if (e.limite) { falhas.push(...fila.slice(i).map(() => e.message)); break; }
        falhas.push(`${d.meta.titulo}: ${e.message}`);
      }
    }
    if (botao) botao.disabled = false;
    if (ok) App.toast(`${ok} preço(s) atualizado(s) pelo PSA 10.`);
    if (falhas.length) App.toast(`Não atualizei ${falhas.length}: ${[...new Set(falhas)].slice(0, 2).join(' · ')}`, 'erro');
  }
  // "1,234.56", "1.234,56", "1234,5" e "1,234" → número. O último separador só é decimal com 1 ou 2 dígitos depois.
  function lerDolar(texto) {
    const t = String(texto || '').replace(/[^\d.,]/g, '');
    const m = t.match(/^(.*)[.,](\d{1,2})$/);
    const n = m ? Number(`${m[1].replace(/[.,]/g, '') || 0}.${m[2]}`) : Number(t.replace(/[.,]/g, ''));
    return n > 0 && isFinite(n) ? n : null;
  }
  // Preço na mão: a pessoa vê o PSA 10 no PriceCharting e digita em dólar; não depende da API.
  function precoNaMao(doc) {
    const valor = el('input', { type: 'text', inputmode: 'decimal', placeholder: 'ex.: 125,50', autocomplete: 'off' });
    const conta = el('p', { class: 'dica', 'aria-live': 'polite' });
    valor.addEventListener('input', async () => {
      const usd = lerDolar(valor.value);
      if (!usd) { conta.textContent = ''; return; }
      try { const c = await cotacaoDolar(); if (lerDolar(valor.value) === usd) conta.textContent = `US$ ${usd.toFixed(2).replace('.', ',')} = ${brl(usd * c)}`; }
      catch (e) { conta.textContent = e.message; }
    });
    const salvar = async () => {
      const usd = lerDolar(valor.value);
      if (!usd) { valor.focus(); App.toast('Digite o preço em dólar.', 'erro'); return; }
      const ok = await App.tentar(() => gravarDolar(doc, usd), 'Não foi possível salvar o preço');
      if (ok) { dlg.close(); App.toast('Preço salvo em reais.'); }
    };
    valor.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); salvar(); } });
    const dlg = App.dialogo(`Preço de ${doc.meta.titulo}`, el('div', { class: 'grade-form' },
      el('p', { class: 'dica campo largo' }, 'Veja o valor PSA 10 na página da carta e digite aqui. ',
        el('a', { href: doc.meta.link, target: '_blank', rel: 'noopener noreferrer', text: 'Abrir no PriceCharting' })),
      App.campo('PSA 10 em dólar (US$)', valor, { largo: true, voz: false }), conta), [
      el('span', { class: 'espaco' }),
      el('button', { type: 'button', class: 'secundario', text: 'Cancelar', onclick: () => dlg.close() }),
      el('button', { type: 'button', text: 'Salvar', onclick: salvar }),
    ]);
    valor.focus();
  }
  const ORDENS = { favoritos: 'Favoritos (arraste para ordenar)', 'preco-desc': 'Maior preço primeiro', 'preco-asc': 'Menor preço primeiro' };
  const lerOrdem = () => { try { const o = localStorage.getItem(CHAVE_ORDEM); return o in ORDENS ? o : 'preco-desc'; } catch { return 'preco-desc'; } };
  const porData = (a, b) => String(a.meta.criado || '').localeCompare(String(b.meta.criado || ''));
  const porPreco = (a, b) => (Number(a.meta.preco) || 0) - (Number(b.meta.preco) || 0);
  // Comprados sempre por último; dentro de cada grupo, pela ordem escolhida (data adicionada ou preço).
  const rank = d => (Number(d.meta.favorito) > 0 ? Number(d.meta.favorito) : Infinity);
  const porFavorito = (a, b) => (rank(a) === rank(b) ? 0 : rank(a) < rank(b) ? -1 : 1);
  const temPreco = d => Number(d.meta.preco) > 0;
  const todos = (ordem = lerOrdem()) => App.store.listar({ pasta: PASTA, tipo: 'desejo' })
    .sort((a, b) => Number(!!a.meta.comprado) - Number(!!b.meta.comprado)
      || (ordem === 'favoritos' ? porFavorito(a, b) : ordem === 'preco-asc' ? porPreco(a, b) : porPreco(b, a)) || porData(b, a));
  let aba = 'preco'; // 'preco' ou 'sem-preco'
  let termo = '';     // texto da pesquisa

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
        // Link trocado = outra carta: esquece a que estava guardada.
        if (meta.link !== (m.link || null)) delete meta.carta_id;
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

  function cartao(doc, arrastavel) {
    const m = doc.meta;
    return el('li', { class: 'desejo' + (m.comprado ? ' comprado' : ''), 'data-caminho': doc.caminho },
      arrastavel ? el('button', { type: 'button', class: 'desejo-alca', title: 'Arraste para mudar a ordem', 'aria-label': `Mover ${m.titulo}` }, '⠿') : null,
      el('button', { type: 'button', class: 'desejo-capa', 'aria-label': `Editar ${m.titulo}`, onclick: () => editar(doc) }, foto(m)),
      el('div', { class: 'desejo-info' },
        el('strong', { class: 'desejo-nome', text: m.titulo || doc.nome }),
        el('span', { class: 'desejo-preco', text: temPreco(doc) ? brl(m.preco) : 'Sem preço' }),
        m.preco_usd ? el('span', { class: 'dica desejo-usd', text: `PSA 10 US$ ${Number(m.preco_usd).toFixed(2).replace('.', ',')}${m.preco_atualizado ? ' · ' + App.fmtData(m.preco_atualizado).slice(0, 5) : ''}` }) : null,
        URL_PRECO && ehPriceCharting(m.link) ? el('button', { type: 'button', class: 'secundario pequeno', text: '↻ Atualizar preço',
          onclick: e => atualizarVarios([doc], e.currentTarget) }) : null,
        ehPriceCharting(m.link) ? el('button', { type: 'button', class: 'secundario pequeno', text: 'Preço na mão', onclick: () => precoNaMao(doc) }) : null,
        el('div', { class: 'acoes' },
          el('label', { class: 'opcao' }, el('input', { type: 'checkbox', checked: !!m.comprado, onchange: e => marcar(doc, e.target.checked) }), ' Comprado'),
          m.link ? el('a', { href: m.link, target: '_blank', rel: 'noopener noreferrer', text: 'Ver loja' }) : null)));
  }

  // Arrastar pela alça (mouse ou dedo). Ao soltar, grava a nova posição de favorito de cada item da lista.
  function ativarArrasto(lista) {
    lista.addEventListener('pointerdown', e => {
      const alca = e.target.closest('.desejo-alca'); if (!alca) return;
      const item = alca.closest('li'); e.preventDefault();
      item.classList.add('arrastando');
      document.body.classList.add('arrastando-desejo');
      const mover = ev => {
        ev.preventDefault();
        const alvo = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.lista-desejos > li');
        if (!alvo || alvo === item || alvo.parentNode !== lista) return;
        const r = alvo.getBoundingClientRect();
        const depois = ev.clientY > r.bottom - 4 || (ev.clientY >= r.top && ev.clientX > r.left + r.width / 2);
        lista.insertBefore(item, depois ? alvo.nextSibling : alvo);
      };
      const soltar = async () => {
        window.removeEventListener('pointermove', mover); window.removeEventListener('pointerup', soltar); window.removeEventListener('pointercancel', soltar);
        item.classList.remove('arrastando'); document.body.classList.remove('arrastando-desejo');
        await salvarOrdem(lista);
      };
      // Ouvintes na janela: mover o cartão no DOM faria a alça perder a captura do ponteiro.
      window.addEventListener('pointermove', mover); window.addEventListener('pointerup', soltar); window.addEventListener('pointercancel', soltar);
    });
    // Teclado: setas na alça movem o item.
    lista.addEventListener('keydown', async e => {
      const alca = e.target.closest('.desejo-alca'); if (!alca) return;
      const item = alca.closest('li');
      if (['ArrowUp', 'ArrowLeft'].includes(e.key) && item.previousElementSibling) lista.insertBefore(item, item.previousElementSibling);
      else if (['ArrowDown', 'ArrowRight'].includes(e.key) && item.nextElementSibling) lista.insertBefore(item.nextElementSibling, item);
      else return;
      e.preventDefault(); alca.focus(); await salvarOrdem(lista);
    });
  }
  // Numera 1..n os itens da aba na ordem da tela; os da outra aba mantêm a posição relativa depois deles.
  async function salvarOrdem(lista) {
    const naTela = [...lista.children].map(li => li.dataset.caminho);
    const outros = todos('favoritos').map(d => d.caminho).filter(c => !naTela.includes(c));
    const ordem = [...naTela, ...outros];
    await App.tentar(async () => {
      for (let i = 0; i < ordem.length; i++) {
        const d = App.store.obter(ordem[i]);
        if (d && Number(d.meta.favorito) !== i + 1) await App.store.gravar(d.caminho, { ...d.meta, favorito: i + 1 }, d.corpo, { inline: true });
      }
    }, 'Não foi possível salvar a ordem');
  }

  // Conteúdo da aba (lista de elementos para a página de Finanças).
  function secao() {
    const tudo = todos();
    const comPreco = tudo.filter(temPreco); const semPreco = tudo.filter(d => !temPreco(d));
    const falta = comPreco.filter(d => !d.meta.comprado);
    const total = falta.reduce((s, d) => s + (Number(d.meta.preco) || 0), 0);
    const raiz = el('section', { class: 'caixa', 'aria-labelledby': 'titulo-desejos' });
    // Pesquisa pelo nome (sem acento, sem maiúsculas). Enquanto pesquisa, o arrastar fica desligado.
    const norm = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const busca = el('input', { type: 'search', class: 'busca-desejos', placeholder: 'Pesquisar na lista…', 'aria-label': 'Pesquisar na lista de desejos', value: termo });
    const area = el('div', {});
    const desenharLista = () => {
      const ordem = lerOrdem();
      const q = norm(termo.trim());
      const daAba = todos(ordem).filter(d => (aba === 'preco' ? temPreco(d) : !temPreco(d)));
      const docs = q ? daAba.filter(d => norm(d.meta.titulo || d.nome).includes(q)) : daAba;
      const arrastavel = ordem === 'favoritos' && !q && docs.length > 1;
      const lista = el('ul', { class: 'lista-desejos' + (arrastavel ? ' arrastavel' : '') }, docs.map(d => cartao(d, arrastavel)));
      if (arrastavel) ativarArrasto(lista);
      area.replaceChildren(...[
        arrastavel ? el('p', { class: 'dica', text: 'Arraste pela alça ⠿ para mudar a ordem: o primeiro é o mais favorito.' })
          : ordem === 'favoritos' && q ? el('p', { class: 'dica', text: 'Limpe a pesquisa para arrastar e mudar a ordem.' }) : null,
        docs.length ? lista : el('p', { class: 'vazio', text: q ? `Nada encontrado para "${termo.trim()}".` : aba === 'preco' ? 'Nenhum item com preço.' : 'Nenhum item aguardando preço.' })].filter(Boolean));
    };
    busca.addEventListener('input', () => { termo = busca.value; desenharLista(); });
    const desenhar = () => {
      const ordem = lerOrdem();
      raiz.replaceChildren(
        el('div', { class: 'caixa-cabecalho' },
          el('div', {}, el('h2', { id: 'titulo-desejos', text: 'Lista de desejos' }),
            el('p', { class: 'dica', text: falta.length ? `${falta.length} item(ns) para comprar · total ${brl(total)}` : 'Coloque aqui o que você quer comprar.' })),
          el('div', { class: 'acoes' },
            tudo.length > 1 ? el('select', { 'aria-label': 'Ordenar lista de desejos', onchange: e => {
              try { localStorage.setItem(CHAVE_ORDEM, e.target.value); } catch {}
              desenhar();
            } }, Object.entries(ORDENS).map(([v, r]) => el('option', { value: v, text: r, selected: v === ordem }))) : null,
            URL_PRECO && tudo.some(d => ehPriceCharting(d.meta.link) && !d.meta.comprado) ? el('button', { type: 'button', class: 'secundario',
              text: '↻ Atualizar preços das cartas', onclick: e => atualizarVarios(tudo.filter(d => ehPriceCharting(d.meta.link) && !d.meta.comprado), e.currentTarget) }) : null,
            el('button', { type: 'button', onclick: () => editar(null) }, App.icone('mais'), ' Novo item'))),
        el('div', { class: 'desejos-filtros' },
          el('div', { class: 'alternador abas-desejos', role: 'group', 'aria-label': 'Abas da lista de desejos' },
            [['preco', `Com preço (${comPreco.length})`], ['sem-preco', `Aguardando precificação (${semPreco.length})`]].map(([v, r]) =>
              el('button', { type: 'button', 'aria-pressed': String(aba === v), text: r, onclick: () => { aba = v; desenhar(); } }))),
          tudo.length ? busca : null),
        area);
      desenharLista();
    };
    desenhar();
    return [raiz];
  }

  return { secao, todos, editar };
})();
