// Cloudflare Worker "preco-carta" (o nome é antigo; ele não consulta mais preços): serviços de livros do Bit-life.
//
// GET ?livro=<link da página de um livro> (Goodreads, editora…)
//   → { ok, livro: { titulo, autor, ano, capa, paginas, isbn } }
// GET ?imagem=<url de uma capa> devolve a imagem com CORS, para a arte da lista.
// Só aceita chamadas vindas do Bit-life.

const ORIGENS = ['https://getro29.github.io', 'http://localhost', 'http://127.0.0.1'];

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
    return resposta({ ok: false, erro: 'pedido desconhecido' }, 404, origem);
  },
};
