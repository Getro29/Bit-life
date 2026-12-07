'use strict';
// "Mente" do Bit-life: chat com IA (Google Gemini, plano gratuito) dentro de Finanças.
// Responde dúvidas, comenta como estão as finanças, dá dicas e lança entradas/gastos sozinha.
// Rede só quando a pessoa envia uma mensagem. A chave da API fica no IndexedDB do navegador
// (preferência "gemini_chave"), nunca na pasta nem no repositório. A conversa vive só na memória.
App.mente = (() => {
  const { el } = App;
  // Em ordem: se um estiver lotado (503), sem cota (429) ou não existir (404), tenta o próximo.
  const MODELOS = ['gemini-2.5-flash', 'gemini-flash-latest', 'gemini-2.5-flash-lite', 'gemini-flash-lite-latest'];
  const URL_API = m => `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`;
  const URL_CHAVE = 'https://aistudio.google.com/apikey';
  const MAX_HISTORICO = 14;
  const conversa = []; // { papel: 'eu'|'mente', texto, lancados?: [] }
  let pensando = false;

  const f = () => App.financeiro;
  const brl = v => f().brl(v);

  // ---- contexto enviado à IA (só dados de Finanças) ----
  function contexto() {
    const hoje = App.hoje();
    const mes = hoje.slice(0, 7);
    const todos = f().todos();
    const linha = i => `${i.data} | ${i.tipo} | ${i.descricao} | ${i.categoria} | ${i.valor.toFixed(2)} | ${i.situacao}${i.pagamento ? ' | ' + i.pagamento : ''}`;
    const meses = [];
    for (let n = 3; n >= 1; n--) {
      const [a, m] = mes.split('-').map(Number);
      const mm = App.dataISO(new Date(a, m - 1 - n, 1)).slice(0, 7);
      const t = f().totais(f().doMes(mm));
      meses.push(`${mm}: entrou ${t.entradas.toFixed(2)}, saiu ${t.saidas.toFixed(2)}, guardou ${t.poupanca.toFixed(2)}, saldo ${t.saldo.toFixed(2)}`);
    }
    const doMes = f().doMes(mes).sort((a, b) => a.data.localeCompare(b.data));
    const t = f().totais(doMes);
    const prox = f().planejados().filter(i => i.data <= App.somarDias(hoje, 30)).slice(0, 30);
    const usadas = [...new Set(todos.map(i => i.categoria).filter(Boolean))];
    const dia = new Date().toLocaleDateString('pt-BR', { weekday: 'long' });
    return [
      `Hoje: ${hoje} (${dia}).`,
      `Caixa total (tudo já feito): ${f().saldoGeral().toFixed(2)}.`,
      `Mês atual ${mes}: entrou ${t.entradas.toFixed(2)}, saiu ${t.saidas.toFixed(2)}, guardou ${t.poupanca.toFixed(2)}, saldo ${t.saldo.toFixed(2)}, previsto entrar ${t.previsto_entradas.toFixed(2)}, previsto sair ${t.previsto_saidas.toFixed(2)}.`,
      `Meses anteriores:\n${meses.join('\n')}`,
      `Lançamentos do mês atual (data | tipo | descrição | categoria | valor | situação | pagamento):\n${doMes.slice(-80).map(linha).join('\n') || '(nenhum)'}`,
      `Planejados nos próximos 30 dias:\n${prox.map(linha).join('\n') || '(nenhum)'}`,
      `Categorias de saída: ${f().CATEGORIAS.saida.join(', ')}.`,
      `Categorias de entrada: ${f().CATEGORIAS.entrada.join(', ')}.`,
      `Categorias de poupança: ${f().CATEGORIAS.poupanca.join(', ')}.`,
      usadas.length ? `Categorias que a pessoa já usou: ${usadas.join(', ')}.` : '',
    ].filter(Boolean).join('\n\n');
  }

  const INSTRUCOES = `Você é a "Mente" do Bit-life, assistente financeira pessoal. Fale em português do Brasil, direto, \
amigável e curto (até 6 frases, listas curtas quando ajudar). Sem emojis.
Você vê as finanças da pessoa no contexto abaixo. Pode: responder dúvidas, comentar como estão as finanças \
(comparando com meses anteriores) e dar dicas práticas e realistas. Não é consultoria de investimentos: \
fale de forma educativa, sem mandar comprar ativo específico.
Quando a pessoa contar que gastou, recebeu, guardou ou que vai pagar/receber algo, cadastre em "lancamentos":
- tipo: "saida" (gasto), "entrada" (recebeu) ou "poupanca" (guardou/investiu).
- data AAAA-MM-DD; "ontem", "sexta" etc. calcule a partir de hoje. Sem data = hoje.
- situacao: "feito" se já aconteceu; "previsto" se é futuro ("vou pagar", "vence dia 10").
- categoria: escolha da lista do tipo (ou uma que a pessoa já usou). Na dúvida, "Outros".
- pagamento (só saída): "debito", "credito", "carne", "pix" ou "nao_informado" se não disse.
- descricao curta, com inicial maiúscula (ex.: "Mercado", "Uber", "Salário").
- valor positivo em reais, ponto decimal.
Só cadastre o que a pessoa afirmou. Se faltar o valor, pergunte e não cadastre. Pergunta ou comentário = lista vazia.
Na "resposta", confirme o que cadastrou em uma frase (ex.: "Anotei R$ 45,00 de Mercado hoje.") e, se fizer \
sentido, um comentário curto sobre o impacto no mês.`;

  const ESQUEMA = {
    type: 'OBJECT',
    properties: {
      resposta: { type: 'STRING' },
      lancamentos: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            data: { type: 'STRING' },
            tipo: { type: 'STRING', enum: ['entrada', 'saida', 'poupanca'] },
            descricao: { type: 'STRING' },
            categoria: { type: 'STRING' },
            valor: { type: 'NUMBER' },
            situacao: { type: 'STRING', enum: ['feito', 'previsto'] },
            pagamento: { type: 'STRING', enum: ['debito', 'credito', 'carne', 'pix', 'nao_informado'] },
          },
          required: ['data', 'tipo', 'descricao', 'categoria', 'valor', 'situacao'],
        },
      },
    },
    required: ['resposta', 'lancamentos'],
  };

  async function perguntar(chave) {
    const historico = conversa.slice(-MAX_HISTORICO).map(m => ({
      role: m.papel === 'eu' ? 'user' : 'model',
      parts: [{ text: m.papel === 'eu' ? m.texto : JSON.stringify({ resposta: m.texto, lancamentos: m.lancados || [] }) }],
    }));
    const corpo = {
      systemInstruction: { parts: [{ text: `${INSTRUCOES}\n\n=== FINANÇAS DA PESSOA ===\n${contexto()}` }] },
      contents: historico,
      generationConfig: { temperature: 0.4, responseMimeType: 'application/json', responseSchema: ESQUEMA },
    };
    let ultimoErro;
    for (const modelo of MODELOS) {
      const r = await fetch(URL_API(modelo), {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': chave }, body: JSON.stringify(corpo),
      });
      if (r.status === 404) { ultimoErro = new Error('modelo'); continue; }
      if (!r.ok) {
        const det = await r.json().catch(() => ({}));
        const motivo = det.error?.message || '';
        const chaveRuim = /API_KEY|api key|API key|PERMISSION_DENIED|UNAUTHENTICATED/i.test(motivo + JSON.stringify(det.error?.details || ''))
          || r.status === 401 || r.status === 403;
        const e = new Error(r.status === 429 ? 'limite' : r.status >= 500 ? 'lotado' : chaveRuim ? 'chave' : 'outro');
        e.status = r.status; e.motivo = motivo;
        if (r.status === 429 || r.status >= 500) { ultimoErro = e; continue; }
        throw e;
      }
      const j = await r.json();
      const texto = j.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
      try { return JSON.parse(texto); } catch { return { resposta: texto || 'Não consegui responder agora.', lancamentos: [] }; }
    }
    throw ultimoErro;
  }

  // Confere o que a IA mandou antes de gravar.
  function validar(l) {
    const tipo = ['entrada', 'saida', 'poupanca'].includes(l?.tipo) ? l.tipo : null;
    const valor = Math.round(Math.abs(Number(l?.valor)) * 100) / 100;
    const data = /^\d{4}-\d{2}-\d{2}$/.test(l?.data || '') ? l.data : App.hoje();
    const descricao = String(l?.descricao || '').replace(/\|/g, '/').trim().slice(0, 80);
    if (!tipo || !valor || !descricao) return null;
    return { data, tipo, descricao, categoria: String(l.categoria || 'Outros').replace(/\|/g, '/').trim().slice(0, 60) || 'Outros',
      valor, situacao: l.situacao === 'previsto' ? 'previsto' : 'feito',
      pagamento: tipo === 'saida' && ['debito', 'credito', 'carne', 'pix'].includes(l.pagamento) ? l.pagamento : '' };
  }

  const MENSAGENS_ERRO = {
    chave: 'A chave da API não foi aceita. Confira se copiou inteira (botão "Trocar chave").',
    limite: 'O limite gratuito do Gemini acabou por agora. Espere um minuto (ou até amanhã) e tente de novo.',
    modelo: 'O modelo do Gemini não respondeu. Tente de novo mais tarde.',
    lotado: 'Os servidores do Gemini estão lotados agora (tentei todos os modelos grátis). Espere um ou dois minutos e mande de novo.',
    rede: 'Não consegui falar com o Gemini. Confira a internet e tente de novo.',
  };

  // ---- cérebro (SVG próprio, estética anime anos 80 / cyberpunk) ----
  const CEREBRO = `
<svg viewBox="0 0 400 420" class="cerebro-svg" aria-hidden="true" focusable="false">
  <defs>
    <pattern id="mente-pontos" width="8" height="8" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.4" fill="#0b0b0b"/></pattern>
    <pattern id="mente-linhas" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="1" fill="#ffffff" opacity=".07"/></pattern>
  </defs>
  <rect width="400" height="420" fill="#0b0b0b"/>
  <circle cx="205" cy="190" r="165" fill="#c8102e"/>
  <circle cx="205" cy="190" r="165" fill="url(#mente-pontos)" opacity=".35"/>
  <g class="mente-raios" stroke="#ffffff" stroke-width="3">
    <path d="M0 60h70M0 78h40M330 40h70M360 58h40M0 330h55M350 300h50M370 318h30"/>
  </g>
  <g class="mente-anel"><circle cx="205" cy="190" r="182" fill="none" stroke="#ffffff" stroke-width="2" stroke-dasharray="4 10"/></g>
  <g class="mente-cabos" fill="none" stroke-linecap="round">
    <path d="M224 300C224 350 140 340 100 420" stroke="#0b0b0b" stroke-width="16"/>
    <path d="M232 300C240 360 310 350 340 420" stroke="#0b0b0b" stroke-width="16"/>
    <path d="M228 300V420" stroke="#0b0b0b" stroke-width="18"/>
    <path d="M224 300C224 350 140 340 100 420" stroke="#c8102e" stroke-width="5"/>
    <path d="M232 300C240 360 310 350 340 420" stroke="#ffffff" stroke-width="4"/>
    <path d="M228 300V420" stroke="#c8102e" stroke-width="6"/>
  </g>
  <path d="M212 270L218 304H244L246 266Z" fill="#f4f4f4" stroke="#0b0b0b" stroke-width="6" stroke-linejoin="round"/>
  <g transform="translate(-6 -4)">
    <path d="M90 200C80 140 122 88 186 78C232 64 292 80 322 120C352 156 348 210 324 236C310 258 284 266 262 264C252 284 226 290 206 278C186 290 150 288 134 268C104 262 92 234 90 200Z"
      fill="#0b0b0b" transform="translate(9 9)"/>
    <path class="mente-massa" d="M90 200C80 140 122 88 186 78C232 64 292 80 322 120C352 156 348 210 324 236C310 258 284 266 262 264C252 284 226 290 206 278C186 290 150 288 134 268C104 262 92 234 90 200Z"
      fill="#f4f4f4" stroke="#0b0b0b" stroke-width="7" stroke-linejoin="round"/>
    <g fill="none" stroke="#0b0b0b" stroke-width="5" stroke-linecap="round">
      <path d="M118 162C138 142 158 168 178 142C198 120 218 142 238 122C258 104 284 122 302 142"/>
      <path d="M150 214C190 226 232 222 270 204" stroke-width="8"/>
      <path d="M104 206C120 194 134 214 150 204"/>
      <path d="M270 204C288 190 306 198 330 192"/>
      <path d="M148 112C164 128 184 102 204 110"/>
      <path d="M236 98C252 114 272 98 290 112"/>
      <path d="M140 248C160 236 176 256 200 244C220 234 236 252 256 240"/>
      <path d="M200 146C206 166 194 182 206 200"/>
      <path d="M120 184C134 176 148 190 160 180"/>
      <path d="M250 160C262 172 282 162 296 174"/>
    </g>
    <g fill="none" stroke="#c8102e" stroke-width="3" stroke-linecap="square">
      <path d="M176 142V170H214V196"/>
      <path d="M238 122L254 138H290"/>
      <path d="M200 244V230H236"/>
      <path d="M122 184H100"/>
    </g>
    <g class="mente-nos" fill="#c8102e" stroke="#0b0b0b" stroke-width="3">
      <circle cx="214" cy="198" r="7"/><circle cx="290" cy="138" r="7"/><circle cx="236" cy="230" r="6"/>
      <circle cx="176" cy="142" r="6"/><circle cx="100" cy="184" r="6"/><circle cx="296" cy="174" r="5"/>
    </g>
  </g>
  <rect width="400" height="420" fill="url(#mente-linhas)"/>
  <g font-family="ui-monospace, Consolas, monospace" font-weight="700" fill="#ffffff">
    <rect x="14" y="14" width="150" height="26" fill="#0b0b0b" stroke="#ffffff" stroke-width="2"/>
    <text x="24" y="32" font-size="13">NEURO-LINK // 01</text>
    <text x="386" y="404" font-size="12" text-anchor="end" class="mente-status">FINANÇAS · ONLINE</text>
  </g>
</svg>`;

  function cerebro() {
    const fig = el('figure', { class: 'mente-cerebro' + (pensando ? ' pensando' : '') });
    fig.innerHTML = CEREBRO; // conteúdo fixo, sem dado do usuário
    fig.append(el('figcaption', { class: 'mente-legenda', text: pensando ? 'Pensando…' : 'Mente do Bit-life' }));
    return fig;
  }

  // ---- interface ----
  function bolha(m, redesenhar) {
    const corpo = el('div', { class: 'mente-texto' });
    if (m.papel === 'mente') App.markdown.render(corpo, m.texto); else corpo.textContent = m.texto;
    const lancados = (m.lancados || []).length ? el('ul', { class: 'mente-lancados' }, m.lancados.map(l => el('li', {},
      el('span', { text: `${l.tipo === 'entrada' ? '+' : l.tipo === 'poupanca' ? '→' : '−'} ${brl(l.valor)} · ${l.descricao} · ${l.categoria} · ${App.fmtData(l.data).slice(0, 5)}${l.situacao === 'previsto' ? ' (planejado)' : ''}` }),
      l.desfeito ? el('span', { class: 'selo', text: 'desfeito' }) : el('button', { type: 'button', class: 'secundario pequeno', text: 'Desfazer',
        onclick: async () => { if (await App.tentar(() => f().remover(l).then(() => true), 'Não foi possível desfazer')) { l.desfeito = true; redesenhar(); } } })))) : null;
    return el('li', { class: 'mente-msg ' + m.papel },
      el('span', { class: 'mente-autor', text: m.papel === 'eu' ? 'Você' : 'Mente' }), corpo, lancados);
  }

  function painelChave(redesenhar) {
    const entrada = el('input', { type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: 'Cole aqui a chave (começa com AIza… ou AQ.…)' });
    const salvar = async () => {
      const v = entrada.value.trim();
      if (v.length < 20) { entrada.focus(); App.toast('Cole a chave inteira.', 'erro'); return; }
      await App.store.preferencia('gemini_chave', v);
      App.toast('Chave salva neste navegador.'); redesenhar();
    };
    entrada.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); salvar(); } });
    return el('div', { class: 'mente-chave' },
      el('h3', { text: 'Ligar a Mente (grátis)' }),
      el('ol', {},
        el('li', {}, 'Abra o ', el('a', { href: URL_CHAVE, target: '_blank', rel: 'noopener noreferrer', text: 'Google AI Studio' }), ' e entre com sua conta Google.'),
        el('li', { text: 'Clique em "Create API key" e copie a chave.' }),
        el('li', { text: 'Cole abaixo e salve.' })),
      App.campo('Chave da API do Gemini', entrada, { largo: true }),
      el('div', { class: 'acoes' }, el('span', { class: 'espaco' }), el('button', { type: 'button', text: 'Salvar chave', onclick: salvar })),
      el('p', { class: 'dica', text: 'A chave fica só neste navegador. Cada mensagem envia ao Google o texto e o resumo das suas finanças para gerar a resposta; nada mais sai do seu computador.' }));
  }

  function secao(redesenhar) {
    const area = el('div', { class: 'mente' }, cerebro());
    const coluna = el('section', { class: 'caixa mente-chat', 'aria-labelledby': 'titulo-mente' });
    area.append(coluna);
    App.store.preferencia('gemini_chave').then(chave => desenhar(chave));

    function desenhar(chave) {
      const lista = el('ol', { class: 'mente-conversa', 'aria-live': 'polite' },
        conversa.length ? conversa.map(m => bolha(m, redesenhar))
          : el('li', { class: 'mente-msg mente' }, el('span', { class: 'mente-autor', text: 'Mente' }),
            el('div', { class: 'mente-texto', text: 'Me conta o que entrou ou saiu ("gastei 45 no mercado", "recebi o salário de 3200", "vou pagar 120 de internet dia 10") que eu lanço pra você. Também posso dizer como está o mês e dar dicas.' })),
        pensando ? el('li', { class: 'mente-msg mente digitando' }, el('span', { class: 'mente-autor', text: 'Mente' }), el('div', { class: 'mente-texto', text: 'pensando…' })) : null);
      const texto = el('textarea', { rows: 3, placeholder: 'Escreva aqui… (Enter envia, Shift+Enter pula linha)', disabled: !chave || pensando });
      const enviar = () => mandar(texto.value, chave);
      texto.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); enviar(); } });
      coluna.replaceChildren(...[
        el('header', { class: 'mente-topo' }, el('h2', { id: 'titulo-mente', text: 'Conversa' }),
          chave ? el('div', { class: 'acoes' },
            conversa.length ? el('button', { type: 'button', class: 'secundario pequeno', text: 'Nova conversa', onclick: () => { conversa.length = 0; redesenhar(); } }) : null,
            el('button', { type: 'button', class: 'secundario pequeno', text: 'Trocar chave', onclick: async () => {
              if (App.confirmar('Apagar a chave salva neste navegador?')) { await App.store.preferencia('gemini_chave', ''); redesenhar(); } } })) : null),
        chave ? lista : painelChave(redesenhar),
        chave ? el('div', { class: 'mente-escrever' }, App.campo('Sua mensagem', texto, { largo: true }),
          el('button', { type: 'button', text: 'Enviar', disabled: pensando, onclick: enviar })) : null].filter(Boolean));
      lista.scrollTop = lista.scrollHeight;
      if (chave && !pensando) texto.focus({ preventScroll: true });
    }
    return [area];
  }

  async function mandar(texto, chave) {
    const t = String(texto || '').trim();
    if (!t || pensando || !chave) return;
    conversa.push({ papel: 'eu', texto: t });
    pensando = true; App.emit('mente:mudou');
    try {
      const r = await perguntar(chave);
      const validos = (Array.isArray(r.lancamentos) ? r.lancamentos : []).map(validar).filter(Boolean);
      const gravados = [];
      for (const l of validos) {
        try { await f().adicionar(l, 1); gravados.push(l); } catch (e) { console.error(e); }
      }
      let resposta = String(r.resposta || '').trim() || 'Pronto.';
      if (validos.length > gravados.length) resposta += '\n\nNão consegui salvar algum lançamento. Confira a pasta.';
      conversa.push({ papel: 'mente', texto: resposta, lancados: gravados });
    } catch (e) {
      console.error(e);
      const base = e.message === 'outro' ? 'O Gemini recusou o pedido.' : MENSAGENS_ERRO[e.message] || MENSAGENS_ERRO.rede;
      conversa.push({ papel: 'mente', texto: e.motivo && e.message === 'outro' ? `${base}\n\nMotivo (do Google, erro ${e.status}): ${e.motivo}` : base });
    } finally {
      pensando = false; App.emit('mente:mudou');
    }
  }

  return { secao };
})();
