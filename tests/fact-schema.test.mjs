import test from "node:test";
import assert from "node:assert/strict";

import {
  validateFact,
  FACT_VERIFICATION_STATUSES,
  FACT_TEST_STATUSES
} from "../src/analysis/fact-schema.mjs";

function validFact(overrides = {}) {
  return {
    fact_type: "amount",
    subject: "benefit",
    predicate: "monthly_amount",
    value_number: 1500,
    unit: "PLN",
    scope_key: "general",
    evidence_quote: "Kwota swiadczenia wynosi 1500 zl.",
    confidence: 0.95,
    verification_status: "unverified",
    test_status: "not_applicable",
    char_start: 0,
    char_end: 40,
    ...overrides
  };
}

test("poprawny fakt przechodzi walidację", () => {
  assert.deepEqual(validateFact(validFact()), []);
});

test("odrzuca null, tablicę i brak obiektu", () => {
  assert.notDeepEqual(validateFact(null), []);
  assert.notDeepEqual(validateFact([]), []);
  assert.notDeepEqual(validateFact(undefined), []);
});

test("odrzuca brak wymaganych pól", () => {
  const fact = validFact();
  delete fact.subject;

  assert.ok(validateFact(fact).some(error => error.includes("subject")));
});

test("odrzuca fakt bez wartości", () => {
  const fact = validFact();
  fact.value_number = null;
  fact.value_text = null;

  assert.ok(validateFact(fact).includes("Fact must contain at least one value."));
});

test("odrzuca pusty tekst jako wartość faktu", () => {
  const fact = validFact();
  fact.value_number = null;
  fact.value_text = "   ";

  assert.ok(validateFact(fact).includes("Fact must contain at least one value."));
});

test("akceptuje zero jako wartość liczbową", () => {
  const fact = validFact();
  fact.value_number = 0;

  assert.deepEqual(validateFact(fact), []);
});

test("odrzuca nieprawidłowe wartości liczbowe", () => {
  for (const value of [NaN, Infinity, "100"]) {
    const fact = validFact();
    fact.value_number = value;

    assert.ok(validateFact(fact).some(error => error.includes("value_number")));
  }
});

test("odrzuca mianownik równy zero", () => {
  const fact = validFact();
  fact.denominator = 0;

  assert.ok(validateFact(fact).includes("denominator cannot be zero."));
});

test("sprawdza zakres confidence", () => {
  for (const value of [-0.1, 1.1]) {
    const fact = validFact();
    fact.confidence = value;

    assert.ok(validateFact(fact).includes("confidence must be between 0 and 1."));
  }
});

test("akceptuje dozwolone statusy", () => {
  for (const status of FACT_VERIFICATION_STATUSES) {
    const fact = validFact();
    fact.verification_status = status;

    assert.deepEqual(validateFact(fact), []);
  }

  for (const status of FACT_TEST_STATUSES) {
    const fact = validFact();
    fact.test_status = status;

    assert.deepEqual(validateFact(fact), []);
  }
});

test("odrzuca nieznane statusy", () => {
  test("obsługuje brak verification_status i odrzuca null", () => {
  const missingStatus = validFact();
  delete missingStatus.verification_status;

  assert.deepEqual(validateFact(missingStatus), []);

  const nullStatus = validFact();
  nullStatus.verification_status = null;

  assert.ok(validateFact(nullStatus).includes(
    "Invalid verification_status."
  ));

  const validStatus = validFact();
  validStatus.verification_status = "unverified";

  assert.deepEqual(validateFact(validStatus), []);
});
  const fact = validFact();
  fact.verification_status = "unknown";
  fact.test_status = "unknown";

  const errors = validateFact(fact);

  assert.ok(errors.includes("Invalid verification_status."));
  assert.ok(errors.includes("Invalid test_status."));
});

test("wymaga obu granic zakresu dowodowego", () => {
  const fact = validFact();
  fact.char_end = null;

  assert.ok(validateFact(fact).includes(
    "char_start and char_end must be provided together."
  ));
});

test("odrzuca nieprawidłowy zakres dowodowy", () => {
  const fact = validFact();
  fact.char_start = 50;
  fact.char_end = 20;

  assert.ok(validateFact(fact).includes("Invalid evidence character range."));
});

test("akceptuje poprawne daty ISO", () => {
  const fact = validFact();
  fact.date_from = "2024-02-29";
  fact.date_to = "2026-12-23";

  assert.deepEqual(validateFact(fact), []);
});

test("odrzuca niepoprawne daty", () => {
  for (const date of ["2026-02-30", "2026-13-01", "23.12.2026"]) {
    const fact = validFact();
    fact.date_from = date;

    assert.ok(validateFact(fact).some(error => error.includes("date_from")));
  }
});

test("odrzuca datę końcową wcześniejszą niż początkowa", () => {
  const fact = validFact();
  fact.date_from = "2026-12-24";
  fact.date_to = "2026-12-23";

  assert.ok(validateFact(fact).includes(
    "date_to cannot be earlier than date_from."
  ));
});
