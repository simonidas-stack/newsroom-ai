
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { factsStatement } from "../src/analysis/product-facts.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = path.join(
  __dirname,
  "fixtures",
  "article-246-source-materials.json"
);

const documents = JSON.parse(
  fs.readFileSync(fixturePath, "utf8")
);

function createMockDB() {
  const state = {
    sql: null,
    params: null
  };

  const DB = {
    prepare(sql) {
      state.sql = sql;

      return {
        bind(...params) {
          state.params = params;
          return { sql, params };
        }
      };
    }
  };

  return { DB, state };
}

function classifyDocument(document) {
  if (document.id === 3) {
    return {
      document_role: "product_list",
      scope_key: "ih_2026"
    };
  }

  if (document.id === 5) {
    return {
      document_role: "product_list",
      scope_key: "ih_kas_2026"
    };
  }

  return {
    document_role: "article",
    scope_key: "article_246"
  };
}

function getFacts() {
  const { DB, state } = createMockDB();

  factsStatement(
    { DB },
    123,
    documents,
    classifyDocument
  );

  return {
    state,
    facts: JSON.parse(state.params[1])
  };
}

test("1. tworzy 60 faktów z dwóch wykazów produktów", () => {
  const { facts } = getFacts();

  assert.equal(facts.length, 60);

  assert.equal(
    facts.filter(fact => fact.predicate === "labeling_status").length,
    30
  );

  assert.equal(
    facts.filter(fact => fact.predicate === "laboratory_status").length,
    30
  );
});

test("2. zachowuje odrębne zakresy IH oraz IH/KAS", () => {
  const { facts } = getFacts();

  const ihFacts = facts.filter(fact => fact.scope_key === "ih_2026");
  const kasFacts = facts.filter(fact => fact.scope_key === "ih_kas_2026");

  assert.equal(ihFacts.length, 30);
  assert.equal(kasFacts.length, 30);

  assert.ok(ihFacts.every(fact => fact.content_id === 3));
  assert.ok(kasFacts.every(fact => fact.content_id === 5));
});

test("3. zachowuje status not_tested bez zamiany na wynik negatywny", () => {
  const { facts } = getFacts();

  const notTested = facts.filter(
    fact => fact.value === "not_tested"
  );

  assert.equal(notTested.length, 5);

  assert.ok(
    notTested.every(
      fact =>
        fact.predicate === "laboratory_status" &&
        fact.test_status === "not_tested"
    )
  );

  assert.ok(
    facts
      .filter(fact => fact.value === "negative")
      .every(fact => fact.test_status === "failed")
  );
});

test("4. zachowuje dowody i przypisuje fakty do dokumentów przez SQL JOIN", () => {
  const { state, facts } = getFacts();

  assert.ok(state.sql.includes("LEFT JOIN source_documents AS d"));

assert.ok(
  state.sql.includes(
    "d.scope_key = json_extract(j.value, '$.scope_key')"
  )
);

  assert.ok(
    state.sql.includes(
      "d.article_content_id = json_extract(j.value, '$.content_id')"
    )
  );

  assert.ok(
    state.sql.includes("d.analysis_id = ?1")
  );

  for (const fact of facts) {
    const document = documents.find(
      item => item.id === fact.content_id
    );

    assert.ok(document);
    assert.ok(fact.quote.length > 0);
    assert.ok(Number.isInteger(fact.start));
    assert.ok(Number.isInteger(fact.end));
    assert.equal(
      document.content.slice(fact.start, fact.end),
      fact.quote
    );
  }
});
