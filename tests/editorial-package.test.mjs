
import test from "node:test";
import assert from "node:assert/strict";

import {
  buildEditorialPackage,
  PACKAGE_VERSION
} from "../src/analysis/editorial-package.mjs";

const article = {
  id: 10,
  title: "Testowy artykuł",
  url: "https://example.com/article",
  summary: "Streszczenie testowe",
  published_at: "2026-12-24"
};

const documents = [
  {
    id: 1,
    article_id: 10,
    analysis_id: 123,
    article_content_id: 50,
    document_role: "article",
    scope_key: "article_10",
    issuer: "Testowa instytucja",
    document_title: "Dokument źródłowy",
    content_type: "webpage",
    source_url: "https://example.com/source",
    extraction_status: "success",
    extracted_at: "2026-12-24T10:00:00.000Z",
    content: "W 2026 roku odnotowano 120 przypadków."
  }
];

const facts = [
  {
    id: 100,
    analysis_id: 123,
    source_document_id: 1,
    fact_type: "statistic",
    subject: "Przypadki",
    predicate: "count",
    value_number: 120,
    value_text: null,
    unit: "przypadków",
    numerator: null,
    denominator: null,
    date_from: "2026-01-01",
    date_to: "2026-12-31",
    scope_key: "article_10",
    evidence_quote: "120 przypadków",
    char_start: 23,
    char_end: 37,
    confidence: 0.95,
    verification_status: "supported",
    test_status: "passed"
  },
  {
    id: 101,
    analysis_id: 123,
    source_document_id: 1,
    fact_type: "statement",
    subject: "Przypadki",
    predicate: "description",
    value_text: "Wynik wymaga sprawdzenia",
    value_number: null,
    unit: null,
    numerator: null,
    denominator: null,
    date_from: null,
    date_to: null,
    scope_key: "article_10",
    evidence_quote: "odnotowano",
    char_start: 12,
    char_end: 22,
    confidence: 0.8,
    verification_status: "unverified",
    test_status: "not_tested"
  }
];

const relations = [
  {
    id: 200,
    analysis_id: 123,
    fact_id: 100,
    related_fact_id: 101,
    relation_type: "details",
    explanation: "Drugi fakt opisuje pierwszy."
  }
];

function createPackage(overrides = {}) {
  return buildEditorialPackage({
    article,
    documents,
    facts,
    relations,
    packageVersion: 1,
    analysisId: 123,
    generatedAt: "2026-12-25T10:00:00.000Z",
    ...overrides
  });
}

test("1. tworzy kompletny pakiet", () => {
  const result = createPackage();
  const warnings = JSON.parse(result.warnings);

  assert.equal(
    warnings.some(
      warning => warning.type === "evidence_range_mismatch"
    ),
    false,
    "Poprawne cytaty i zakresy nie powinny generować ostrzeżenia."
  );

  assert.equal(result.article_id, 10);
  assert.equal(result.analysis_id, 123);
  assert.equal(result.package_version, 1);
  assert.equal(result.status, "draft");
  assert.equal(result.prompt_version, PACKAGE_VERSION);

  assert.ok(result.package_json);
  assert.ok(result.source_context);
  assert.ok(result.brief);
  assert.ok(result.warnings);
});

test("2. zachowuje wszystkie dokumenty i ich pełną treść", () => {
  const result = createPackage();
  const data = JSON.parse(result.package_json);

  assert.equal(data.documents.length, 1);
  assert.equal(
    data.documents[0].content,
    documents[0].content
  );

  assert.equal(
    data.documents[0].source_url,
    documents[0].source_url
  );

  const sourceContext = JSON.parse(result.source_context);

  assert.equal(
    sourceContext[0].content,
    documents[0].content
  );
});

test("3. zachowuje fakty o różnych statusach weryfikacji", () => {
  const result = createPackage();
  const data = JSON.parse(result.package_json);

  assert.equal(data.facts.length, 2);

  assert.equal(
    data.facts[0].verification_status,
    "supported"
  );

  assert.equal(
    data.facts[1].verification_status,
    "unverified"
  );
});

test("4. nie wybiera automatycznie faktów do publikacji", () => {
  const result = createPackage();

  assert.equal(result.selected_facts_json, null);
});

test("5. zachowuje kierunek relacji między faktami", () => {
  const result = createPackage();
  const data = JSON.parse(result.package_json);

  assert.deepEqual(data.relations[0], {
    id: 200,
    fact_id: 100,
    related_fact_id: 101,
    relation_type: "details",
    explanation: "Drugi fakt opisuje pierwszy."
  });

  assert.equal(data.relations.length, 1);
});

test("6. generuje ostrzeżenia dla faktów nieweryfikowanych", () => {
  const result = createPackage();
  const warnings = JSON.parse(result.warnings);

  assert.ok(
    warnings.some(
      warning =>
        warning.type === "fact_unverified" &&
        warning.fact_id === 101
    )
  );

  assert.ok(
    warnings.some(
      warning =>
        warning.type === "fact_not_tested" &&
        warning.fact_id === 101
    )
  );
});

test("7. odrzuca fakt z cytatem niezgodnym z dokumentem", () => {
  const modifiedFacts = facts.map(fact =>
    fact.id === 100
      ? {
          ...fact,
          evidence_quote: "Nieprawidlowy cytat"
        }
      : fact
  );

  assert.throws(
    () => createPackage({
      facts: modifiedFacts
    }),
    /evidence quote does not match its source document/
  );
});

test("8. odrzuca fakt z nieprawidłowym dokumentem źródłowym", () => {
  const modifiedFacts = facts.map(fact => ({
    ...fact,
    source_document_id: 999
  }));

  assert.throws(
    () => createPackage({ facts: modifiedFacts }),
    /references a document outside this package/
  );
});

test("9. odrzuca fakt przypisany do innej analizy", () => {
  const modifiedFacts = facts.map(fact => ({
    ...fact,
    analysis_id: 999
  }));

  assert.throws(
    () => createPackage({ facts: modifiedFacts }),
    /belongs to another analysis/
  );
});

test("10. odrzuca nieprawidłowy typ relacji", () => {
  const modifiedRelations = [
    {
      ...relations[0],
      relation_type: "unknown"
    }
  ];

  assert.throws(
    () => createPackage({
      relations: modifiedRelations
    }),
    /Invalid relation_type/
  );
});

test("11. odrzuca relację wskazującą na ten sam fakt", () => {
  const modifiedRelations = [
    {
      ...relations[0],
      related_fact_id: relations[0].fact_id
    }
  ];

  assert.throws(
    () => createPackage({
      relations: modifiedRelations
    }),
    /cannot reference itself/
  );
});

test("12. odrzuca powtórzone identyfikatory faktów", () => {
  const modifiedFacts = [
    ...facts,
    { ...facts[0] }
  ];

  assert.throws(
    () => createPackage({
      facts: modifiedFacts
    }),
    /Duplicate fact id/
  );
});

test("13. odrzuca nieprawidłowy numer wersji pakietu", () => {
  assert.throws(
    () => createPackage({
      packageVersion: 0
    }),
    /packageVersion must be a positive integer/
  );
});

test("14. wykrywa dokument bez treści i adresu URL", () => {
  const modifiedDocuments = [
    {
      ...documents[0],
      content: "",
      source_url: null,
      extraction_status: "error"
    }
  ];

  const result = createPackage({
    documents: modifiedDocuments,
    facts: [],
    relations: []
  });

  const warnings = JSON.parse(result.warnings);

  assert.ok(
    warnings.some(
      warning => warning.type === "empty_document"
    )
  );

  assert.ok(
    warnings.some(
      warning => warning.type === "missing_source_url"
    )
  );

  assert.ok(
    warnings.some(
      warning => warning.type === "extraction_incomplete"
    )
  );
});

test("15. zapisuje rzeczywistą długość pakietu i szacuje tokeny", () => {
  const result = createPackage();

  assert.equal(
    result.character_count,
    result.package_json.length
  );

  assert.equal(
    result.estimated_input_tokens,
    Math.ceil(result.package_json.length / 4)
  );
});

test("16. zachowuje ostrzeżenia o sprzecznych faktach", () => {
  const modifiedRelations = [
    {
      ...relations[0],
      relation_type: "contradicts"
    }
  ];

  const result = createPackage({
    relations: modifiedRelations
  });

  const warnings = JSON.parse(result.warnings);

  assert.ok(
    warnings.some(
      warning =>
        warning.type === "contradictory_facts" &&
        warning.relation_id === 200
    )
  );
});

test("17. zachowuje różne zakresy dokumentów", () => {
  const modifiedDocuments = [
    documents[0],
    {
      ...documents[0],
      id: 2,
      article_content_id: 51,
      scope_key: "second_scope"
    }
  ];

  const result = createPackage({
    documents: modifiedDocuments,
    facts: [],
    relations: []
  });

  const warnings = JSON.parse(result.warnings);

  assert.ok(
    warnings.some(
      warning =>
        test("18. odrzuca fakt z niezgodnym scope_key dokumentu", () => {
  const modifiedFacts = facts.map(fact =>
    fact.id === 100
      ? {
          ...fact,
          scope_key: "another_scope"
        }
      : fact
  );

  assert.throws(
    () => createPackage({
      facts: modifiedFacts
    }),
    /scope_key does not match source document/
  );
});
        warning.type === "multiple_document_scopes"
    )
  );
});
