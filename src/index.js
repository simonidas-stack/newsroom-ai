export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/status") {
      try {
        const sources = await env.DB
          .prepare("SELECT COUNT(*) AS total FROM sources")
          .first();

        const articles = await env.DB
          .prepare("SELECT COUNT(*) AS total FROM articles")
          .first();

        return Response.json({
          status: "ok",
          database: "connected",
          sources: sources.total,
          articles: articles.total
        });
      } catch (error) {
        return Response.json({
          status: "error",
          message: error.message
        }, { status: 500 });
      }
    }

    if (url.pathname === "/api/test-feeds") {
      try {
        const result = await env.DB
          .prepare("SELECT id, name, url FROM sources WHERE active = 1")
          .all();

        const feeds = await Promise.all(
          result.results.map(async source => {
            try {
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

    return env.ASSETS.fetch(request);
  }
};
