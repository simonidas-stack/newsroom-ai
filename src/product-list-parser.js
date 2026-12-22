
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

  let text = lines.join(" ");

  text = text
    .replace(/-\s+/g, "-")
    .replace(/\s*[–—]\s*/g, "-")
    .replace(/\b(?:kod\s*)?EAN\b.*$/i, "")
    .replace(/\b(?:Batch\s*No\.?|LOT)\s*:?\s*[A-Z0-9-]+/gi, "")
    .replace(/\s+/g, " ")
    .trim();

  const candidatePattern =
    /\b[A-Z]{1,8}(?:-[A-Z0-9]{1,15})+(?:\/[A-Z0-9]+)?\b|\b[A-Z]{1,6}\d[A-Z0-9]*(?:[a-z]?\d+)?(?:\/[A-Z0-9]+)?\b|\b[A-Z]{1,4}\s+\d{3,6}\b|\b\d{5,6}\b/g;

  const labeled = text.match(/\bmodel\s+(.+?)(?=,|$)/i);

  if (labeled) {
    const candidates = labeled[1].match(candidatePattern);

    if (candidates && candidates.length > 0) {
      return candidates[0].trim();
    }
  }

  const candidates = text.match(candidatePattern);

  if (!candidates || candidates.length === 0) {
    return null;
  }

  // Odrzucamy długie numery seryjne bez separatorów.
  const validCandidates = candidates.filter(candidate => {
    return !/^[A-Z]{1,3}\d{8,}$/i.test(candidate);
  });

  if (validCandidates.length === 0) {
    return null;
  }

  return validCandidates[validCandidates.length - 1].trim();
}

