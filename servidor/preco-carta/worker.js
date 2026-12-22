// Cloudflare Worker "preco-carta": busca o preço PSA 10 (vendas no eBay) de uma carta Pokémon
// no PokemonPriceTracker, sem expor a chave da API no site.
//
// Configuração no painel da Cloudflare (Workers → preco-carta → Settings → Variables and Secrets):
//   PPT_API_KEY  (Secret)  chave da API do pokemonpricetracker.com
//
// Uso: GET https://preco-carta.<sua-conta>.workers.dev/?url=<link do pricecharting>
//      ou ?nome=Mega%20Kangaskhan%20ex&numero=89&japones=1
//      Com &id=<tcgPlayerId> (devolvido em carta.id) pula a procura e gasta menos créditos.
// Só aceita chamadas vindas do Bit-life. Resposta: { ok, usd, fonte, carta: { id, nome, colecao, numero, idioma }, vendas }
//
// Também: GET ?livro=<link da página de um livro> (Skoob, Goodreads, Amazon, editora…)
// Resposta: { ok, livro: { titulo, autor, ano, capa, paginas, isbn } }. Só aceita chamadas vindas do Bit-life.
// E: GET ?imagem=<url de uma capa> devolve a imagem com CORS, para a arte da lista (só para o Bit-life).

const ORIGENS = ['https://getro29.github.io', 'http://localhost', 'http://127.0.0.1'];
const API = 'https://www.pokemonpricetracker.com/api/v2/cards';

function cors(origem) {
  const ok = ORIGENS.some(o => origem === o || origem.startsWith(o + ':'));
  return {
    'Access-Control-Allow-Origin': ok ? origem : ORIGENS[0],
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}
const resposta = (dados, status, origem) => new Response(JSON.stringify(dados), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': status === 200 ? 'public, max-age=3600' : 'no-store', ...cors(origem) },
});

// "https://www.pricecharting.com/game/pokemon-japanese-mega-symphonia/mega-kangaskhan-ex-89"
//   → { nome: "mega kangaskhan ex", numero: "89", japones: true, colecao: "mega symphonia" }
function lerLinkPriceCharting(link) {
  let u;
  try { u = new URL(link); } catch { return null; }
  if (!/(^|\.)pricecharting\.com$/.test(u.hostname)) return null;
  // Aceita também a versão traduzida do site (/pt/game/..., /es/game/...).
  let caminho; try { caminho = decodeURIComponent(u.pathname); } catch { caminho = u.pathname; }
  const m = caminho.match(/^\/(?:[a-z]{2}\/)?game\/([a-z0-9-]+)\/([a-z0-9'.-]+)\/?$/i);
  if (!m) return null;
  const japones = /^pokemon-japanese-/.test(m[1]);
  const colecao = m[1].replace(/^pokemon-(japanese-)?/, '').replace(/-/g, ' ');
  const partes = m[2].split('-');
  const numero = /^(?:tg|gg|sv|rc|swsh|sm|xy|bw|dp)?\d+$/i.test(partes[partes.length - 1]) ? partes.pop() : '';
  return { nome: partes.join(' '), numero, japones, colecao };
}

const num = v => (typeof v === 'number' && isFinite(v) && v > 0 ? v : null);
// O formato dos dados do eBay pode variar; procura o PSA 10 nos lugares conhecidos.
function precoPsa10(carta) {
  const e = carta?.ebay || {};
  const grupos = [e.salesByGrade, e.grades, e];
  for (const g of grupos) {
    if (!g || typeof g !== 'object') continue;
    const p = g.psa10 || g.PSA10 || g['psa-10'] || g['PSA 10'];
    if (!p) continue;
    if (num(p)) return { usd: p, vendas: null };
    const usd = num(p.smartMarketPrice) || num(p.marketPrice7Day) || num(p.medianPrice) || num(p.averagePrice) || num(p.avg) || num(p.average);
    if (usd) return { usd, vendas: p.salesCount ?? p.count ?? null };
  }
  return null;
}

// Escolhe a carta certa entre as devolvidas. Com número no link, só aceita o mesmo número:
// é melhor dizer "não encontrada" do que gravar o preço de outra carta.
function escolherCarta(cartas, alvo) {
  const nrm = t => String(t || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const numero = t => nrm(String(t || '').split('/')[0]).replace(/^([a-z]*)0+(?=\d)/, '$1');
  const daColecao = c => !!alvo.colecao && nrm(c.setName || c.set?.name).includes(nrm(alvo.colecao));
  const servem = alvo.numero ? cartas.filter(c => numero(c.cardNumber || c.number) === numero(alvo.numero)) : cartas;
  const certas = servem.filter(daColecao);
  if (certas.length) return certas[0];
  // Fora da coleção esperada, só aceita se houver uma única candidata.
  return servem.length === 1 ? servem[0] : null;
}

// ---------- livro a partir de um link ----------
const ehOrigemOk = origem => ORIGENS.some(o => origem === o || origem.startsWith(o + ':'));
const decodificar = t => String(t || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/\s+/g, ' ').trim();
function meta(html, ...nomes) {
  for (const n of nomes) {
    const re = new RegExp(`<meta[^>]+(?:property|name|itemprop)=["']${n}["'][^>]*>`, 'i');
    const tag = html.match(re)?.[0];
    const v = tag?.match(/content=["']([^"']*)["']/i)?.[1];
    if (v) return decodificar(v);
  }
  return null;
}
function jsonLdLivro(html) {
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const j = JSON.parse(m[1]);
      const itens = [j, ...(Array.isArray(j) ? j : []), ...(j['@graph'] || [])].flat();
      const b = itens.find(x => x && /Book/i.test(String(x['@type'])));
      if (b) return b;
    } catch { /* JSON inválido na página: ignora */ }
  }
  return null;
}
const nomeAutor = a => (Array.isArray(a) ? a.map(nomeAutor).filter(Boolean).join(', ') : typeof a === 'object' && a ? a.name : a) || null;
function urlPublica(u) {
  try {
    const x = new URL(u);
    if (x.protocol !== 'https:' && x.protocol !== 'http:') return null;
    if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|\[)/i.test(x.hostname) || !x.hostname.includes('.')) return null;
    return x;
  } catch { return null; }
}
async function livroDoLink(link) {
  const url = urlPublica(link);
  if (!url) return { erro: 'link inválido' };
  const r = await fetch(url.toString(), { redirect: 'follow', headers: {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36',
    'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8', Accept: 'text/html' } });
  if (!r.ok) return { erro: `o site respondeu ${r.status}` };
  if (!/html/i.test(r.headers.get('content-type') || '')) return { erro: 'o link não é uma página' };
  const html = (await r.text()).slice(0, 1_500_000);
  const b = jsonLdLivro(html) || {};
  let titulo = decodificar(b.name) || meta(html, 'og:title', 'twitter:title') || decodificar(html.match(/<title[^>]*>([^<]*)/i)?.[1]);
  let autor = nomeAutor(b.author) || meta(html, 'books:author', 'book:author', 'author');
  if (autor && /^https?:/i.test(autor)) autor = null;
  // "Título - Autor | Skoob" / "Título por Autor | Goodreads": tira o nome do site e separa o autor.
  titulo = String(titulo || '').replace(/\s*[|\-–—]\s*(Skoob|Goodreads|Amazon[^|]*|Livraria[^|]*)\s*$/i, '').replace(/^Amazon\.com(\.br)?:\s*/i, '').trim();
  const porAutor = titulo.match(/^(.+?)\s+(?:por|by|de)\s+(.+)$/i);
  if (!autor && porAutor) { titulo = porAutor[1]; autor = porAutor[2]; }
  const traco = titulo.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (!autor && traco && /skoob/i.test(url.hostname)) { titulo = traco[1]; autor = traco[2]; }
  let capa = (typeof b.image === 'string' ? b.image : b.image?.url || (Array.isArray(b.image) ? b.image[0] : null)) || meta(html, 'og:image', 'twitter:image');
  if (capa) { try { capa = new URL(capa, url).toString(); } catch { capa = null; } }
  if (capa && !/^https?:\/\//i.test(capa)) capa = null;
  const ano = String(b.datePublished || meta(html, 'books:release_date', 'book:release_date') || '').match(/\d{4}/)?.[0] || null;
  const paginas = Number(b.numberOfPages || meta(html, 'books:page_count')) || null;
  const isbn = String(b.isbn || meta(html, 'books:isbn', 'book:isbn') || '').replace(/[^\dX]/gi, '') || null;
  if (!titulo) return { erro: 'não achei o nome do livro nessa página' };
  if (/^(skoob|goodreads|amazon(\.com)?(\.br)?|livraria.*)$/i.test(titulo)) return { erro: 'essa página não mostra os dados do livro para leitura automática; tente o link do Goodreads' };
  if (/verifica[çc][ãa]o humana|just a moment|robot check|captcha|attention required|access denied/i.test(titulo)) return { erro: 'esse site bloqueou a leitura automática' };
  return { livro: { titulo: titulo.slice(0, 200), autor: autor ? String(autor).slice(0, 120) : null, ano, capa, paginas, isbn, fonte: url.hostname.replace(/^www\./, '') } };
}

export default {
  async fetch(req, env) {
    const origem = req.headers.get('Origin') || '';
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origem) });
    if (req.method !== 'GET') return resposta({ ok: false, erro: 'método não permitido' }, 405, origem);

    // Capa de livro para a arte "Essa é minha lista": devolve a imagem com CORS liberado para o Bit-life.
    const pedidoImagem = new URL(req.url).searchParams.get('imagem');
    if (pedidoImagem) {
      if (!ehOrigemOk(origem)) return resposta({ ok: false, erro: 'origem não permitida' }, 403, origem);
      const url = urlPublica(pedidoImagem.slice(0, 1000));
      if (!url) return resposta({ ok: false, erro: 'link inválido' }, 400, origem);
      try {
        const r = await fetch(url.toString(), { redirect: 'follow', cf: { cacheTtl: 86400, cacheEverything: true },
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124 Safari/537.36', Accept: 'image/*' } });
        const tipo = r.headers.get('content-type') || '';
        const tamanho = Number(r.headers.get('content-length') || 0);
        if (!r.ok || !/^image\//i.test(tipo) || /svg/i.test(tipo) || tamanho > 5_000_000) return resposta({ ok: false, erro: 'não é uma imagem' }, 422, origem);
        return new Response(r.body, { status: 200, headers: { 'Content-Type': tipo, 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff', ...cors(origem) } });
      } catch { return resposta({ ok: false, erro: 'não consegui baixar a imagem' }, 502, origem); }
    }

    const pedidoLivro = new URL(req.url).searchParams.get('livro');
    if (pedidoLivro) {
      // Não é um proxy aberto: só responde ao próprio Bit-life.
      if (!ehOrigemOk(origem)) return resposta({ ok: false, erro: 'origem não permitida' }, 403, origem);
      try {
        const r = await livroDoLink(pedidoLivro.slice(0, 1000));
        return r.erro ? resposta({ ok: false, erro: r.erro }, 422, origem) : resposta({ ok: true, ...r }, 200, origem);
      } catch (e) { return resposta({ ok: false, erro: 'não consegui abrir esse link' }, 502, origem); }
    }
    // Só o Bit-life consulta preços: cada consulta gasta crédito da API.
    if (!ehOrigemOk(origem)) return resposta({ ok: false, erro: 'origem não permitida' }, 403, origem);
    if (!env.PPT_API_KEY) return resposta({ ok: false, erro: 'chave da API não configurada no Worker' }, 500, origem);

    const q = new URL(req.url).searchParams;
    const id = /^\d{1,12}$/.test(q.get('id') || '') ? q.get('id') : null;
    const alvo = q.get('url') ? lerLinkPriceCharting(q.get('url'))
      : q.get('nome') ? { nome: q.get('nome').slice(0, 80), numero: (q.get('numero') || '').slice(0, 10), japones: q.get('japones') === '1', colecao: '' } : null;
    if (!alvo || !alvo.nome) return resposta({ ok: false, erro: 'link do PriceCharting inválido ou nome vazio' }, 400, origem);

    const chamar = async params => {
      if (alvo.japones) params.language = 'japanese';
      const r = await fetch(`${API}?${new URLSearchParams(params)}`, { headers: { Authorization: `Bearer ${env.PPT_API_KEY}` } });
      if (r.status === 429) throw Object.assign(new Error('limite da API atingido; tente mais tarde ou use "Preço na mão"'), { status: 429 });
      if (r.status === 404) return [];
      if (!r.ok) throw Object.assign(new Error(`PokemonPriceTracker respondeu ${r.status}`), { status: 502 });
      const corpo = await r.json();
      return Array.isArray(corpo?.data) ? corpo.data : corpo?.data ? [corpo.data] : [];
    };
    const idDe = c => c.tcgPlayerId || c.tcgplayerId || null;
    try {
      // Créditos (plano grátis = 100/dia, 1 por carta devolvida): com o id já conhecido gasta só 2.
      // Sem id: procura dentro da coleção (até 3 cartas); se não achar, procura só pelo nome (até 10).
      let escolhida = null; let vistas = [];
      if (!id) {
        if (alvo.colecao) {
          vistas = await chamar({ search: alvo.nome, set: alvo.colecao, limit: '3' });
          escolhida = escolherCarta(vistas, alvo);
        }
        if (!escolhida) {
          vistas = await chamar({ search: alvo.nome, limit: '10' });
          escolhida = escolherCarta(vistas, alvo);
        }
        if (!escolhida || !idDe(escolhida)) return resposta({ ok: false, erro: 'carta não encontrada; use "Preço na mão"',
          encontradas: vistas.slice(0, 5).map(c => `${c.name} · ${c.setName || ''} · ${c.cardNumber || ''}`) }, 404, origem);
      }
      const idFinal = String(id || idDe(escolhida));
      const detalhe = (await chamar({ tcgPlayerId: idFinal, includeEbay: 'true' }))[0];
      const c = { ...escolhida, ...detalhe };
      const carta = { id: idFinal, nome: c.name || '', colecao: c.setName || c.set?.name || '', numero: c.cardNumber || '', idioma: c.language || '' };
      const p = precoPsa10(c);
      // Mesmo sem preço devolve a carta, para o site guardar o id e não pagar a procura de novo.
      if (!p) return resposta({ ok: false, erro: 'carta encontrada, mas sem vendas PSA 10 registradas', carta }, 404, origem);
      return resposta({ ok: true, usd: p.usd, vendas: p.vendas, fonte: 'eBay PSA 10 (PokemonPriceTracker)', carta }, 200, origem);
    } catch (e) { return resposta({ ok: false, erro: e.message }, e.status || 502, origem); }
  },
};
