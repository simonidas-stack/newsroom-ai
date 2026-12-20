function decodeEntities(value = "") {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/&ndash;/gi, "–")
    .replace(/&mdash;/gi, "—")
    .replace(/&hellip;/gi, "…")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) =>
      String.fromCodePoint(parseInt(n, 16))
    );
}

function cleanText(value = "") {
  return decodeEntities(value)
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 3000);
}

function getTag(xml, tag) {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  const regex = new RegExp(
    `<(?:[\\w.-]+:)?${escaped}\\b[^>]*>([\\s\\S]*?)<\\/(?:[\\w.-]+:)?${escaped}\\s*>`,
    "i"
  );

  return xml.match(regex)?.[1] || "";
}

function parseItems(xml) {
  const matches = xml.match(
    /<(?:[\w.-]+:)?(?:item|entry)\b[^>]*>[\s\S]*?<\/(?:[\w.-]+:)?(?:item|entry)\s*>/gi
  ) || [];

  return matches.slice(0, 20).map(item => {
    const title = cleanText(getTag(item, "title"));

    const description =
      getTag(item, "description") ||
      getTag(item, "summary") ||
      getTag(item, "content");

    const rssLink = cleanText(getTag(item, "link"));

    const atomLink = item.match(
      /<(?:[\w.-]+:)?link\b[^>]*href=["']([^"']+)["'][^>]*\/?>/i
    )?.[1] || "";

    const url = decodeEntities(rssLink || atomLink).trim();

    const published =
      cleanText(getTag(item, "pubDate")) ||
      cleanText(getTag(item, "published")) ||
      cleanText(getTag(item, "updated"));

    let publishedAt = null;

    if (published) {
      const parsedDate = new Date(published);

      if (!Number.isNaN(parsedDate.getTime())) {
        publishedAt = parsedDate.toISOString();
      }
    }

    return {
      title,
      url,
      summary: cleanText(description),
      published_at: publishedAt
    };
  }).filter(item => item.title && item.url);
}

// Rozpoznawanie i pobieranie artykułów z Ministerstwa Zdrowia

const MZ_URL = "https://www.gov.pl/web/zdrowie/wiadomosci";

function parseMZDate(value) {
  const match = value.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);

  if (!match) return null;

  return `${match[3]}-${match[2]}-${match[1]}T00:00:00.000Z`;
}

function parseMZItems(html, limit = 20) {
  const listMatch = html.match(
    /<div class="art-prev[^"]*"[^>]*>[\s\S]*?<ul[^>]*>([\s\S]*?)<\/ul>/i
  );

  if (!listMatch) {
    throw new Error("Nie znaleziono listy artykułów MZ");
  }

  const articles = [];

  const items = listMatch[1].matchAll(
    /<li\b[^>]*>([\s\S]*?)<\/li>/gi
  );

  for (const item of items) {
    const content = item[1];

    const titleMatch = content.match(
      /<div class="title"[^>]*>\s*<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i
    );

    const dateMatch = content.match(
      /<span class="date"[^>]*>([\s\S]*?)<\/span>/i
    );

    const introMatch = content.match(
      /<div class="intro"[^>]*>([\s\S]*?)<\/div>/i
    );

    if (!titleMatch) continue;

    const articleUrl = new URL(
      titleMatch[1],
      "https://www.gov.pl"
    );

    if (
      articleUrl.hostname !== "www.gov.pl" ||
      !articleUrl.pathname.startsWith("/web/zdrowie/")
    ) {
      continue;
    }

    const dateText = dateMatch
      ? cleanText(dateMatch[1])
      : "";

    articles.push({
      title: cleanText(titleMatch[2]),
      url: articleUrl.href,
      published_at: parseMZDate(dateText),
      summary: introMatch ? cleanText(introMatch[1]) : ""
    });

    if (articles.length >= limit) break;
  }

  return articles;
}

async function fetchMZArticles(limit = 20) {
  const response = await fetch(MZ_URL, {
    headers: {
      "User-Agent": "NEWSROOM-AI/1.0",
      "Accept": "text/html"
    }
  });

  if (!response.ok) {
    throw new Error(`Ministerstwo Zdrowia HTTP ${response.status}`);
  }

  const html = await response.text();

  return parseMZItems(html, limit);
}

function isMZSource(source) {
  return source.url.replace(/\/$/, "") === MZ_URL;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // STATUS SYSTEMU

    if (url.pathname === "/api/status") {
      try {
        const sources = await env.DB
          .prepare("SELECT COUNT(*) AS total FROM sources")
          .first();

        const articles = await env.DB
          .prepare("SELECT COUNT(*) AS total FROM articles")
          .first();

        const carousels = await env.DB
          .prepare("SELECT COUNT(*) AS total FROM carousels")
          .first();

        return Response.json({
          status: "ok",
          database: "connected",
          sources: sources.total,
          articles: articles.total,
          carousels: carousels.total
        });
      } catch (error) {
        return Response.json({
          status: "error",
          message: error.message
        }, { status: 500 });
      }
    }

    // TEST POBIERANIA STRONY MZ

    if (url.pathname === "/api/test-mz") {
      try {
        const response = await fetch(MZ_URL, {
          headers: {
            "User-Agent": "NEWSROOM-AI/1.0",
            "Accept": "text/html"
          }
        });

        const html = await response.text();
        const marker = "Narodowy Program Zdrowia";
        const position = html.indexOf(marker);

        return Response.json({
          status: "test_completed",
          http_status: response.status,
          content_type: response.headers.get("content-type"),
          html_length: html.length,
          marker_found: position !== -1,
          html_sample: position !== -1
            ? html.slice(Math.max(0, position - 1500), position + 2500)
            : html.slice(0, 4000)
        });
      } catch (error) {
        return Response.json({
          status: "error",
          message: error.message
        }, { status: 500 });
      }
    }

    // TEST PARSOWANIA ARTYKUŁÓW MZ

    if (url.pathname === "/api/test-mz-parse") {
      try {
        const articles = await fetchMZArticles(10);

        return Response.json({
          status: "test_completed",
          source: "Ministerstwo Zdrowia",
          articles_found: articles.length,
          articles
        });
      } catch (error) {
        return Response.json({
          status: "error",
          message: error.message
        }, { status: 500 });
      }
    }

    // LISTA ARTYKUŁÓW

    if (url.pathname === "/api/articles") {
      try {
        const requestedLimit =
          Number(url.searchParams.get("limit")) || 100;

        const limit = Math.min(Math.max(requestedLimit, 1), 200);

        const status = url.searchParams.get("status");
        const category = url.searchParams.get("category");

        let query = `
          SELECT
            articles.id,
            articles.title,
            articles.url,
            articles.summary,
            articles.category,
            articles.published_at,
            articles.discovered_at,
            articles.status,
            sources.name AS source_name
          FROM articles
          LEFT JOIN sources ON articles.source_id = sources.id
        `;

        const conditions = [];
        const values = [];

        if (status) {
          conditions.push("articles.status = ?");
          values.push(status);
        }

        if (category) {
          conditions.push("articles.category = ?");
          values.push(category);
        }

        if (conditions.length) {
          query += " WHERE " + conditions.join(" AND ");
        }

        query += " ORDER BY articles.discovered_at DESC LIMIT ?";
        values.push(limit);

        const result = await env.DB
          .prepare(query)
          .bind(...values)
          .all();

        const total = await env.DB
          .prepare("SELECT COUNT(*) AS total FROM articles")
          .first();

        return Response.json({
          status: "ok",
          total: total.total,
          returned: result.results.length,
          articles: result.results
        });
      } catch (error) {
        return Response.json({
          status: "error",
          message: error.message
        }, { status: 500 });
      }
    }

    // TEST WSZYSTKICH ŹRÓDEŁ

    if (url.pathname === "/api/test-feeds") {
      try {
        const result = await env.DB
          .prepare("SELECT id, name, url FROM sources WHERE active = 1")
          .all();

        const feeds = await Promise.all(
          result.results.map(async source => {
            try {
              if (isMZSource(source)) {
                const articles = await fetchMZArticles(20);

                return {
                  name: source.name,
                  http_status: 200,
                  is_feed: false,
                  is_html: true,
                  articles_available: articles.length
                };
              }

              const response = await fetch(source.url, {
                headers: {
                  "Accept": "application/rss+xml, application/atom+xml, application/xml, text/xml"
                }
              });

              const xml = await response.text();
              const count = (xml.match(/<(item|entry)\b/gi) || []).length;

              return {
                name: source.name,
                http_status: response.status,
                is_feed: /<rss\b|<feed\b|<rdf:RDF\b/i.test(xml),
                is_html: false,
                articles_available: count
              };
            } catch (error) {
              return {
                name: source.name,
                error: error.message
              };
            }
          })
        );

        return Response.json({
          status: "test_completed",
          feeds
        });
      } catch (error) {
        return Response.json({
          status: "error",
          message: error.message
        }, { status: 500 });
      }
    }

    // GŁÓWNE SKANOWANIE RSS I HTML

    if (url.pathname === "/api/scan") {
      try {
        const result = await env.DB
          .prepare("SELECT id, name, url, category FROM sources WHERE active = 1")
          .all();

        const report = [];

        for (const source of result.results) {
          try {
            let items = [];

            if (isMZSource(source)) {
              items = await fetchMZArticles(20);
            } else {
              const response = await fetch(source.url, {
                headers: {
                  "Accept": "application/rss+xml, application/atom+xml, application/xml, text/xml"
                }
              });

              if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
              }

              const xml = await response.text();

              if (!/<rss\b|<feed\b|<rdf:RDF\b/i.test(xml)) {
                throw new Error("Odpowiedź nie jest kanałem RSS/Atom");
              }

              items = parseItems(xml);
            }

            let added = 0;

            for (const item of items) {
              const insert = await env.DB
                .prepare(`
                  INSERT OR IGNORE INTO articles
                  (source_id, title, url, summary, category, published_at)
                  VALUES (?, ?, ?, ?, ?, ?)
                `)
                .bind(
                  source.id,
                  item.title,
                  item.url,
                  item.summary,
                  source.category || null,
                  item.published_at
                )
                .run();

              added += insert.meta?.changes || 0;
            }

            report.push({
              source: source.name,
              found: items.length,
              added,
              duplicates: items.length - added,
              status: "ok"
            });
          } catch (error) {
            report.push({
              source: source.name,
              status: "error",
              message: error.message
            });
          }
        }

        const totalAdded = report.reduce(
          (sum, item) => sum + (item.added || 0),
          0
        );

        return Response.json({
          status: "scan_completed",
          total_sources: result.results.length,
          total_added: totalAdded,
          report
        });
      } catch (error) {
        return Response.json({
          status: "error",
          message: error.message
        }, { status: 500 });
      }
    }

    return env.ASSETS.fetch(request);
  }
};
