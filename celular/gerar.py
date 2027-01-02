"""Gera celular/index.html (artefato do claude.ai) a partir do index.html do site.
Uso: python celular/gerar.py. Depois publique index.html, css/ e js/ no artefato."""
from pathlib import Path
raiz = Path(__file__).resolve().parent.parent
t = (raiz / 'index.html').read_text(encoding='utf8')
def troca(a, b):
    global t
    assert t.count(a) == 1, a
    t = t.replace(a, b)
troca('  <title>Bit-life</title>\n', '  <title>Bit-life</title>\n  <meta name="claude:search" content="Bit-life: organizador pessoal em português. Tarefas com anexos, calendário, hábitos, dieta com calorias, finanças, notas, leitura e filmes, em telas pretas e vermelhas. Cada pessoa importa a própria pasta de notas e usa no celular.">\n')
troca('  <script src="./js/main.js"></script>\n', '  <script src="./js/nuvem.js"></script>\n  <script src="./js/main.js"></script>\n')
(raiz / 'celular' / 'index.html').write_text(t, encoding='utf8', newline='\n')
