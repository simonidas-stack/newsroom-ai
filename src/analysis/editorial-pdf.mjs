
import { PDFDocument, rgb } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN_LEFT = 48;
const MARGIN_RIGHT = 48;
const MARGIN_TOP = 58;
const MARGIN_BOTTOM = 58;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_LEFT - MARGIN_RIGHT;

function text(value) {
  if (value === null || value === undefined || value === "") {
    return "Brak danych";
  }

  return String(value)
    .replace(/\r\n?/g, "\n")
    .replace(/\u0000/g, "");
}

function wrapText(value, font, size, maxWidth) {
  const result = [];

  for (const paragraph of text(value).split("\n")) {
    if (!paragraph) {
      result.push("");
      continue;
    }

    const words = paragraph.split(/\s+/);
    let line = "";

    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;

      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        line = candidate;
        continue;
      }

      if (line) {
        result.push(line);
        line = "";
      }

      if (font.widthOfTextAtSize(word, size) <= maxWidth) {
        line = word;
        continue;
      }

      let fragment = "";

      for (const character of word) {
        const candidateFragment = fragment + character;

        if (
          font.widthOfTextAtSize(candidateFragment, size) > maxWidth &&
          fragment
        ) {
          result.push(fragment);
          fragment = character;
        } else {
          fragment = candidateFragment;
        }
      }

      line = fragment;
    }

    if (line) {
      result.push(line);
    }
  }

  return result;
}

export async function generateEditorialPdf({
  packageJson,
  fontBytes
}) {
  if (typeof packageJson !== "string") {
    throw new Error("packageJson must be a string.");
  }

  if (!fontBytes || fontBytes.byteLength === 0) {
    throw new Error("Font file is empty.");
  }

  let data;

  try {
    data = JSON.parse(packageJson);
  } catch {
    throw new Error("Editorial package contains invalid JSON.");
  }

  if (
    !data.article ||
    !Array.isArray(data.documents) ||
    !Array.isArray(data.facts) ||
    !Array.isArray(data.relations) ||
    !Array.isArray(data.warnings)
  ) {
    throw new Error("Editorial package has an invalid structure.");
  }

  const pdf = await PDFDocument.create();

  pdf.registerFontkit(fontkit);

  const font = await pdf.embedFont(fontBytes, {
    subset: true
  });

  pdf.setTitle(`Pakiet redakcyjny - ${text(data.article.title)}`);
  pdf.setAuthor("NEWSROOM AI");
  pdf.setSubject("Pakiet analizy materiałów źródłowych");

  const pages = [];
  let page;
  let y;

  function addPage() {
    page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    pages.push(page);
    y = PAGE_HEIGHT - MARGIN_TOP;
  }

  function ensureSpace(height) {
    if (!page || y - height < MARGIN_BOTTOM) {
      addPage();
    }
  }

  function drawBlock(value, options = {}) {
    const size = options.size ?? 9;
    const lineHeight = options.lineHeight ?? size * 1.45;
    const indent = options.indent ?? 0;
    const color = options.color ?? rgb(0.12, 0.12, 0.12);

    const lines = wrapText(
      value,
      font,
      size,
      CONTENT_WIDTH - indent
    );

    for (const line of lines) {
      ensureSpace(lineHeight);

      if (line) {
        page.drawText(line, {
          x: MARGIN_LEFT + indent,
          y,
          size,
          font,
          color
        });
      }

      y -= lineHeight;
    }
  }

  function drawSpace(amount = 8) {
    y -= amount;
    ensureSpace(1);
  }

  function drawHeading(value) {
    drawSpace(12);

    drawBlock(value.toUpperCase(), {
      size: 12,
      lineHeight: 18,
      color: rgb(0.08, 0.24, 0.34)
    });

    drawBlock("--------------------------------------------------", {
      size: 8,
      lineHeight: 12,
      color: rgb(0.55, 0.60, 0.63)
    });

    drawSpace(5);
  }

  function drawField(label, value) {
    drawBlock(`${label}: ${text(value)}`, {
      size: 9,
      indent: 8
    });
  }

  addPage();

  drawBlock("NEWSROOM AI", {
    size: 19,
    lineHeight: 27,
    color: rgb(0.08, 0.24, 0.34)
  });

  drawBlock("PAKIET REDAKCYJNY - MATERIAŁY ŹRÓDŁOWE", {
    size: 11,
    lineHeight: 18
  });

  drawSpace(15);

  drawBlock(data.article.title, {
    size: 15,
    lineHeight: 21,
    color: rgb(0.08, 0.24, 0.34)
  });

  drawSpace(12);

  drawField("ID artykułu", data.article.id);
  drawField("ID analizy", data.analysis.id);
  drawField("Numer pakietu", data.package_number);
  drawField("Wersja pakietu", data.package_version);
  drawField("Data wygenerowania", data.generated_at);
  drawField("Data publikacji", data.article.published_at);
  drawField("Adres artykułu", data.article.url);

  drawHeading("Streszczenie artykułu");
  drawBlock(data.article.summary);

  drawHeading("Podsumowanie analizy");
  drawField("Liczba dokumentów", data.documents.length);
  drawField("Liczba faktów", data.facts.length);
  drawField("Liczba relacji", data.relations.length);
  drawField("Liczba ostrzeżeń", data.warnings.length);

  drawHeading("Dokumenty źródłowe");

  for (const document of data.documents) {
    drawSpace(8);

    drawBlock(
      `DOKUMENT ${document.id} - ${text(document.document_title)}`,
      {
        size: 11,
        lineHeight: 16,
        color: rgb(0.08, 0.24, 0.34)
      }
    );

    drawField("ID treści", document.article_content_id);
    drawField("Rola dokumentu", document.document_role);
    drawField("Zakres", document.scope_key);
    drawField("Instytucja", document.issuer);
    drawField("Data dokumentu", document.document_date);
    drawField("Typ treści", document.content_type);
    drawField("Status ekstrakcji", document.extraction_status);
    drawField("Data ekstrakcji", document.extracted_at);
    drawField("Pewność klasyfikacji", document.classification_confidence);
    drawField("Uwagi", document.notes);
    drawField("Adres źródła", document.source_url);
    drawField("Długość tekstu", document.content_length);

    drawBlock("PEŁNA TREŚĆ DOKUMENTU:", {
      size: 9,
      lineHeight: 14
    });

    drawBlock(document.content, {
      size: 8.5,
      lineHeight: 12
    });
  }

  drawHeading("Wyodrębnione fakty");

  for (const fact of data.facts) {
    drawSpace(8);

    drawBlock(`FAKT ${fact.id}`, {
      size: 11,
      lineHeight: 16,
      color: rgb(0.08, 0.24, 0.34)
    });

    drawField("Dokument źródłowy", fact.source_document_id);
    drawField("Typ faktu", fact.fact_type);
    drawField("Podmiot", fact.subject);
    drawField("Predykat", fact.predicate);
    drawField("Wartość tekstowa", fact.value_text);
    drawField("Wartość liczbowa", fact.value_number);
    drawField("Jednostka", fact.unit);
    drawField("Licznik", fact.numerator);
    drawField("Mianownik", fact.denominator);
    drawField("Data od", fact.date_from);
    drawField("Data do", fact.date_to);
    drawField("Zakres", fact.scope_key);
    drawField("Pewność", fact.confidence);

    drawField(
      "Status weryfikacji informacji",
      fact.verification_status
    );

    drawField(
      "Status wyniku testu",
      fact.test_status
    );

    drawField("Początek cytatu w tekście", fact.char_start);
    drawField("Koniec cytatu w tekście", fact.char_end);

    drawBlock("CYTAT ŹRÓDŁOWY:", {
      size: 9,
      lineHeight: 14
    });

    drawBlock(fact.evidence_quote, {
      size: 8.5,
      lineHeight: 12,
      indent: 8
    });
  }

  drawHeading("Relacje między faktami");

  for (const relation of data.relations) {
    drawSpace(6);

    drawField("ID relacji", relation.id);
    drawField("Fakt źródłowy", relation.fact_id);
    drawField("Fakt powiązany", relation.related_fact_id);
    drawField("Typ relacji", relation.relation_type);
    drawField("Wyjaśnienie", relation.explanation);
  }

  drawHeading("Ostrzeżenia i ograniczenia");

  if (data.warnings.length === 0) {
    drawBlock("Nie zarejestrowano ostrzeżeń.");
  }

  for (let index = 0; index < data.warnings.length; index++) {
    const warning = data.warnings[index];

    drawSpace(5);

    drawBlock(`OSTRZEŻENIE ${index + 1}`, {
      size: 10,
      lineHeight: 15,
      color: rgb(0.65, 0.20, 0.12)
    });

    drawBlock(JSON.stringify(warning, null, 2), {
      size: 8,
      lineHeight: 11,
      indent: 8
    });
  }

  for (let index = 0; index < pages.length; index++) {
    pages[index].drawText(
      `NEWSROOM AI | Artykuł ${data.article.id} | Strona ${index + 1}/${pages.length}`,
      {
        x: MARGIN_LEFT,
        y: 27,
        size: 8,
        font,
        color: rgb(0.45, 0.45, 0.45)
      }
    );
  }

  return await pdf.save();
}
