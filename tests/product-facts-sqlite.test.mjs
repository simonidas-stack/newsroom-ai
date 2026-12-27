
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

import { factsStatement } from "../src/analysis/product-facts.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const documents = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, "fixtures", "article-246-source-materials.json"),
    "utf8"
  )
);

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

function createDatabase() {
  const db = new DatabaseSync(":memory:");

  db.exec(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE source_documents (
      id INTEGER PRIMARY KEY,
      analysis_id INTEGER NOT NULL,
      article_content_id INTEGER NOT NULL,
      scope_key TEXT NOT NULL,

      UNIQUE (analysis_id, id),
      UNIQUE (analysis_id, article_content_id)
    );

    CREATE TABLE source_facts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      analysis_id INTEGER NOT NULL,
      source_document_id INTEGER NOT NULL,
      fact_type TEXT NOT NULL,
      subject TEXT NOT NULL,
      predicate TEXT NOT NULL,
      value_text TEXT,
      scope_key TEXT NOT NULL,
      evidence_quote TEXT NOT NULL,
      char_start INTEGER,
      char_end INTEGER,
      verification_status TEXT NOT NULL,
      test_status TEXT,

      FOREIGN KEY (analysis_id, source_document_id)
        REFERENCES source_documents(analysis_id, id)
    );
  `);

  return db;
}

function prepareFactsStatement(contents = documents) {
  let statement;

  const env = {
    DB: {
      prepare(sql) {
        return {
          bind(...params) {
            statement = { sql, params };
            return statement;
          }
        };
      }
    }
  };

  factsStatement(env, 123, contents, classifyDocument);

  assert.ok(statement, "factsStatement must prepare an SQL statement");

  return statement;
}

function insertDocument(db, id, contentId, scopeKey, analysisId = 123) {
  db.prepare(`
    INSERT INTO source_documents (
      id,
      analysis_id,
      article_content_id,
      scope_key
    )
    VALUES (?, ?, ?, ?)
  `).run(id, analysisId, contentId, scopeKey);
}

function executeFacts(db, statement) {
  return db.prepare(statement.sql).run(...statement.params);
}

function factCount(db) {
  return db.prepare(`
    SELECT COUNT(*) AS count
    FROM source_facts
  `).get().count;
}

test("1. zapisuje 60 faktów do właściwych dokumentów", () => {
  const db = createDatabase();
  const statement = prepareFactsStatement();

  insertDocument(db, 10, 3, "ih_2026");
  insertDocument(db, 11, 5, "ih_kas_2026");

  executeFacts(db, statement);

  const result = db.prepare(`
    SELECT
      d.article_content_id,
      f.scope_key,
      COUNT(*) AS count
    FROM source_facts AS f
    JOIN source_documents AS d
      ON d.analysis_id = f.analysis_id
     AND d.id = f.source_document_id
    GROUP BY d.article_content_id, f.scope_key
    ORDER BY d.article_content_id
  `).all();

  assert.equal(factCount(db), 60);

  assert.deepEqual(
    result.map(row => ({ ...row })),
    [
      {
        article_content_id: 3,
        scope_key: "ih_2026",
        count: 30
      },
      {
        article_content_id: 5,
        scope_key: "ih_kas_2026",
        count: 30
      }
    ]
  );

  db.close();
});

test("2. brak dokumentu powoduje błąd bez częściowego zapisu", () => {
  const db = createDatabase();
  const statement = prepareFactsStatement();

  assert.throws(() => {
    executeFacts(db, statement);
  });

  assert.equal(factCount(db), 0);

  db.close();
});

test("3. niezgodny scope_key powoduje błąd bez częściowego zapisu", () => {
  const db = createDatabase();
  const statement = prepareFactsStatement();

  insertDocument(db, 10, 3, "ih_kas_2026");
  insertDocument(db, 11, 5, "ih_2026");

  assert.throws(() => {
    executeFacts(db, statement);
  });

  assert.equal(factCount(db), 0);

  db.close();
});

test("4. dokument z innej analizy nie zostaje dopasowany", () => {
  const db = createDatabase();
  const statement = prepareFactsStatement();

  insertDocument(db, 10, 3, "ih_2026", 999);
  insertDocument(db, 11, 5, "ih_kas_2026", 999);

  assert.throws(() => {
    executeFacts(db, statement);
  });

  assert.equal(factCount(db), 0);

  db.close();
});

test("5. pusta lista faktów nie zapisuje żadnych rekordów", () => {
  const db = createDatabase();
  const statement = prepareFactsStatement([]);

  assert.deepEqual(statement.params, [123, "[]"]);

  assert.doesNotThrow(() => {
    executeFacts(db, statement);
  });

  assert.equal(factCount(db), 0);

  db.close();
});
