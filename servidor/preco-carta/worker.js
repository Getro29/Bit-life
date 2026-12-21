// Cloudflare Worker "preco-carta": busca o preço PSA 10 (vendas no eBay) de uma carta Pokémon
// no PokemonPriceTracker, sem expor a chave da API no site.
//
// Configuração no painel da Cloudflare (Workers → preco-carta → Settings → Variables and Secrets):
//   PPT_API_KEY  (Secret)  chave da API do pokemonpricetracker.com
//
// Uso: GET https://preco-carta.<sua-conta>.workers.dev/?url=<link do pricecharting>
//      ou ?nome=Mega%20Kangaskhan%20ex&numero=89&japones=1
// Resposta: { ok, usd, fonte, carta: { nome, colecao, numero, idioma }, vendas }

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
  const m = u.pathname.match(/^\/game\/([a-z0-9-]+)\/([a-z0-9-]+)\/?$/i);
  if (!m) return null;
  const japones = /^pokemon-japanese-/.test(m[1]);
  const colecao = m[1].replace(/^pokemon-(japanese-)?/, '').replace(/-/g, ' ');
  const partes = m[2].split('-');
  const numero = /^\d+$/.test(partes[partes.length - 1]) ? partes.pop() : '';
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

export default {
  async fetch(req, env) {
    const origem = req.headers.get('Origin') || '';
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origem) });
    if (req.method !== 'GET') return resposta({ ok: false, erro: 'método não permitido' }, 405, origem);
    if (!env.PPT_API_KEY) return resposta({ ok: false, erro: 'chave da API não configurada no Worker' }, 500, origem);

    const q = new URL(req.url).searchParams;
    const alvo = q.get('url') ? lerLinkPriceCharting(q.get('url'))
      : q.get('nome') ? { nome: q.get('nome').slice(0, 80), numero: (q.get('numero') || '').slice(0, 10), japones: q.get('japones') === '1', colecao: '' } : null;
    if (!alvo || !alvo.nome) return resposta({ ok: false, erro: 'link do PriceCharting inválido ou nome vazio' }, 400, origem);

    const params = new URLSearchParams({ search: alvo.nome, includeEbay: 'true', limit: '10' });
    if (alvo.japones) params.set('language', 'japanese');
    const r = await fetch(`${API}?${params}`, { headers: { Authorization: `Bearer ${env.PPT_API_KEY}` } });
    if (r.status === 429) return resposta({ ok: false, erro: 'limite diário da API atingido; tente amanhã' }, 429, origem);
    if (!r.ok) return resposta({ ok: false, erro: `PokemonPriceTracker respondeu ${r.status}` }, 502, origem);
    const corpo = await r.json();
    const cartas = Array.isArray(corpo?.data) ? corpo.data : corpo?.data ? [corpo.data] : [];

    // Prefere a carta com o mesmo número e com a coleção parecida.
    const nrm = t => String(t || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const numeroDe = c => String(c.cardNumber || c.number || '').split('/')[0].replace(/^0+/, '');
    const pontos = c => (alvo.numero && numeroDe(c) === alvo.numero.replace(/^0+/, '') ? 2 : 0)
      + (alvo.colecao && nrm(c.setName || c.set?.name).includes(nrm(alvo.colecao)) ? 1 : 0);
    const ordenadas = cartas.slice().sort((a, b) => pontos(b) - pontos(a));
    for (const c of ordenadas) {
      const p = precoPsa10(c);
      if (p) return resposta({ ok: true, usd: p.usd, vendas: p.vendas, fonte: 'eBay PSA 10 (PokemonPriceTracker)',
        carta: { nome: c.name, colecao: c.setName || c.set?.name || '', numero: c.cardNumber || '', idioma: c.language || '' } }, 200, origem);
    }
    return resposta({ ok: false, erro: cartas.length ? 'carta encontrada, mas sem vendas PSA 10 registradas' : 'carta não encontrada',
      encontradas: cartas.slice(0, 5).map(c => `${c.name} · ${c.setName || ''} · ${c.cardNumber || ''}`) }, 404, origem);
  },
};
