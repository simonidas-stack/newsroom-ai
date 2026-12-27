
import {
  FACT_VERIFICATION_STATUSES,
  FACT_TEST_STATUSES,
  validateFact
} from "./fact-schema.mjs";

export const PACKAGE_VERSION = "editorial-package-1";

export const RELATION_TYPES = Object.freeze([
  "confirms",
  "details",
  "repeats",
  "overlaps",
  "differs",
  "contradicts",
  "related"
]);

function isPositiveInteger(value) {
  return Number.isInteger(value) && value > 0;
}

function requirePositiveInteger(value, field) {
  if (!isPositiveInteger(value)) {
    throw new Error(`${field} must be a positive integer.`);
  }
}

function requireText(value, field) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${field} must be a non-empty string.`);
  }
}

function uniqueById(items, field) {
  const ids = new Set();

  for (const item of items) {
    requirePositiveInteger(item.id, `${field}.id`);

    if (ids.has(item.id)) {
      throw new Error(`Duplicate ${field} id: ${item.id}.`);
    }

    ids.add(item.id);
  }

  return ids;
}

function normalizeDocument(document, articleId, analysisId) {
  if (!document || typeof document !== "object") {
    throw new Error("Every document must be an object.");
  }

  requirePositiveInteger(document.id, "document.id");
  requirePositiveInteger(
    document.article_content_id,
    "document.article_content_id"
  );

  if (
    document.article_id !== undefined &&
    document.article_id !== articleId
  ) {
    throw new Error(
      `Document ${document.id} belongs to another article.`
    );
  }

  if (
    document.analysis_id !== undefined &&
    document.analysis_id !== analysisId
  ) {
    throw new Error(
      `Document ${document.id} belongs to another analysis.`
    );
  }

  requireText(document.document_role, "document.document_role");
  requireText(document.scope_key, "document.scope_key");

  if (
    typeof document.content !== "string" &&
    document.content !== null &&
    document.content !== undefined
  ) {
    throw new Error(
      `Document ${document.id} content must be a string or null.`
    );
  }

  const content = document.content ?? "";

  return {
    id: document.id,
    article_content_id: document.article_content_id,
    document_role: document.document_role,
    scope_key: document.scope_key,
    issuer: document.issuer ?? null,
    document_date: document.document_date ?? null,
    document_title:
      document.document_title ??
      document.title ??
      null,
    classification_confidence:
      document.classification_confidence ?? null,
    notes: document.notes ?? null,
    content_type: document.content_type ?? null,
    source_url: document.source_url ?? null,
    extraction_status: document.extraction_status ?? null,
    extracted_at: document.extracted_at ?? null,
    content,
    content_length: content.length
  };
}



function normalizeFact(fact, documentsById, analysisId) {
  if (!fact || typeof fact !== "object") {
    throw new Error("Every fact must be an object.");
  }

  requirePositiveInteger(fact.id, "fact.id");
  requirePositiveInteger(
    fact.source_document_id,
    `fact ${fact.id}.source_document_id`
  );

  if (fact.analysis_id !== analysisId) {
    throw new Error(
      `Fact ${fact.id} belongs to another analysis.`
    );
  }

  const document = documentsById.get(fact.source_document_id);

  if (!document) {
    throw new Error(
      `Fact ${fact.id} references a document outside this package.`
    );
  }

  if (fact.scope_key !== document.scope_key) {
    throw new Error(
      `Fact ${fact.id} scope_key does not match source document ${document.id}.`
    );
  }

  const errors = validateFact(fact);

  if (errors.length > 0) {
    throw new Error(
      `Invalid fact ${fact.id}: ${errors.join(" ")}`
    );
  }

  const verificationStatus =
    fact.verification_status ?? "unverified";

  if (!FACT_VERIFICATION_STATUSES.includes(verificationStatus)) {
    throw new Error(
      `Invalid verification_status in fact ${fact.id}.`
    );
  }

  const testStatus = fact.test_status ?? null;

  if (
    testStatus !== null &&
    !FACT_TEST_STATUSES.includes(testStatus)
  ) {
    throw new Error(
      `Invalid test_status in fact ${fact.id}.`
    );
  }

  if (
    !Number.isInteger(fact.char_start) ||
    !Number.isInteger(fact.char_end)
  ) {
    throw new Error(
      `Fact ${fact.id} must include valid evidence character offsets.`
    );
  }

  const extractedQuote = document.content.slice(
    fact.char_start,
    fact.char_end
  );

  if (extractedQuote !== fact.evidence_quote) {
    throw new Error(
      `Fact ${fact.id} evidence quote does not match its source document.`
    );
  }

  return {
    id: fact.id,
    source_document_id: fact.source_document_id,
    fact_type: fact.fact_type,
    subject: fact.subject,
    predicate: fact.predicate,
    value_text: fact.value_text ?? null,
    value_number: fact.value_number ?? null,
    unit: fact.unit ?? null,
    numerator: fact.numerator ?? null,
    denominator: fact.denominator ?? null,
    date_from: fact.date_from ?? null,
    date_to: fact.date_to ?? null,
    scope_key: fact.scope_key,
    evidence_quote: fact.evidence_quote,
    char_start: fact.char_start,
    char_end: fact.char_end,
    confidence: fact.confidence ?? null,
    verification_status: verificationStatus,
    test_status: testStatus
  };
}


function normalizeRelation(relation, factIds, analysisId) {
  if (!relation || typeof relation !== "object") {
    throw new Error("Every relation must be an object.");
  }

  requirePositiveInteger(relation.id, "relation.id");
  requirePositiveInteger(relation.fact_id, "relation.fact_id");
  requirePositiveInteger(
    relation.related_fact_id,
    "relation.related_fact_id"
  );

  if (relation.analysis_id !== analysisId) {
    throw new Error(
      `Relation ${relation.id} belongs to another analysis.`
    );
  }

  if (
    relation.fact_id === relation.related_fact_id
  ) {
    throw new Error(
      `Relation ${relation.id} cannot reference itself.`
    );
  }

  if (
    !factIds.has(relation.fact_id) ||
    !factIds.has(relation.related_fact_id)
  ) {
    throw new Error(
      `Relation ${relation.id} references a fact outside this package.`
    );
  }

  if (!RELATION_TYPES.includes(relation.relation_type)) {
    throw new Error(
      `Invalid relation_type in relation ${relation.id}.`
    );
  }

  return {
    id: relation.id,
    fact_id: relation.fact_id,
    related_fact_id: relation.related_fact_id,
    relation_type: relation.relation_type,
    explanation: relation.explanation ?? null
  };
}

function buildWarnings(documents, facts, relations) {
  const warnings = [];

  for (const document of documents) {
    if (!document.content.trim()) {
      warnings.push({
        type: "empty_document",
        document_id: document.id,
        message: "The source document has no extracted text."
      });
    }

    if (
      document.extraction_status &&
      document.extraction_status !== "success"
    ) {
      warnings.push({
        type: "extraction_incomplete",
        document_id: document.id,
        extraction_status: document.extraction_status,
        message: "The source document extraction was not successful."
      });
    }

    if (!document.source_url) {
      warnings.push({
        type: "missing_source_url",
        document_id: document.id,
        message: "The source document has no URL."
      });
    }
  }

  for (const fact of facts) {
    if (fact.verification_status !== "supported") {
      warnings.push({
        type: `fact_${fact.verification_status}`,
        fact_id: fact.id,
        document_id: fact.source_document_id,
        message: `Fact verification status: ${fact.verification_status}.`
      });
    }

    if (fact.test_status === "failed") {
      warnings.push({
        type: "fact_test_failed",
        fact_id: fact.id,
        document_id: fact.source_document_id,
        message: "The fact has a failed test status."
      });
    }

    if (fact.test_status === "not_tested") {
      warnings.push({
        type: "fact_not_tested",
        fact_id: fact.id,
        document_id: fact.source_document_id,
        message: "The fact has not been tested."
      });
    }

    const document = documents.find(
      item => item.id === fact.source_document_id
    );

    if (
      document &&
      Number.isInteger(fact.char_start) &&
      Number.isInteger(fact.char_end)
    ) {
      const extractedQuote = document.content.slice(
        fact.char_start,
        fact.char_end
      );

      if (extractedQuote !== fact.evidence_quote) {
        warnings.push({
          type: "evidence_range_mismatch",
          fact_id: fact.id,
          document_id: document.id,
          message:
            "The evidence quote does not match the stored character range."
        });
      }
    }
  }

  for (const relation of relations) {
    if (relation.relation_type === "contradicts") {
      warnings.push({
        type: "contradictory_facts",
        relation_id: relation.id,
        fact_id: relation.fact_id,
        related_fact_id: relation.related_fact_id,
        message: "The source analysis contains a contradiction relation."
      });
    }

    if (relation.relation_type === "differs") {
      warnings.push({
        type: "differing_facts",
        relation_id: relation.id,
        fact_id: relation.fact_id,
        related_fact_id: relation.related_fact_id,
        message: "The related facts differ and require interpretation."
      });
    }
  }

  const scopes = new Set(
    documents.map(document => document.scope_key)
  );

  if (scopes.size > 1) {
    warnings.push({
      type: "multiple_document_scopes",
      scopes: [...scopes],
      message:
        "The package contains documents assigned to different scopes."
    });
  }

  return warnings;
}

export function buildEditorialPackage({
  article,
  documents,
  facts,
  relations,
  packageVersion,
  analysisId,
  generatedAt = new Date().toISOString()
}) {
  if (!article || typeof article !== "object") {
    throw new Error("article must be an object.");
  }

  requirePositiveInteger(article.id, "article.id");
  requirePositiveInteger(analysisId, "analysisId");
  requirePositiveInteger(packageVersion, "packageVersion");

  requireText(article.title, "article.title");
  requireText(article.url, "article.url");

  if (!Array.isArray(documents)) {
    throw new Error("documents must be an array.");
  }

  if (!Array.isArray(facts)) {
    throw new Error("facts must be an array.");
  }

  if (!Array.isArray(relations)) {
    throw new Error("relations must be an array.");
  }

  if (
    typeof generatedAt !== "string" ||
    Number.isNaN(Date.parse(generatedAt))
  ) {
    throw new Error("generatedAt must be a valid date string.");
  }

  const normalizedDocuments = documents.map(document =>
    normalizeDocument(document, article.id, analysisId)
  );

uniqueById(normalizedDocuments, "document");

const documentsById = new Map(
  normalizedDocuments.map(document => [
    document.id,
    document
  ])
);

const normalizedFacts = facts.map(fact =>
  normalizeFact(fact, documentsById, analysisId)
);

  const factIds = uniqueById(normalizedFacts, "fact");

  const normalizedRelations = relations.map(relation =>
    normalizeRelation(relation, factIds, analysisId)
  );

  uniqueById(normalizedRelations, "relation");

  const warnings = buildWarnings(
    normalizedDocuments,
    normalizedFacts,
    normalizedRelations
  );

  const packageData = {
    package_version: PACKAGE_VERSION,
    package_number: packageVersion,
    generated_at: generatedAt,
    article: {
      id: article.id,
      title: article.title,
      url: article.url,
      summary: article.summary ?? null,
      published_at: article.published_at ?? null
    },
    analysis: {
      id: analysisId
    },
    documents: normalizedDocuments,
    facts: normalizedFacts,
    relations: normalizedRelations,
    warnings
  };

  const packageJson = JSON.stringify(packageData, null, 2);

  const sourceContext = JSON.stringify(
    normalizedDocuments.map(document => ({
      id: document.id,
      title: document.document_title,
      issuer: document.issuer,
      source_url: document.source_url,
      content_type: document.content_type,
      extraction_status: document.extraction_status,
      content: document.content
    })),
    null,
    2
  );

  const brief = [
    `Artykuł: ${article.title}`,
    `Liczba dokumentów źródłowych: ${normalizedDocuments.length}`,
    `Liczba wyodrębnionych faktów: ${normalizedFacts.length}`,
    `Liczba relacji między faktami: ${normalizedRelations.length}`,
    `Liczba ostrzeżeń: ${warnings.length}`
  ].join("\n");

  return {
    article_id: article.id,
    analysis_id: analysisId,
    package_version: packageVersion,
    status: "draft",
    brief,
    source_context: sourceContext,
    warnings: JSON.stringify(warnings, null, 2),
    package_json: packageJson,
    selected_facts_json: null,
    character_count: packageJson.length,
    estimated_input_tokens: Math.ceil(packageJson.length / 4),
    prompt_version: PACKAGE_VERSION,
    data: packageData
  };
}
