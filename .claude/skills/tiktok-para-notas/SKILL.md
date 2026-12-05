---
name: tiktok-para-notas
description: Lê os vídeos salvos nos Favoritos do TikTok do usuário (pelo Chrome) e cria uma nota no Bit-life para cada um, explicando o conteúdo e o que ele deve fazer. Usar quando pedirem "ler meus favoritos do TikTok", "transformar vídeos salvos em notas" ou parecido.
---

# TikTok → notas do Bit-life

## Onde ficam as coisas

- Perfil do TikTok: `https://www.tiktok.com/@godinvx123`. O usuário já está logado no Chrome.
- Pasta de dados do Bit-life: `Documentos/Caderno` (no OneDrive da NPE SERVICE LTDA).
- As notas são arquivos `.md` em `Caderno/Notas/TikTok/`. Não existe banco: basta escrever o arquivo. O app mostra a nota depois que a pasta é recarregada.

## Passo a passo

1. Carregue as ferramentas do Claude in Chrome com uma única ToolSearch. Use `browser_batch` sempre que puder.
2. Abra o perfil e clique na aba **Favoritos**. Encontre a aba com `find "aba Favoritos"` e clique pela `ref`.
   - **Cuidado:** a aba ao lado é **Republicações**. Confirme que a aba ativa é Favoritos antes de abrir qualquer vídeo.
   - Dentro de Favoritos, fique em "Publicações", não em "Coleções".
3. Abra os vídeos em ordem, começando pelo primeiro da grade, e para cada um:
   - Leia a legenda, as hashtags e os comentários fixados ou do criador com `get_page_text`.
   - Se o vídeo tiver texto ou legenda na tela, dê `zoom` na área do vídeo a cada ~7 s até o fim (com `scale` baixo) para ler os passos.
   - Não clique no ícone ao lado do botão de som: ele ativa o **player flutuante**, não a legenda. O TikTok web não tem botão de transcrição do áudio.
4. **Pule** os vídeos sem conteúdo prático: menina dançando, memes, futebol, humor puro. Não crie nota para eles.
5. Antes de criar uma nota, veja se já existe uma em `Notas/TikTok/` com o mesmo link no campo `fonte`. Se existir, pule o vídeo.
6. Avance para o próximo com a seta para baixo (`ArrowDown`) ou o botão de seta do player. Faça lotes de 5 a 10 vídeos e depois mostre o resumo ao usuário.

## Formato da nota

Nome do arquivo: título curto, sem acento, por exemplo `Pate de salame com limao.md`.

```markdown
---
tipo: nota
titulo: <Título em português, com acento>
materia: TikTok
criado: AAAA-MM-DD
atualizado: AAAA-MM-DD
revisar_em: <hoje + 7 dias>
tags:
  - tiktok
  - <tema: receita, treino, dinheiro, estudo…>
fonte: <link do vídeo, sem parâmetros de rastreio>
---

# <Título>

**Origem:** vídeo de @<criador> salvo no TikTok (<duração>).

## Do que se trata
<2 a 4 frases explicando o conteúdo>

## <Ingredientes / Pontos principais / Materiais>
- ...

## O que fazer
- [ ] <passos práticos e acionáveis>

> Observação: <o que não deu para ver ou ouvir, se for o caso>
```

## Regras

- Escreva em português do Brasil, sem emojis e sem HTML no corpo da nota (regras do Bit-life).
- Não invente quantidades nem passos que não aparecem no vídeo. Se o vídeo for só falado e sem legenda, diga isso na Observação.
- Não curta, não comente, não siga ninguém e não remova vídeos dos favoritos.
- No final, informe quantas notas foram criadas, quantos vídeos foram pulados e por quê.
