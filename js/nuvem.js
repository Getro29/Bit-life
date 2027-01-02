'use strict';
// Versão do celular (artefato no claude.ai). Só é carregado por ela: celular/gerar.py põe este arquivo no index.html.
// O celular não deixa um site gravar numa pasta, então aqui a "pasta" é um banco privado da pessoa
// (data/users/<id> do artefato): um documento por arquivo, { c: caminho, t: texto, m: modificado } ou,
// para imagem e anexo, { c, a: id do arquivo enviado, y: tipo, m }. O js/store.js continua igual:
// ele recebe pastas e arquivos de mentira com a mesma interface dos de verdade.
App.nuvem = (() => {
  const { el } = App;
  const arquivos = new Map(); // caminho -> documento
  const LIMITE_TEXTO = 240 * 1024; // o banco aceita até 256 KB por documento
  const TIPOS = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
    pdf: 'application/pdf', mp4: 'video/mp4', webm: 'video/webm', csv: 'text/csv', json: 'application/json', txt: 'text/plain' };
  let colecao = null; let assets = null; let conectado = false;
  const esperar = ms => new Promise(ok => setTimeout(ok, ms));
  const extensao = c => c.split('.').pop().toLowerCase();
  const naoAchei = c => new DOMException(`"${c}" não existe`, 'NotFoundError');

  const ids = new Map(); // o caminho tem nomes de notas: no id vai só um resumo embaralhado
  async function idDe(caminho) {
    if (!ids.has(caminho)) {
      const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(caminho));
      ids.set(caminho, [...new Uint8Array(h)].slice(0, 20).map(b => b.toString(16).padStart(2, '0')).join(''));
    }
    return ids.get(caminho);
  }
  const ERROS = { quota_exceeded: 'o espaço na nuvem acabou', quota_or_state: 'o espaço na nuvem acabou', revoked: 'a conexão com a nuvem caiu; reabra a página',
    not_granted: 'esta conta não pode gravar aqui', too_large: 'o arquivo é grande demais', unsupported_type: 'a nuvem não aceita esse tipo de arquivo',
    resource_exhausted: 'muitas gravações seguidas; espere um pouco', rate_limited: 'muitos envios seguidos; espere um pouco' };
  async function insistir(fn) {
    for (let i = 0; ; i++) {
      try { return await fn(); } catch (e) {
        const passa = ['unavailable', 'store_unavailable'].includes(e?.code) ? i < 2 : ['resource_exhausted', 'rate_limited'].includes(e?.code) ? i < 7 : false;
        if (!passa) throw new Error(ERROS[e?.code] || (e?.code ? 'sem conexão com a nuvem' : e?.message || 'erro na nuvem'));
        await esperar(Math.min(15000, 500 * 2 ** i) * (0.7 + Math.random() * 0.6));
      }
    }
  }
  async function guardar(caminho, doc) {
    const ref = colecao.doc(await idDe(caminho));
    const antes = arquivos.get(caminho); arquivos.set(caminho, doc); // antes do envio, para o aviso do banco não parecer mudança de outro aparelho
    try { await insistir(() => ref.set(doc)); } catch (e) { if (antes) arquivos.set(caminho, antes); else arquivos.delete(caminho); throw e; }
  }
  async function enviar(caminho, conteudo, m) {
    if (typeof conteudo !== 'string' && extensao(caminho) === 'md') conteudo = await conteudo.text();
    if (typeof conteudo === 'string') {
      if (new Blob([JSON.stringify(conteudo)]).size > LIMITE_TEXTO) throw new Error('a nota é grande demais para a nuvem (máximo 240 KB)');
      return guardar(caminho, { c: caminho, t: conteudo, m });
    }
    let a = conteudo.naNuvem; const y = TIPOS[extensao(caminho)];
    if (!a) {
      if (!y) throw new Error(`a nuvem não aceita arquivos .${extensao(caminho)}; use imagem, PDF, vídeo MP4, CSV ou TXT`);
      if (!assets) throw new Error('esta conta não pode enviar arquivos aqui');
      a = (await insistir(() => assets.upload(conteudo, { type: y }))).id;
    }
    return guardar(caminho, { c: caminho, a, y: y || conteudo.type || '', m });
  }

  // ---- pasta de mentira ----
  const pegar = c => { const d = arquivos.get(c); if (!d) throw naoAchei(c); return d; };
  const alcaArquivo = caminho => ({
    kind: 'file', name: caminho.split('/').pop(),
    async getFile() {
      const d = pegar(caminho); const nome = caminho.split('/').pop();
      if (d.a == null) return new File([d.t], nome, { lastModified: d.m });
      const r = await fetch('/_blob/' + d.a); if (!r.ok) throw new Error('o arquivo não está mais na nuvem');
      const f = new File([await r.blob()], nome, { type: d.y, lastModified: d.m }); f.naNuvem = d.a; return f;
    },
    async createWritable() {
      let conteudo = '';
      return { async write(x) { conteudo = x; }, async abort() {},
        async close() { await enviar(caminho, conteudo, Math.max(Date.now(), (arquivos.get(caminho)?.m || 0) + 1)); } };
    },
  });
  const alcaPasta = (prefixo, nome) => ({
    kind: 'directory', name: nome,
    async getDirectoryHandle(n, { create = false } = {}) {
      const p = prefixo + n + '/';
      if (!create && ![...arquivos.keys()].some(c => c.startsWith(p))) throw naoAchei(n);
      return alcaPasta(p, n);
    },
    async getFileHandle(n, { create = false } = {}) { if (!create) pegar(prefixo + n); return alcaArquivo(prefixo + n); },
    async removeEntry(n) {
      const c = prefixo + n; const d = pegar(c); const ref = colecao.doc(await idDe(c));
      arquivos.delete(c);
      try { await insistir(() => ref.delete()); } catch (e) { arquivos.set(c, d); throw e; }
    },
    async *entries() {
      const pastas = new Set();
      for (const c of [...arquivos.keys()]) {
        if (!c.startsWith(prefixo)) continue;
        const resto = c.slice(prefixo.length); const i = resto.indexOf('/');
        if (i < 0) yield [resto, alcaArquivo(c)];
        else if (!pastas.has(resto.slice(0, i))) { pastas.add(resto.slice(0, i)); yield [resto.slice(0, i), alcaPasta(prefixo + resto.slice(0, i) + '/', resto.slice(0, i))]; }
      }
    },
  });
  window.showDirectoryPicker = async () => alcaPasta('', 'Nuvem');

  // ---- mudanças feitas em outro aparelho ----
  let recarregarDepois = null;
  function recarregar() {
    clearTimeout(recarregarDepois);
    recarregarDepois = setTimeout(async () => {
      // Com um formulário aberto, espera fechar. Se ele gravar por cima, o store acusa a mudança.
      if (document.querySelector('dialog[open]') || App.emLote) { recarregar(); return; }
      await App.store.carregarTudo().catch(e => console.error(e));
    }, 600);
  }
  function aplicar(foto) {
    let mudou = false;
    for (const { type, doc } of foto.docChanges()) {
      const d = doc.data(); if (!d?.c) continue;
      if (type === 'removed') { if (arquivos.has(d.c)) { arquivos.delete(d.c); mudou = true; } continue; }
      const atual = arquivos.get(d.c);
      if (atual && atual.m >= d.m) continue; // é a nossa própria gravação voltando, ou uma cópia velha
      arquivos.set(d.c, d); mudou = true;
    }
    if (mudou && conectado && !importando) recarregar();
  }

  // ---- telas ----
  const tela = (principal, titulo, ...filhos) => principal.replaceChildren(el('section', { class: 'boas-vindas' }, el('h1', { text: titulo }), filhos));
  async function entrar() { conectado = true; await App.escolherPasta(); }

  let iniciado = false;
  async function iniciar(principal) {
    if (iniciado) return; iniciado = true;
    tela(principal, 'Abrindo o Bit-life', el('p', { role: 'status', text: 'Buscando suas notas na nuvem…' }));
    const usar = nome => (window.claude?.use ? window.claude.use(nome).catch(() => null) : Promise.resolve(null));
    const [db, user, envio] = await Promise.all([usar('db'), usar('user'), usar('assets')]);
    const id = await user?.id?.(); assets = envio;
    if (!db || !id) { tela(principal, 'Não consegui abrir', el('p', { text: 'Abra esta página já conectado à sua conta do Claude e tente de novo.' })); return; }
    colecao = db.collection('data/users/' + id);
    let pronto = false;
    const abrir = async () => {
      if (pronto) return; pronto = true; clearTimeout(limite);
      if (arquivos.size) await App.tentar(entrar, 'Não foi possível abrir'); else primeiraVez(principal);
    };
    const limite = setTimeout(() => {
      if (arquivos.size) { App.toast('Sem conexão com a nuvem agora: o que aparece pode estar desatualizado.', 'erro'); abrir(); }
      else tela(principal, 'Abrindo o Bit-life', el('p', { role: 'status', text: 'A nuvem está demorando para responder. Confira sua internet; eu continuo tentando.' }));
    }, 12000);
    colecao.onSnapshot(foto => { aplicar(foto); if (!foto.metadata.fromCache) abrir(); },
      e => { clearTimeout(limite); console.error(e); if (!pronto) tela(principal, 'Não consegui abrir', el('p', { text: `A nuvem respondeu: ${ERROS[e.code] || 'sem conexão'}. Reabra a página para tentar de novo.` }));
        else App.toast('A conexão com a nuvem caiu. Reabra a página.', 'erro'); });
  }
  function primeiraVez(principal) {
    const andamento = el('div', {});
    tela(principal, 'Bit-life no celular',
      el('p', { text: 'Suas notas ficam guardadas nesta página, num espaço que só a sua conta abre. No computador, traga a pasta do Caderno uma vez; depois é só abrir esta página no celular.' }),
      el('div', { class: 'acoes' }, botaoImportar(andamento, () => App.tentar(entrar, 'Não foi possível abrir')),
        el('button', { type: 'button', class: 'secundario', text: 'Começar do zero', onclick: () => App.tentar(entrar, 'Não foi possível abrir') })),
      andamento,
      el('p', { class: 'dica', text: 'Escolher uma pasta só funciona no computador. O navegador vai perguntar se pode enviar os arquivos: só vão as pastas do Bit-life.' }));
  }

  // ---- trazer a pasta do computador ----
  let importando = false;
  async function importar(lista, aviso) {
    const pastas = new Set(App.store.PASTAS); const itens = []; let fora = 0; let iguais = 0;
    const apagados = [...arquivos].filter(([c]) => c.startsWith('.lixeira/')).map(([c, d]) => [c, d.m]);
    for (const f of lista) {
      const c = (f.webkitRelativePath || f.name).split('/').slice(1).join('/').normalize('NFC');
      if (!pastas.has(c.split('/')[0]) || c.split('/').some(p => p.startsWith('.'))) continue;
      if (extensao(c) !== 'md' && !TIPOS[extensao(c)]) { fora++; continue; }
      if (arquivos.has(c) && arquivos.get(c).m >= f.lastModified) { iguais++; continue; } // o mais novo vence
      // Apagado aqui depois da última mudança no computador: não volta.
      const fim = '-' + c.replace(/\//g, '__');
      if (apagados.some(([x, m]) => x.endsWith(fim) && m >= f.lastModified)) { iguais++; continue; }
      itens.push([c, f]);
    }
    if (!itens.length && !iguais) throw new Error('não achei as pastas do Bit-life aí; escolha a pasta principal (a que tem Tarefas, Notas…)');
    importando = true; const falhas = []; let feitos = 0;
    const barra = el('span', { style: 'width:0%' }); const texto = el('p', { role: 'status' });
    aviso.replaceChildren(el('div', { class: 'barra-progresso' }, barra), texto);
    const passo = () => { barra.style.width = `${Math.round(feitos / Math.max(1, itens.length) * 100)}%`; texto.textContent = `Enviando ${feitos} de ${itens.length}. Não feche esta página.`; };
    passo();
    const fila = itens.slice();
    const operario = async () => {
      for (let i = fila.shift(); i; i = fila.shift()) {
        try { await enviar(i[0], extensao(i[0]) === 'md' ? await i[1].text() : i[1], i[1].lastModified); } catch (e) { console.error(i[0], e); falhas.push(`${i[0]} (${e.message})`); }
        feitos++; passo();
      }
    };
    try { await Promise.all([1, 2, 3, 4, 5].map(operario)); } finally { importando = false; }
    texto.textContent = `${itens.length - falhas.length} arquivo(s) enviados.` + (iguais ? ` ${iguais} já estavam atualizados.` : '') + (fora ? ` ${fora} de tipo não aceito ficaram de fora.` : '')
      + (falhas.length ? ` ${falhas.length} falharam: ${falhas.slice(0, 5).join('; ')}. Importe de novo para tentar só os que faltam.` : '');
    return falhas.length;
  }
  function botaoImportar(aviso, depois) {
    const id = 'importar-' + Math.random().toString(36).slice(2, 7);
    const campo = el('input', { type: 'file', multiple: true, webkitdirectory: true, id, class: 'sr', onchange: async e => {
      if (importando) return; const lista = [...e.target.files]; e.target.value = ''; if (!lista.length) return;
      const falhas = await App.tentar(() => importar(lista, aviso), 'Não foi possível importar');
      if (falhas === 0) await depois();
      else if (falhas > 0) aviso.append(el('button', { type: 'button', text: 'Continuar assim mesmo', onclick: depois }));
    } });
    return el('span', {}, campo, el('label', { for: id, class: 'botao secundario' }, 'Importar pasta do computador'));
  }

  // ---- levar uma cópia para o computador (.zip sem compressão) ----
  const TABELA = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc = b => { let c = 0xFFFFFFFF; for (const x of b) c = TABELA[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  function zip(itens) { // [[caminho, Uint8Array, ms]]
    const partes = []; const central = []; let pos = 0; let tam = 0;
    const campos = (...l) => { const v = new DataView(new ArrayBuffer(l.reduce((a, [n]) => a + n, 0))); let p = 0; for (const [n, x] of l) { if (n === 2) v.setUint16(p, x, true); else v.setUint32(p, x, true); p += n; } return new Uint8Array(v.buffer); };
    for (const [c, b, ms] of itens) {
      const nome = new TextEncoder().encode(c); const d = new Date(ms); const s = crc(b);
      const comum = [[2, 20], [2, 0x0800], [2, 0], [2, d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1],
        [2, (d.getFullYear() - 1980) << 9 | (d.getMonth() + 1) << 5 | d.getDate()], [4, s], [4, b.length], [4, b.length], [2, nome.length], [2, 0]];
      const cab = campos([4, 0x04034b50], ...comum); partes.push(cab, nome, b);
      const fim = campos([4, 0x02014b50], [2, 20], ...comum, [2, 0], [2, 0], [2, 0], [4, 0], [4, pos]); central.push(fim, nome);
      pos += cab.length + nome.length + b.length; tam += fim.length + nome.length;
    }
    return new Blob([...partes, ...central, campos([4, 0x06054b50], [2, 0], [2, 0], [2, itens.length], [2, itens.length], [4, tam], [4, pos], [2, 0])], { type: 'application/zip' });
  }
  async function exportar() {
    const itens = [];
    for (const c of [...arquivos.keys()].filter(x => !x.startsWith('.')).sort()) {
      const f = await alcaArquivo(c).getFile(); itens.push([c, new Uint8Array(await f.arrayBuffer()), f.lastModified]);
    }
    await App.baixar(zip(itens), `bit-life-${App.hoje()}.zip`);
  }

  function secao() {
    const aviso = el('div', {});
    return el('section', { class: 'pref-secao' },
      el('h3', { text: 'Suas notas na nuvem' }),
      el('p', { text: `${[...arquivos.keys()].filter(c => !c.startsWith('.')).length} arquivos. Só a sua conta abre.` }),
      el('div', { class: 'acoes' }, botaoImportar(aviso, async () => { await App.store.carregarTudo(); }),
        el('button', { type: 'button', class: 'secundario', text: 'Baixar cópia (.zip)', onclick: () => App.tentar(exportar, 'Não foi possível baixar') })),
      aviso,
      el('p', { class: 'dica', text: 'Importar traz só o que é novo ou mais recente que o daqui. O que você muda aqui não volta sozinho para a pasta do computador: use a cópia.' }));
  }

  // ---- o que esta página não deixa fazer ----
  App.confirmar = msg => new Promise(ok => {
    let resposta = false;
    const dlg = App.dialogo('Confirmar', el('p', { text: msg }), [el('span', { class: 'espaco' }),
      el('button', { type: 'button', class: 'secundario', text: 'Cancelar', onclick: () => dlg.close() }),
      el('button', { type: 'button', text: 'Confirmar', onclick: () => { resposta = true; dlg.close(); } })]);
    dlg.addEventListener('close', () => ok(resposta));
  });
  App.baixar = async (arquivo, nome) => {
    const d = await window.claude?.use?.('downloads'); if (!d) throw new Error('baixar arquivos não funciona neste aparelho');
    try { await d.save({ filename: nome, data: arquivo }); } catch (e) { if (e?.code !== 'declined') throw new Error(e?.message || 'o download falhou'); }
  };
  const fetchOriginal = window.fetch.bind(window);
  window.fetch = (alvo, opcoes) => (/^https?:/i.test(String(alvo?.url || alvo)) && new URL(String(alvo?.url || alvo)).origin !== location.origin
    ? Promise.reject(new Error('buscar na internet só funciona no site do Bit-life, no computador')) : fetchOriginal(alvo, opcoes));

  return { iniciar, secao, zip, endereco: 'https://getro29.github.io/Bit-life/' };
})();
