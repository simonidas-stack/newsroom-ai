
import parser from "../product-list-parser.js";

const TEST_STATUS = Object.freeze({
  compliant: "passed",
  non_compliant: "failed",
  positive: "passed",
  negative: "failed",
  not_tested: "not_tested"
});

export function factsStatement(env, analysisId, contents, classify) {
  if (!Number.isInteger(analysisId) || analysisId <= 0) {
    throw new Error("analysisId must be a positive integer.");
  }

  if (!Array.isArray(contents)) {
    throw new Error("contents must be an array.");
  }

  if (typeof classify !== "function") {
    throw new Error("classify must be a function.");
  }

  const facts = [];

  for (const content of contents) {
    const info = classify(content);

    if (info.document_role !== "product_list") {
      continue;
    }

    const parsed = parser.parseProductListDocument(content);

    if (parsed.scope_key !== info.scope_key) {
      throw new Error(
        `Product list scope mismatch for document ${content.id}.`
      );
    }

    for (const record of parsed.records) {
      const fields = record.parsed_fields;
      const evidence = record.evidence;

      if (
        !evidence ||
        !Number.isInteger(evidence.char_start) ||
        !Number.isInteger(evidence.char_end) ||
        typeof evidence.quote !== "string"
      ) {
        throw new Error(
          `Invalid evidence in document ${content.id}, record ${record.record_number}.`
        );
      }

      if (
        content.content.slice(
          evidence.char_start,
          evidence.char_end
        ) !== evidence.quote
      ) {
        throw new Error(
          `Evidence mismatch in document ${content.id}, record ${record.record_number}.`
        );
      }

      const subject =
        `${fields.model_raw || "?"} (poz. ${record.record_number})`;

      const factDefinitions = [
        ["labeling_status", fields.labeling_status],
        ["laboratory_status", fields.laboratory_status]
      ];

      for (const [predicate, value] of factDefinitions) {
        if (value === null || value === undefined) {
          continue;
        }

        const testStatus = TEST_STATUS[value];

        if (!testStatus) {
          throw new Error(
            `Unknown ${predicate} value "${value}" in document ${content.id}, record ${record.record_number}.`
          );
        }

        facts.push({
          content_id: content.id,
          fact_type: "test_result",
          subject,
          predicate,
          value,
          scope_key: info.scope_key,
          quote: evidence.quote,
          start: evidence.char_start,
          end: evidence.char_end,
          test_status: testStatus,
          verification_status: "unverified"
        });
      }
    }
  }

  return env.DB.prepare(`
    INSERT INTO source_facts
      (
        analysis_id,
        source_document_id,
        fact_type,
        subject,
        predicate,
        value_text,
        scope_key,
        evidence_quote,
        char_start,
        char_end,
        verification_status,
        test_status
      )
    SELECT
      ?1,
      d.id,
      json_extract(j.value, '$.fact_type'),
      json_extract(j.value, '$.subject'),
      json_extract(j.value, '$.predicate'),
      json_extract(j.value, '$.value'),
      json_extract(j.value, '$.scope_key'),
      json_extract(j.value, '$.quote'),
      json_extract(j.value, '$.start'),
      json_extract(j.value, '$.end'),
      json_extract(j.value, '$.verification_status'),
      json_extract(j.value, '$.test_status')
    FROM json_each(?2) AS j
    LEFT JOIN source_documents AS d
      ON d.analysis_id = ?1
     AND d.article_content_id = json_extract(j.value, '$.content_id')
     AND d.scope_key = json_extract(j.value, '$.scope_key')
  `).bind(analysisId, JSON.stringify(facts));
}
