
"use strict";

function normalizeText(value = "") {
  return String(value)
    .toLowerCase()
    .replace(/ł/g, "l")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function getLines(content) {
  const lines = [];
  let offset = 0;

  while (offset < content.length) {
    const newline = content.indexOf("\n", offset);
    const end = newline === -1 ? content.length : newline;
    const raw = content.slice(offset, end).replace(/\r$/, "");

    lines.push({
      text: raw,
      start: offset,
      end: end - (content[end - 1] === "\r" ? 1 : 0)
    });

    offset = newline === -1 ? content.length : newline + 1;
  }

  return lines;
}

function isMetadataLine(value) {
  const text = normalizeText(value);

  return (
    text.startsWith("zestawienie wynikow kontroli") ||
    /^\d{2}\.\d{2}/.test(text) ||
    text.startsWith("* sprawdzono zgodnosc") ||
    text.startsWith("** nie zbadano laboratoryjnie") ||
    text.startsWith("tabela zawiera dane") ||
    text.startsWith("stan na dzien")
  );
}

function isProductList(document) {
  const title = normalizeText(document.title || "");
  const content = normalizeText(document.content || "");

  return (
    title.includes("wykaz skontrolowanych produktow") ||
    (
      content.includes("wynik kontroli oznakowania") &&
      content.includes("wynik badan laboratoryjnych")
    )
  );
}

function classifyProductList(document) {
  const title = normalizeText(document.title || "");
  const content = normalizeText(document.content || "");
  const combined = `${title} ${content}`;

  const mentionsIH =
    combined.includes("inspekcja handlowa") ||
    /\bih\b/.test(title);

  const mentionsKAS =
    combined.includes("krajowa administracja skarbowa") ||
    /\bkas\b/.test(title);

  const joint = mentionsIH && mentionsKAS;

  return {
    document_role: "product_list",
    scope_key: joint ? "ih_kas_2026" : "ih_2026",
    issuer: joint
      ? "UOKiK / IH / KAS"
      : "UOKiK / Inspekcja Handlowa"
  };
}

function findRecordStarts(lines) {
  const starts = [];

  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].text.match(/^\s*(1[0-5]|[1-9])(?:\s+|$)/);

    if (match) {
      starts.push({
        line_index: i,
        number: Number(match[1])
      });
    }
  }

  // Wykaz musi zawierać kompletną, uporządkowaną numerację.
  const validSequence =
    starts.length === 15 &&
    starts.every((item, index) => item.number === index + 1);

  if (!validSequence) {
    throw new Error(
      "Nie udało się jednoznacznie rozpoznać kompletnej numeracji wykazu produktów."
    );
  }

  return starts;
}

function validateEAN(value) {
  if (!/^\d{13}$/.test(value)) {
    return "invalid";
  }

  const digits = value.split("").map(Number);
  let sum = 0;

  for (let i = 0; i < 12; i++) {
    sum += digits[i] * (i % 2 === 0 ? 1 : 3);
  }

  const checksum = (10 - (sum % 10)) % 10;

  return checksum === digits[12] ? "valid" : "invalid";
}

function extractEAN(raw) {
  // Obsługuje m.in.:
  // "kod EAN 590..."
  // "kod\nEAN 590..."
  // "kod\n482..." (wykaz IH/KAS)

  const match = raw.match(
    /(?:\bEAN\b|\bkod\b)\s*(?:EAN\b)?\s*[:\-]?\s*(\d{8,14})/i
  );

  if (!match) {
    return {
      ean_raw: null,
      ean_status: "missing"
    };
  }

  const value = match[1];

  return {
    ean_raw: value,
    ean_status: validateEAN(value)
  };
}

function findStatusLine(lines) {
  for (let i = 0; i < lines.length; i++) {
    const text = normalizeText(lines[i].text);

    const match = text.match(
      /^(zgodny|niezgodny)\s+(pozytywny|negatywny|nie dotyczy\*\*)/
    );

    if (match) {
      return {
        index: i,
        labeling_status:
          match[1] === "zgodny" ? "compliant" : "non_compliant",
        laboratory_status:
          match[2] === "pozytywny"
            ? "positive"
            : match[2] === "negatywny"
              ? "negative"
              : "not_tested"
      };
    }
  }

  return null;
}
function extractModel(productDescription) {
  const lines = String(productDescription || "")
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean);

  if (lines.length > 0) {
    lines[0] = lines[0].replace(/^\d+\s*/, "");
  }

  // Łączymy identyfikatory przerwane na końcu wiersza.
  let text = lines.join(" ");

  text = text
    .replace(/-\s+/g, "-")
    .replace(/\s*[–—]\s*/g, "-")
    .replace(/\b(?:kod\s*)?EAN\b.*$/i, "")
    .replace(/\b(?:Batch\s*No\.?|LOT)\s*:?\s*[A-Z0-9-]+/gi, "")
    .replace(/\s+/g, " ")
    .trim();

  const candidatePattern =
    /\b[A-Z]{1,8}(?:-[A-Z0-9]{1,15})+(?:\/[A-Z0-9]+)?\b|\b[A-Z]{1,6}\d[A-Z0-9]*(?:\/[A-Z0-9]+)?\b|\b[A-Z]{1,4}\s+\d{3,6}\b|\b\d{5,6}\b/g;

  // Najpierw szukamy modelu wskazanego jawną etykietą.
  const labeled = text.match(/\bmodel\s+(.+?)(?=,|$)/i);

  if (labeled) {
    const candidates = labeled[1].match(candidatePattern);

    if (candidates && candidates.length > 0) {
      return candidates[0].trim();
    }
  }

  // Następnie szukamy identyfikatorów w opisie produktu.
  const candidates = text.match(candidatePattern);

  if (!candidates || candidates.length === 0) {
    return null;
  }

  return candidates[candidates.length - 1].trim();
}
function isCompanyLine(value) {
  const text = normalizeText(value);

  return /(?:^|[\s,])(?:sp\.?\s*z\.?\s*o\.?\s*o\.?|sp\.?\s*k\.?|sp\.?\s*j\.?|s\.?\s*a\.?|b\.?\s*v\.?|limited|ltd\.?|gmbh|inc\.?|llc)\s*$/i.test(
    text
  );
}

function parseRecord(recordLines, document, recordNumber) {
  const warnings = [];
  const raw = document.content.slice(
    recordLines[0].start,
    recordLines[recordLines.length - 1].end
  );

  const status = findStatusLine(recordLines);

  if (!status) {
    warnings.push("Nie rozpoznano wiersza ze statusami kontroli.");
  }

  const companyIndex = recordLines.findIndex((line, index) =>
    isCompanyLine(line.text)
  );

  let responsibleEntity = null;
  let addressRaw = null;
  let productDescription = null;

  if (companyIndex >= 0) {
    responsibleEntity = recordLines[companyIndex].text.trim();

    const addressEnd = status ? status.index : recordLines.length;

    addressRaw = recordLines
      .slice(companyIndex + 1, addressEnd)
      .map(line => line.text.trim())
      .filter(Boolean)
      .join("\n") || null;

    productDescription = recordLines
      .slice(0, companyIndex)
      .map(line => line.text.trim())
      .filter(Boolean)
      .join("\n");
  } else {
    warnings.push("Nie udało się jednoznacznie rozpoznać podmiotu odpowiedzialnego.");
    productDescription = recordLines
      .map(line => line.text.trim())
      .filter(Boolean)
      .join("\n");
  }

  if (!addressRaw) {
    warnings.push("Nie rozpoznano adresu podmiotu.");
  }

  const ean = extractEAN(raw);

  if (ean.ean_status === "missing") {
    warnings.push("W rekordzie nie znaleziono numeru EAN.");
  } else if (ean.ean_status === "invalid") {
    warnings.push("Numer EAN ma nieprawidłowy format lub sumę kontrolną.");
  }

  const modelMatch = productDescription.match(
    /\bmodel\s+([^,\n]+)/i
  );

  const modelRaw = modelMatch
    ? modelMatch[1].trim()
    : null;

  if (!modelRaw) {
    warnings.push("Nie rozpoznano modelu na podstawie jawnej etykiety model.");
  }

  const detailsRaw = status
    ? recordLines
        .slice(status.index)
        .map(line => line.text.trim())
        .join("\n")
        .trim()
    : null;

  const start = recordLines[0].start;
  const end = recordLines[recordLines.length - 1].end;

  return {
    record_number: recordNumber,
    raw_record: raw,
    parsed_fields: {
      product_description_raw: productDescription,
      model_raw: modelRaw,
      ean_raw: ean.ean_raw,
      ean_status: ean.ean_status,
      responsible_entity_raw: responsibleEntity,
      address_raw: addressRaw,
      labeling_status: status ? status.labeling_status : null,
      laboratory_status: status ? status.laboratory_status : null,
      details_raw: detailsRaw
    },
    warnings,
    evidence: {
      source_document_id: document.id,
      char_start: start,
      char_end: end,
      quote: raw
    }
  };
}

function parseProductListDocument(document) {
  if (
    !document ||
    typeof document.content !== "string" ||
    !document.content.trim()
  ) {
    throw new Error("Nieprawidłowy dokument do analizy wykazu produktów.");
  }

  if (!isProductList(document)) {
    throw new Error("Dokument nie został rozpoznany jako wykaz produktów.");
  }

  const classification = classifyProductList(document);
  const lines = getLines(document.content);
  const starts = findRecordStarts(lines);

  const records = [];
  const usedLines = new Set();

  for (let i = 0; i < starts.length; i++) {
    const current = starts[i];
    const next = starts[i + 1];

    const segmentEnd = next
      ? next.line_index
      : lines.length;

    let recordLines = lines.slice(
      current.line_index,
      segmentEnd
    );

    // Oddzielamy końcowe metadane, przypisy i nagłówki
    // od właściwych danych produktu.
    const metadataIndex = recordLines.findIndex((line, index) =>
      index > 0 && isMetadataLine(line.text)
    );

    if (metadataIndex >= 0) {
      recordLines = recordLines.slice(0, metadataIndex);
    }

    while (
      recordLines.length &&
      !recordLines[recordLines.length - 1].text.trim()
    ) {
      recordLines.pop();
    }

    if (!recordLines.length) {
      throw new Error(
        `Nie udało się wydzielić rekordu ${current.number}.`
      );
    }

    for (let j = 0; j < recordLines.length; j++) {
      usedLines.add(current.line_index + j);
    }

    records.push(
      parseRecord(recordLines, document, current.number)
    );
  }

  const documentMetadata = lines
    .map((line, index) => ({ line, index }))
    .filter(item =>
      !usedLines.has(item.index) &&
      item.line.text.trim()
    )
    .map(item => ({
      raw_text: item.line.text,
      char_start: item.line.start,
      char_end: item.line.end
    }));

  return {
    document_role: classification.document_role,
    scope_key: classification.scope_key,
    issuer: classification.issuer,
    document_date: null,
    document_metadata: documentMetadata,
    records
  };
}

module.exports = {
  parseProductListDocument,
  extractModel
};

