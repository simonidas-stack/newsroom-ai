const CP_URL = "https://czystepowietrze.gov.pl/wazne-komunikaty";

const decode = value => value
  .replace(/<[^>]*>/g, " ")
  .replace(/&nbsp;/g, " ")
  .replace(/&ndash;/g, "–")
  .replace(/&mdash;/g, "—")
  .replace(/&quot;/g, '"')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&amp;/g, "&")
  .replace(/\s+/g, " ")
  .trim();

export function parseCzystePowietrze(html) {
  const items = [];
  const links = html.matchAll(/<a href="(\/wazne-komunikaty\/[^"]+)" class="lift[^"]*card[^"]*">([\s\S]*?)<\/a>/g);

  for (const [, href, body] of links) {
    const title = body.match(/<h2[^>]*>([\s\S]*?)<\/h2>/)?.[1];
    if (!title) continue;
    const date = body.match(/<time datetime="([^"]+)"/)?.[1];
    items.push({
      title: decode(title),
      url: new URL(href, CP_URL).href,
      summary: "",
      published_at: date ? new Date(date).toISOString() : null
    });
  }
  return items;
}

export function isCzystePowietrzeSource(source) {
  return source.url.replace(/\/$/, "") === CP_URL;
}

export async function fetchCzystePowietrzeArticles() {
  const response = await fetch(CP_URL, {
    headers: { "User-Agent": "NEWSROOM-AI/1.0", "Accept": "text/html" }
  });
  if (!response.ok) throw new Error(`Czyste Powietrze HTTP ${response.status}`);

  const items = parseCzystePowietrze(await response.text());
  if (!items.length) throw new Error("Czyste Powietrze: nie znaleziono komunikatów");
  return items;
}