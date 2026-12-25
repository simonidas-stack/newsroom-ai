import test from "node:test";
import assert from "node:assert/strict";

import {
  selectEditorialCandidates,
  inspectEditorialMetadata
} from "../src/analysis/editorial-candidates.mjs";

function article(id, category, score = 50) {
  return {
    id,
    title: `Article ${id}`,
    category,
    score,
    discovered_at: "2026-12-25"
  };
}

test("1. Pakiet nie zawiera więcej niż 20 kandydatów", () => {
  const articles = Array.from(
    { length: 30 },
    (_, index) => article(index + 1, "Zdrowie")
  );

  const result = selectEditorialCandidates(articles);

  assert.equal(result.length, 20);
});

test("2. Niska punktacja nie eliminuje automatycznie artykułu", () => {
  const articles = [
    article(1, "Zdrowie", 90),
    article(2, "Zdrowie", 5),
    article(3, "Zdrowie", 60)
  ];

  const result = selectEditorialCandidates(articles);

  assert.ok(result.some(item => item.id === 2));
});

test("3. Wybór uwzględnia różne kategorie", () => {
  const articles = [
    article(1, "Zdrowie"),
    article(2, "Zdrowie"),
    article(3, "Gospodarka"),
    article(4, "Gospodarka"),
    article(5, "Energia"),
    article(6, "Energia")
  ];

  const result = selectEditorialCandidates(articles);

  const categories = new Set(
    result.map(item => item.category)
  );

  assert.equal(categories.size, 3);
});

test("4. Ten sam artykuł nie występuje dwa razy", () => {
  const articles = [
    article(1, "Zdrowie"),
    article(1, "Zdrowie"),
    article(2, "Energia")
  ];

  const result = selectEditorialCandidates(articles);

  const ids = result.map(item => item.id);

  assert.equal(new Set(ids).size, ids.length);
});
test("5. Kompletne metadane są rozpoznawane poprawnie", () => {
  const article = {
    title: "Zmiany w programie",
    url: "https://example.com/artykul",
    source_name: "Ministerstwo",
    published_at: "2026-12-25"
  };

  assert.deepEqual(inspectEditorialMetadata(article), {
    complete: true,
    missing_fields: []
  });
});

test("6. Brakujące metadane są wskazywane", () => {
  const article = {
    title: "Zmiany w programie",
    url: "https://example.com/artykul"
  };

  assert.deepEqual(inspectEditorialMetadata(article), {
    complete: false,
    missing_fields: ["source_name", "published_at"]
  });
});

test("7. Kontrola metadanych nie zmienia oryginalnego artykułu", () => {
  const article = {
    title: "Zmiany w programie",
    url: "https://example.com/artykul",
    source_name: "",
    published_at: null
  };

  const original = structuredClone(article);

  inspectEditorialMetadata(article);

  assert.deepEqual(article, original);
});
