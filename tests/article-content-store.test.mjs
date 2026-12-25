import test from "node:test";
import assert from "node:assert/strict";
import { saveArticleContent } from "../src/analysis/article-content-store.mjs";

function createMockDB(existing = null) {
  const state = {
    existing,
    inserted: null,
    updated: null,
    selectCount: 0
  };

  const DB = {
    prepare(sql) {
      return {
        bind(...params) {
          return {
            async first() {
              state.selectCount++;
              return state.existing;
            },
            async run() {
              if (sql.includes("UPDATE")) {
                state.updated = params;
              }

              if (sql.includes("INSERT")) {
                state.inserted = params;
              }

              return {
                meta: { last_row_id: 99 }
              };
            }
          };
        }
      };
    }
  };

  return { DB, state };
}

const record = {
  article_id: 10,
  content_type: "webpage",
  title: "Testowy artykuł",
  source_url: "https://example.com/article",
  content: "Treść artykułu",
  extraction_status: "success"
};

test("1. zapisuje nowy rekord", async () => {
  const { DB, state } = createMockDB();

  const id = await saveArticleContent({ DB }, record);

  assert.equal(id, 99);
  assert.ok(state.inserted);
  assert.equal(state.updated, null);
});

test("2. aktualizuje istniejący rekord bez tworzenia duplikatu", async () => {
  const { DB, state } = createMockDB({
    id: 25,
    extraction_status: "error: poprzedni błąd"
  });

  const id = await saveArticleContent({ DB }, record);

  assert.equal(id, 25);
  assert.ok(state.updated);
  assert.equal(state.inserted, null);
});

test("3. nie nadpisuje poprawnej treści nowym błędem", async () => {
  const { DB, state } = createMockDB({
    id: 25,
    extraction_status: "success"
  });

  const id = await saveArticleContent(
    { DB },
    {
      ...record,
      content: "",
      extraction_status: "error: HTTP 500"
    }
  );

  assert.equal(id, 25);
  assert.equal(state.updated, null);
  assert.equal(state.inserted, null);
});

test("4. pozwala ponowić pobieranie po błędzie", async () => {
  const { DB, state } = createMockDB({
    id: 25,
    extraction_status: "error: HTTP 500"
  });

  const id = await saveArticleContent({ DB }, record);

  assert.equal(id, 25);
  assert.ok(state.updated);
  assert.equal(state.inserted, null);
});
