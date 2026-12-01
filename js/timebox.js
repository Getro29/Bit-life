'use strict';
// Timeboxing semanal fixo: uma semana-modelo (hora × dia da semana) que vale para todas as semanas.
// Um arquivo por contexto: Timebox/semana-dia.md (Tarefas) e Timebox/semana-estudo.md (Estudo).
// Corpo = tabela Markdown, legível no Obsidian:
//   | Hora | SEG | TER | QUA | QUI | SEX | SÁB | DOM |
//   | 05:00 | CORRER | | CORRER | | CORRER | | |
// Linhas que não são da tabela (escritas no Obsidian, por exemplo) são mantidas no fim do arquivo.
App.timebox = (() => {
  const { el } = App;
  const PASTA = 'Timebox';
  const DIAS = ['SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB', 'DOM'];
  const NOMES = { dia: 'Semana fixa (timeboxing)', estudo: 'Semana fixa dos estudos' };
  const z = n => String(n).padStart(2, '0');
  const caminho = contexto => `${PASTA}/semana-${contexto}.md`;
  // 0 = segunda … 6 = domingo
  const colunaDe = iso => { const [a, m, d] = iso.split('-').map(Number); return (new Date(a, m - 1, d).getDay() + 6) % 7; };

  const celulas = l => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
  function ler(contexto) {
    const doc = App.store.obter(caminho(contexto));
    const grade = new Map(); // 'HH:00' → [7 textos]
    const outras = [];
    for (const l of String(doc?.corpo || '').split('\n')) {
      const t = l.trim();
      if (t.startsWith('|')) {
        const c = celulas(t);
        const m = c[0].match(/^(\d{1,2})(?::?(\d{2}))?\s*h?$/i);
        if (m) { grade.set(`${z(m[1])}:00`, DIAS.map((_, i) => c[i + 1] || '')); continue; }
        if (/^hora$/i.test(c[0]) || /^[-: ]+$/.test(c.join(''))) continue; // cabeçalho e separador
      }
      outras.push(l);
    }
    return { doc, grade, outras };
  }

  function gravar(contexto, grade, outras, doc) {
    const esc = s => String(s || '').replace(/\|/g, '/').replace(/\s+/g, ' ').trim();
    const linhas = [...grade.entries()].filter(([, v]) => v.some(Boolean)).sort(([a], [b]) => a.localeCompare(b))
      .map(([h, v]) => `| ${h} | ${v.map(esc).join(' | ')} |`);
    const tabela = linhas.length ? [`| Hora | ${DIAS.join(' | ')} |`, `|${' --- |'.repeat(8)}`, ...linhas].join('\n') : '';
    const resto = outras.join('\n').trim();
    const meta = { tipo: 'timebox_semana', contexto, ...(doc?.meta || {}) };
    return App.store.gravar(caminho(contexto), meta, [tabela, resto].filter(Boolean).join('\n\n'), { inline: true });
  }

  const doDia = (contexto, data = App.hoje()) => {
    const { grade } = ler(contexto); const c = colunaDe(data);
    return [...grade.entries()].map(([hora, v]) => ({ hora, texto: v[c] })).filter(x => x.texto).sort((a, b) => a.hora.localeCompare(b.hora));
  };
  // Próximo bloco de hoje a partir da hora atual (briefing e sino).
  function proximo(contexto, data = App.hoje()) {
    const h = `${z(new Date().getHours())}:00`;
    return doDia(contexto, data).find(x => x.hora >= h) || null;
  }
  const resumo = (contexto, data = App.hoje()) => ({ total: doDia(contexto, data).length, feitos: 0 });

  const estados = {};
  function componente(contexto) {
    const est = estados[contexto] ||= { madrugada: false };
    const raiz = el('section', { class: 'timebox timebox-semana', 'aria-labelledby': `tb-${contexto}` });

    function desenhar() {
      const { doc, grade, outras } = ler(contexto);
      const salvar = () => App.tentar(() => gravar(contexto, grade, outras, doc), 'Não foi possível salvar a semana');
      const de = est.madrugada ? 0 : 5;
      const horas = []; for (let h = de; h < 24; h++) horas.push(`${z(h)}:00`);
      const hojeCol = colunaDe(App.hoje()); const agora = `${z(new Date().getHours())}:00`;
      const tabela = el('table', { class: 'timebox-grade' },
        el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, el('span', { class: 'sr', text: 'Hora' })),
          DIAS.map((d, i) => el('th', { scope: 'col', class: i === hojeCol ? 'hoje' : '', text: d })))),
        el('tbody', {}, horas.map((h, l) => el('tr', { class: h === agora ? 'agora' : '' },
          el('th', { scope: 'row', text: h.slice(0, 2) + 'H' }),
          DIAS.map((d, i) => {
            const v = grade.get(h)?.[i] || '';
            const inp = el('input', { type: 'text', value: v, 'aria-label': `${d} às ${h}`, autocomplete: 'off', 'data-l': l, 'data-c': i,
              onchange: e => {
                const linha = grade.get(h) || DIAS.map(() => '');
                linha[i] = e.target.value.trim().toUpperCase(); e.target.value = linha[i];
                grade.set(h, linha); salvar();
                e.target.closest('td').classList.toggle('cheio', !!linha[i]);
              },
              onkeydown: e => {
                const passo = { Enter: 1, ArrowDown: 1, ArrowUp: -1 }[e.key];
                if (!passo) return;
                const alvo = tabela.querySelector(`input[data-l="${l + passo}"][data-c="${i}"]`);
                if (alvo) { e.preventDefault(); alvo.focus(); }
              } });
            return el('td', { class: [v ? 'cheio' : '', i === hojeCol ? 'hoje' : ''].join(' ').trim() }, inp);
          })))));
      raiz.replaceChildren(
        el('header', { class: 'timebox-cabecalho' }, el('h2', { id: `tb-${contexto}`, text: NOMES[contexto] })),
        el('p', { class: 'dica', text: 'A mesma rotina vale para toda semana. Escreva em cada horário; Enter ou setas descem para a hora seguinte.' }),
        el('div', { class: 'timebox-rolagem' }, tabela),
        el('label', { class: 'opcao' }, el('input', { type: 'checkbox', checked: est.madrugada, onchange: e => { est.madrugada = e.target.checked; desenhar(); } }), ' Mostrar madrugada (00h–04h)'));
    }
    desenhar();
    return raiz;
  }

  return { componente, proximo, resumo, ler, caminho, doDia };
})();
