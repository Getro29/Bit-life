'use strict';
// Preferências de interface (tema e cor de destaque) e informações da pasta conectada.
// Ficam no IndexedDB do navegador, nunca na pasta do usuário.
App.preferencias = (() => {
  const { el } = App;
  const raiz = document.documentElement;

  function aplicarTema(tema) {
    if (tema === 'claro') raiz.dataset.theme = 'light';
    else if (tema === 'escuro') raiz.dataset.theme = 'dark';
    else delete raiz.dataset.theme;
  }
  App.store.preferencia('tema').then(aplicarTema);

  function secaoTema(atual) {
    const opcoes = [['auto', 'Automático'], ['claro', 'Claro'], ['escuro', 'Escuro']];
    const grupo = el('div', { class: 'alternador', role: 'group', 'aria-label': 'Tema' });
    const desenhar = escolhido => grupo.replaceChildren(...opcoes.map(([v, r]) => el('button', {
      type: 'button', 'aria-pressed': String(escolhido === v), text: r,
      onclick: async () => { aplicarTema(v); desenhar(v); await App.store.preferencia('tema', v); },
    })));
    desenhar(atual || 'auto');
    return el('section', { class: 'pref-secao' }, el('h3', { text: 'Tema' }), grupo);
  }

  // Cor de destaque (o vermelho é o padrão). Ver as paletas no topo do estilo.css.
  const CORES = [['vermelho', 'Vermelho', '#c8102e'], ['azul', 'Azul', '#1d4ed8'], ['verde', 'Verde', '#15803d'], ['roxo', 'Roxo', '#7e22ce'],
    ['laranja', 'Laranja', '#c2410c'], ['rosa', 'Rosa', '#be185d'], ['petroleo', 'Azul-petróleo', '#0f766e']];
  function aplicarCor(cor) {
    if (cor && cor !== 'vermelho') raiz.dataset.cor = cor; else delete raiz.dataset.cor;
  }
  App.store.preferencia('cor').then(aplicarCor);

  function secaoCor(atual) {
    const grupo = el('div', { class: 'alternador cores', role: 'group', 'aria-label': 'Cor de destaque' });
    const desenhar = escolhida => grupo.replaceChildren(...CORES.map(([v, r, hex]) => el('button', {
      type: 'button', 'aria-pressed': String(escolhida === v), title: r,
      onclick: async () => { aplicarCor(v); desenhar(v); await App.store.preferencia('cor', v); },
    }, el('span', { class: 'amostra-cor', style: `background:${hex}`, 'aria-hidden': 'true' }), r)));
    desenhar(atual || 'vermelho');
    return el('section', { class: 'pref-secao' }, el('h3', { text: 'Cor de destaque' }), grupo);
  }

  function secaoPasta() {
    if (!App.store.conectado()) return null;
    if (App.nuvem) return App.nuvem.secao(() => dlg?.close());
    return el('section', { class: 'pref-secao' },
      el('h3', { text: 'Pasta dos seus arquivos' }),
      el('p', { text: App.store.nomePasta() }),
      el('div', { class: 'acoes' },
        el('button', { type: 'button', class: 'secundario', onclick: () => App.tentar(() => App.store.carregarTudo(), 'Não foi possível recarregar') },
          App.icone('recarregar'), ' Recarregar arquivos do disco'),
        el('button', { type: 'button', class: 'secundario', text: 'Trocar pasta', onclick: async () => { dlg?.close(); await App.escolherPasta(); } })));
  }

  let dlg = null;
  async function abrir() {
    const tema = await App.store.preferencia('tema');
    dlg = App.dialogo('Preferências', el('div', { class: 'preferencias' }, secaoTema(tema), secaoCor(await App.store.preferencia('cor')), secaoPasta()),
      [el('span', { class: 'espaco' }), el('button', { type: 'button', text: 'Fechar', onclick: () => dlg.close() })]);
  }

  return { abrir, aplicarTema, aplicarCor };
})();
