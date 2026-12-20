function decodeEntities(value = "") {
  return String(value)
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
    .replace(/&#(\d+);/g, (_, n) => {
      const code = Number(n);
      return code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => {
      const code = parseInt(n, 16);
      return code <= 0x10ffff ? String.fromCodePoint(code) : "";
    });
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

// ==========================================
// MINISTERSTWO ZDROWIA
// ==========================================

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

    const articleUrl = new URL(titleMatch[1], "https://www.gov.pl");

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
const NFZ_URL = "https://www.nfz.gov.pl/aktualnosci/aktualnosci-centrali/";

function parseNFZDate(value) {
  const match = value.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);

  if (!match) return null;

  return `${match[3]}-${match[2]}-${match[1]}T00:00:00.000Z`;
}

function parseNFZItems(html, limit = 20) {
  const articles = [];

  const blocks = html.matchAll(
    /<div class="news row collapse[^"]*"[^>]*>([\s\S]*?)(?=<div class="news row collapse|<div class="pager|$)/gi
  );

  for (const block of blocks) {
    const content = block[1];

    const titleMatch = content.match(
      /<h3 class="title"[^>]*>[\s\S]*?<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i
    );

    const dateMatch = content.match(
      /<div class="date"[^>]*>([\s\S]*?)<\/div>/i
    );

    const descMatch = content.match(
      /<div class="desc"[^>]*>([\s\S]*?)<\/div>/i
    );

    if (!titleMatch) continue;

    const articleUrl = new URL(titleMatch[1], NFZ_URL);

    if (
      articleUrl.hostname !== "www.nfz.gov.pl" ||
      !articleUrl.pathname.startsWith("/aktualnosci/")
    ) {
      continue;
    }

    articles.push({
      title: cleanText(titleMatch[2]),
      url: articleUrl.href,
      published_at: dateMatch
        ? parseNFZDate(cleanText(dateMatch[1]))
        : null,
      summary: descMatch
        ? cleanText(descMatch[1])
        : ""
    });

    if (articles.length >= limit) break;
  }

  return articles;
}

async function fetchNFZArticles(limit = 20) {
  const response = await fetch(NFZ_URL, {
    headers: {
      "User-Agent": "NEWSROOM-AI/1.0",
      "Accept": "text/html"
    }
  });

  if (!response.ok) {
    throw new Error(`NFZ HTTP ${response.status}`);
  }

  const html = await response.text();

  return parseNFZItems(html, limit);
}

function isNFZSource(source) {
  return source.url.replace(/\/$/, "") ===
    NFZ_URL.replace(/\/$/, "");
}
// ==========================================
// SYSTEM PUNKTACJI ARTYKUŁÓW 0–100
// ==========================================

function normalizeText(value = "") {
  return String(value)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function includesAny(text, words) {
  return words.some(word => text.includes(normalizeText(word)));
}

function calculateScore(article) {
  const title = normalizeText(article.title || "");
  const summary = normalizeText(article.summary || "");
  const category = normalizeText(article.category || "");
  const source = normalizeText(article.source_name || "");

  const text = `${title} ${summary}`;
  const hasSummary = summary.trim().length >= 40;

  const details = {
    importance: 0,
    usefulness: 0,
    tiktok: 0,
    freshness: 0,
    credibility: 0
  };

  // ========================================
  // 1. ZNACZENIE DLA ZWYKŁEGO CZŁOWIEKA: 0–30
  // ========================================

  details.importance = 3;

  // Zdrowie i dostęp do leczenia
  if (includesAny(text, [
    "nfz", "pacjent", "szpital", "lekarz",
    "zdrowie", "leczenie", "badanie", "lek",
    "profilaktyka", "rehabilitacja",
    "refundacja", "terapia", "przychodnia",
    "kolejka do lekarza", "opieka zdrowotna",
    "szczepienie", "szczepionka"
  ])) details.importance += 8;

  // Świadczenia i emerytury
  if (includesAny(text, [
    "swiadczenie", "zasilek", "emerytura",
    "renta", "renta wdowia", "doplat",
    "dofinans", "800+", "500+", "300+",
    "becikowe", "dodatek", "wakacje skladkowe",
    "skladki zus", "zwolnienie ze skladek",
    "odszkodowanie", "rekompensata"
  ])) details.importance += 10;

  // Pieniądze i prawa konsumenta
  if (includesAny(text, [
    "konsument", "klient", "reklamacja",
    "nieuczciw", "wprowadzanie w blad",
    "oszustwo", "ukarana firma", "kara dla",
    "kara finansowa", "zwrot pieniedzy",
    "oddaje pieniadze", "zwróci pieniadze",
    "abonament", "subskrypcja",
    "promocja", "najnizsza cena",
    "ukryte koszty", "dodatkowe oplaty",
    "deweloper", "bank", "operator",
    "niezgodne z prawem", "przewaga kontraktowa"
  ])) details.importance += 9;

  // Prawo, praca i podatki
  if (includesAny(text, [
    "prawo", "ustawa", "przepis",
    "obowiazek", "uprawnienia", "podat",
    "pit", "zus", "wynagrodzenie",
    "minimalna pensja", "minimalne wynagrodzenie",
    "pracownik", "pracodawca",
    "zwolnienie z pracy", "urlop",
    "zasilek", "umowa o prace"
  ])) details.importance += 7;

  // Koszty życia i energia
  if (includesAny(text, [
    "energia", "prad", "elektrycz",
    "gaz", "taryf", "rachunki",
    "ceny energii", "ceny gazu",
    "cena pradu", "ogrzewanie",
    "czynsz", "mieszkanie", "inflacja",
    "ceny zywnosci", "oplaty"
  ])) details.importance += 10;

  // Bezpieczeństwo
  if (includesAny(text, [
    "bezpieczenstwo", "zagrozenie",
    "niebezpieczny produkt", "wycofanie produktu",
    "wycofano", "czad", "tlenek wegla",
    "czujnik czadu", "zabawki", "dzieci",
    "niemowle", "wadliwe produkty",
    "nieprawidlowosci", "kontrola produktow",
    "ostrzezenie", "zatrucie", "wypadek"
  ])) details.importance += 10;

  // Znaczenie kategorii
  if (includesAny(category, [
    "zdrowie", "pacjent", "finans",
    "pieniadze", "swiadczenia", "konsument",
    "prawo", "rodzina", "praca",
    "samorzad", "bezpieczenstwo",
    "dom", "energia"
  ])) details.importance += 4;

  details.importance = Math.min(30, details.importance);

  // ========================================
  // 2. PRAKTYCZNA KORZYŚĆ: 0–25
  // ========================================

  details.usefulness = 2;

  // Bezpośrednie korzyści finansowe
  if (includesAny(text, [
    "zwrot pieniedzy", "zwroci pieniadze",
    "oddaje pieniadze", "rekompensata",
    "odszkodowanie", "odzyskac pieniadze",
    "kara dla firmy", "kara finansowa",
    "nienaleznie pobrane oplaty",
    "nizsza cena", "bez dodatkowych oplat",
    "darmowe", "bezplatne",
    "33 milion", "milionow zl"
  ])) details.usefulness += 9;

  // Świadczenia i konkretne uprawnienia
  if (includesAny(text, [
    "renta wdowia", "wakacje skladkowe",
    "przeliczy rente", "nie trzeba skladac wniosku",
    "przysluguje", "prawo do", "mozna otrzymac",
    "mozna dostac", "uprawniony",
    "komu przysluguje", "kto moze"
  ])) details.usefulness += 9;

  // Konkretne działanie odbiorcy
  if (includesAny(text, [
    "jak uzyskac", "jak otrzymac",
    "jak zlozyc", "jak sprawdzic",
    "wniosek", "formularz",
    "gdzie zlozyc", "do kiedy",
    "termin", "nabor", "rejestracja",
    "sprawdz", "zglos", "skorzystaj"
  ])) details.usefulness += 7;

  // Nowe usługi i rozwiązania
  if (includesAny(text, [
    "nowa usluga", "nowa funkcja",
    "nowe funkcje", "aplikacja",
    "mojeikp", "e-rejestracja",
    "rejestracja online", "nowy system",
    "mozna juz", "uruchomiono",
    "przywrocono", "dostepne dla pacjentow",
    "nowe badania", "nowe leczenie"
  ])) details.usefulness += 7;

  // Ceny, taryfy i konkretne warunki
  if (includesAny(text, [
    "taryfy", "ceny pradu", "ceny gazu",
    "stawki", "oplaty", "rachunki",
    "kwota", "zl", "zlot", "procent",
    "limit", "bezplat", "za darmo",
    "mln", "mld", "tysiecy", "tys."
  ])) details.usefulness += 6;

  // Zmiany w przepisach
  if (includesAny(text, [
    "zmiana", "nowe zasady", "od 1 stycznia",
    "od 2027", "wchodzi w zycie",
    "obowiazuje", "od dzis",
    "nowe przepisy", "nowe regulacje",
    "zatwierdzila taryfy", "nowa lista"
  ])) details.usefulness += 5;

  // Ostrzeżenia przydatne w codziennym życiu
  if (includesAny(text, [
    "czujniki czadu", "tlenek wegla",
    "wadliwe produkty", "zabawki",
    "wycofano", "ostrzezenie",
    "niebezpieczny produkt", "kontrola"
  ])) details.usefulness += 7;

  // Brak streszczenia oznacza niepewność, nie brak wartości.
  if (!hasSummary) details.usefulness = Math.max(2, details.usefulness - 1);

  details.usefulness = Math.min(25, details.usefulness);

  // ========================================
  // 3. POTENCJAŁ TIKTOK: 0–20
  // ========================================

  details.tiktok = 3;

  if (includesAny(text, [
    "kara", "ukarana", "zwrot pieniedzy",
    "oddaje", "oszustwo", "nieuczciw",
    "uwaga", "ostrzezenie", "niebezpieczny",
    "wycofano", "podwyzka", "obnizka",
    "nowe zasady", "zmiana przepisow",
    "czad", "zabawki", "renta wdowia",
    "wakacje skladkowe", "taryfy",
    "nowe ceny", "koniec"
  ])) details.tiktok += 6;

  if (includesAny(text, [
    "rodzice", "seniorzy", "pracownicy",
    "pacjenci", "kierowcy", "mieszkancy",
    "konsumenci", "klienci", "dzieci",
    "wszyscy", "gospodarstwa domowe",
    "abonenci", "subskrybenci",
    "emeryci", "przedsiebiorcy"
  ])) details.tiktok += 4;

  if (
    /\d/.test(text) &&
    includesAny(text, [
      "mln", "mld", "tys", "zl",
      "zlot", "%", "procent", "osob",
      "modeli", "firm", "mieszkancow",
      "pacjentow", "milion", "tysiac",
      "stycznia", "2027"
    ])
  ) details.tiktok += 4;

  if (includesAny(text, [
    "biedronka", "zabka", "dino",
    "google", "youtube", "netia",
    "play", "orange", "plus",
    "allegro", "inpost", "dpd",
    "dhl", "zus", "nfz", "uokik",
    "ministerstwo zdrowia", "ure"
  ])) details.tiktok += 2;

  if (title.length >= 35 && title.length <= 130) {
    details.tiktok += 2;
  }

  details.tiktok = Math.min(20, details.tiktok);

  // ========================================
  // 4. AKTUALNOŚĆ: 0–15
  // ========================================

  const dateValue = article.published_at
    ? new Date(article.published_at)
    : null;

  if (!dateValue || Number.isNaN(dateValue.getTime())) {
    details.freshness = 3;
  } else {
    const ageDays = Math.max(
      0,
      (Date.now() - dateValue.getTime()) / 86400000
    );

    if (ageDays <= 1) details.freshness = 15;
    else if (ageDays <= 3) details.freshness = 13;
    else if (ageDays <= 7) details.freshness = 11;
    else if (ageDays <= 14) details.freshness = 8;
    else if (ageDays <= 30) details.freshness = 5;
    else if (ageDays <= 90) details.freshness = 2;
    else details.freshness = 0;
  }

  // ========================================
  // 5. WIARYGODNOŚĆ ŹRÓDŁA: 0–10
  // ========================================

  details.credibility = 4;

  if (includesAny(source, [
    "ministerstwo", "gov.pl", "zus", "gus",
    "nfz", "uokik", "ure", "urzad",
    "sejm", "senat", "rzad"
  ])) {
    details.credibility = 10;
  } else if (includesAny(source, [
    "pap", "statystyczny", "samorzad"
  ])) {
    details.credibility = 9;
  }

  const total =
    details.importance +
    details.usefulness +
    details.tiktok +
    details.freshness +
    details.credibility;

  return {
    score: Math.max(0, Math.min(100, total)),
    breakdown: details
  };
}

function getScoreLabel(score) {
  if (score >= 80) return "Priorytet";
  if (score >= 65) return "Warto rozważyć";
  if (score >= 45) return "Obserwować";
  return "Niski priorytet";
}

// ==========================================
// WORKER
// ==========================================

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

        const scored = await env.DB
          .prepare("SELECT COUNT(*) AS total FROM articles WHERE score IS NOT NULL")
          .first();

        return Response.json({
          status: "ok",
          database: "connected",
          sources: sources.total,
          articles: articles.total,
          scored_articles: scored.total,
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
if (url.pathname === "/api/test-nfz-parse") {
  try {
    const articles = await fetchNFZArticles(20);

    return Response.json({
      status: "test_completed",
      source: "NFZ",
      articles_found: articles.length,
      articles
    });
  } catch (error) {
    return Response.json({
      status: "error",
      source: "NFZ",
      message: error.message
    }, { status: 500 });
  }
}
    // PUNKTOWANIE ARTYKUŁÓW

    if (url.pathname === "/api/score") {
      try {
        const force = url.searchParams.get("force") === "1";

        const query = force
          ? `
            SELECT
              articles.id,
              articles.title,
              articles.summary,
              articles.category,
              articles.published_at,
              sources.name AS source_name
            FROM articles
            LEFT JOIN sources ON articles.source_id = sources.id
            ORDER BY articles.id ASC
          `
          : `
            SELECT
              articles.id,
              articles.title,
              articles.summary,
              articles.category,
              articles.published_at,
              sources.name AS source_name
            FROM articles
            LEFT JOIN sources ON articles.source_id = sources.id
            WHERE articles.score IS NULL
            ORDER BY articles.id ASC
          `;

        const result = await env.DB.prepare(query).all();
        let updated = 0;

        for (const article of result.results) {
          const evaluation = calculateScore(article);

          await env.DB
            .prepare("UPDATE articles SET score = ? WHERE id = ?")
            .bind(evaluation.score, article.id)
            .run();

          updated++;
        }

        const statistics = await env.DB
          .prepare(`
            SELECT
              COUNT(*) AS total,
              SUM(CASE WHEN score >= 80 THEN 1 ELSE 0 END) AS priority,
              SUM(CASE WHEN score >= 65 AND score < 80 THEN 1 ELSE 0 END) AS worth_considering,
              SUM(CASE WHEN score >= 45 AND score < 65 THEN 1 ELSE 0 END) AS observe,
              SUM(CASE WHEN score < 45 THEN 1 ELSE 0 END) AS low_priority
            FROM articles
            WHERE score IS NOT NULL
          `)
          .first();

        return Response.json({
          status: "scoring_completed",
          mode: force ? "all_articles" : "unscored_only",
          articles_checked: result.results.length,
          articles_updated: updated,
          statistics
        });
      } catch (error) {
        return Response.json({
          status: "error",
          message: error.message
        }, { status: 500 });
      }
    }
// ==========================================
// OPRACOWANIA REDAKCYJNE
// ==========================================

if (url.pathname === "/api/editorial-drafts" && request.method === "POST") {
  try {
    const body = await request.json();

    const articleId = Number(body.article_id);
    const title = String(body.title || "").trim();
    const lead = String(body.lead || "").trim();
    const draftContent = String(body.draft_content || "").trim();

    if (!Number.isInteger(articleId) || articleId <= 0) {
      return Response.json({
        status: "error",
        message: "Nieprawidłowy identyfikator artykułu"
      }, { status: 400 });
    }

    if (!title || !draftContent) {
      return Response.json({
        status: "error",
        message: "Tytuł i treść opracowania są wymagane"
      }, { status: 400 });
    }

    const article = await env.DB
      .prepare("SELECT id FROM articles WHERE id = ?")
      .bind(articleId)
      .first();

    if (!article) {
      return Response.json({
        status: "error",
        message: "Nie znaleziono artykułu źródłowego"
      }, { status: 404 });
    }

    const versionResult = await env.DB
      .prepare(`
        SELECT COALESCE(MAX(version), 0) + 1 AS next_version
        FROM editorial_drafts
        WHERE article_id = ?
      `)
      .bind(articleId)
      .first();

    const version = versionResult.next_version;

    const keyPoints = Array.isArray(body.key_points)
      ? JSON.stringify(body.key_points)
      : null;

    const result = await env.DB
      .prepare(`
        INSERT INTO editorial_drafts
        (article_id, version, title, lead, draft_content, key_points)
        VALUES (?, ?, ?, ?, ?, ?)
      `)
      .bind(
        articleId,
        version,
        title,
        lead || null,
        draftContent,
        keyPoints
      )
      .run();

    return Response.json({
      status: "saved",
      draft_id: result.meta?.last_row_id,
      article_id: articleId,
      version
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
            articles.score,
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

              if (isNFZSource(source)) {
                const articles = await fetchNFZArticles(20);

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
            } else if (isNFZSource(source)) {
              items = await fetchNFZArticles(20);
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
