export const FACT_VERIFICATION_STATUSES = Object.freeze([
  "unverified",
  "supported",
  "disputed",
  "rejected"
]);

export const FACT_TEST_STATUSES = Object.freeze([
  "not_tested",
  "passed",
  "failed",
  "not_applicable"
]);

const REQUIRED_TEXT_FIELDS = [
  "fact_type",
  "subject",
  "predicate",
  "scope_key",
  "evidence_quote"
];
// confidence measures extraction accuracy, not the truth of the fact.
// Factual verification is represented separately by verification_status.
const NUMERIC_FIELDS = [
  "value_number",
  "numerator",
  "denominator",
  "confidence"
];

export function validateFact(fact) {
  const errors = [];

  if (!fact || typeof fact !== "object" || Array.isArray(fact)) {
    return ["Fact must be an object."];
  }

  for (const field of REQUIRED_TEXT_FIELDS) {
    if (
      typeof fact[field] !== "string" ||
      fact[field].trim() === ""
    ) {
      errors.push(`${field} must be a non-empty string.`);
    }
  }

   const hasValue = [
    "value_number",
    "numerator",
    "denominator",
    "date_from",
    "date_to"
  ].some(field => fact[field] !== null && fact[field] !== undefined) ||
    (typeof fact.value_text === "string" && fact.value_text.trim() !== "");

  if (!hasValue) {
    errors.push("Fact must contain at least one value.");
  }

  if (
    fact.value_text !== null &&
    fact.value_text !== undefined &&
    typeof fact.value_text !== "string"
  ) {
    errors.push("value_text must be a string or null.");
  }
  if (
    fact.unit !== null &&
    fact.unit !== undefined &&
    typeof fact.unit !== "string"
  ) {
    errors.push("unit must be a string or null.");
  }
  for (const field of NUMERIC_FIELDS) {
    const value = fact[field];

    if (
      value !== null &&
      value !== undefined &&
      (typeof value !== "number" || !Number.isFinite(value))
    ) {
      errors.push(`${field} must be a finite number or null.`);
    }
  }

  if (fact.denominator === 0) {
    errors.push("denominator cannot be zero.");
  }

  if (
    fact.confidence !== null &&
    fact.confidence !== undefined &&
    (fact.confidence < 0 || fact.confidence > 1)
  ) {
    errors.push("confidence must be between 0 and 1.");
  }

  if (
    fact.verification_status !== undefined &&
    !FACT_VERIFICATION_STATUSES.includes(fact.verification_status)
  ) {
    errors.push("Invalid verification_status.");
  }

  if (
    fact.test_status !== null &&
    fact.test_status !== undefined &&
    !FACT_TEST_STATUSES.includes(fact.test_status)
  ) {
    errors.push("Invalid test_status.");
  }

  const hasStart = fact.char_start !== null && fact.char_start !== undefined;
  const hasEnd = fact.char_end !== null && fact.char_end !== undefined;

  if (hasStart !== hasEnd) {
    errors.push("char_start and char_end must be provided together.");
  }

  if (hasStart && hasEnd) {
    if (
      !Number.isInteger(fact.char_start) ||
      !Number.isInteger(fact.char_end) ||
      fact.char_start < 0 ||
      fact.char_end < fact.char_start
    ) {
      errors.push("Invalid evidence character range.");
    }
  }

  for (const field of ["date_from", "date_to"]) {
  const value = fact[field];

    if (value !== null && value !== undefined) {
      const validFormat =
        typeof value === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(value);

      const validDate = validFormat &&
        !Number.isNaN(Date.parse(`${value}T00:00:00.000Z`)) &&
        new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value;

      if (!validDate) {
        errors.push(`${field} must be a valid date in YYYY-MM-DD format.`);
      }
    }
  }

  if (
    typeof fact.date_from === "string" &&
    typeof fact.date_to === "string" &&
    fact.date_from > fact.date_to
  ) {
    errors.push("date_to cannot be earlier than date_from.");
  }

  return errors;
}
