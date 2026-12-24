export function selectEditorialCandidates(articles, limit = 20) {
  if (!Array.isArray(articles)) {
    throw new TypeError("articles must be an array");
  }

  const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 20);

  const unique = [];
  const seen = new Set();

  for (const article of articles) {
    if (!article || article.id == null || seen.has(article.id)) {
      continue;
    }

    seen.add(article.id);
    unique.push(article);
  }

  const categories = new Map();

  for (const article of unique) {
    const category = article.category || "Pozostałe";

    if (!categories.has(category)) {
      categories.set(category, []);
    }

    categories.get(category).push(article);
  }

  const result = [];

  while (result.length < safeLimit) {
    let added = false;

    for (const categoryArticles of categories.values()) {
      if (result.length >= safeLimit) break;

      const article = categoryArticles.shift();

      if (article) {
        result.push(article);
        added = true;
      }
    }

    if (!added) break;
  }

  return result;
}
