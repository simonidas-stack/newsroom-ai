import parser from "../product-list-parser.js";

const TEST_STATUS = {
  compliant: "passed",
  non_compliant: "failed",
  positive: "passed",
  negative: "failed",
  not_tested: "not_tested"
};

export function factsStatement(env, analysisId, contents, classify) {
  const facts = [];

  for (const content of contents) {
    const info = classify(content);
    if (info.document_role !== "product_list") continue;

    for (const record of parser.parseProductListDocument(content).records) {
      const f = record.parsed_fields;
      const subject = `${f.model_raw || "?"} (poz. ${record.record_number})`;

      for (const [predicate, value] of [
        ["labeling_status", f.labeling_status],
        ["laboratory_status", f.laboratory_status]
      ]) {
        if (!value) continue;
        facts.push({
          content_id: content.id,
          subject,
          predicate,
          value,
          test_status: TEST_STATUS[value],
          scope_key: info.scope_key,
          quote: record.evidence.quote,
          start: record.evidence.char_start,
          end: record.evidence.char_end
        });
      }
    }
  }

  return env.DB.prepare(`
    INSERT INTO source_facts
      (analysis_id, source_document_id, fact_type, subject, predicate, value_text,
       scope_key, evidence_quote, char_start, char_end, test_status)
    SELECT ?1, d.id, 'test_result',
      json_extract(j.value, '$.subject'),
      json_extract(j.value, '$.predicate'),
      json_extract(j.value, '$.value'),
      json_extract(j.value, '$.scope_key'),
      json_extract(j.value, '$.quote'),
      json_extract(j.value, '$.start'),
      json_extract(j.value, '$.end'),
      json_extract(j.value, '$.test_status')
    FROM json_each(?2) AS j
    JOIN source_documents AS d
      ON d.analysis_id = ?1
     AND d.article_content_id = json_extract(j.value, '$.content_id')
  `).bind(analysisId, JSON.stringify(facts));
}