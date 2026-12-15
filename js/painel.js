'use strict';
// Início: briefing do dia (gerado a partir do check-in, dieta, estudo, tarefas e calendário),
// check-in rápido, capas do que está lendo/assistindo e resumo do mês.
App.painel = (() => {
  const { el } = App;

  const semMovimento = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  // Cartão do Início: ícone, título, atalho "Abrir" e um brilho que segue o mouse.
  function cartao(titulo, link, conteudo, classe = '', icone = null) {
    const no = el('section', { class: 'cartao-painel nicho ' + classe },
      el('header', {},
        el('h2', {}, icone ? el('span', { class: 'nicho-icone', 'aria-hidden': 'true' }, App.icone(icone)) : null, titulo),
        link ? el('a', { href: link, class: 'nicho-abrir', 'aria-label': 'Abrir ' + titulo }, 'Abrir ', el('span', { 'aria-hidden': 'true', text: '→' })) : null),
      conteudo);
    no.addEventListener('pointermove', e => {
      const r = no.getBoundingClientRect();
      no.style.setProperty('--mx', ((e.clientX - r.left) / r.width * 100).toFixed(1) + '%');
      no.style.setProperty('--my', ((e.clientY - r.top) / r.height * 100).toFixed(1) + '%');
    });
    return no;
  }

  // ---------------- galeria (imagens da página Arte) ----------------
  function galeria() {
    const obras = App.arte.todas().filter(d => d.meta.imagem || d.meta.imagem_url).slice().sort(() => Math.random() - 0.5).slice(0, 8);
    if (!obras.length) return el('p', { class: 'vazio' }, 'Sua galeria está vazia. ', el('a', { href: '#/arte', text: 'Adicione imagens em Arte' }), '.');
    let i = 0; let pausado = false;
    const nome = d => d.meta.titulo || d.nome;
    const palco = el('a', { href: '#/arte', class: 'galeria-palco', 'aria-label': 'Abrir a galeria de Arte' });
    const legenda = el('p', { class: 'galeria-legenda' });
    const miniaturas = obras.map((d, k) => el('button', { type: 'button', class: 'galeria-mini', 'aria-label': 'Mostrar ' + nome(d),
      onclick: () => mostrar(k) }, App.arte.imagem(d.meta, '', 'galeria-mini-img')));
    function mostrar(k) {
      i = k;
      const img = App.arte.imagem(obras[k].meta, nome(obras[k]), 'galeria-img');
      const antigo = palco.querySelector('.galeria-img.ativa');
      palco.append(img);
      requestAnimationFrame(() => requestAnimationFrame(() => img.classList.add('ativa')));
      if (antigo) { antigo.classList.remove('ativa'); setTimeout(() => antigo.remove(), 900); }
      legenda.replaceChildren(el('strong', { text: nome(obras[k]) }), obras[k].meta.artista ? el('span', { class: 'dica', text: ' · ' + obras[k].meta.artista }) : '');
      miniaturas.forEach((m, j) => m.setAttribute('aria-pressed', String(j === k)));
    }
    mostrar(0);
    const raiz = el('div', { class: 'galeria' }, palco, legenda, obras.length > 1 ? el('div', { class: 'galeria-minis' }, miniaturas) : null);
    if (obras.length > 1 && !semMovimento()) {
      raiz.addEventListener('mouseenter', () => { pausado = true; }); raiz.addEventListener('mouseleave', () => { pausado = false; });
      const t = setInterval(() => { if (!raiz.isConnected) { clearInterval(t); return; } if (!pausado && !document.hidden) mostrar((i + 1) % obras.length); }, 5000);
    }
    return raiz;
  }

  const lista = (itens, vazio) => (itens.length ? el('ul', { class: 'lista-simples' }, itens) : el('p', { class: 'vazio', text: vazio }));
  const juntar = l => (l.length <= 1 ? l.join('') : `${l.slice(0, -1).join(', ')} e ${l[l.length - 1]}`);

  // Versículo do dia (muda a cada dia, mesmo versículo o dia todo).
  const VERSICULOS = [
    ['Tudo posso naquele que me fortalece.', 'Filipenses 4:13'],
    ['O Senhor é o meu pastor; nada me faltará.', 'Salmos 23:1'],
    ['Confia no Senhor de todo o teu coração e não te estribes no teu próprio entendimento.', 'Provérbios 3:5'],
    ['Lança o teu cuidado sobre o Senhor, e ele te susterá.', 'Salmos 55:22'],
    ['Buscai primeiro o Reino de Deus e a sua justiça, e todas estas coisas vos serão acrescentadas.', 'Mateus 6:33'],
    ['Esforça-te e tem bom ânimo; não temas, porque o Senhor, teu Deus, é contigo por onde quer que andares.', 'Josué 1:9'],
    ['As misericórdias do Senhor se renovam a cada manhã; grande é a tua fidelidade.', 'Lamentações 3:22-23'],
    ['Este é o dia que fez o Senhor; regozijemo-nos e alegremo-nos nele.', 'Salmos 118:24'],
    ['Entrega o teu caminho ao Senhor, confia nele, e ele tudo fará.', 'Salmos 37:5'],
    ['Não andeis ansiosos de coisa alguma; em tudo, porém, sejam conhecidas diante de Deus as vossas petições.', 'Filipenses 4:6'],
    ['Todas as coisas cooperam para o bem daqueles que amam a Deus.', 'Romanos 8:28'],
    ['Lâmpada para os meus pés é a tua palavra e luz para o meu caminho.', 'Salmos 119:105'],
    ['Vinde a mim, todos os que estais cansados e oprimidos, e eu vos aliviarei.', 'Mateus 11:28'],
    ['Os que esperam no Senhor renovarão as suas forças.', 'Isaías 40:31'],
    ['Tudo quanto fizerdes, fazei-o de todo o coração, como ao Senhor.', 'Colossenses 3:23'],
    ['Deus é o nosso refúgio e fortaleza, socorro bem presente na angústia.', 'Salmos 46:1'],
    ['Ensina-nos a contar os nossos dias, para que alcancemos coração sábio.', 'Salmos 90:12'],
    ['O coração do homem planeja o seu caminho, mas o Senhor lhe dirige os passos.', 'Provérbios 16:9'],
    ['Não te deixes vencer do mal, mas vence o mal com o bem.', 'Romanos 12:21'],
    ['Deus não nos deu espírito de covardia, mas de poder, de amor e de moderação.', '2 Timóteo 1:7'],
    ['Alegrai-vos sempre no Senhor; outra vez digo: alegrai-vos.', 'Filipenses 4:4'],
    ['Não temas, porque eu sou contigo; não te assombres, porque eu sou teu Deus.', 'Isaías 41:10'],
    ['Consagra ao Senhor as tuas obras, e os teus desígnios serão estabelecidos.', 'Provérbios 16:3'],
    ['O amor é paciente, o amor é bondoso.', '1 Coríntios 13:4'],
    ['Aquietai-vos e sabei que eu sou Deus.', 'Salmos 46:10'],
    ['Melhor é o pouco com o temor do Senhor do que um grande tesouro onde há inquietação.', 'Provérbios 15:16'],
    ['Deixo-vos a paz, a minha paz vos dou.', 'João 14:27'],
    ['Não nos cansemos de fazer o bem, porque a seu tempo ceifaremos, se não desfalecermos.', 'Gálatas 6:9'],
    ['Eu sou o caminho, e a verdade, e a vida.', 'João 14:6'],
    ['Em paz me deito e logo pego no sono, porque só tu, Senhor, me fazes habitar em segurança.', 'Salmos 4:8'],
    ['Seja a vossa palavra sempre agradável, temperada com sal.', 'Colossenses 4:6'],
  ];
  function versiculo() {
    const hoje = App.hoje();
    const dia = Math.floor(Date.parse(hoje + 'T12:00:00') / 86400000);
    const [texto, ref] = VERSICULOS[dia % VERSICULOS.length];
    return el('blockquote', { class: 'briefing-versiculo' }, el('p', { text: `“${texto}”` }), el('cite', { text: ref }));
  }

  // ---------------- briefing ----------------
  // Um parágrafo curto que resume o dia, citando o que de fato importa (pelo nome), sem passar área por área.
  function briefing() {
    const hoje = App.hoje(); const ontem = App.somarDias(hoje, -1);
    const brl = App.financeiro.brl;
    const aspas = t => `“${t}”`;
    const partes = [];

    // 1. Como é o dia
    const dia = new Date(hoje + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long' });
    const feriado = (App.calendario.datasDoAno(Number(hoje.slice(0, 4))).get(hoje) || []).find(x => x.tipo === 'feriado');
    const evs = App.calendario.proximos(1).filter(a => a.tipo === 'evento');
    const compromissos = juntar(evs.slice(0, 3).map(e => e.hora ? `${e.titulo} às ${e.hora}` : e.titulo));
    if (feriado) partes.push(evs.length ? `Hoje é ${feriado.nome}, e você tem ${compromissos}.` : `Hoje é ${feriado.nome}, dia de descansar: a agenda está livre.`);
    else {
      const masc = /sábado|domingo/.test(dia);
      partes.push(evs.length ? `${masc ? 'Neste' : 'Nesta'} ${dia}, você tem ${compromissos}.` : `${masc ? 'Seu' : 'Sua'} ${dia} está com a agenda livre.`);
    }

    // 2. O que mais pesa hoje, pelo nome
    const titulo = d => d.meta.titulo || d.nome;
    const tarefas = App.tarefas.todas().filter(d => d.meta.status !== 'feita' && d.meta.prazo && App.diasAte(d.meta.prazo) <= 0)
      .sort((x, y) => String(x.meta.prazo).localeCompare(String(y.meta.prazo)));
    const atrasadas = tarefas.filter(d => App.diasAte(d.meta.prazo) < 0);
    const fin = App.financeiro.resumo();
    const contas = fin.temDados ? fin.proximos.filter(i => i.data <= App.somarDias(hoje, 3)) : [];
    const peso = [];
    if (tarefas.length) {
      const nomes = juntar(tarefas.slice(0, 2).map(d => aspas(titulo(d))));
      const resto = tarefas.length > 2 ? ` e mais ${tarefas.length - 2}` : '';
      peso.push(atrasadas.length === tarefas.length ? `colocar em dia ${nomes}${resto}, que já ${tarefas.length === 1 ? 'passou' : 'passaram'} do prazo`
        : `entregar ${nomes}${resto}`);
    }
    if (contas.length) {
      const c = contas[0];
      const quando = c.data < hoje ? 'que já venceu' : c.data === hoje ? 'que vence hoje' : `que vence dia ${Number(c.data.slice(8, 10))}`;
      peso.push(`pagar ${c.descricao} (${brl(c.valor)}), ${quando}${contas.length > 1 ? `, além de outras ${contas.length - 1} conta${contas.length > 2 ? 's' : ''}` : ''}`);
    }
    const revisar = App.notas.paraRevisar().length + App.estudo.pendentesDe(ontem).length;
    if (revisar) peso.push('retomar o estudo que ficou para trás');
    partes.push(peso.length ? `A prioridade é ${juntar(peso)}.` : 'Não há prazos nem contas apertando, então é um bom dia para adiantar o que você vem adiando.');

    // 3. Como você vem
    const habitos = App.diario.habitos();
    if (App.diario.obter(ontem) && habitos.length) {
      const feitos = habitos.filter(h => App.diario.fez(ontem, h));
      const faltou = habitos.filter(h => !App.diario.fez(ontem, h));
      const sono = Number(App.diario.meta(ontem).sono_horas);
      const txtSono = sono ? ` e dormiu ${String(sono).replace('.', ',')} h` : '';
      if (!faltou.length) partes.push(`Ontem você cumpriu todos os hábitos${txtSono}; siga assim.`);
      else if (sono && sono < 6) partes.push(`Ontem você dormiu só ${String(sono).replace('.', ',')} h e deixou ${juntar(faltou.slice(0, 2))} de lado; vá com calma e durma mais cedo.`);
      else partes.push(`Ontem você fez ${feitos.length} de ${habitos.length} hábitos${txtSono}; hoje vale encaixar ${juntar(faltou.slice(0, 2))}.`);
    } else partes.push('O check-in de ontem ficou em branco; marque em Hábitos para acompanhar seu ritmo.');

    return partes.join(' ');
  }

  // ---------------- carrossel de capas ----------------
  function carrossel(itens, vazio) {
    if (!itens.length) return el('p', { class: 'vazio', text: vazio });
    let i = 0; let timer = null; let pausado = false;
    const palco = el('div', { class: 'carrossel-palco', 'aria-live': 'polite' });
    const mostrar = () => {
      const it = itens[i];
      palco.replaceChildren(el('button', { type: 'button', class: 'carrossel-item', onclick: it.abrir },
        App.catalogo.capa(it.capa, it.titulo, 'capa carrossel-capa'),
        el('span', { class: 'carrossel-texto' }, el('strong', { text: it.titulo }), el('span', { class: 'dica', text: it.sub || '' }),
          itens.length > 1 ? el('span', { class: 'dica', text: `${i + 1} de ${itens.length}` }) : null)));
    };
    const ir = passo => { i = (i + passo + itens.length) % itens.length; mostrar(); };
    const raiz = el('div', { class: 'carrossel', role: 'group', 'aria-roledescription': 'carrossel' },
      palco,
      itens.length > 1 ? el('div', { class: 'carrossel-controles' },
        el('button', { type: 'button', class: 'icone', 'aria-label': 'Anterior', onclick: () => ir(-1) }, App.icone('esquerda')),
        el('button', { type: 'button', class: 'icone', 'aria-label': 'Próximo', onclick: () => ir(1) }, App.icone('direita'))) : null);
    mostrar();
    // Passa sozinho a cada 4 s, menos se a pessoa prefere menos movimento ou está com o mouse/foco nele.
    const semMovimento = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (itens.length > 1 && !semMovimento) {
      palco.setAttribute('aria-live', 'off');
      const parar = () => { pausado = true; }; const seguir = () => { pausado = false; };
      raiz.addEventListener('mouseenter', parar); raiz.addEventListener('mouseleave', seguir);
      raiz.addEventListener('focusin', parar); raiz.addEventListener('focusout', seguir);
      timer = setInterval(() => { if (!raiz.isConnected) { clearInterval(timer); return; } if (!pausado && !document.hidden) ir(1); }, 4000);
    }
    return raiz;
  }

  // Próximos compromissos: prazos de tarefas e agenda, juntos e em ordem.
  function proximos() {
    const tarefas = App.tarefas.todas().filter(d => d.meta.status !== 'feita' && d.meta.prazo && App.diasAte(d.meta.prazo) <= 3)
      .map(d => ({ data: String(d.meta.prazo).slice(0, 10), hora: '', titulo: d.meta.titulo || d.nome, abrir: () => App.tarefas.editar(d), tipo: 'tarefa' }));
    const agenda = App.calendario.proximos(3).filter(x => x.tipo !== 'comemorativa')
      .map(x => ({ data: x.data, hora: x.hora || '', titulo: x.titulo, abrir: x.doc ? () => App.calendario.editar(x.doc) : null, tipo: x.tipo }));
    return [...tarefas, ...agenda].sort((a, b) => (a.data + a.hora).localeCompare(b.data + b.hora));
  }
  const quando = (iso, hora) => {
    const n = App.diasAte(iso);
    const dia = n < 0 ? 'atrasada' : n === 0 ? 'hoje' : n === 1 ? 'amanhã' : App.fmtData(iso).slice(0, 5);
    return dia + (hora ? ' ' + hora : '');
  };

  function render(container) {
    const hora = new Date().getHours();
    const saudacao = hora < 12 ? 'Bom dia' : hora < 18 ? 'Boa tarde' : 'Boa noite';
    const frases = briefing();
    const CAT = { filme: 'Filme', serie: 'Série', anime: 'Anime' };
    const emAndamento = [
      ...App.livros.todos().filter(d => d.meta.status === 'lendo').map(d => ({ capa: d.meta.capa, titulo: d.meta.titulo || d.nome, sub: `Lendo · ${d.meta.autor || ''}`.replace(/ · $/, ''), abrir: () => { location.hash = '#/leitura'; } })),
      ...App.entretenimento.todos().filter(d => d.meta.status === 'vendo').map(d => ({ capa: d.meta.capa, titulo: d.meta.titulo || d.nome, sub: `Assistindo · ${CAT[d.meta.categoria] || ''}`.replace(/ · $/, ''), abrir: () => { location.hash = '#/entretenimento'; } })),
    ];
    const lista = proximos().slice(0, 7);
    const fin = App.financeiro.resumo();
    const brl = App.financeiro.brl;
    const areaNivel = el('div', {}, App.gamificacao.cartao());
    const areaNotas = el('section', { class: 'inicio-notas', id: 'notas', 'aria-label': 'Notas' });

    container.replaceChildren(
      el('header', { class: 'inicio-topo' },
        el('div', {},
          el('p', { class: 'sobretitulo', text: new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }) }),
          el('h1', { text: saudacao + '!' })),
        areaNivel),
      el('div', { class: 'inicio-perfil' },
        App.perfil.retrato(),
        el('section', { class: 'cartao-painel cartao-radar', 'aria-labelledby': 'titulo-equilibrio' },
          el('header', {}, el('h2', { id: 'titulo-equilibrio', text: 'Equilíbrio' }), el('a', { href: '#/perfil', text: 'Perfil' })),
          App.perfil.radar())),
      el('section', { class: 'briefing', 'aria-labelledby': 'titulo-briefing' },
        el('header', {}, el('h2', { id: 'titulo-briefing', text: 'Briefing do dia' })),
        el('div', { class: 'briefing-corrido' }, el('p', { text: frases })),
        versiculo()),
      el('div', { class: 'grade-painel' },
        cartao('Galeria', '#/arte', galeria(), 'nicho-galeria', 'paleta'),
        cartao('Check-in de hoje', '#/habitos', App.habitos.checkin(App.hoje(), () => areaNivel.replaceChildren(App.gamificacao.cartao())), 'cartao-checkin', 'alvo'),
        cartao('Próximos dias', '#/calendario', lista.length ? el('ul', { class: 'lista-simples' }, lista.map(x => el('li', {},
          x.abrir ? el('button', { type: 'button', class: 'link', text: x.titulo, onclick: x.abrir }) : el('span', { text: x.titulo }),
          el('span', { class: 'selo ' + (x.tipo === 'tarefa' ? (App.diasAte(x.data) <= 0 ? 'perigo' : 'alerta') : x.tipo === 'feriado' ? 'perigo' : 'info'), text: quando(x.data, x.hora) })))) :
          el('p', { class: 'vazio', text: 'Nada nos próximos 3 dias.' }), '', 'agenda'),
        cartao('Em andamento', '#/leitura', carrossel(emAndamento, 'Nenhum livro ou série em andamento.'), '', 'livro'),
        cartao('Finanças', '#/financas', fin.temDados ? el('div', { class: 'mini-financas' },
          el('p', { class: 'numero-grande' }, el('strong', { class: fin.saldoGeral < 0 ? 'negativo' : '', text: brl(fin.saldoGeral) }), ' em caixa'),
          el('p', { class: 'dica', text: `Este mês: +${brl(fin.entradas)} · −${brl(fin.saidas)}` }),
          fin.proximos.length ? el('ul', { class: 'lista-simples' }, fin.proximos.slice(0, 3).map(i => el('li', {},
            el('span', { text: i.descricao }), el('span', { class: 'selo ' + (i.data < App.hoje() ? 'perigo' : 'info'), text: `${brl(i.valor)} · ${quando(i.data)}` })))) : null)
          : el('p', { class: 'vazio', text: 'Comece anotando o que entra e sai na página Finanças.' }), '', 'carteira')),
      areaNotas);
    App.notas.render(areaNotas, { embutido: true });
    // Entrada em cascata dos nichos.
    container.querySelectorAll('.inicio-perfil > *, .briefing, .grade-painel > .nicho').forEach((n, k) => { n.classList.add('entra'); n.style.setProperty('--d', k); });
  }

  return { render, briefing };
})();
