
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

    return env.ASSETS.fetch(request);
  }
};
