import { fetchCzystePowietrzeArticles, isCzystePowietrzeSource } from "./sources/czyste-powietrze.mjs";
import { saveArticleContent } from "./analysis/article-content-store.mjs";
import { extractText } from "unpdf";
import { factsStatement } from "./analysis/product-facts.mjs";
import { buildEditorialPackage } from "./analysis/editorial-package.mjs";
import { generateEditorialPdf } from "./analysis/editorial-pdf.mjs";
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
// PEŁNE TREŚCI ARTYKUŁÓW I ZAŁĄCZNIKI
// ==========================================

const CONTENT_ALLOWED_DOMAINS = [
  "gov.pl",
  "uokik.gov.pl",
  "nfz.gov.pl",
  "zus.pl",
  "stat.gov.pl",
  "ure.gov.pl",
  "pap.pl"
];

const CONTENT_MAX_HTML_BYTES = 2_000_000;
const CONTENT_MAX_PDF_BYTES = 10_000_000;
const CONTENT_MAX_PDFS_PER_ARTICLE = 8;
const CONTENT_MAX_TEXT_CHARS = 150_000;

function isAllowedContentHost(hostname) {
  const host = String(hostname || "").toLowerCase();
  if (!host || host === "localhost" || host.endsWith(".localhost")) return false;
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(host) || host.includes(":")) return false;

  return CONTENT_ALLOWED_DOMAINS.some(domain =>
    host === domain || host.endsWith("." + domain)
  );
}

function safeContentUrl(value, baseUrl) {
  try {
    const parsed = new URL(value, baseUrl);
    if (!["http:", "https:"].includes(parsed.protocol)) return null;
    if (!isAllowedContentHost(parsed.hostname)) return null;
    if (parsed.username || parsed.password) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function fetchContentResponse(value, baseUrl, accept, maxBytes) {
  let target = safeContentUrl(value, baseUrl);
  if (!target) throw new Error("Adres materiału spoza dozwolonej listy źródeł");

  for (let attempt = 0; attempt < 4; attempt++) {
    const response = await fetch(target.href, {
      method: "GET",
      redirect: "manual",
      headers: {
        "User-Agent": "NEWSROOM-AI/1.0",
        "Accept": accept
      }
    });

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location) throw new Error("Przekierowanie bez adresu docelowego");
      target = safeContentUrl(location, target.href);
      if (!target) throw new Error("Przekierowanie poza dozwolone domeny");
      continue;
    }

    if (!response.ok) {
      throw new Error(`HTTP ${response.status} podczas pobierania materiału`);
    }

    const declaredLength = Number(response.headers.get("content-length") || 0);
    if (declaredLength > maxBytes) {
      throw new Error(`Materiał przekracza limit ${maxBytes} bajtów`);
    }

    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > maxBytes) {
      throw new Error(`Materiał przekracza limit ${maxBytes} bajtów`);
    }

    return {
      response,
      url: target.href,
      bytes: new Uint8Array(buffer)
    };
  }

  throw new Error("Przekroczono limit przekierowań");
}

function decodeHtmlText(value = "") {
  return decodeEntities(String(value))
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/[\u00a0\t\r\n]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function extractHtmlArticle(html, pageUrl) {
  const title =
    html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ||
    html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ||
    "";

  const anchors = [];
  const anchorRegex = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let anchorMatch;

  while ((anchorMatch = anchorRegex.exec(html)) !== null) {
    const href = anchorMatch[1].match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1];
    if (!href) continue;

    const label = decodeHtmlText(anchorMatch[2]).slice(0, 300);
    const resolved = safeContentUrl(decodeEntities(href), pageUrl);
    if (!resolved) continue;

    const labelLower = label.toLowerCase();
    const hrefLower = resolved.href.toLowerCase();
    const looksLikePdf =
      /\.pdf(?:$|[?#])/i.test(hrefLower) ||
      /\b(pdf|raport|wykaz|sprawozdanie|protok[oó]ł|dokument|pobierz)\b/i.test(labelLower) ||
      /\/download\//i.test(resolved.pathname);

    if (looksLikePdf) {
      anchors.push({
        title: label || "Dokument PDF",
        url: resolved.href,
        type: "pdf"
      });
    }
  }

  let contentHtml = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|nav|header|footer|aside|form|button)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(iframe|video|audio)\b[^>]*>[\s\S]*?<\/\1>/gi, " ");

  const mainMatch =
    contentHtml.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i) ||
    contentHtml.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i);

  if (mainMatch) contentHtml = mainMatch[1];

  const text = decodeHtmlText(contentHtml).slice(0, CONTENT_MAX_TEXT_CHARS);

  const uniqueDocuments = [];
  const seen = new Set();

  for (const document of anchors) {
    if (seen.has(document.url)) continue;
    seen.add(document.url);
    uniqueDocuments.push(document);
  }

  return {
    title: decodeHtmlText(title).slice(0, 500),
    content: text,
    documents: uniqueDocuments.slice(0, CONTENT_MAX_PDFS_PER_ARTICLE)
  };
}

function bytesToLatin1(bytes) {
  let output = "";
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    output += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return output;
}

async function extractPdfText(bytes) {
  try {
    const result = await extractText(bytes, {
      mergePages: true
    });

    return String(result.text || "")
      .replace(/\u0000/g, "")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .slice(0, CONTENT_MAX_TEXT_CHARS)
      .trim();
  } catch (error) {
    console.error("PDF text extraction failed:", error);
    return "";
  }
}

async function fetchAndStoreArticleContent(env, article) {
  const page = await fetchContentResponse(
    article.url,
    article.url,
    "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1",
    CONTENT_MAX_HTML_BYTES
  );

  const contentType = page.response.headers.get("content-type") || "";
  if (!/html|xhtml/i.test(contentType)) {
    throw new Error(`Strona artykułu nie zwróciła HTML (${contentType || "brak typu"})`);
  }

  const html = new TextDecoder("utf-8").decode(page.bytes);
  const extracted = extractHtmlArticle(html, page.url);

  const webpageId = await saveArticleContent(env, {
    article_id: article.id,
    content_type: "webpage",
    title: extracted.title || article.title,
    source_url: page.url,
    content: extracted.content,
    extraction_status: extracted.content.length >= 80 ? "success" : "short_content"
  });

  const documents = [];
  let pdfSaved = 0;
  let pdfErrors = 0;

  for (const document of extracted.documents) {
    try {
      const pdf = await fetchContentResponse(
        document.url,
        page.url,
        "application/pdf,application/octet-stream;q=0.9,*/*;q=0.1",
        CONTENT_MAX_PDF_BYTES
      );

      const pdfType = pdf.response.headers.get("content-type") || "";
      const isPdf = /pdf/i.test(pdfType) ||
        bytesToLatin1(pdf.bytes.subarray(0, 8)).includes("%PDF");

      if (!isPdf) {
        documents.push({
          title: document.title,
          url: pdf.url,
          status: "skipped_not_pdf",
          content_type: pdfType
        });
        continue;
      }

      const pdfText = await extractPdfText(pdf.bytes);
      const extractionStatus = pdfText.length >= 40
        ? "success"
        : "pdf_downloaded_no_text";

      await saveArticleContent(env, {
        article_id: article.id,
        content_type: "pdf",
        title: document.title,
        source_url: pdf.url,
        content: pdfText,
        extraction_status: extractionStatus
      });

      pdfSaved++;
      documents.push({
        title: document.title,
        url: pdf.url,
        status: extractionStatus,
        text_length: pdfText.length
      });
    } catch (error) {
      pdfErrors++;
      await saveArticleContent(env, {
        article_id: article.id,
        content_type: "pdf",
        title: document.title,
        source_url: document.url,
        content: "",
        extraction_status: "error: " + String(error.message).slice(0, 300)
      });

      documents.push({
        title: document.title,
        url: document.url,
        status: "error",
        message: error.message
      });
    }
  }

  return {
    article_id: article.id,
    title: article.title,
    webpage_id: webpageId,
    webpage_text_length: extracted.content.length,
    pdf_links_found: extracted.documents.length,
    pdfs_saved: pdfSaved,
    pdf_errors: pdfErrors,
    documents
  };
}

// ==========================================
// SYSTEM PUNKTACJI ARTYKUŁÓW 0–100
// ==========================================

function normalizeText(value = "") {
  return String(value)
    .toLowerCase()
    .replace(/ł/g, "l")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}
function includesAny(text, words) {
  return words.some(word => text.includes(word));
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

  if (includesAny(text, [
    "nfz", "pacjent", "szpital", "lekarz",
    "zdrowie", "leczenie", "badanie", "lek",
    "profilaktyka", "rehabilitacja",
    "refundacja", "terapia", "przychodnia",
    "kolejka do lekarza", "opieka zdrowotna",
    "szczepienie", "szczepionka"
  ])) details.importance += 8;

  if (includesAny(text, [
    "swiadczenie", "zasilek", "emerytura",
    "renta", "renta wdowia", "doplat",
    "dofinans", "800+", "500+", "300+",
    "becikowe", "dodatek", "wakacje skladkowe",
    "skladki zus", "zwolnienie ze skladek",
    "odszkodowanie", "rekompensata"
  ])) details.importance += 10;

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

  if (includesAny(text, [
    "prawo", "ustawa", "przepis",
    "obowiazek", "uprawnienia", "podat",
    "pit", "zus", "wynagrodzenie",
    "minimalna pensja", "minimalne wynagrodzenie",
    "pracownik", "pracodawca",
    "zwolnienie z pracy", "urlop",
    "zasilek", "umowa o prace"
  ])) details.importance += 7;

  if (includesAny(text, [
    "energia", "prad", "elektrycz",
    "gaz", "taryf", "rachunki",
    "ceny energii", "ceny gazu",
    "cena pradu", "ogrzewanie",
    "czynsz", "mieszkanie", "inflacja",
    "ceny zywnosci", "oplaty"
  ])) details.importance += 10;

  if (includesAny(text, [
    "bezpieczenstwo", "zagrozenie",
    "niebezpieczny produkt", "wycofanie produktu",
    "wycofano", "czad", "tlenek wegla",
    "czujnik czadu", "zabawki", "dzieci",
    "niemowle", "wadliwe produkty",
    "nieprawidlowosci", "kontrola produktow",
    "ostrzezenie", "zatrucie", "wypadek"
  ])) details.importance += 10;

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

  if (includesAny(text, [
    "renta wdowia", "wakacje skladkowe",
    "przeliczy rente", "nie trzeba skladac wniosku",
    "przysluguje", "prawo do", "mozna otrzymac",
    "mozna dostac", "uprawniony",
    "komu przysluguje", "kto moze"
  ])) details.usefulness += 9;

  if (includesAny(text, [
    "jak uzyskac", "jak otrzymac",
    "jak zlozyc", "jak sprawdzic",
    "wniosek", "formularz",
    "gdzie zlozyc", "do kiedy",
    "termin", "nabor", "rejestracja",
    "sprawdz", "zglos", "skorzystaj"
  ])) details.usefulness += 7;

  if (includesAny(text, [
    "nowa usluga", "nowa funkcja",
    "nowe funkcje", "aplikacja",
    "mojeikp", "e-rejestracja",
    "rejestracja online", "nowy system",
    "mozna juz", "uruchomiono",
    "przywrocono", "dostepne dla pacjentow",
    "nowe badania", "nowe leczenie"
  ])) details.usefulness += 7;

  if (includesAny(text, [
    "taryfy", "ceny pradu", "ceny gazu",
    "stawki", "oplaty", "rachunki",
    "kwota", "zl", "zlot", "procent",
    "limit", "bezplat", "za darmo",
    "mln", "mld", "tysiecy", "tys."
  ])) details.usefulness += 6;

  if (includesAny(text, [
    "zmiana", "nowe zasady", "od 1 stycznia",
    "od 2027", "wchodzi w zycie",
    "obowiazuje", "od dzis",
    "nowe przepisy", "nowe regulacje",
    "zatwierdzila taryfy", "nowa lista"
  ])) details.usefulness += 5;

  if (includesAny(text, [
    "czujniki czadu", "tlenek wegla",
    "wadliwe produkty", "zabawki",
    "wycofano", "ostrzezenie",
    "niebezpieczny produkt", "kontrola"
  ])) details.usefulness += 7;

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



function classifySourceDocument(document) {
  const title = normalizeText(document.title || "");
  const content = normalizeText(document.content || "");
  const fullText = `${title} ${content}`;

  const isWebpage = document.content_type === "webpage";

  // Rodzaj dokumentu rozpoznajemy niezależnie od wystawcy.
  const hasProductTableHeaders =
    content.includes("wynik kontroli oznakowania") &&
    content.includes("wynik badan laboratoryjnych");

  const isProductList =
    title.includes("wykaz skontrolowanych produktow") ||
    hasProductTableHeaders;

  const isReport =
    title.includes("raport") ||
    title.includes("sprawozdanie") ||
    content.includes("raport z kontroli");

  // Rozpoznanie instytucji wymaga konkretnych przesłanek.
  const mentionsIH =
    fullText.includes("inspekcja handlowa") ||
    /\bih\b/.test(title) ||
    title.includes("raport ih");

  const mentionsKAS =
    fullText.includes("krajowa administracja skarbowa") ||
    /\bkas\b/.test(title) ||
    title.includes("ih i kas");

  const isJointIHKAS =
    mentionsIH &&
    mentionsKAS &&
    (
      title.includes("ih i kas") ||
      content.includes("wspolne dzialania") ||
      content.includes("projekt z krajowa administracja skarbowa")
    );

  const isIHControl =
    mentionsIH && !isJointIHKAS;

  let document_role = "other";
  let scope_key = "unclassified";
  let issuer = null;
  let notes = "Nie udało się jednoznacznie ustalić rodzaju dokumentu ani jego zakresu.";

  // Strona artykułu nie jest automatycznie dokumentem wystawionym
  // przez instytucję, którą opisuje.
  if (isWebpage) {
    document_role = "article_page";
    scope_key = "general";
    notes = "Strona artykułu. Może opisywać kilka zakresów tematycznych lub kontroli.";
  }

  // Wykazy produktów rozpoznajemy na podstawie ich struktury,
  // a nie nazwy instytucji.
  else if (isProductList) {
    document_role = "product_list";

    if (isJointIHKAS) {
      scope_key = "ih_kas_2026";
      issuer = "UOKiK / IH / KAS";
      notes = "Wykaz produktów związany ze wspólnymi działaniami IH i KAS.";
    } else if (isIHControl) {
      scope_key = "ih_2026";
      issuer = "UOKiK / Inspekcja Handlowa";
      notes = "Wykaz produktów związany z kontrolą Inspekcji Handlowej.";
    } else {
      notes = "Rozpoznano wykaz produktów, ale nie ustalono instytucji ani zakresu kontroli.";
    }
  }

  // Raporty.
  else if (isReport) {
    document_role = "main_report";

    if (isJointIHKAS) {
      scope_key = "ih_kas_2026";
      issuer = "UOKiK / IH / KAS";
      notes = "Raport dotyczący wspólnych działań IH i KAS.";
    } else if (isIHControl) {
      scope_key = "ih_2026";
      issuer = "UOKiK / Inspekcja Handlowa";
      notes = "Raport dotyczący kontroli Inspekcji Handlowej.";
    } else {
      notes = "Rozpoznano raport, ale nie ustalono jego wystawcy ani konkretnego zakresu.";
    }
  }

  // Bezpieczna wartość dla wszystkich pozostałych dokumentów.
  return {
    document_role,
    scope_key,
    issuer,
    document_date: null,
    document_title: document.title || null,
    classification_confidence: null,
    notes
  };
}

// ==========================================
// WORKER
// ==========================================
const ANALYSIS_VERSION = "facts-1";

async function analyzeArticle(env, articleId) {
  const existing = await env.DB
    .prepare("SELECT id FROM analysis_runs WHERE article_id = ? AND algorithm_version = ? AND status = 'completed' LIMIT 1")
    .bind(articleId, ANALYSIS_VERSION)
    .first();
  if (existing) return { status: "already_analyzed", analysis_id: existing.id };

  const contents = (await env.DB
    .prepare("SELECT id, content_type, title, content FROM article_contents WHERE article_id = ? AND extraction_status = 'success' ORDER BY id")
    .bind(articleId)
    .all()).results;
  if (!contents.length) return { status: "no_content" };

  const run = await env.DB
    .prepare("INSERT INTO analysis_runs (article_id, algorithm_version, status, started_at) VALUES (?, ?, 'processing', CURRENT_TIMESTAMP)")
    .bind(articleId, ANALYSIS_VERSION)
    .run();
  const analysisId = run.meta.last_row_id;

  try {
    const statements = contents.map(content => {
      const d = classifySourceDocument(content);
      return env.DB
        .prepare(`INSERT INTO source_documents
          (article_id, analysis_id, article_content_id, document_role, scope_key,
           issuer, document_date, document_title, classification_confidence, notes)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(articleId, analysisId, content.id, d.document_role, d.scope_key,
          d.issuer, d.document_date, d.document_title, d.classification_confidence, d.notes);
    });
        statements.push(factsStatement(env, analysisId, contents, classifySourceDocument));
statements.push(env.DB
      .prepare("UPDATE analysis_runs SET status = 'completed', completed_at = CURRENT_TIMESTAMP WHERE id = ?")
      .bind(analysisId));
    await env.DB.batch(statements);
  } catch (error) {
    await env.DB
      .prepare("UPDATE analysis_runs SET status = 'error', error_message = ? WHERE id = ?")
      .bind(String(error.message).slice(0, 500), analysisId)
      .run();
    throw error;
  }

  return { status: "completed", analysis_id: analysisId, documents: contents.length };
}

async function createEditorialPackage(env, articleId) {
  const article = await env.DB
    .prepare(`
      SELECT id, title, url, summary, published_at
      FROM articles
      WHERE id = ?
    `)
    .bind(articleId)
    .first();

  if (!article) {
    return { status: "article_not_found" };
  }

  const analysis = await env.DB
    .prepare(`
      SELECT id
      FROM analysis_runs
      WHERE article_id = ?
        AND algorithm_version = ?
        AND status = 'completed'
      ORDER BY completed_at DESC, id DESC
      LIMIT 1
    `)
    .bind(articleId, ANALYSIS_VERSION)
    .first();

  if (!analysis) {
    return { status: "analysis_not_found" };
  }

  const analysisId = analysis.id;

  const documentsResult = await env.DB
    .prepare(`
      SELECT
        sd.id,
        sd.article_id,
        sd.analysis_id,
        sd.article_content_id,
        sd.document_role,
        sd.scope_key,
        sd.issuer,
        sd.document_date,
        sd.document_title,
        sd.classification_confidence,
        sd.notes,
        ac.content_type,
        ac.source_url,
        ac.extraction_status,
        ac.extracted_at,
        ac.content
      FROM source_documents sd
      JOIN article_contents ac
        ON ac.id = sd.article_content_id
       AND ac.article_id = sd.article_id
      WHERE sd.article_id = ?
        AND sd.analysis_id = ?
      ORDER BY sd.id
    `)
    .bind(articleId, analysisId)
    .all();

  const documents = documentsResult.results;

  if (!documents.length) {
    return { status: "no_source_documents" };
  }

  const factsResult = await env.DB
    .prepare(`
      SELECT
        id,
        analysis_id,
        source_document_id,
        fact_type,
        subject,
        predicate,
        value_text,
        value_number,
        unit,
        numerator,
        denominator,
        date_from,
        date_to,
        scope_key,
        evidence_quote,
        char_start,
        char_end,
        confidence,
        verification_status,
        test_status
      FROM source_facts
      WHERE analysis_id = ?
      ORDER BY id
    `)
    .bind(analysisId)
    .all();

  const relationsResult = await env.DB
    .prepare(`
      SELECT
        id,
        analysis_id,
        fact_id,
        related_fact_id,
        relation_type,
        explanation
      FROM fact_relations
      WHERE analysis_id = ?
      ORDER BY id
    `)
    .bind(analysisId)
    .all();

  const versionResult = await env.DB
    .prepare(`
      SELECT COALESCE(MAX(package_version), 0) + 1 AS next_version
      FROM editorial_packages
      WHERE analysis_id = ?
    `)
    .bind(analysisId)
    .first();

  const packageVersion = versionResult.next_version;

  const editorialPackage = buildEditorialPackage({
    article,
    documents,
    facts: factsResult.results,
    relations: relationsResult.results,
    packageVersion,
    analysisId
  });

  const result = await env.DB
    .prepare(`
      INSERT INTO editorial_packages (
        article_id,
        analysis_id,
        package_version,
        status,
        brief,
        source_context,
        warnings,
        package_json,
        selected_facts_json,
        character_count,
        estimated_input_tokens,
        prompt_version
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .bind(
      editorialPackage.article_id,
      editorialPackage.analysis_id,
      editorialPackage.package_version,
      editorialPackage.status,
      editorialPackage.brief,
      editorialPackage.source_context,
      editorialPackage.warnings,
      editorialPackage.package_json,
      editorialPackage.selected_facts_json,
      editorialPackage.character_count,
      editorialPackage.estimated_input_tokens,
      editorialPackage.prompt_version
    )
    .run();

  return {
    status: "created",
    package_id: result.meta.last_row_id,
    article_id: articleId,
    analysis_id: analysisId,
    package_version: packageVersion,
    documents: documents.length,
    facts: factsResult.results.length,
    relations: relationsResult.results.length,
    character_count: editorialPackage.character_count,
    estimated_input_tokens: editorialPackage.estimated_input_tokens
  };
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

        const scored = await env.DB
          .prepare("SELECT COUNT(*) AS total FROM articles WHERE score IS NOT NULL")
          .first();

        const contentMaterials = await env.DB
          .prepare("SELECT COUNT(*) AS total FROM article_contents")
          .first();

        const articlesWithContent = await env.DB
          .prepare(`
            SELECT COUNT(DISTINCT article_id) AS total
            FROM article_contents
            WHERE extraction_status = 'success'
          `)
          .first();

        return Response.json({
          status: "ok",
          database: "connected",
          sources: sources.total,
          articles: articles.total,
          scored_articles: scored.total,
          carousels: carousels.total,
          content_materials: contentMaterials.total,
          articles_with_extracted_content: articlesWithContent.total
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
// POBIERANIE PEŁNYCH TREŚCI I ZAŁĄCZNIKÓW
// ==========================================

if (url.pathname === "/api/content-fetch") {
  if (request.method !== "POST") {
    return Response.json({
      status: "error",
      message: "Użyj metody POST"
    }, { status: 405 });
  }

  try {
    let body = {};
    try {
      body = await request.json();
    } catch {
      return Response.json({
        status: "error",
        message: "Nieprawidłowy JSON w żądaniu"
      }, { status: 400 });
    }

    const articleId = body.article_id == null ? null : Number(body.article_id);
    const requestedLimit = Number(body.limit) || 10;
    const limit = Math.min(Math.max(requestedLimit, 1), 30);
    const force = body.force === true;

    if (articleId !== null && (!Number.isInteger(articleId) || articleId <= 0)) {
      return Response.json({
        status: "error",
        message: "Nieprawidłowy identyfikator artykułu"
      }, { status: 400 });
    }

    let articlesQuery;
    let articlesResult;

    if (articleId !== null) {
      articlesQuery = `
        SELECT id, title, url
        FROM articles
        WHERE id = ?
        LIMIT 1
      `;
      articlesResult = await env.DB.prepare(articlesQuery).bind(articleId).first();

      if (!articlesResult) {
        return Response.json({
          status: "error",
          message: "Nie znaleziono artykułu"
        }, { status: 404 });
      }
    } else {
      articlesQuery = force
        ? `
          SELECT id, title, url
          FROM articles
          ORDER BY discovered_at DESC
          LIMIT ?
        `
        : `
          SELECT a.id, a.title, a.url
          FROM articles a
          WHERE NOT EXISTS (
            SELECT 1 FROM article_contents c
            WHERE c.article_id = a.id
              AND c.content_type = 'webpage'
              AND c.extraction_status IN ('success', 'short_content')
          )
          ORDER BY a.discovered_at DESC
          LIMIT ?
        `;

      const result = await env.DB.prepare(articlesQuery).bind(limit).all();
      articlesResult = result.results || [];
    }

    const queue = Array.isArray(articlesResult)
      ? articlesResult
      : [articlesResult];

    const report = [];
    let completed = 0;
    let failed = 0;
    let pdfsSaved = 0;
    let pdfErrors = 0;

    for (const article of queue) {
      try {
        const result = await fetchAndStoreArticleContent(env, article);
        report.push({ status: "ok", ...result });
        completed++;
        pdfsSaved += result.pdfs_saved;
        pdfErrors += result.pdf_errors;
      } catch (error) {
        failed++;
        report.push({
          status: "error",
          article_id: article.id,
          title: article.title,
          message: String(error.message || error).slice(0, 500)
        });

        await saveArticleContent(env, {
          article_id: article.id,
          content_type: "webpage",
          title: article.title,
          source_url: article.url,
          content: "",
          extraction_status: "error: " + String(error.message || error).slice(0, 300)
        }).catch(() => {});
      }
    }

    return Response.json({
      status: failed === 0 ? "content_fetch_completed" : "content_fetch_completed_with_errors",
      articles_requested: queue.length,
      articles_completed: completed,
      articles_failed: failed,
      pdfs_saved: pdfsSaved,
      pdf_errors: pdfErrors,
      report
    });
  } catch (error) {
    return Response.json({
      status: "error",
      message: error.message
    }, { status: 500 });
  }
}

// ==========================================
// ODCZYT PEŁNYCH MATERIAŁÓW ARTYKUŁU
// ==========================================

if (url.pathname === "/api/article-contents") {
  try {
    const articleId = Number(url.searchParams.get("article_id"));

    if (!Number.isInteger(articleId) || articleId <= 0) {
      return Response.json({
        status: "error",
        message: "Podaj prawidłowy parametr article_id"
      }, { status: 400 });
    }

    const article = await env.DB
      .prepare("SELECT id, title, url, summary FROM articles WHERE id = ?")
      .bind(articleId)
      .first();

    if (!article) {
      return Response.json({
        status: "error",
        message: "Nie znaleziono artykułu"
      }, { status: 404 });
    }

    const contents = await env.DB
      .prepare(`
              SELECT id, content_type, title, source_url,
               content, extraction_status, extracted_at
        FROM article_contents
        WHERE article_id = ?
        ORDER BY
          CASE WHEN content_type = 'webpage' THEN 0 ELSE 1 END,
          id ASC
      `)
      .bind(articleId)
      .all();

    return Response.json({
      status: "ok",
      article,
      source_materials: contents.results,
      materials_ready: contents.results.some(item =>
        item.extraction_status === "success" && String(item.content || "").length >= 40
      )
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
 if (
  url.pathname === "/api/editorial-packages/pdf" &&
  request.method === "GET"
) {
  try {
    const packageId = Number(url.searchParams.get("package_id"));

    if (!Number.isInteger(packageId) || packageId <= 0) {
      return Response.json({
        status: "error",
        message: "Nieprawidłowy package_id."
      }, { status: 400 });
    }

    const editorialPackage = await env.DB
      .prepare(`
        SELECT
          id,
          article_id,
          package_json
        FROM editorial_packages
        WHERE id = ?
      `)
      .bind(packageId)
      .first();

    if (!editorialPackage) {
      return Response.json({
        status: "error",
        message: "Nie znaleziono pakietu redakcyjnego."
      }, { status: 404 });
    }

    const fontResponse = await env.ASSETS.fetch(
      new Request(
        new URL("/fonts/NotoSans-Regular.ttf", request.url)
      )
    );

    if (!fontResponse.ok) {
      throw new Error("Nie udało się pobrać czcionki Noto Sans.");
    }

    const fontBytes = new Uint8Array(
      await fontResponse.arrayBuffer()
    );

    const pdfBytes = await generateEditorialPdf({
      packageJson: editorialPackage.package_json,
      fontBytes
    });

    return new Response(pdfBytes, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition":
          `attachment; filename="newsroom-package-${editorialPackage.id}.pdf"`,
        "Cache-Control": "no-store"
      }
    });

  } catch (error) {
    return Response.json({
      status: "error",
      message: error.message
    }, { status: 500 });
  }
}   
if (
  url.pathname === "/api/editorial-packages" &&
  request.method === "POST"
) {
  try {
    const articleId = Number(url.searchParams.get("article_id"));

    if (!Number.isInteger(articleId) || articleId <= 0) {
      return Response.json({
        status: "error",
        message: "Nieprawidłowy article_id"
      }, { status: 400 });
    }

    const result = await createEditorialPackage(env, articleId);

    if (result.status === "article_not_found") {
      return Response.json(result, { status: 404 });
    }

    if (
      result.status === "analysis_not_found" ||
      result.status === "no_source_documents"
    ) {
      return Response.json(result, { status: 409 });
    }

    return Response.json(result, { status: 201 });

  } catch (error) {
    return Response.json({
      status: "error",
      message: error.message
    }, { status: 500 });
  }
}

    if (url.pathname === "/api/analyze" && request.method === "POST") {
      try {
        const articleId = Number(url.searchParams.get("article_id"));
        if (!Number.isInteger(articleId) || articleId <= 0) {
          return Response.json({ status: "error", message: "Błędne article_id" }, { status: 400 });
        }
        return Response.json(await analyzeArticle(env, articleId));
      } catch (error) {
        return Response.json({ status: "error", message: error.message }, { status: 500 });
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
            } else if (isCzystePowietrzeSource(source)) {
              items = await fetchCzystePowietrzeArticles();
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
