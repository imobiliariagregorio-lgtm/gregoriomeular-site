// Prévia de link por imóvel (WhatsApp, Instagram, Facebook, Google).
// Rota /imovel/<slug>-<uuid>: devolve o mesmo index.html do site (o app em js/app.js
// continua montando a página), mas com título, descrição e primeira foto do imóvel
// nas meta tags. Qualquer falha cai no index.html padrão — a página nunca quebra.

const SUPABASE_URL = "https://yiyhspddvrypifxfzzdm.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_JQK9ls0HmQDrGGOW8ClvDA_ehiFAUJd";
const SITE = "https://imoveisgregorio.com.br";
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

const brl = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

function preco(i: any): string {
  if (i.finalidade === "locacao" && i.valor_locacao) return `${brl(Number(i.valor_locacao))}/mês`;
  if (i.valor_venda) return brl(Number(i.valor_venda));
  if (i.valor_locacao) return `${brl(Number(i.valor_locacao))}/mês`;
  return "";
}

function primeiraFoto(i: any): string | null {
  try {
    const f = Array.isArray(i.fotos) ? i.fotos : JSON.parse(i.fotos || "[]");
    const url = Array.isArray(f) ? f.find(Boolean) : null;
    if (!url || typeof url !== "string") return null;
    return url.startsWith("http") ? url : new URL(url, SITE).toString();
  } catch {
    return null;
  }
}

function resumo(i: any): string {
  const txt = String(i.descricao || "").replace(/\s+/g, " ").trim();
  const base = txt || [i.tipo, i.bairro, i.cidade].filter(Boolean).join(" · ");
  const p = preco(i);
  const texto = (p ? `${p} — ` : "") + base;
  return texto.length > 200 ? texto.slice(0, 197).trimEnd() + "..." : texto;
}

export const onRequest = async (ctx: { request: Request; env: any }) => {
  const url = new URL(ctx.request.url);
  const base = await ctx.env.ASSETS.fetch(new Request(new URL("/", url), { headers: ctx.request.headers }));
  try {
    const id = url.pathname.match(UUID_RE)?.[0];
    if (!id || !base.ok) return base;

    const r = await fetch(
      `${SUPABASE_URL}/rest/v1/imoveis?id=eq.${id}&publicado=eq.true&select=titulo,descricao,fotos,tipo,bairro,cidade,finalidade,valor_venda,valor_locacao&limit=1`,
      { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` } },
    );
    if (!r.ok) return base;
    const [imovel] = await r.json();
    if (!imovel?.titulo) return base;

    const titulo = `${imovel.titulo} | Gregório | Meu Lar Imobiliária`;
    const desc = resumo(imovel);
    const foto = primeiraFoto(imovel);
    const pagina = `${SITE}${url.pathname}`;
    const set = (v: string) => ({ element: (e: any) => e.setAttribute("content", v) });

    let rw = new HTMLRewriter()
      .on("title", { element: (e: any) => e.setInnerContent(titulo) })
      .on('meta[name="description"]', set(desc))
      .on('meta[property="og:type"]', set("article"))
      .on('meta[property="og:title"]', set(titulo))
      .on('meta[property="og:description"]', set(desc))
      .on('meta[property="og:url"]', set(pagina))
      .on('meta[name="twitter:title"]', set(titulo))
      .on('meta[name="twitter:description"]', set(desc))
      .on('link[rel="canonical"]', { element: (e: any) => e.setAttribute("href", pagina) });
    if (foto) {
      rw = rw
        .on('meta[property="og:image"]', set(foto))
        .on('meta[name="twitter:image"]', set(foto))
        .on('meta[name="twitter:card"]', set("summary_large_image"));
    }

    const out = new Response(rw.transform(base).body, base);
    out.headers.set("Cache-Control", "public, max-age=0, s-maxage=300");
    return out;
  } catch {
    return base;
  }
};
