'use strict';
// Desafios entre amigos, sem servidor. Dois tipos:
//   - corrida: todos leem o mesmo livro (ou veem a mesma série/anime); vence quem termina em menos dias;
//   - lista:   uma lista de filmes; vence quem vê mais filmes da lista até o prazo;
//   - meta:    desafio longo de leitura (ex.: 12 livros em 2027). Conta todo livro marcado como Lido
//              com "Terminei em" dentro do período; a lista de livros planejados é opcional e vai no link.
// Cada desafio é um arquivo Desafios/<slug>.md. O placar viaja dentro de um link
// (#/desafio?d=...): quem recebe entra no desafio ou atualiza o próprio placar. Regra do usuário:
// o link leva título, autor, ano, capa, prazo, a lista de filmes e, de cada participante, nome,
// datas de início/fim e quantos filmes viu. Nada mais da pasta. Vencer dá selo, não dá XP.
App.desafios = (() => {
  const { el } = App;
  const PASTA = 'Desafios';
  const MAX_LISTA = 40;
  const MAX_PARTICIPANTES = 30;
  const CAT = { livro: 'livro', serie: 'série', anime: 'anime', filme: 'filmes' };
  const CABECALHO = '| Participante | Começou | Terminou | Dias | Vistos | Último visto | Código |';
  const ID = /^p-[a-z0-9]{1,16}$/;
  const C = () => App.compartilhar;

  const data = v => (/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? '')) ? String(v) : null);
  const maior = (a, b) => (!a ? b : !b ? a : a > b ? a : b);
  const paraData = s => { const [a, m, d] = s.split('-').map(Number); return new Date(a, m - 1, d); };
  // Começou e terminou no mesmo dia = 1 dia.
  const diasEntre = (a, b) => Math.round((paraData(b) - paraData(a)) / 86400000) + 1;
  const sorteio = () => Math.random().toString(36).slice(2, 10).padEnd(8, '0');
  const chave = t => App.slug(t);
  const nomeObra = d => d.meta.titulo || d.nome;
  const nomePerfil = () => C().limitar(App.store.obter('Caderno/perfil.md')?.meta?.nome, 40).replace(/\|/g, '/');
  const todos = () => App.store.listar({ pasta: PASTA, tipo: 'desafio' });
  const MODOS = ['corrida', 'lista', 'meta'];
  const modoDe = v => (MODOS.includes(v) ? v : 'corrida');
  const porQuantidade = modo => modo === 'lista' || modo === 'meta';
  const alvoDe = v => Math.max(1, Math.min(365, Math.floor(Number(v)) || 12));
  const tituloPadrao = (modo, obra, extra = {}) => (modo === 'lista' ? 'Quem vê mais filmes da lista?'
    : modo === 'meta' ? `${alvoDe(extra.alvo)} livros em ${String(extra.inicio || App.hoje()).slice(0, 4)}` : `Quem termina ${obra} primeiro?`);
  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

  // ---------------- corpo do arquivo ----------------
  // ## Lista  → "- Título (ano)"      ## Placar → tabela, uma linha por participante.
  // Linhas fora desse formato (edições no Obsidian) são mantidas.
  function linha(r) {
    const comecou = data(r.comecou); const terminou = data(r.terminou);
    const ok = !!(comecou && terminou && terminou >= comecou);
    return {
      id: ID.test(String(r.id)) ? String(r.id) : null,
      nome: C().limitar(r.nome, 40).replace(/\|/g, '/') || 'Sem nome',
      comecou, terminou: ok ? terminou : null, dias: ok ? diasEntre(comecou, terminou) : null,
      vistos: Math.max(0, Math.min(999, Math.floor(Number(r.vistos)) || 0)), ultimo: data(r.ultimo),
    };
  }
  const instantaneo = p => linha(p); // tira campos só de tela (eu, obra, contados)

  function lerCorpo(corpo) {
    const lista = []; const participantes = []; const outras = [];
    let secao = '';
    for (const l of String(corpo || '').split('\n')) {
      const t = l.trim();
      if (/^## Lista\s*$/i.test(t)) { secao = 'lista'; continue; }
      if (/^## Placar\s*$/i.test(t)) { secao = 'placar'; continue; }
      if (/^#{1,6}\s/.test(t)) secao = '';
      if (secao && !t) continue;
      if (secao === 'lista') {
        const [cab, autor, capa] = t.split(/\s+\|\s+/);
        const m = cab.match(/^[-*]\s+(?:\[[ xX]\]\s+)?(.+?)(?:\s+\((\d{4})\))?$/);
        if (m) { lista.push({ titulo: m[1].trim(), ano: m[2] || null, autor: autor && autor.trim() !== '-' ? autor.trim() : null, capa: C().urlSegura(capa?.trim()) || null }); continue; }
      }
      if (secao === 'placar' && t.startsWith('|')) {
        const c = t.replace(/^\||\|$/g, '').split('|').map(x => x.trim());
        if (c.length >= 7 && ID.test(c[6])) {
          participantes.push(linha({ id: c[6], nome: c[0], comecou: c[1], terminou: c[2], vistos: c[4], ultimo: c[5] }));
          continue;
        }
        if (/^\|\s*:?-|^\|\s*Participante\s*\|/i.test(t)) continue; // cabeçalho, refeito ao gravar
      }
      outras.push(l);
    }
    return { lista, participantes, outras };
  }

  function montarCorpo(lista, participantes, outras = []) {
    const limpo = s => String(s ?? '').replace(/\|/g, '/');
    const partes = [];
    const extra = f => (f.autor || f.capa ? ` | ${limpo(f.autor || '-')}${f.capa ? ` | ${f.capa}` : ''}` : '');
    if (lista.length) partes.push(['## Lista', '', ...lista.map(f => `- ${limpo(f.titulo)}${f.ano ? ` (${f.ano})` : ''}${extra(f)}`)].join('\n'));
    if (participantes.length) {
      partes.push(['## Placar', '', CABECALHO, '|---|---|---|---:|---:|---|---|',
        ...participantes.map(p => `| ${limpo(p.nome)} | ${p.comecou || ''} | ${p.terminou || ''} | ${p.dias ?? ''} | ${p.vistos || ''} | ${p.ultimo || ''} | ${p.id} |`)].join('\n'));
    }
    const resto = outras.join('\n').trim();
    if (resto) partes.push(resto);
    return partes.join('\n\n') + '\n';
  }

  // Meta de leitura: cada pessoa tem a própria lista. As dos amigos ficam no arquivo em seções
  // "## Lista de <nome> (p-xxxx)", que lerCorpo deixa em "outras" e são lidas/escritas aqui.
  const CAB_OUTRA = /^## Lista de (.*) \((p-[a-z0-9]{1,16})\)\s*$/i;
  function lerItemLista(t) {
    const [cab, autor, capa] = t.split(/\s+\|\s+/);
    const m = cab.match(/^[-*]\s+(?:\[[ xX]\]\s+)?(.+?)(?:\s+\((\d{4})\))?$/);
    return m ? { titulo: m[1].trim(), ano: m[2] || null, autor: autor && autor.trim() !== '-' ? autor.trim() : null, capa: C().urlSegura(capa?.trim()) || null } : null;
  }
  function separarOutras(outras) {
    const listas = new Map(); const resto = []; let atual = null;
    for (const l of outras) {
      const h = l.trim().match(CAB_OUTRA);
      if (h) { atual = { nome: h[1].trim(), lista: [] }; listas.set(h[2], atual); continue; }
      if (/^#{1,6}\s/.test(l.trim())) atual = null;
      if (atual) { const f = lerItemLista(l.trim()); if (f) atual.lista.push(f); continue; }
      resto.push(l);
    }
    return { listas, resto };
  }
  function juntarOutras(resto, listas) {
    const limpo = s => String(s ?? '').replace(/\|/g, '/');
    const extra = f => (f.autor || f.capa ? ` | ${limpo(f.autor || '-')}${f.capa ? ` | ${f.capa}` : ''}` : '');
    const blocos = [...listas].filter(([, x]) => x.lista.length).map(([id, x]) =>
      [`## Lista de ${limpo(x.nome).replace(/[()]/g, '')} (${id})`, '', ...x.lista.map(f => `- ${limpo(f.titulo)}${f.ano ? ` (${f.ano})` : ''}${extra(f)}`), ''].join('\n'));
    return [...resto, ...blocos.flatMap(b => ['', ...b.split('\n')])];
  }

  function info(doc) {
    const m = doc.meta || {};
    const { lista, participantes, outras } = lerCorpo(doc.corpo);
    const { listas, resto } = separarOutras(outras);
    return { doc, m, modo: modoDe(m.modo), alvo: alvoDe(m.alvo), lista, outros: participantes.filter(p => p.id !== m.eu), outras, listasOutros: listas, resto };
  }

  // ---------------- o meu resultado (calculado dos meus livros/filmes) ----------------
  const pastaDe = cat => (cat === 'livro' ? 'Livros' : 'Entretenimento');
  function obraMinha(m) {
    const doc = m.arquivo ? App.store.obter(String(m.arquivo)) : null;
    if (doc && !doc.erro && (doc.meta.tipo === 'livro') === (m.categoria === 'livro')) return doc;
    const k = chave(m.obra);
    const lista = m.categoria === 'livro' ? App.livros.todos() : App.entretenimento.todos().filter(d => d.meta.categoria === m.categoria);
    return lista.find(d => chave(nomeObra(d)) === k) || null;
  }

  function euLinha(d) {
    const { m, modo, lista } = d;
    const entrei = data(m.entrei) || data(m.inicio) || App.hoje();
    const prazo = data(m.prazo);
    const base = { id: ID.test(String(m.eu)) ? m.eu : 'p-eu', nome: nomePerfil() || 'Você', eu: true, vistos: 0, ultimo: null, terminou: null, dias: null };
    if (modo === 'corrida') {
      const obra = obraMinha(m); const om = obra?.meta || {};
      const comecou = maior(entrei, data(om.inicio));
      const fim = data(om.fim);
      const acabou = (om.status === 'lido' || om.status === 'visto') && fim;
      const vale = acabou && fim >= comecou && (!prazo || fim <= prazo);
      return { ...base, comecou, obra, terminou: vale ? fim : null, dias: vale ? diasEntre(comecou, fim) : null,
        antes: !!(acabou && fim < comecou), atrasado: !!(acabou && prazo && fim > prazo) };
    }
    if (modo === 'meta') {
      // Vale qualquer livro lido dentro do período (do início do desafio até o prazo).
      const inicio = data(m.inicio) || entrei;
      const lidos = App.livros.todos().filter(x => x.meta.status === 'lido' && data(x.meta.fim) && x.meta.fim >= inicio && (!prazo || x.meta.fim <= prazo));
      return { ...base, comecou: inicio, vistos: lidos.length, ultimo: lidos.map(x => x.meta.fim).sort().pop() || null,
        contados: new Set(lidos.map(x => chave(nomeObra(x)))) };
    }
    const meus = new Map(App.entretenimento.todos().map(x => [chave(nomeObra(x)), x]));
    const vistos = lista.map(f => meus.get(chave(f.titulo)))
      .filter(x => x && x.meta.status === 'visto' && data(x.meta.fim) && x.meta.fim >= entrei && (!prazo || x.meta.fim <= prazo));
    return { ...base, comecou: entrei, vistos: vistos.length, ultimo: vistos.map(x => x.meta.fim).sort().pop() || null,
      contados: new Set(vistos.map(x => chave(nomeObra(x)))) };
  }

  // ---------------- placar ----------------
  // Corrida: menos dias vence (empate divide a posição). Lista: mais filmes vence; empate, quem chegou antes.
  function classificar(linhas, modo, prazo) {
    const lista = porQuantidade(modo);
    const conta = p => (lista ? p.vistos > 0 : !!p.terminou && (!prazo || p.terminou <= prazo));
    const ordem = linhas.slice().sort((a, b) => {
      if (conta(a) !== conta(b)) return conta(a) ? -1 : 1;
      if (!conta(a)) return a.nome.localeCompare(b.nome, 'pt-BR');
      return lista ? (b.vistos - a.vistos) || String(a.ultimo || '9').localeCompare(String(b.ultimo || '9'))
        : (a.dias - b.dias) || a.terminou.localeCompare(b.terminou);
    });
    let pos = 0; let anterior = null;
    return ordem.map((p, i) => {
      if (!conta(p)) return { ...p, pos: null };
      const k = lista ? `${p.vistos}|${p.ultimo}` : String(p.dias);
      if (k !== anterior) { pos = i + 1; anterior = k; }
      return { ...p, pos };
    });
  }
  const placar = d => classificar([euLinha(d), ...d.outros], d.modo, data(d.m.prazo));

  // Acaba no prazo ou quando todo mundo do placar (pelo menos 2) terminou tudo.
  function encerrado(d, linhas) {
    const prazo = data(d.m.prazo);
    if (prazo && App.hoje() > prazo) return true;
    if (linhas.length < 2) return false;
    if (d.modo === 'meta') return false; // desafio longo vai até o prazo
    return d.modo === 'lista' ? d.lista.length > 0 && linhas.every(p => p.vistos >= d.lista.length) : linhas.every(p => p.terminou);
  }
  const venci = (d, linhas) => linhas.length >= 2 && encerrado(d, linhas) && linhas.find(p => p.eu)?.pos === 1;
  // Usado pelo selo "Campeão" do Perfil.
  const vencidos = () => todos().filter(doc => { const d = info(doc); return venci(d, placar(d)); });
  const vitorias = () => vencidos().length;

  // ---------------- link ----------------
  const itemPacote = f => (f.autor || f.capa ? [f.titulo, f.ano, f.autor || null, C().urlSegura(f.capa) || null] : [f.titulo, f.ano]);
  function pacote(d) {
    const m = d.m;
    const linhas = [euLinha(d), ...d.outros].slice(0, MAX_PARTICIPANTES);
    return {
      v: 1, t: 'desafio', cod: m.codigo, titulo: m.titulo, modo: d.modo, cat: m.categoria, obra: m.obra || null, autor: m.autor || null,
      ano: m.ano || null, capa: C().urlSegura(m.capa) || null, inicio: m.inicio, prazo: m.prazo, criador: m.criador || null,
      ...(d.modo === 'meta' ? { alvo: d.alvo } : {}),
      lista: d.lista.slice(0, MAX_LISTA).map(itemPacote),
      p: linhas.map(p => [p.id, p.nome, p.comecou, p.terminou, p.vistos, p.ultimo]),
      ...(d.modo === 'meta' ? { de: m.eu, nomeDe: nomePerfil() || null,
        listas: [...(d.listasOutros || [])].slice(0, MAX_PARTICIPANTES).map(([id, x]) => [id, x.nome, x.lista.slice(0, MAX_LISTA).map(itemPacote)]) } : {}),
    };
  }
  const link = doc => `${App.nuvem?.endereco || location.origin + location.pathname}#/desafio?d=${C().codificar(pacote(info(doc)))}`;

  function lerPacote() {
    const bruto = new URLSearchParams(location.hash.split('?')[1] || '').get('d');
    if (!bruto || bruto.length > 200000) return null;
    try {
      const c = C().decodificar(bruto);
      if (!c || c.v !== 1 || c.t !== 'desafio' || !/^d-[a-z0-9]{4,16}$/.test(String(c.cod))) return null;
      // Só campos conhecidos, limpos de novo: o link pode ter sido editado à mão.
      const L = (t, n) => C().limitar(t, n).replace(/\|/g, '/');
      const modo = modoDe(c.modo);
      const obra = modo === 'corrida' ? L(c.obra) : null;
      const lerLista = arr => (Array.isArray(arr) ? arr : []).slice(0, MAX_LISTA)
        .map(f => ({ titulo: L(Array.isArray(f) ? f[0] : ''), ano: /^\d{4}$/.test(String(Array.isArray(f) ? f[1] : '')) ? String(f[1]) : null,
          autor: Array.isArray(f) ? L(f[2], 80) || null : null, capa: Array.isArray(f) ? C().urlSegura(f[3]) || null : null }))
        .filter(f => f.titulo);
      const lista = porQuantidade(modo) ? lerLista(c.lista) : [];
      const de = ID.test(String(c.de)) ? String(c.de) : null;
      const listas = new Map();
      if (modo === 'meta') {
        for (const x of (Array.isArray(c.listas) ? c.listas : []).slice(0, MAX_PARTICIPANTES)) {
          if (Array.isArray(x) && ID.test(String(x[0]))) listas.set(String(x[0]), { nome: L(x[1], 40) || 'Amigo', lista: lerLista(x[2]) });
        }
      }
      if (modo === 'corrida' ? !obra : modo === 'lista' && !lista.length) return null;
      const participantes = (Array.isArray(c.p) ? c.p : []).slice(0, MAX_PARTICIPANTES).filter(Array.isArray)
        .map(x => linha({ id: x[0], nome: x[1], comecou: x[2], terminou: x[3], vistos: x[4], ultimo: x[5] })).filter(x => x.id);
      return {
        codigo: String(c.cod), modo, obra, lista, participantes, alvo: alvoDe(c.alvo), de, listas,
        nomeDe: L(c.nomeDe, 40) || (de && participantes.find(x => x.id === de)?.nome) || L(c.criador, 40) || 'Amigo',
        titulo: L(c.titulo) || tituloPadrao(modo, obra, { alvo: c.alvo, inicio: c.inicio }),
        categoria: modo === 'lista' ? 'filme' : modo === 'meta' ? 'livro' : (['livro', 'serie', 'anime'].includes(c.cat) ? c.cat : 'livro'),
        autor: L(c.autor, 80) || null, ano: /^\d{4}$/.test(String(c.ano)) ? Number(c.ano) : null,
        capa: C().urlSegura(c.capa) || null, inicio: data(c.inicio) || App.hoje(), prazo: data(c.prazo), criador: L(c.criador, 40) || null,
      };
    } catch { return null; }
  }

  function frase(d) {
    const eu = euLinha(d);
    const quem = nomePerfil() || 'Alguém';
    const meu = d.modo === 'meta' ? ` Já li ${eu.vistos} de ${d.alvo}.` : d.modo === 'lista' ? ` Já vi ${eu.vistos} de ${d.lista.length}.` : eu.terminou ? ` Terminei em ${plural(eu.dias, 'dia', 'dias')}.` : '';
    return `${quem} te chamou para um desafio no Bit-life: ${d.m.titulo}.${meu} Veja o placar e entre também.`;
  }

  async function compartilhar(doc) {
    if (!nomePerfil()) {
      App.toast('Ponha seu nome no Perfil antes: é ele que aparece no placar dos amigos.', 'erro');
      App.perfil.editar();
      return;
    }
    const d = info(doc);
    const envio = C().enviar(link(doc), frase(d), d.modo === 'meta' ? 'Quem abrir vê o desafio, a lista de livros e o placar (nomes e quantos livros cada um leu). Nada mais da sua pasta vai junto.'
      : 'Quem abrir vê o desafio e o placar (nomes, datas e quantos filmes cada um viu). Nada mais da sua pasta vai junto.');
    sincronizarMinhaLinha(d);
    await envio;
  }

  // ---------------- arte "Essa é minha lista" ----------------
  // Imagem 1080x1350 (formato de post) com as capas da minha lista. As capas passam pelo servidor
  // do Bit-life só para o navegador poder desenhá-las (sem isso o canvas fica bloqueado).
  const URL_IMAGEM = 'https://preco-carta.getrocalebe2908.workers.dev/?imagem=';
  function carregarCapa(url) {
    return new Promise(res => {
      if (!url) { res(null); return; }
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => res(img); img.onerror = () => res(null);
      img.src = URL_IMAGEM + encodeURIComponent(url);
      setTimeout(() => res(null), 12000);
    });
  }
  function quebrar(ctx, texto, largura, maxLinhas) {
    const palavras = String(texto).split(/\s+/); const linhas = []; let atual = '';
    for (const p of palavras) {
      const t = atual ? `${atual} ${p}` : p;
      if (ctx.measureText(t).width <= largura || !atual) atual = t; else { linhas.push(atual); atual = p; }
    }
    if (atual) linhas.push(atual);
    if (linhas.length > maxLinhas) { linhas.length = maxLinhas; linhas[maxLinhas - 1] = linhas[maxLinhas - 1].replace(/\s*\S*$/, '…'); }
    return linhas;
  }
  async function desenharArte(d) {
    const css = getComputedStyle(document.documentElement);
    const cor = (v, r) => css.getPropertyValue(v).trim() || r;
    const primaria = cor('--c-base', cor('--primaria', '#e11d48'));
    const W = 1080; const H = 1350;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d');
    const fonte = getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif';
    ctx.fillStyle = '#0b0b0b'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = primaria; ctx.fillRect(0, 0, W, 14); ctx.fillRect(0, H - 14, W, 14);
    ctx.fillStyle = '#ffffff'; ctx.textBaseline = 'top';
    ctx.font = `800 82px ${fonte}`; ctx.fillText('Essa é minha lista', 70, 70);
    ctx.fillStyle = primaria; ctx.font = `700 40px ${fonte}`;
    ctx.fillText(quebrar(ctx, d.m.titulo || 'Desafio de leitura', W - 140, 1)[0], 70, 172);
    ctx.fillStyle = '#bdbdbd'; ctx.font = `500 32px ${fonte}`;
    const eu = euLinha(d);
    ctx.fillText(`${nomePerfil() || 'Eu'} · meta de ${plural(d.alvo, 'livro', 'livros')} · ${eu.vistos} lido${eu.vistos === 1 ? '' : 's'}`, 70, 226);

    const livros = d.lista.slice(0, 20);
    const n = Math.max(1, livros.length);
    const cols = n <= 4 ? 2 : n <= 9 ? 3 : n <= 16 ? 4 : 5;
    const linhas = Math.ceil(n / cols);
    const topo = 300; const base = H - 120; const gap = 26;
    const largMax = (W - 140 - gap * (cols - 1)) / cols;
    const altMax = (base - topo - gap * (linhas - 1)) / linhas;
    const cw = Math.min(largMax, altMax / 1.5); const ch = cw * 1.5;
    const x0 = (W - (cols * cw + gap * (cols - 1))) / 2;
    const imgs = await Promise.all(livros.map(f => carregarCapa(f.capa || App.livros.todos().find(x => chave(nomeObra(x)) === chave(f.titulo))?.meta?.capa)));
    livros.forEach((f, i) => {
      const x = x0 + (i % cols) * (cw + gap); const y = topo + Math.floor(i / cols) * (ch + gap);
      const img = imgs[i];
      ctx.save();
      ctx.fillStyle = '#222'; ctx.fillRect(x, y, cw, ch);
      if (img) {
        const r = Math.max(cw / img.width, ch / img.height); const iw = img.width * r; const ih = img.height * r;
        ctx.beginPath(); ctx.rect(x, y, cw, ch); ctx.clip();
        ctx.drawImage(img, x + (cw - iw) / 2, y + (ch - ih) / 2, iw, ih);
      } else {
        ctx.fillStyle = primaria; ctx.fillRect(x, y, cw, ch);
        ctx.fillStyle = '#fff'; ctx.font = `700 ${Math.round(cw / 9)}px ${fonte}`;
        quebrar(ctx, f.titulo, cw - 24, 5).forEach((l, k) => ctx.fillText(l, x + 12, y + 14 + k * cw / 7.5));
        if (f.autor) { ctx.font = `500 ${Math.round(cw / 13)}px ${fonte}`; ctx.fillText(quebrar(ctx, f.autor, cw - 24, 1)[0], x + 12, y + ch - cw / 9); }
      }
      ctx.restore();
      if (eu.contados?.has(chave(f.titulo))) {
        const r = Math.max(18, cw / 9);
        ctx.fillStyle = primaria; ctx.beginPath(); ctx.arc(x + cw - r - 8, y + r + 8, r, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#fff'; ctx.lineWidth = r / 4; ctx.beginPath();
        ctx.moveTo(x + cw - r * 1.5 - 8, y + r + 8); ctx.lineTo(x + cw - r - 10, y + r * 1.45 + 8); ctx.lineTo(x + cw - r * 0.45 - 8, y + r * 0.6 + 8); ctx.stroke();
      }
    });
    if (!d.lista.length) { ctx.fillStyle = '#bdbdbd'; ctx.font = `500 40px ${fonte}`; ctx.fillText('Lista ainda vazia.', 70, topo + 40); }
    if (d.lista.length > livros.length) { ctx.fillStyle = '#bdbdbd'; ctx.font = `500 30px ${fonte}`; ctx.fillText(`+ ${d.lista.length - livros.length} livros`, 70, base + 8); }
    ctx.fillStyle = '#ffffff'; ctx.font = `700 34px ${fonte}`; ctx.textAlign = 'right';
    ctx.fillText('Bit-life', W - 70, H - 80); ctx.textAlign = 'left';
    return new Promise(res => cv.toBlob(b => res({ blob: b, url: b ? URL.createObjectURL(b) : null }), 'image/png'));
  }

  async function compartilharArte(d) {
    if (!nomePerfil()) {
      App.toast('Ponha seu nome no Perfil antes: é ele que aparece no placar e na arte.', 'erro');
      App.perfil.editar();
      return;
    }
    const previa = el('div', { class: 'arte-previa' }, el('p', { class: 'dica', text: 'Montando a arte com as capas…' }));
    const url = link(d.doc);
    const texto = frase(d);
    let arquivo = null;
    const baixar = () => { if (!arquivo) return; const a = el('a', { href: arquivo.url, download: 'minha-lista.png' }); document.body.append(a); a.click(); a.remove(); };
    const enviarImagem = async () => {
      if (!arquivo) return;
      const f = new File([arquivo.blob], 'minha-lista.png', { type: 'image/png' });
      if (navigator.canShare?.({ files: [f] })) {
        try { await navigator.share({ files: [f], title: 'Essa é minha lista', text: `${texto}\n${url}` }); return; } catch (e) { if (e.name === 'AbortError') return; }
      }
      baixar();
      try { await navigator.clipboard.writeText(url); } catch { /* sem permissão */ }
      App.toast('Imagem baixada e link copiado. Mande os dois na conversa.');
    };
    const btImagem = el('button', { type: 'button', disabled: true, onclick: enviarImagem }, App.icone('compartilhar'), ' Compartilhar imagem');
    const btBaixar = el('button', { type: 'button', class: 'secundario', disabled: true, text: 'Baixar imagem', onclick: baixar });
    const dlg = App.dialogo('Essa é minha lista', el('div', {}, previa,
      el('p', { class: 'dica', text: 'A imagem leva as capas da sua lista. O link (botão "Mandar link") leva o desafio, as listas e o placar; quem abrir pode entrar e montar a própria lista.' })), [
      el('button', { type: 'button', class: 'secundario', onclick: () => { dlg.close(); compartilhar(d.doc); } }, 'Mandar link'),
      el('span', { class: 'espaco' }), btBaixar, btImagem,
    ]);
    dlg.classList.add('grande');
    dlg.addEventListener('close', () => { if (arquivo?.url) setTimeout(() => URL.revokeObjectURL(arquivo.url), 60000); });
    try {
      arquivo = await desenharArte(d);
      if (!arquivo?.blob) throw new Error('sem imagem');
      previa.replaceChildren(el('img', { src: arquivo.url, alt: `Arte "Essa é minha lista" com ${plural(d.lista.length, 'livro', 'livros')}` }));
      btImagem.disabled = false; btBaixar.disabled = false;
    } catch (e) {
      console.error(e);
      previa.replaceChildren(el('p', { class: 'aviso', text: 'Não consegui montar a imagem. Use "Mandar link".' }));
    }
  }

  // ---------------- entrar / atualizar ----------------
  // Corrida: o livro/série vai para "lendo"/"assistindo" com a data de hoje (ou é criado).
  async function prepararObra(p, entrei) {
    const livro = p.categoria === 'livro';
    const andamento = livro ? 'lendo' : 'vendo';
    const existente = obraMinha({ obra: p.obra, categoria: p.categoria });
    if (!existente) {
      const meta = livro
        ? { tipo: 'livro', titulo: p.obra, autor: p.autor, status: andamento, nota: null, paginas: null, inicio: entrei, fim: null, tags: [], ano: p.ano, capa: p.capa }
        : { tipo: 'entretenimento', titulo: p.obra, categoria: p.categoria, status: andamento, nota: null, criador: p.autor, ano: p.ano,
          temporadas: null, episodios: null, inicio: entrei, fim: null, capa: p.capa, tags: [] };
      return App.store.criar(pastaDe(p.categoria), p.obra, meta, '');
    }
    const s = existente.meta.status;
    if (s === 'quero-ler' || s === 'quero-ver') {
      return App.store.gravar(existente.caminho, { ...existente.meta, status: andamento, inicio: entrei, capa: existente.meta.capa || p.capa }, existente.corpo);
    }
    if (s === 'lido' || s === 'visto') {
      App.toast(`Você já terminou "${nomeObra(existente)}" antes. Se for recomeçar, marque como ${livro ? 'Lendo' : 'Assistindo'} e, ao terminar, ponha a nova data em "Terminei em".`);
    }
    return existente;
  }

  // Lista: filmes que eu ainda não tenho entram em "Quero ver".
  async function prepararLista(lista) {
    const tenho = new Set(App.entretenimento.todos().map(x => chave(nomeObra(x))));
    const faltam = lista.filter(f => { const k = chave(f.titulo); if (tenho.has(k)) return false; tenho.add(k); return true; });
    if (!faltam.length) return;
    App.emLote = true;
    try {
      for (const f of faltam) {
        await App.store.criar('Entretenimento', f.titulo, { tipo: 'entretenimento', titulo: f.titulo, categoria: 'filme', status: 'quero-ver',
          nota: null, criador: null, ano: f.ano ? Number(f.ano) : null, inicio: null, fim: null, capa: null, tags: [] }, '');
      }
    } finally { App.emLote = false; App.emit('dados'); }
  }

  // Meta de leitura: livros da lista que eu ainda não tenho entram em "Quero ler".
  async function prepararLivros(lista) {
    const tenho = new Set(App.livros.todos().map(x => chave(nomeObra(x))));
    const faltam = lista.filter(f => { const k = chave(f.titulo); if (tenho.has(k)) return false; tenho.add(k); return true; });
    if (!faltam.length) return;
    App.emLote = true;
    try {
      for (const f of faltam) {
        await App.store.criar('Livros', f.titulo, { tipo: 'livro', titulo: f.titulo, autor: f.autor || null, status: 'quero-ler', nota: null, paginas: f.paginas || null,
          inicio: null, fim: null, tags: [], ano: f.ano ? Number(f.ano) : null, capa: f.capa || null, isbn: f.isbn || null }, '');
      }
    } finally { App.emLote = false; App.emit('dados'); }
  }

  function metaDesafio(p, extra) {
    return {
      tipo: 'desafio', titulo: p.titulo, modo: p.modo, categoria: p.categoria, obra: p.obra || null, autor: p.autor || null,
      ano: p.ano ?? null, capa: p.capa || null, inicio: p.inicio, prazo: p.prazo, criador: p.criador || null, codigo: p.codigo,
      eu: 'p-' + sorteio(), entrei: maior(App.hoje(), p.inicio), arquivo: null, criado: App.hoje(), tags: [],
      ...(p.modo === 'meta' ? { alvo: alvoDe(p.alvo) } : {}), ...extra,
    };
  }

  async function entrar(p) {
    const meta = metaDesafio(p);
    if (p.modo === 'corrida') meta.arquivo = (await prepararObra(p, meta.entrei))?.caminho || null;
    else if (p.modo === 'lista') await prepararLista(p.lista);
    const eu = linha({ id: meta.eu, nome: nomePerfil() || 'Você', comecou: meta.entrei });
    const outros = p.participantes.filter(x => x.id !== meta.eu);
    if (p.modo !== 'meta') return App.store.criar(PASTA, meta.titulo, meta, montarCorpo(p.lista, [eu, ...outros]));
    return App.store.criar(PASTA, meta.titulo, meta, montarCorpo([], [eu, ...outros], juntarOutras([], listasRecebidas(new Map(), p, meta.eu))));
  }

  // Listas dos amigos vindas no link: a de quem mandou (sempre a mais nova) e as outras que ele conhece.
  function listasRecebidas(minhas, p, eu) {
    const r = new Map(minhas);
    for (const [id, x] of p.listas || []) if (id !== eu && id !== p.de && (!r.has(id) || x.lista.length >= r.get(id).lista.length)) r.set(id, x);
    if (p.de && p.de !== eu && p.lista.length) r.set(p.de, { nome: p.nomeDe, lista: p.lista });
    return r;
  }

  // Junta o placar recebido ao meu. Do mesmo participante, fica o resultado mais avançado.
  const melhor = (novo, velho, modo) => (porQuantidade(modo) ? novo.vistos >= velho.vistos : !!novo.terminou || !velho.terminou);
  function atualizar(doc, p) {
    return App.store.alterar(doc.caminho, atual => {
      if (!atual) throw new Error('desafio não encontrado');
      const d = info(atual);
      const por = new Map(d.outros.map(x => [x.id, x]));
      for (const x of p.participantes) {
        if (x.id === d.m.eu) continue;
        const velho = por.get(x.id);
        if (!velho || melhor(x, velho, d.modo)) por.set(x.id, x);
      }
      // Meta de leitura: a lista de cada amigo fica separada da minha.
      const outras = d.modo === 'meta' ? juntarOutras(d.resto, listasRecebidas(d.listasOutros, p, d.m.eu)) : d.outras;
      return { meta: atual.meta, corpo: montarCorpo(d.lista, [instantaneo(euLinha(d)), ...por.values()], outras) };
    });
  }

  // Grava uma nova lista no desafio (mantém o placar) e põe os livros novos em "Quero ler".
  async function gravarLista(doc, mudar) {
    await App.store.alterar(doc.caminho, atual => {
      const x = info(atual);
      return { meta: atual.meta, corpo: montarCorpo(mudar(x.lista).slice(0, MAX_LISTA), [instantaneo(euLinha(x)), ...x.outros], x.outras) };
    });
  }

  // "+ Adicionar livro": busca no catálogo (Google Books / Open Library) e traz capa, autor e ano.
  function adicionarLivro(d) {
    if (d.lista.length >= MAX_LISTA) { App.toast(`No máximo ${MAX_LISTA} livros na lista.`, 'erro'); return; }
    const adicionar = async r => {
      const ano = /^\d{4}$/.test(String(r.ano)) ? String(r.ano) : null;
      const f = { titulo: C().limitar(r.titulo).replace(/\|/g, '/'), ano, autor: C().limitar(r.autor, 80).replace(/\|/g, '/') || null,
        capa: C().urlSegura(r.capa) || null, paginas: r.paginas || null, isbn: r.isbn || null };
      if (!f.titulo) return;
      if (d.lista.some(x => chave(x.titulo) === chave(f.titulo))) { App.toast('Esse livro já está na lista.'); return; }
      const ok = await App.tentar(async () => {
        await gravarLista(d.doc, l => [...l, { titulo: f.titulo, ano, autor: f.autor, capa: f.capa }]);
        // Se eu já tenho o livro sem capa, aproveita a capa achada.
        const meu = App.livros.todos().find(x => chave(nomeObra(x)) === chave(f.titulo));
        if (meu && !meu.meta.capa && f.capa) await App.store.gravar(meu.caminho, { ...meu.meta, capa: f.capa, autor: meu.meta.autor || f.autor }, meu.corpo);
        else await prepararLivros([f]);
        return true;
      }, 'Não foi possível adicionar o livro');
      if (ok) App.toast(`"${f.titulo}" entrou na lista e em Leitura → Quero ler.`);
    };
    App.catalogo.dialogoBusca('livro', '', adicionar, undefined, { manual: termo => livroAMao(termo, adicionar) });
  }

  // Livro que nenhum catálogo achou: título, autor, ano e endereço da capa digitados.
  function livroAMao(termo, aoSalvar) {
    const titulo = el('input', { type: 'text', value: termo || '', required: true });
    const autor = el('input', { type: 'text' });
    const ano = el('input', { type: 'number', min: 0, max: 3000 });
    const capa = App.catalogo.blocoCapa({ capa: null, titulo: () => titulo.value, tipo: () => 'livro', termo: () => [titulo.value, autor.value].filter(Boolean).join(' '),
      aoEscolher: r => { if (!autor.value && r.autor) autor.value = r.autor; if (!ano.value && r.ano) ano.value = r.ano; } });
    const salvar = () => {
      if (!titulo.value.trim()) { App.toast('Escreva o título.', 'erro'); titulo.focus(); return; }
      dlg.close();
      aoSalvar({ titulo: titulo.value.trim(), autor: autor.value.trim() || null, ano: ano.value || null, capa: capa.valor() });
    };
    const dlg = App.dialogo('Adicionar livro à mão', el('div', { class: 'grade-form' },
      capa.no,
      App.campo('Título', titulo, { largo: true }),
      App.campo('Autor(a)', autor),
      App.campo('Ano', ano, { voz: false }),
      el('p', { class: 'dica largo', text: 'Capa: em qualquer site (Skoob, Amazon, editora), clique com o botão direito na imagem, "Copiar endereço da imagem", e cole no campo da capa.' })), [
      el('span', { class: 'espaco' }),
      el('button', { type: 'button', class: 'secundario', text: 'Cancelar', onclick: () => dlg.close() }),
      el('button', { type: 'button', text: 'Adicionar', onclick: salvar }),
    ]);
    titulo.focus();
  }

  function editarLivro(d, f) {
    const autor = el('input', { type: 'text', value: f.autor || '' });
    const ano = el('input', { type: 'number', min: 0, max: 3000, value: f.ano || '' });
    const capa = App.catalogo.blocoCapa({ capa: f.capa, titulo: () => f.titulo, tipo: () => 'livro',
      termo: () => [f.titulo, autor.value].filter(Boolean).join(' '),
      aoEscolher: r => { if (!autor.value && r.autor) autor.value = r.autor; if (!ano.value && r.ano) ano.value = r.ano; } });
    const salvar = async () => {
      const novo = { titulo: f.titulo, autor: C().limitar(autor.value.trim(), 80).replace(/\|/g, '/') || null,
        ano: /^\d{4}$/.test(ano.value) ? ano.value : null, capa: C().urlSegura(capa.valor()) || null };
      const ok = await App.tentar(async () => {
        await gravarLista(d.doc, l => l.map(x => (chave(x.titulo) === chave(f.titulo) ? novo : x)));
        const meu = App.livros.todos().find(x => chave(nomeObra(x)) === chave(f.titulo));
        if (meu && (novo.capa !== (meu.meta.capa || null) || (!meu.meta.autor && novo.autor))) {
          await App.store.gravar(meu.caminho, { ...meu.meta, capa: novo.capa || meu.meta.capa || null, autor: meu.meta.autor || novo.autor }, meu.corpo);
        }
        return true;
      }, 'Não foi possível salvar o livro');
      if (ok) { dlg.close(); App.toast('Livro atualizado.'); }
    };
    const dlg = App.dialogo(f.titulo, el('div', { class: 'grade-form' }, capa.no,
      App.campo('Autor(a)', autor), App.campo('Ano', ano, { voz: false })), [
      el('span', { class: 'espaco' }),
      el('button', { type: 'button', class: 'secundario', text: 'Cancelar', onclick: () => dlg.close() }),
      el('button', { type: 'button', text: 'Salvar', onclick: salvar }),
    ]);
  }

  // Copia um livro da lista de um amigo para a minha.
  async function copiarDoAmigo(d, f) {
    if (d.lista.some(x => chave(x.titulo) === chave(f.titulo))) { App.toast('Esse livro já está na sua lista.'); return; }
    if (d.lista.length >= MAX_LISTA) { App.toast(`No máximo ${MAX_LISTA} livros na lista.`, 'erro'); return; }
    const ok = await App.tentar(async () => { await gravarLista(d.doc, l => [...l, { ...f }]); await prepararLivros([f]); return true; }, 'Não foi possível copiar');
    if (ok) App.toast(`"${f.titulo}" entrou na sua lista e em Leitura → Quero ler.`);
  }

  async function tirarDaLista(d, f) {
    if (!await App.confirmar(`Tirar "${f.titulo}" da lista do desafio? O livro continua na sua Leitura.`)) return;
    await App.tentar(() => gravarLista(d.doc, l => l.filter(x => chave(x.titulo) !== chave(f.titulo))).then(() => true), 'Não foi possível tirar o livro');
  }

  // Estante com capas, igual à aba Livros. Capa: a da lista; se não tiver, a do meu livro.
  function estanteDesafio(d, eu, editavel, copiarPara = null) {
    const meus = new Map(App.store.conectado?.() !== false ? App.livros.todos().map(x => [chave(nomeObra(x)), x]) : []);
    return el('ul', { class: 'estante estante-desafio' }, d.lista.map(f => {
      const meu = meus.get(chave(f.titulo));
      const lido = eu?.contados?.has(chave(f.titulo));
      const corpoObra = [
          App.catalogo.capa(f.capa || meu?.meta?.capa, f.titulo),
          el('strong', { text: f.titulo }),
          el('span', { class: 'autor', text: [f.autor || meu?.meta?.autor, f.ano].filter(Boolean).join(' · ') }),
          lido ? el('span', { class: 'selo ok' }, App.icone('check'), ' lido') : meu?.meta?.status === 'lendo' ? el('span', { class: 'selo info', text: 'lendo' }) : null];
      return el('li', { class: 'livro-desafio' + (lido ? ' lido' : '') },
        editavel ? el('button', { type: 'button', class: 'obra', title: 'Editar capa, autor e ano', onclick: () => editarLivro(d, f) }, ...corpoObra)
          : el('div', { class: 'obra' }, ...corpoObra),
        copiarPara ? el('button', { type: 'button', class: 'icone tirar-livro', 'aria-label': `Pôr ${f.titulo} na minha lista`, title: 'Pôr na minha lista',
          onclick: () => copiarDoAmigo(copiarPara, f) }, '+') : null,
        editavel ? el('button', { type: 'button', class: 'icone tirar-livro', 'aria-label': `Tirar ${f.titulo} da lista`, title: 'Tirar da lista',
          onclick: () => tirarDaLista(d, f) }, App.icone('fechar')) : null);
    }));
  }

  // Editar a lista de livros de uma meta de leitura (um por linha).
  function editarLista(d) {
    const caixa = el('textarea', { rows: 12, value: d.lista.map(f => `${f.titulo}${f.ano ? ` (${f.ano})` : ''}`).join('\n'),
      placeholder: 'Um livro por linha. Ex.: O Hobbit (1937)' });
    const salvar = async () => {
      const vistos = new Set();
      const lista = caixa.value.split('\n').map(l => l.trim().match(/^(.+?)(?:\s*\((\d{4})\))?$/)).filter(Boolean)
        .map(m => ({ titulo: C().limitar(m[1]).replace(/\|/g, '/'), ano: m[2] || null }))
        .filter(f => f.titulo && !vistos.has(chave(f.titulo)) && vistos.add(chave(f.titulo)))
        .map(f => { const antes = d.lista.find(x => chave(x.titulo) === chave(f.titulo)); return antes ? { ...antes, ano: f.ano || antes.ano } : f; });
      if (lista.length > MAX_LISTA) { App.toast(`No máximo ${MAX_LISTA} livros na lista.`, 'erro'); return; }
      const ok = await App.tentar(async () => {
        await App.store.alterar(d.doc.caminho, atual => {
          const x = info(atual);
          return { meta: atual.meta, corpo: montarCorpo(lista, [instantaneo(euLinha(x)), ...x.outros], x.outras) };
        });
        await prepararLivros(lista);
        return true;
      }, 'Não foi possível salvar a lista');
      if (ok) { dlg.close(); App.toast('Lista salva. Os livros novos estão em Leitura → Quero ler.'); }
    };
    const dlg = App.dialogo('Livros do desafio', el('div', {},
      App.campo('Livros que você quer ler', caixa, { largo: true }),
      el('p', { class: 'dica', text: 'Conta qualquer livro que você marcar como Lido dentro do período, mesmo fora da lista. A lista vai junto no link.' })), [
      el('span', { class: 'espaco' }),
      el('button', { type: 'button', class: 'secundario', text: 'Cancelar', onclick: () => dlg.close() }),
      el('button', { type: 'button', text: 'Salvar lista', onclick: salvar }),
    ]);
    caixa.focus();
  }

  // ---------------- criar ----------------
  function novo() {
    const livros = App.livros.todos().filter(d => d.meta.status !== 'lido');
    const ent = App.entretenimento.todos().filter(d => d.meta.status !== 'visto');
    const series = ent.filter(d => d.meta.categoria === 'serie' || d.meta.categoria === 'anime');
    const filmes = ent.filter(d => (d.meta.categoria || 'filme') === 'filme');
    const ordenar = l => l.slice().sort((a, b) => nomeObra(a).localeCompare(nomeObra(b), 'pt-BR'));
    const opcao = d => el('option', { value: d.caminho, text: nomeObra(d) + (d.meta.status === 'lendo' || d.meta.status === 'vendo' ? ' (em andamento)' : '') });

    const modo = el('select', {},
      el('option', { value: 'corrida', text: 'Corrida: quem termina primeiro (livro, série ou anime)' }),
      el('option', { value: 'lista', text: 'Lista de filmes: quem vê mais até o prazo' }),
      el('option', { value: 'meta', text: 'Desafio longo de leitura: meta de livros no período (ex.: 12 em 2027)' }));
    const anoQueVem = new Date().getMonth() >= 10; // de novembro em diante, sugere o ano seguinte
    const anoMeta = new Date().getFullYear() + (anoQueVem ? 1 : 0);
    const alvo = el('input', { type: 'number', min: 1, max: 365, step: 1, value: 12, inputmode: 'numeric' });
    const inicioMeta = el('input', { type: 'date', value: anoQueVem ? `${anoMeta}-01-01` : App.hoje() });
    const fimMeta = el('input', { type: 'date', value: `${anoMeta}-12-31` });
    const querLer = ordenar(App.livros.todos().filter(d => d.meta.status === 'quero-ler' || d.meta.status === 'lendo'));
    const marcasLivros = querLer.map(d => ({ d, caixa: el('input', { type: 'checkbox', value: d.caminho }) }));
    const extrasLivros = el('textarea', { rows: 5, placeholder: 'Um livro por linha. Ex.: O Hobbit (1937)' });
    const campoAlvo = App.campo('Meta (quantos livros)', alvo, { voz: false });
    const campoInicioMeta = App.campo('Começa em', inicioMeta, { voz: false });
    const campoFimMeta = App.campo('Termina em', fimMeta, { voz: false });
    const campoLivros = el('fieldset', { class: 'campo largo desafio-filmes' },
      el('legend', { text: 'Livros que você quer ler (opcional)' }),
      marcasLivros.length ? el('div', { class: 'desafio-opcoes' }, marcasLivros.map(({ d, caixa }) => el('label', {}, caixa, ' ', nomeObra(d))))
        : el('p', { class: 'vazio', text: 'Nenhum livro em "Quero ler". Escreva os livros abaixo.' }));
    const campoExtrasLivros = App.campo('Outros livros', extrasLivros, { largo: true });
    const obra = el('select', {}, el('option', { value: '', text: 'Escolha…' }),
      livros.length ? el('optgroup', { label: 'Livros' }, ordenar(livros).map(opcao)) : null,
      series.length ? el('optgroup', { label: 'Séries e animes' }, ordenar(series).map(opcao)) : null);
    const marcas = ordenar(filmes).map(d => ({ d, caixa: el('input', { type: 'checkbox', value: d.caminho }) }));
    const extras = el('textarea', { rows: 4, placeholder: 'Um filme por linha. Ex.: Alien (1979)' });
    const prazo = el('input', { type: 'date', value: App.somarDias(App.hoje(), 30), min: App.hoje() });
    const titulo = el('input', { type: 'text', placeholder: 'Vazio = nome automático' });

    const campoObra = App.campo('O que todos vão ler ou assistir', obra, { voz: false, largo: true });
    const campoPrazo = App.campo('Prazo', prazo, { voz: false });
    const campoFilmes = el('fieldset', { class: 'campo largo desafio-filmes' },
      el('legend', { text: 'Filmes que você ainda não viu' }),
      marcas.length ? el('div', { class: 'desafio-opcoes' }, marcas.map(({ d, caixa }) => el('label', {}, caixa, ' ', nomeObra(d), d.meta.ano ? ` (${d.meta.ano})` : '')))
        : el('p', { class: 'vazio', text: 'Nenhum filme em "Quero ver". Escreva os filmes abaixo.' }));
    const campoExtras = App.campo('Outros filmes', extras, { largo: true });
    const aviso = el('p', { class: 'dica largo' });
    const trocar = () => {
      const l = modo.value === 'lista'; const mt = modo.value === 'meta';
      campoObra.hidden = l || mt; campoFilmes.hidden = !l; campoExtras.hidden = !l;
      campoAlvo.hidden = campoInicioMeta.hidden = campoFimMeta.hidden = campoLivros.hidden = campoExtrasLivros.hidden = !mt;
      campoPrazo.hidden = mt;
      aviso.textContent = mt ? 'Conta todo livro que você marcar como Lido com "Terminei em" dentro do período. A lista é só o seu plano e vai junto no link, para os amigos verem e copiarem.'
        : l ? 'Vence quem vir mais filmes da lista entre hoje e o prazo. Só contam filmes marcados como Visto com a data em que você viu.'
        : !livros.length && !series.length ? 'Adicione primeiro o livro (em Livros) ou a série/anime (em Filmes) em "Quero ler" ou "Quero ver".'
          : 'Vence quem terminar em menos dias, contando do dia em que entrou no desafio (ou começou, se for depois) até a data em "Terminei em".';
    };
    modo.addEventListener('change', trocar);

    const salvar = async () => {
      const hoje = App.hoje();
      const mt = modo.value === 'meta';
      if (mt) {
        if (!inicioMeta.value || !fimMeta.value || fimMeta.value <= inicioMeta.value) { App.toast('O fim precisa ser depois do começo.', 'erro'); fimMeta.focus(); return; }
        if (fimMeta.value < hoje) { App.toast('O período já terminou: escolha um fim de hoje em diante.', 'erro'); fimMeta.focus(); return; }
      } else if (!prazo.value || prazo.value < hoje) { App.toast('Escolha um prazo de hoje em diante.', 'erro'); prazo.focus(); return; }
      const base = { inicio: mt ? inicioMeta.value : hoje, prazo: mt ? fimMeta.value : prazo.value, criador: nomePerfil() || null, codigo: 'd-' + sorteio() };
      let p; let doc = null;
      if (mt) {
        const vistos = new Set();
        const lista = [
          ...marcasLivros.filter(x => x.caixa.checked).map(({ d }) => ({ titulo: nomeObra(d).replace(/\|/g, '/'), ano: /^\d{4}$/.test(String(d.meta.ano)) ? String(d.meta.ano) : null,
            autor: d.meta.autor ? C().limitar(d.meta.autor, 80).replace(/\|/g, '/') : null, capa: C().urlSegura(d.meta.capa) || null })),
          ...extrasLivros.value.split('\n').map(l => l.trim().match(/^(.+?)(?:\s*\((\d{4})\))?$/)).filter(Boolean)
            .map(m => ({ titulo: C().limitar(m[1]).replace(/\|/g, '/'), ano: m[2] || null })),
        ].filter(f => f.titulo && !vistos.has(chave(f.titulo)) && vistos.add(chave(f.titulo)));
        if (lista.length > MAX_LISTA) { App.toast(`No máximo ${MAX_LISTA} livros na lista.`, 'erro'); return; }
        p = { ...base, modo: 'meta', categoria: 'livro', obra: null, autor: null, ano: null, capa: null, lista, alvo: alvoDe(alvo.value) };
      } else if (modo.value === 'corrida') {
        doc = App.store.obter(obra.value);
        if (!doc) { App.toast('Escolha o livro, a série ou o anime.', 'erro'); obra.focus(); return; }
        const m = doc.meta;
        p = { ...base, modo: 'corrida', categoria: m.tipo === 'livro' ? 'livro' : m.categoria, obra: nomeObra(doc), autor: m.autor || m.criador || null,
          ano: m.ano ?? null, capa: C().urlSegura(m.capa) || null, lista: [] };
      } else {
        const vistos = new Set();
        const lista = [
          ...marcas.filter(x => x.caixa.checked).map(({ d }) => ({ titulo: nomeObra(d).replace(/\|/g, '/'), ano: /^\d{4}$/.test(String(d.meta.ano)) ? String(d.meta.ano) : null })),
          ...extras.value.split('\n').map(l => l.trim().match(/^(.+?)(?:\s*\((\d{4})\))?$/)).filter(Boolean)
            .map(m => ({ titulo: C().limitar(m[1]).replace(/\|/g, '/'), ano: m[2] || null })),
        ].filter(f => f.titulo && !vistos.has(chave(f.titulo)) && vistos.add(chave(f.titulo)));
        if (!lista.length) { App.toast('Escolha ou escreva pelo menos um filme.', 'erro'); return; }
        if (lista.length > MAX_LISTA) { App.toast(`No máximo ${MAX_LISTA} filmes por desafio.`, 'erro'); return; }
        p = { ...base, modo: 'lista', categoria: 'filme', obra: null, autor: null, ano: null, capa: null, lista };
      }
      p.titulo = titulo.value.trim().replace(/\|/g, '/') || tituloPadrao(p.modo, p.obra, p);
      const criado = await App.tentar(async () => {
        const meta = metaDesafio(p, { entrei: maior(hoje, p.inicio), arquivo: doc ? doc.caminho : null });
        if (doc && (doc.meta.status === 'quero-ler' || doc.meta.status === 'quero-ver')) await prepararObra(p, hoje);
        if (p.modo === 'lista') await prepararLista(p.lista);
        if (p.modo === 'meta') await prepararLivros(p.lista);
        const eu = linha({ id: meta.eu, nome: nomePerfil() || 'Você', comecou: p.inicio });
        return App.store.criar(PASTA, p.titulo, meta, montarCorpo(p.lista, [eu]));
      }, 'Não foi possível criar o desafio');
      if (!criado) return;
      dlg.close();
      App.toast('Desafio criado. Agora mande o link para os amigos.');
      if (nomePerfil()) compartilhar(criado);
    };

    const dlg = App.dialogo('Novo desafio', el('div', { class: 'grade-form' },
      App.campo('Tipo de desafio', modo, { voz: false, largo: true }),
      campoObra, campoFilmes, campoExtras,
      campoAlvo, campoInicioMeta, campoFimMeta, campoLivros, campoExtrasLivros,
      campoPrazo,
      App.campo('Nome do desafio', titulo),
      aviso), [
      el('span', { class: 'espaco' }),
      el('button', { type: 'button', class: 'secundario', text: 'Cancelar', onclick: () => dlg.close() }),
      el('button', { type: 'button', text: 'Criar desafio', onclick: salvar }),
    ]);
    trocar();
    modo.focus();
  }

  function colar() {
    const campo = el('input', { type: 'url', placeholder: 'https://…#/desafio?d=…' });
    const abrir = () => {
      const m = campo.value.match(/#\/desafio\?d=([A-Za-z0-9_-]+)/);
      if (!m) { App.toast('Esse não parece um link de desafio do Bit-life.', 'erro'); campo.focus(); return; }
      dlg.close();
      location.hash = '#/desafio?d=' + m[1];
    };
    campo.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); abrir(); } });
    const dlg = App.dialogo('Abrir link de desafio', el('div', {},
      App.campo('Link que você recebeu', campo, { voz: false, largo: true }),
      el('p', { class: 'dica', text: 'Também funciona abrir o link direto no navegador.' })), [
      el('span', { class: 'espaco' }),
      el('button', { type: 'button', class: 'secundario', text: 'Cancelar', onclick: () => dlg.close() }),
      el('button', { type: 'button', text: 'Abrir', onclick: abrir }),
    ]);
    campo.focus();
  }

  // ---------------- telas ----------------
  function tabela(linhas, modo, total) {
    const th = t => el('th', { scope: 'col', text: t });
    const lista = porQuantidade(modo);
    const nomeCol = modo === 'meta' ? 'Lidos' : 'Vistos';
    return el('div', { class: 'placar-rolagem' }, el('table', { class: 'tabela placar' },
      el('caption', { class: 'sr', text: 'Placar' }),
      el('thead', {}, el('tr', {}, th('Posição'), th('Quem'), lista ? [th(nomeCol), th('Último em')] : [th('Começou'), th('Terminou'), th('Dias')])),
      el('tbody', {}, linhas.map(p => el('tr', { class: p.eu ? 'eu' : null },
        el('td', { class: 'placar-pos', text: p.pos ? `${p.pos}º` : '–' }),
        el('td', {}, p.nome, p.eu ? el('span', { class: 'selo info', text: 'você' }) : null),
        lista ? [el('td', { text: `${p.vistos} de ${total}` }), el('td', { text: p.ultimo ? App.fmtData(p.ultimo) : '–' })]
          : [el('td', { text: p.comecou ? App.fmtData(p.comecou) : '–' }), el('td', { text: p.terminou ? App.fmtData(p.terminou) : 'ainda não' }),
            el('td', { text: p.dias ? plural(p.dias, 'dia', 'dias') : '–' })])))));
  }

  function situacao(d, linhas, fim) {
    if (fim) {
      const v = linhas.filter(p => p.pos === 1);
      if (linhas.length < 2) return 'Encerrado. Ninguém mais entrou no placar.';
      return v.length ? `Encerrado. ${v.length > 1 ? 'Empate' : 'Venceu'}: ${v.map(p => (p.eu ? 'você' : p.nome)).join(', ')}.` : 'Encerrado sem vencedor.';
    }
    const prazo = data(d.m.prazo);
    const inicio = data(d.m.inicio);
    if (d.modo === 'meta' && inicio && inicio > App.hoje()) return `Começa em ${App.fmtData(inicio)} e vai até ${prazo ? App.fmtData(prazo) : 'o fim'}.`;
    const falta = prazo ? App.diasAte(prazo) : null;
    if (falta === 0) return 'Termina hoje.';
    return falta != null ? `Termina em ${plural(falta, 'dia', 'dias')} (${App.fmtData(prazo)}).` : 'Sem prazo.';
  }

  function minhaSituacao(d, eu) {
    if (d.modo === 'meta') {
      const falta = Math.max(0, d.alvo - eu.vistos);
      return falta ? `Você leu ${eu.vistos} de ${plural(d.alvo, 'livro', 'livros')}. Faltam ${falta}.` : `Meta batida: ${plural(eu.vistos, 'livro lido', 'livros lidos')}!`;
    }
    if (d.modo === 'lista') return `Você viu ${eu.vistos} de ${plural(d.lista.length, 'filme', 'filmes')} da lista.`;
    if (eu.terminou) return `Você terminou em ${plural(eu.dias, 'dia', 'dias')}.`;
    if (eu.antes) return 'Você terminou antes de entrar no desafio: isso não conta.';
    if (eu.atrasado) return 'Você terminou depois do prazo: isso não conta.';
    if (!eu.obra) return `Não achei "${d.m.obra}" na sua ${d.m.categoria === 'livro' ? 'Leitura' : 'lista de Filmes'}.`;
    return `Você está desde ${App.fmtData(eu.comecou)}. Ao terminar, marque como ${d.m.categoria === 'livro' ? 'Lido' : 'Visto'}.`;
  }

  function cartao(d) {
    const { m, modo, linhas, fim } = d;
    const eu = linhas.find(p => p.eu);
    const ganhei = venci(d, linhas);
    const excluir = async () => {
      if (!await App.confirmar(`Mover o desafio "${m.titulo || d.doc.nome}" para a lixeira? Seus livros e filmes continuam onde estão.`)) return;
      if (await App.tentar(() => App.store.moverParaLixeira(d.doc.caminho).then(() => true), 'Não foi possível excluir')) App.toast('Desafio movido para .lixeira/');
    };
    return el('li', { class: 'caixa desafio' + (fim ? ' encerrado' : '') },
      el('div', { class: 'desafio-topo' },
        modo === 'corrida' ? App.catalogo.capa(m.capa || eu.obra?.meta?.capa, m.obra, 'capa desafio-capa')
          : el('span', { class: 'desafio-icone', 'aria-hidden': 'true' }, App.icone(modo === 'meta' ? 'livro' : 'tela')),
        el('div', { class: 'desafio-texto' },
          el('p', { class: 'sobretitulo', text: modo === 'meta' ? `Desafio longo · meta de ${plural(d.alvo, 'livro', 'livros')}`
            : modo === 'lista' ? `Lista de filmes · ${plural(d.lista.length, 'filme', 'filmes')}` : `Corrida · ${CAT[m.categoria] || 'livro'}` }),
          el('h2', {}, m.titulo || d.doc.nome, ganhei ? el('span', { class: 'selo campeao' }, App.icone('trofeu'), ' Campeão') : null),
          modo === 'corrida' ? el('p', { class: 'dica', text: [m.obra, m.autor].filter(Boolean).join(' · ') }) : null,
          el('p', { text: situacao(d, linhas, fim) }),
          el('p', { class: 'desafio-eu', text: minhaSituacao(d, eu) }),
          modo === 'meta' ? el('div', { class: 'desafio-barra', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': d.alvo, 'aria-valuenow': eu.vistos,
            'aria-label': 'Progresso da meta' }, el('span', { style: `width:${Math.min(100, Math.round(eu.vistos / d.alvo * 100))}%` })) : null)),
      tabela(linhas, modo, modo === 'meta' ? d.alvo : d.lista.length),
      modo === 'meta' ? el('section', { class: 'desafio-estante' },
        el('div', { class: 'desafio-estante-topo' },
          el('h3', { text: d.lista.length ? `Minha lista (${d.lista.filter(f => eu.contados?.has(chave(f.titulo))).length} de ${d.lista.length} lidos)` : 'Minha lista' }),
          !fim ? el('button', { type: 'button', onclick: () => adicionarLivro(d) }, '+ Adicionar livro') : null),
        d.lista.length ? estanteDesafio(d, eu, !fim) : el('p', { class: 'vazio', text: 'Nenhum livro ainda. Clique em "+ Adicionar livro" para escolher os seus. Clique num livro para trocar a capa.' }),
        ...[...(d.listasOutros || [])].map(([, x]) => el('details', { class: 'lista-amigo' },
          el('summary', { text: `Lista de ${x.nome} (${plural(x.lista.length, 'livro', 'livros')})` }),
          estanteDesafio({ lista: x.lista }, null, false, fim ? null : d)))) : null,
      modo === 'lista' ? el('details', {},
        el('summary', { text: 'Ver a lista' }),
        el('ul', { class: 'desafio-lista' }, d.lista.map(f => {
          const ok = eu.contados?.has(chave(f.titulo));
          return el('li', { class: ok ? 'ok' : null }, ok ? App.icone('check') : null, `${f.titulo}${f.ano ? ` (${f.ano})` : ''}`, ok ? el('span', { class: 'sr', text: modo === 'meta' ? ' (lido)' : ' (visto)' }) : null);
        }))) : null,
      el('div', { class: 'acoes' },
        el('button', { type: 'button', onclick: () => (modo === 'meta' ? compartilharArte(d) : compartilhar(d.doc)) }, App.icone('compartilhar'), modo === 'meta' ? ' Compartilhar minha lista' : ' Mandar link do placar'),
        modo === 'meta' && !fim ? el('button', { type: 'button', class: 'secundario', onclick: () => editarLista(d) }, App.icone('livro'), ' Editar lista em texto') : null,
        el('span', { class: 'espaco' }),
        el('button', { type: 'button', class: 'secundario', onclick: excluir, 'aria-label': `Excluir desafio ${m.titulo || d.doc.nome}` }, App.icone('lixeira'), ' Excluir')));
  }

  // Mantém a minha linha do placar no arquivo igual ao que a tela calcula (legível no Obsidian).
  // Só grava quando mudou, e sem redesenhar a tela.
  function sincronizarMinhaLinha(d) {
    const resumo = p => p && [p.nome, p.comecou, p.terminou, p.vistos, p.ultimo].join('|');
    const gravada = lerCorpo(d.doc.corpo).participantes.find(p => p.id === d.m.eu);
    if (!ID.test(String(d.m.eu)) || resumo(gravada) === resumo(instantaneo(euLinha(d)))) return;
    App.store.alterar(d.doc.caminho, atual => {
      if (!atual) throw new Error('desafio não encontrado');
      const x = info(atual);
      return { meta: atual.meta, corpo: montarCorpo(x.lista, [instantaneo(euLinha(x)), ...x.outros], x.outras) };
    }, { inline: true }).catch(e => console.error(e));
  }

  function render(container) {
    const docs = todos().map(info).map(d => { const linhas = placar(d); return { ...d, linhas, fim: encerrado(d, linhas) }; });
    docs.forEach(sincronizarMinhaLinha);
    const andamento = docs.filter(d => !d.fim).sort((a, b) => String(a.m.prazo || '9').localeCompare(String(b.m.prazo || '9')));
    const encerrados = docs.filter(d => d.fim).sort((a, b) => String(b.m.prazo || '').localeCompare(String(a.m.prazo || '')));
    const v = vitorias();
    // replaceChildren(null) escreveria "null" na tela: os opcionais são filtrados.
    container.replaceChildren(...[
      el('header', { class: 'cabecalho-tela' },
        el('div', {}, el('h1', { text: 'Desafios' }),
          el('p', { class: 'resumo', text: v ? `${plural(v, 'desafio vencido', 'desafios vencidos')}.` : 'Compita com amigos: quem lê ou assiste mais rápido.' })),
        el('div', { class: 'acoes' },
          el('button', { type: 'button', class: 'secundario', onclick: colar }, 'Colar link recebido'),
          el('button', { type: 'button', text: '+ Novo desafio', onclick: novo }))),
      el('details', { class: 'caixa-suave desafio-ajuda' },
        el('summary', { text: 'Como funciona' }),
        el('ul', {},
          el('li', { text: 'Corrida: todos leem o mesmo livro (ou veem a mesma série ou anime). Vence quem terminar em menos dias, contados de quando entrou no desafio até a data em "Terminei em".' }),
          el('li', { text: 'Lista de filmes: vence quem vir mais filmes da lista até o prazo. Empate: ganha quem chegou lá primeiro.' }),
          el('li', { text: 'Desafio longo de leitura: uma meta de livros num período (ex.: 12 livros em 2027). Conta todo livro marcado como Lido dentro do período. Você pode montar a lista dos livros que pretende ler e compartilhar com os amigos.' }),
          el('li', { text: 'Não existe servidor: o placar anda por link. Crie o desafio e mande o link; quem abrir entra com um clique. Quando avançar, clique em "Mandar link do placar" e mande de volta.' }),
          el('li', { text: 'O link leva só o desafio e, de cada um, nome, datas e quantos filmes viu. Vencer dá o selo Campeão no Perfil (não dá XP).' }))),
      andamento.length ? el('section', { 'aria-labelledby': 'desafios-andamento' }, el('h2', { id: 'desafios-andamento', class: 'titulo-secao', text: 'Em andamento' }),
        el('ul', { class: 'desafios' }, andamento.map(cartao))) : null,
      encerrados.length ? el('section', { 'aria-labelledby': 'desafios-encerrados' }, el('h2', { id: 'desafios-encerrados', class: 'titulo-secao', text: 'Encerrados' }),
        el('ul', { class: 'desafios' }, encerrados.map(cartao))) : null,
      docs.length ? null : el('p', { class: 'vazio', text: 'Nenhum desafio ainda. Crie um e mande o link para os amigos.' })].filter(Boolean));
  }

  // Página de quem recebe o link (abre mesmo sem pasta).
  function renderConvite(container) {
    const p = lerPacote();
    if (!p) {
      container.replaceChildren(el('section', { class: 'boas-vindas' }, el('h1', { text: 'Link inválido' }),
        el('p', { text: 'Este link de desafio está incompleto ou foi alterado.' })));
      return;
    }
    document.title = `${p.titulo} · Bit-life`;
    const conectado = App.store.conectado();
    const meu = conectado ? todos().find(x => x.meta.codigo === p.codigo) : null;
    const linhas = meu ? placar(info(meu)) : classificar(p.participantes, p.modo, p.prazo);
    const ir = () => { location.hash = '#/desafios'; };
    const conectar = async () => {
      const salva = await App.store.pastaSalva();
      if (salva) { if (!(await App.tentar(() => App.store.reconectar(true), 'Não foi possível abrir a pasta'))) App.toast('Permissão não concedida.', 'erro'); }
      else await App.escolherPasta();
    };
    const acao = !App.store.suportado()
      ? el('p', { class: 'dica', text: 'Para entrar no desafio, abra este link no Google Chrome ou no Microsoft Edge, no computador.' })
      : !conectado
        ? el('div', {}, el('div', { class: 'acoes' }, el('button', { type: 'button', text: 'Abrir minha pasta do Bit-life', onclick: conectar })),
          el('p', { class: 'dica', text: 'Primeira vez? Crie uma pasta vazia (por exemplo Documentos/Bit-life) e escolha ela. Depois é só entrar no desafio.' }))
        : el('div', { class: 'acoes' }, meu
          ? el('button', { type: 'button', text: 'Atualizar o placar', onclick: async () => {
            if (await App.tentar(() => atualizar(meu, p).then(() => true), 'Não foi possível atualizar o placar')) { App.toast('Placar atualizado.'); ir(); }
          } })
          : el('button', { type: 'button', text: 'Entrar no desafio', onclick: async () => {
            if (await App.tentar(() => entrar(p).then(() => true), 'Não foi possível entrar no desafio')) {
              App.toast(p.modo === 'meta' ? 'Você entrou. Agora monte a sua lista em "+ Adicionar livro" (dá para copiar livros da lista dos amigos).' : p.modo === 'lista' ? 'Você entrou. Os filmes da lista estão em Filmes → Quero ver.' : 'Você entrou. Quando terminar, marque como terminado e mande o link do placar.');
              ir();
            }
          } }),
        meu ? el('a', { class: 'botao secundario', href: '#/desafios', text: 'Ver meus desafios' }) : null);

    const capa = p.modo === 'corrida' ? App.catalogo.capa(p.capa, p.obra, 'capa capa-grande')
      : el('div', { class: 'compartilhado-nivel', 'aria-hidden': 'true' }, el('span', { text: p.modo === 'meta' ? p.alvo : p.lista.length }));
    container.replaceChildren(...[
      el('article', { class: 'compartilhado' }, capa,
        el('div', { class: 'compartilhado-texto' },
          el('p', { class: 'sobretitulo', text: p.modo === 'meta' ? 'Desafio longo · meta de leitura' : p.modo === 'lista' ? 'Desafio · lista de filmes' : `Desafio · corrida de ${p.categoria === 'livro' ? 'leitura' : CAT[p.categoria]}` }),
          el('h1', { text: p.titulo }),
          p.modo === 'corrida' ? el('p', { class: 'dica', text: [p.obra, p.autor, p.ano].filter(Boolean).join(' · ') }) : null,
          el('p', { text: p.modo === 'meta' ? `Meta: ${plural(p.alvo, 'livro', 'livros')} de ${App.fmtData(p.inicio)} a ${p.prazo ? App.fmtData(p.prazo) : 'o fim'}. Vence quem ler mais.`
            : p.modo === 'lista' ? `Vence quem vir mais dos ${plural(p.lista.length, 'filme', 'filmes')} até ${p.prazo ? App.fmtData(p.prazo) : 'o fim'}.`
            : `Vence quem terminar em menos dias${p.prazo ? `, até ${App.fmtData(p.prazo)}` : ''}.` }),
          p.criador ? el('p', { class: 'compartilhado-quem', text: `Desafio criado por ${p.criador}.` }) : null,
          meu ? el('p', { class: 'selo info', text: 'Você já está neste desafio.' }) : null,
          acao)),
      el('section', { class: 'caixa', 'aria-labelledby': 'convite-placar' }, el('h2', { id: 'convite-placar', text: 'Placar' }),
        linhas.length ? tabela(linhas, p.modo, p.modo === 'meta' ? p.alvo : p.lista.length) : el('p', { class: 'vazio', text: 'Ninguém no placar ainda.' }),
        p.modo === 'meta' && p.lista.length ? el('section', { class: 'desafio-estante' }, el('h3', { text: `Lista de ${p.nomeDe} (${plural(p.lista.length, 'livro', 'livros')})` }),
          estanteDesafio({ lista: p.lista }, null, false)) : null,
        ...(p.modo === 'meta' ? [...p.listas].filter(([id]) => id !== p.de && id !== meu?.meta?.eu).map(([, x]) => el('details', { class: 'lista-amigo' },
          el('summary', { text: `Lista de ${x.nome} (${plural(x.lista.length, 'livro', 'livros')})` }), estanteDesafio({ lista: x.lista }, null, false))) : []),
        p.modo === 'lista' ? el('details', {},
          el('summary', { text: 'Ver a lista' }),
          el('ul', { class: 'desafio-lista' }, p.lista.map(f => el('li', { text: `${f.titulo}${f.ano ? ` (${f.ano})` : ''}` })))) : null),
      conectado ? null : el('section', { class: 'caixa convite' },
        el('h2', { text: 'O que é o Bit-life' }),
        el('p', { text: 'Um organizador de tarefas, estudo, hábitos, leitura, filmes e finanças. Tudo fica numa pasta do seu computador: sem conta, sem cadastro e sem mandar seus dados para a internet.' }))].filter(Boolean));
  }

  return { render, renderConvite, todos, vitorias, vencidos, link, novo, lerCorpo, montarCorpo, classificar };
})();
