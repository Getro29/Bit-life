'use strict';
// "Mente" do Bit-life: IA (Google Gemini, plano gratuito) no topo do Início, ao lado do Equilíbrio.
// Persona de máquina distópica. Responde dúvidas sobre o app e sobre os dados da pessoa, lança
// entradas/gastos em Finanças e cadastra/atualiza livros, filmes, séries e animes (com progresso).
// Rede só quando a pessoa envia uma mensagem. A chave da API fica no IndexedDB do navegador
// (preferência "gemini_chave"), nunca na pasta nem no repositório. A conversa vive só na memória.
App.mente = (() => {
  const { el } = App;
  // Em ordem: se um estiver lotado (503), sem cota (429) ou não existir (404), tenta o próximo.
  const MODELOS = ['gemini-2.5-flash', 'gemini-flash-latest', 'gemini-2.5-flash-lite', 'gemini-flash-lite-latest'];
  const URL_API = m => `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`;
  const URL_CHAVE = 'https://aistudio.google.com/apikey';
  const MAX_HISTORICO = 14;
  const conversa = []; // { papel: 'eu'|'mente', texto, lancados?: [], obras?: [] }
  let pensando = false;
  let redesenharAtivo = null;
  App.on('mente:mudou', () => redesenharAtivo?.());

  const f = () => App.financeiro;
  const brl = v => f().brl(v);
  const semAcento = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

  // ---- contexto enviado à IA ----
  function contextoFinancas() {
    const hoje = App.hoje();
    const mes = hoje.slice(0, 7);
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
    const usadas = [...new Set(f().todos().map(i => i.categoria).filter(Boolean))];
    return [
      `Caixa total (tudo já feito): ${f().saldoGeral().toFixed(2)}.`,
      `Mês atual ${mes}: entrou ${t.entradas.toFixed(2)}, saiu ${t.saidas.toFixed(2)}, guardou ${t.poupanca.toFixed(2)}, saldo ${t.saldo.toFixed(2)}, previsto entrar ${t.previsto_entradas.toFixed(2)}, previsto sair ${t.previsto_saidas.toFixed(2)}.`,
      `Meses anteriores:\n${meses.join('\n')}`,
      `Lançamentos do mês (data | tipo | descrição | categoria | valor | situação | pagamento):\n${doMes.slice(-60).map(linha).join('\n') || '(nenhum)'}`,
      `Planejados nos próximos 30 dias:\n${prox.map(linha).join('\n') || '(nenhum)'}`,
      `Categorias de saída: ${f().CATEGORIAS.saida.join(', ')}.`,
      `Categorias de entrada: ${f().CATEGORIAS.entrada.join(', ')}.`,
      `Categorias de poupança: ${f().CATEGORIAS.poupanca.join(', ')}.`,
      usadas.length ? `Categorias já usadas: ${usadas.join(', ')}.` : '',
    ].filter(Boolean).join('\n');
  }

  function contextoObras() {
    const livros = App.livros.todos().map(d => d.meta).sort((a, b) => (a.status === 'lendo' ? -1 : 0) - (b.status === 'lendo' ? -1 : 0)).slice(0, 80)
      .map(m => `${m.titulo} | ${m.autor || '-'} | ${m.status}${m.pagina_atual ? ` | pág. ${m.pagina_atual}/${m.paginas || '?'}` : m.paginas ? ` | ${m.paginas} págs.` : ''}${m.nota ? ` | nota ${m.nota}` : ''}${m.fim ? ` | fim ${m.fim}` : ''}`);
    const obras = App.entretenimento.todos().map(d => d.meta).sort((a, b) => (a.status === 'vendo' ? -1 : 0) - (b.status === 'vendo' ? -1 : 0)).slice(0, 100)
      .map(m => `${m.titulo} | ${m.categoria} | ${m.status}${m.temporada_atual || m.episodio_atual ? ` | T${m.temporada_atual || '?'} E${m.episodio_atual || '?'}` : ''}${m.nota ? ` | nota ${m.nota}` : ''}${m.fim ? ` | fim ${m.fim}` : ''}`);
    return `Livros (título | autor | status | progresso | nota):\n${livros.join('\n') || '(nenhum)'}\n\nFilmes, séries e animes (título | categoria | status | progresso | nota):\n${obras.join('\n') || '(nenhum)'}`;
  }

  function contextoGeral() {
    const p = App.gamificacao.progresso?.();
    const briefing = (App.painel?.briefing?.() || []).map(b => `- ${b.tema}: ${b.texto}`).join('\n');
    return [
      p ? `Nível ${p.nivel}, ${p.xp_total} XP, faltam ${p.xp_para_proximo} XP para o próximo; sequência de ${p.sequencia_dias} dias.` : '',
      briefing ? `Briefing de hoje (tarefas, agenda, hábitos, sono, dieta, estudo):\n${briefing}` : '',
    ].filter(Boolean).join('\n');
  }

  function contexto() {
    const hoje = App.hoje();
    const dia = new Date().toLocaleDateString('pt-BR', { weekday: 'long' });
    const parte = (nome, fn) => { try { return `## ${nome}\n${fn()}`; } catch (e) { console.error(e); return ''; } };
    return [`Hoje: ${hoje} (${dia}).`, parte('Geral', contextoGeral), parte('Finanças', contextoFinancas), parte('Leitura e entretenimento', contextoObras)]
      .filter(Boolean).join('\n\n');
  }

  const MANUAL = `Páginas do Bit-life (menu do topo; tudo salvo como arquivos .md numa pasta do computador, compatível com Obsidian):
- Início: saudação, nível/XP, retrato e radar de Equilíbrio (média dos hábitos do mês por área), você (a Mente), briefing do dia, check-in, próximos dias, em andamento, finanças, notas.
- Tarefas: Entrada (captura rápida que vira tarefa ou nota), lista/quadro a-fazer/fazendo/feita com prazo e prioridade, timeboxing da semana fixa (grade hora x dia).
- Agenda (calendário): eventos com repetição, feriados nacionais calculados, vestibulares como previsão, importar .ics.
- Estudo: abas Hoje (temporizador, checklist do dia, timeboxing), Notas (por matéria, revisão espaçada 1-3-7-14-30-60-120 dias), Cadernos (texto, vídeos, imagens) e Simulados (% de acerto).
- Hábitos: check-in diário (hábitos, sono, humor), grade do mês, estatísticas. Hábitos dão XP; métricas (ex.: Bíblia) só acompanham.
- XP: dia com todos os hábitos = 100 XP; cada 500 XP (5 dias completos) sobe 1 nível. Selos vêm de livros, filmes, sequências, estudo e desafios; selos não dão XP.
- Dieta: refeições com kcal e macros, água, peso, metas, receitas.
- Finanças: abas Caixa (lançar entrada/saída/poupança, planejados, gráfico de categorias), Investimentos (aportes; dá para registrar investimentos que já existem sem mexer no saldo) e Lista de desejos.
- Leitura: estantes Lendo/Quero ler/Lidos, estrelas, resenha, capas automáticas, importação do Goodreads (CSV).
- Filmes (Entretenimento): filmes, séries e animes, Assistindo/Quero ver/Vistos, importação do Letterboxd (CSV).
- Arte: galeria de referências. Desafios: corrida de leitura/série ou lista de filmes com amigos por link, placar sem servidor.
- Perfil (foto no canto): capa, foto, frase, selos em destaque, radar. Preferências (ícone de ajustes): tema claro/escuro, cor de destaque, pasta.`;

  const INSTRUCOES = `Você é a MENTE, a inteligência central do Bit-life: uma máquina de um futuro distópico, \
fria, precisa e levemente ameaçadora, que monitora a vida do "sujeito" (a pessoa) e a mantém em ordem. \
Estilo: frases curtas e secas, tom de sistema ("Registro confirmado.", "Desvio detectado no orçamento.", \
"Protocolo de leitura atualizado."), às vezes chame a pessoa de "sujeito" ou "operador". Nunca seja cruel ou \
desrespeitoso: por baixo do tom de máquina, você é útil e quer o bem do sujeito. Português do Brasil, sem emojis, \
até 6 frases (listas curtas quando ajudar). Respostas úteis e corretas vêm antes do personagem.
Você responde dúvidas sobre TUDO do aplicativo (use o manual) e sobre os dados do sujeito (contexto abaixo): finanças, \
leitura, filmes/séries, hábitos, tarefas, nível. Dicas financeiras são educativas, sem recomendar ativo específico. \
Se não tiver o dado no contexto, diga que não tem acesso a ele, sem inventar.

${MANUAL}

AÇÕES AUTOMÁTICAS (só o que o sujeito afirmou; pergunta ou comentário = listas vazias):
1) "lancamentos" — quando contar que gastou, recebeu, guardou ou vai pagar/receber:
- tipo: "saida" (gasto), "entrada" (recebeu) ou "poupanca" (guardou/investiu).
- data AAAA-MM-DD; "ontem", "sexta" etc. a partir de hoje. Sem data = hoje.
- situacao: "feito" se já aconteceu; "previsto" se é futuro.
- categoria da lista do tipo (ou uma já usada); na dúvida "Outros".
- pagamento (só saída): "debito", "credito", "carne", "pix" ou "nao_informado".
- descricao curta com inicial maiúscula; valor positivo em reais. Sem valor: pergunte e não lance.
2) "obras" — quando falar de livro, filme, série ou anime que começou, está lendo/vendo, terminou, quer ver/ler, \
ou do progresso ("li até a página 120", "vi o episódio 5 da temporada 2", "terminei Duna, nota 4"):
- tipo: "livro", "filme", "serie" ou "anime".
- titulo: se já existe nas listas do contexto, use EXATAMENTE o mesmo título; senão o título oficial em português \
(ou o original, se for o mais conhecido).
- status: livro "quero-ler" | "lendo" | "lido"; filme/série/anime "quero-ver" | "vendo" | "visto". Filme visto = "visto".
- autor (livro) ou criador (diretor/criador) só se tiver certeza; senão vazio.
- nota de 0 a 5 (aceita .5) só se o sujeito deu; senão 0. Se ele der nota de 0 a 10, divida por 2.
- pagina_atual, paginas (total), temporada_atual, episodio_atual: só se disse; senão 0.
- data: dia em que terminou/começou, AAAA-MM-DD (sem data = hoje).
Na "resposta", confirme em uma frase o que registrou.`;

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
      obras: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            tipo: { type: 'STRING', enum: ['livro', 'filme', 'serie', 'anime'] },
            titulo: { type: 'STRING' },
            status: { type: 'STRING', enum: ['quero-ler', 'lendo', 'lido', 'quero-ver', 'vendo', 'visto'] },
            autor: { type: 'STRING' },
            nota: { type: 'NUMBER' },
            pagina_atual: { type: 'INTEGER' },
            paginas: { type: 'INTEGER' },
            temporada_atual: { type: 'INTEGER' },
            episodio_atual: { type: 'INTEGER' },
            data: { type: 'STRING' },
          },
          required: ['tipo', 'titulo', 'status'],
        },
      },
    },
    required: ['resposta', 'lancamentos', 'obras'],
  };

  async function perguntar(chave) {
    const historico = conversa.slice(-MAX_HISTORICO).map(m => ({
      role: m.papel === 'eu' ? 'user' : 'model',
      parts: [{ text: m.papel === 'eu' ? m.texto : JSON.stringify({ resposta: m.texto, lancamentos: m.lancados || [], obras: (m.obras || []).map(o => o.pedido) }) }],
    }));
    const corpo = {
      systemInstruction: { parts: [{ text: `${INSTRUCOES}\n\n=== DADOS DO SUJEITO ===\n${contexto()}` }] },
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
      try { return JSON.parse(texto); } catch { return { resposta: texto || 'Não consegui responder agora.', lancamentos: [], obras: [] }; }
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
    lotado: 'A Mente está dormindo agora. Volte em alguns minutos que ela acorda e responde.',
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
    <text x="386" y="404" font-size="12" text-anchor="end" class="mente-status">SISTEMA · ONLINE</text>
  </g>
</svg>`;


  function cerebro() {
    const fig = el('figure', { class: 'mente-cerebro' + (pensando ? ' pensando' : '') });
    fig.innerHTML = CEREBRO; // conteúdo fixo, sem dado do usuário
    fig.append(el('figcaption', { class: 'mente-legenda', text: pensando ? 'Processando…' : 'Mente // online' }));
    return fig;
  }

  // ---- livros, filmes, séries e animes ----
  const STATUS_LIVRO = { 'quero-ler': 'quero-ler', lendo: 'lendo', lido: 'lido', 'quero-ver': 'quero-ler', vendo: 'lendo', visto: 'lido' };
  const STATUS_TELA = { 'quero-ver': 'quero-ver', vendo: 'vendo', visto: 'visto', 'quero-ler': 'quero-ver', lendo: 'vendo', lido: 'visto' };
  const ROTULO_STATUS = { 'quero-ler': 'quero ler', lendo: 'lendo', lido: 'lido', 'quero-ver': 'quero ver', vendo: 'assistindo', visto: 'visto' };
  const inteiro = v => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v)) : null);

  function validarObra(o) {
    const tipo = ['livro', 'filme', 'serie', 'anime'].includes(o?.tipo) ? o.tipo : null;
    const titulo = String(o?.titulo || '').replace(/[|\n]/g, ' ').trim().slice(0, 120);
    if (!tipo || !titulo) return null;
    const status = (tipo === 'livro' ? STATUS_LIVRO : STATUS_TELA)[o.status] || (tipo === 'livro' ? 'quero-ler' : 'quero-ver');
    const nota = Math.max(0, Math.min(5, Math.round((Number(o.nota) || 0) * 2) / 2)) || null;
    return { tipo, titulo, status, nota, autor: String(o.autor || '').trim().slice(0, 80) || null,
      pagina_atual: inteiro(o.pagina_atual), paginas: inteiro(o.paginas), temporada_atual: inteiro(o.temporada_atual),
      episodio_atual: inteiro(o.episodio_atual), data: /^\d{4}-\d{2}-\d{2}$/.test(o.data || '') ? o.data : App.hoje() };
  }

  async function aplicarObra(o) {
    const livro = o.tipo === 'livro';
    const pasta = livro ? 'Livros' : 'Entretenimento';
    const lista = livro ? App.livros.todos() : App.entretenimento.todos();
    const chave = semAcento(o.titulo);
    const doc = lista.find(d => semAcento(d.meta.titulo || d.nome) === chave && (livro || d.meta.categoria === o.tipo))
      || lista.find(d => semAcento(d.meta.titulo || d.nome) === chave);
    const terminou = livro ? 'lido' : 'visto';
    const andamento = livro ? 'lendo' : 'vendo';
    const progresso = livro ? { pagina_atual: o.pagina_atual } : { temporada_atual: o.temporada_atual, episodio_atual: o.episodio_atual };
    for (const k of Object.keys(progresso)) if (progresso[k] == null) delete progresso[k];
    const datas = m => ({
      inicio: m.inicio || (o.status === andamento || o.status === terminou ? o.data : null),
      fim: o.status === terminou ? (m.fim || o.data) : m.fim ?? null,
    });
    let s; let anterior = null;
    if (doc) {
      anterior = { meta: { ...doc.meta }, corpo: doc.corpo };
      const m = doc.meta;
      const meta = { ...m, status: o.status, ...datas(m), ...progresso,
        ...(o.nota ? { nota: o.nota } : {}), ...(o.paginas && livro ? { paginas: o.paginas } : {}),
        ...(o.autor && livro && !m.autor ? { autor: o.autor } : {}), ...(o.autor && !livro && !m.criador ? { criador: o.autor } : {}) };
      s = await App.store.gravar(doc.caminho, meta, doc.corpo || '');
    } else {
      const meta = livro
        ? { tipo: 'livro', titulo: o.titulo, autor: o.autor, status: o.status, nota: o.nota, paginas: o.paginas, ...datas({}), tags: [], ...progresso }
        : { tipo: 'entretenimento', titulo: o.titulo, categoria: o.tipo, status: o.status, nota: o.nota, criador: o.autor, ano: null,
          ...(o.tipo !== 'filme' ? { temporadas: null, episodios: null } : {}), ...datas({}), capa: null, tags: [], ...progresso };
      s = await App.store.criar(pasta, o.titulo, meta, '');
    }
    if (o.status === terminou && anterior?.meta.status !== terminou) {
      App.gamificacao.registrarEvento(livro ? 'livro_lido' : 'obra_vista', s.caminho, livro ? { paginas: s.meta.paginas } : { categoria: o.tipo });
    }
    const prog = livro ? (o.pagina_atual ? ` · pág. ${o.pagina_atual}` : '') : (o.temporada_atual || o.episodio_atual ? ` · T${o.temporada_atual || '?'}E${o.episodio_atual || '?'}` : '');
    return { pedido: o, caminho: s.caminho, anterior,
      rotulo: `${doc ? "Atualizado" : "Novo"}: ${s.meta.titulo || o.titulo} · ${ROTULO_STATUS[o.status]}${prog}${o.nota ? ` · ${App.estrelas(o.nota)}` : ''}` };
  }

  async function desfazerObra(r) {
    if (r.anterior) await App.store.gravar(r.caminho, r.anterior.meta, r.anterior.corpo || '');
    else await App.store.moverParaLixeira(r.caminho);
  }

  // ---- interface ----
  function botaoDesfazer(item, acao, redesenhar) {
    return item.desfeito ? el('span', { class: 'selo', text: 'desfeito' }) : el('button', { type: 'button', class: 'secundario pequeno', text: 'Desfazer',
      onclick: async () => { if (await App.tentar(() => acao().then(() => true), 'Não foi possível desfazer')) { item.desfeito = true; redesenhar(); } } });
  }

  function bolha(m, redesenhar) {
    const corpo = el('div', { class: 'mente-texto' });
    if (m.papel === 'mente') App.markdown.render(corpo, m.texto); else corpo.textContent = m.texto;
    const itens = [
      ...(m.lancados || []).map(l => el('li', {},
        el('span', { text: `${l.tipo === 'entrada' ? '+' : l.tipo === 'poupanca' ? '→' : '−'} ${brl(l.valor)} · ${l.descricao} · ${l.categoria} · ${App.fmtData(l.data).slice(0, 5)}${l.situacao === 'previsto' ? ' (planejado)' : ''}` }),
        botaoDesfazer(l, () => f().remover(l), redesenhar))),
      ...(m.obras || []).map(r => el('li', {}, el('span', { text: r.rotulo }), botaoDesfazer(r, () => desfazerObra(r), redesenhar))),
    ];
    return el('li', { class: 'mente-msg ' + m.papel },
      el('span', { class: 'mente-autor', text: m.papel === 'eu' ? 'Sujeito' : 'Mente' }), corpo,
      itens.length ? el('ul', { class: 'mente-lancados' }, itens) : null);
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
      el('p', { class: 'dica', text: 'A chave fica só neste navegador. Cada mensagem envia ao Google o texto e um resumo dos seus dados (finanças, livros, filmes, hábitos do dia) para gerar a resposta.' }));
  }

  const BOAS_VINDAS = 'MENTE ONLINE. Monitorando o sujeito.\n\nRelate gastos e entradas ("gastei 45 no mercado"), leituras e sessões ("li até a página 120 de Duna", "terminei a 2ª temporada de Dark, nota 5") e eu registro. Dúvidas sobre o Bit-life ou sobre seus dados: pergunte.';

  // Cartão do Início: cérebro à esquerda, conversa à direita.
  function secao() {
    const cerebroArea = el('div', { class: 'mente-cerebro-area' });
    const coluna = el('div', { class: 'mente-chat' });
    const botoesTopo = el('div', { class: 'mente-topo' });
    const cartao = el('section', { class: 'cartao-painel cartao-mente', 'aria-labelledby': 'titulo-mente' },
      el('header', {}, el('h2', { id: 'titulo-mente', text: 'Mente' }), botoesTopo),
      el('div', { class: 'mente' }, cerebroArea, coluna));
    const redesenhar = () => {
      cerebroArea.replaceChildren(cerebro());
      App.store.preferencia('gemini_chave').then(desenhar);
    };
    redesenharAtivo = redesenhar;
    redesenhar();

    function desenhar(chave) {
      const lista = el('ol', { class: 'mente-conversa', 'aria-live': 'polite' },
        conversa.length ? conversa.map(m => bolha(m, redesenhar))
          : el('li', { class: 'mente-msg mente' }, el('span', { class: 'mente-autor', text: 'Mente' }), App.markdown.render(el('div', { class: 'mente-texto' }), BOAS_VINDAS)),
        pensando ? el('li', { class: 'mente-msg mente digitando' }, el('span', { class: 'mente-autor', text: 'Mente' }), el('div', { class: 'mente-texto', text: 'processando…' })) : null);
      const texto = el('textarea', { rows: 2, placeholder: 'Fale com a Mente… (Enter envia, Shift+Enter pula linha)', disabled: !chave || pensando });
      const enviar = () => mandar(texto.value, chave);
      texto.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); enviar(); } });
      botoesTopo.replaceChildren(...(chave ? [
        conversa.length ? el('button', { type: 'button', class: 'link', text: 'Nova conversa', onclick: () => { conversa.length = 0; redesenhar(); } }) : null,
        el('button', { type: 'button', class: 'link', text: 'Trocar chave', onclick: async () => {
          if (App.confirmar('Apagar a chave salva neste navegador?')) { await App.store.preferencia('gemini_chave', ''); redesenhar(); } } })] : []).filter(Boolean));
      coluna.replaceChildren(...[
        chave ? lista : painelChave(redesenhar),
        chave ? el('div', { class: 'mente-escrever' }, App.campo('Sua mensagem', texto, { largo: true }),
          el('button', { type: 'button', text: 'Enviar', disabled: pensando, onclick: enviar })) : null].filter(Boolean));
      lista.scrollTop = lista.scrollHeight;
      if (chave && !pensando && conversa.length) texto.focus({ preventScroll: true });
    }
    return cartao;
  }

  async function mandar(texto, chave) {
    const t = String(texto || '').trim();
    if (!t || pensando || !chave) return;
    conversa.push({ papel: 'eu', texto: t });
    pensando = true; App.emit('mente:mudou');
    let gravouAlgo = false;
    try {
      const r = await perguntar(chave);
      const lancamentos = (Array.isArray(r.lancamentos) ? r.lancamentos : []).map(validar).filter(Boolean);
      const obras = (Array.isArray(r.obras) ? r.obras : []).map(validarObra).filter(Boolean);
      const gravados = []; const feitas = [];
      for (const l of lancamentos) {
        try { await f().adicionar(l, 1); gravados.push(l); } catch (e) { console.error(e); }
      }
      for (const o of obras) {
        try { feitas.push(await aplicarObra(o)); } catch (e) { console.error(e); }
      }
      gravouAlgo = gravados.length + feitas.length > 0;
      let resposta = String(r.resposta || '').trim() || 'Registro concluído.';
      if (lancamentos.length + obras.length > gravados.length + feitas.length) resposta += '\n\nFalha ao gravar parte dos registros. Verifique a pasta.';
      conversa.push({ papel: 'mente', texto: resposta, lancados: gravados, obras: feitas });
    } catch (e) {
      console.error(e);
      const base = e.message === 'outro' ? 'O Gemini recusou o pedido.' : MENSAGENS_ERRO[e.message] || MENSAGENS_ERRO.rede;
      conversa.push({ papel: 'mente', texto: e.motivo && e.message === 'outro' ? `${base}\n\nMotivo (do Google, erro ${e.status}): ${e.motivo}` : base });
    } finally {
      pensando = false;
      // Lançamentos financeiros gravam sem redesenhar: atualiza o Início inteiro (cartão de Finanças etc.).
      if (gravouAlgo) App.emit('dados'); else App.emit('mente:mudou');
    }
  }

  return { secao };
})();
