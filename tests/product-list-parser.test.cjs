
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { parseProductListDocument } = require("../src/product-list-parser.js");

const fixturePath = path.join(__dirname, "fixtures", "article-246-source-materials.json");
const documents = JSON.parse(fs.readFileSync(fixturePath, "utf8"));

const ihList = documents.find(doc => doc.id === 3);
const ihKasList = documents.find(doc => doc.id === 5);

function parse(document) {
  return parseProductListDocument(document);
}

function getRecords(document) {
  const result = parse(document);
  assert.ok(Array.isArray(result.records), "Wynik musi zawierać tablicę records");
  return result.records;
}

function fields(record) {
  return record.parsed_fields;
}

test("parser rozpoznaje wykaz IH jako product_list", () => {
  const result = parse(ihList);
  assert.equal(result.document_role, "product_list");
  assert.equal(result.scope_key, "ih_2026");
});

test("parser rozpoznaje wykaz IH i KAS jako product_list", () => {
  const result = parse(ihKasList);
  assert.equal(result.document_role, "product_list");
  assert.equal(result.scope_key, "ih_kas_2026");
});

test("wykaz IH zawiera dokładnie 15 rekordów", () => {
  assert.equal(getRecords(ihList).length, 15);
});

test("wykaz IH i KAS zawiera dokładnie 15 rekordów", () => {
  assert.equal(getRecords(ihKasList).length, 15);
});

test("numery rekordów są kompletne i uporządkowane", () => {
  for (const document of [ihList, ihKasList]) {
    const numbers = getRecords(document).map(record => record.record_number);
    assert.deepEqual(numbers, Array.from({ length: 15 }, (_, i) => i + 1));
  }
});

test("każdy rekord zachowuje oryginalny tekst", () => {
  for (const document of [ihList, ihKasList]) {
    for (const record of getRecords(document)) {
      assert.equal(typeof record.raw_record, "string");
      assert.ok(record.raw_record.trim().length > 0);
    }
  }
});

test("każdy rekord ma strukturę parsed_fields i warnings", () => {
  for (const document of [ihList, ihKasList]) {
    for (const record of getRecords(document)) {
      assert.ok(record.parsed_fields);
      assert.ok(Array.isArray(record.warnings));
    }
  }
});

test("statusy oznakowania są rozpoznane we wszystkich rekordach", () => {
  for (const document of [ihList, ihKasList]) {
    for (const record of getRecords(document)) {
      assert.ok(
        ["compliant", "non_compliant"].includes(fields(record).labeling_status),
        `Nieprawidłowy status oznakowania w rekordzie ${record.record_number}`
      );
    }
  }
});

test("statusy laboratoryjne mają dozwolone wartości", () => {
  for (const document of [ihList, ihKasList]) {
    for (const record of getRecords(document)) {
      assert.ok(
        ["positive", "negative", "not_tested", null].includes(
          fields(record).laboratory_status
        ),
        `Nieprawidłowy status laboratoryjny w rekordzie ${record.record_number}`
      );
    }
  }
});

test("wykaz IH ma cztery rekordy z negatywnym wynikiem laboratorium", () => {
  const records = getRecords(ihList);
  assert.equal(
    records.filter(record => fields(record).laboratory_status === "negative").length,
    4
  );
});

test("wykaz IH i KAS ma jeden rekord z negatywnym wynikiem laboratorium", () => {
  const records = getRecords(ihKasList);
  assert.equal(
    records.filter(record => fields(record).laboratory_status === "negative").length,
    1
  );
});

test("niebadane laboratoryjnie rekordy IH i KAS nie są oznaczane jako pozytywne", () => {
  const records = getRecords(ihKasList);
  const notTested = records.filter(
    record => fields(record).laboratory_status === "not_tested"
  );

  assert.equal(notTested.length, 5);
  assert.deepEqual(
    notTested.map(record => record.record_number),
    [2, 5, 12, 14, 15]
  );
});

test("wykaz IH zachowuje EAN z nieprawidłową długością", () => {
  const records = getRecords(ihList);
  const record = records.find(item => item.record_number === 8);

  assert.equal(fields(record).ean_raw, "47871313426");
  assert.equal(fields(record).ean_status, "invalid");
});

test("wykaz IH ma jeden rekord bez EAN", () => {
  const records = getRecords(ihList);
  assert.equal(
    records.filter(record => fields(record).ean_status === "missing").length,
    1
  );
});

test("wykaz IH i KAS ma sześć rekordów bez EAN", () => {
  const records = getRecords(ihKasList);
  assert.equal(
    records.filter(record => fields(record).ean_status === "missing").length,
    6
  );
});

test("wszystkie rozpoznane prawidłowe EAN mają 13 cyfr", () => {
  for (const document of [ihList, ihKasList]) {
    for (const record of getRecords(document)) {
      if (fields(record).ean_status === "valid") {
        assert.match(fields(record).ean_raw, /^\d{13}$/);
      }
    }
  }
});
test("parser rozpoznaje modele we wszystkich 30 rekordach", () => {
  const expected = {
    3: [
      "ATLO-CD04",
      "HXAC03",
      "DS-C01",
      "SHC-07D",
      "PD-8826",
      "DCA001",
      "K7DCO",
      "K5DCO",
      "CD-18A2v355/B",
      "CD-72A2v755/B",
      "OR-DC-638",
      "DC-11",
      "SHC-10W",
      "CTW-07",
      "CTW-10"
    ],
    5: [
      "CY-189",
      "FP2J6000EU",
      "VA 0479",
      "VA 0480",
      "JA998",
      "52644",
      "CS01A",
      "RB-0900",
      "115206",
      "DC-9",
      "OR-DC-639",
      "DC-6",
      "CTW-08B",
      "CTW-06",
      "CTW-07"
    ]
  };

  for (const document of [ihList, ihKasList]) {
    const records = getRecords(document);

    for (const record of records) {
      const expectedModel = expected[document.id][record.record_number - 1];

      assert.equal(
        fields(record).model_raw,
        expectedModel,
        `Błędny model w dokumencie ${document.id}, rekord ${record.record_number}`
      );
    }
  }
});
test("parser rozpoznaje adresy we wszystkich rekordach obu wykazów", () => {
  for (const document of [ihList, ihKasList]) {
    for (const record of getRecords(document)) {
      assert.ok(
        fields(record).address_raw,
        `Brak adresu w dokumencie ${document.id}, rekord ${record.record_number}`
      );
    }
  }
});

test("parser zachowuje zagraniczne adresy", () => {
  const records = getRecords(ihList);

  assert.match(fields(records[4]).address_raw, /Zwaagdijk-Oost/);
  assert.match(fields(records[5]).address_raw, /Triq Is-Salib Tal-Imriehel/);
  assert.match(fields(records[5]).address_raw, /Malta/);
});

test("parser nie wciąga końcowych metadanych do ostatniego produktu", () => {
  for (const document of [ihList, ihKasList]) {
    const lastRecord = getRecords(document)[14];
    const raw = lastRecord.raw_record.toLowerCase();

    assert.doesNotMatch(raw, /zestawienie wyników kontroli/);
    assert.doesNotMatch(raw, /01\.07/);
    assert.doesNotMatch(raw, /nie zbadano laboratoryjnie/);
  }
});

test("parser zachowuje metadane dokumentu poza rekordami", () => {
  for (const document of [ihList, ihKasList]) {
    const result = parse(document);
    assert.ok(Array.isArray(result.document_metadata));
  }
});

test("każdy rekord ma dowody źródłowe", () => {
  for (const document of [ihList, ihKasList]) {
    for (const record of getRecords(document)) {
      assert.ok(record.evidence);
    }
  }
});

test("zakresy dowodów mieszczą się w oryginalnym tekście dokumentu", () => {
  for (const document of [ihList, ihKasList]) {
    for (const record of getRecords(document)) {
      const evidence = record.evidence;

      if (Number.isInteger(evidence.char_start) &&
          Number.isInteger(evidence.char_end)) {
        assert.ok(evidence.char_start >= 0);
        assert.ok(evidence.char_end >= evidence.char_start);
        assert.ok(evidence.char_end <= document.content.length);
      }
    }
  }
});

test("cytaty dowodowe odpowiadają dokładnym zakresom tekstu źródłowego", () => {
  for (const document of [ihList, ihKasList]) {
    for (const record of getRecords(document)) {
      const evidence = record.evidence;

      assert.equal(
        document.content.slice(evidence.char_start, evidence.char_end),
        evidence.quote,
        `Niezgodny cytat w dokumencie ${document.id}, rekord ${record.record_number}`
      );
    }
  }
});
  test("zakresy dowodowe rekordow sa uporzadkowane i nie nakladaja sie", () => {
  for (const document of [ihList, ihKasList]) {
    const records = getRecords(document);

    for (let i = 1; i < records.length; i++) {
      const previous = records[i - 1].evidence;
      const current = records[i].evidence;

      assert.ok(
        current.char_start >= previous.char_end,
        `Nakladajace sie lub nieuporzadkowane zakresy w dokumencie ${document.id}, rekord ${records[i].record_number}`
      );
    }
  }
});

test("parser nie modyfikuje oryginalnej treści dokumentów", () => {
  for (const document of [ihList, ihKasList]) {
    const original = document.content;
    parse(document);
    assert.equal(document.content, original);
  }
});

test("parser odrzuca dokument, który nie jest wykazem produktów", () => {
  assert.throws(
    () => parse(documents.find(doc => doc.id === 2)),
    /wykaz|product_list|dokument/i
  );
});

