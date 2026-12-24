const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const fixturePath = path.join(__dirname, "fixtures", "article-246-source-materials.json");
const documents = JSON.parse(fs.readFileSync(fixturePath, "utf8"));

test("dokladnie piec dokumentow", () => {
  assert.equal(documents.length, 5);
});

test("identyfikatory 1-5", () => {
  assert.deepEqual(documents.map(doc => doc.id), [1, 2, 3, 4, 5]);
});

test("wszystkie ekstrakcje zakonczone sukcesem", () => {
  assert.ok(documents.every(doc => doc.extraction_status === "success"));
});

test("kazdy dokument ma niepusta tresc", () => {
  assert.ok(documents.every(doc => typeof doc.content === "string" && doc.content.length > 0));
});

test("lacznie 25073 znaki", () => {
  const total = documents.reduce((sum, doc) => sum + doc.content.length, 0);
  assert.equal(total, 25073);
});

test("typy dokumentow sa prawidlowe", () => {
  assert.deepEqual(documents.map(doc => doc.content_type), ["webpage", "pdf", "pdf", "pdf", "pdf"]);
});
