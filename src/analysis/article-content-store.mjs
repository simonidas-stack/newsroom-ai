export async function saveArticleContent(env, record) {
  const existing = await env.DB
    .prepare(`
      SELECT id, extraction_status
      FROM article_contents
      WHERE article_id = ? AND source_url = ?
      ORDER BY id DESC LIMIT 1
    `)
    .bind(record.article_id, record.source_url)
    .first();

  if (existing) {
    const existingIsSuccessful =
      existing.extraction_status === "success";

    const newIsError =
      String(record.extraction_status || "").startsWith("error:");

    if (existingIsSuccessful && newIsError) {
      return existing.id;
    }

    await env.DB
      .prepare(`
        UPDATE article_contents
        SET content_type = ?, title = ?, content = ?,
            extraction_status = ?, extracted_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `)
      .bind(
        record.content_type,
        record.title || null,
        record.content || null,
        record.extraction_status,
        existing.id
      )
      .run();

    return existing.id;
  }

  const inserted = await env.DB
    .prepare(`
      INSERT INTO article_contents
      (article_id, content_type, title, source_url, content, extraction_status)
      VALUES (?, ?, ?, ?, ?, ?)
    `)
    .bind(
      record.article_id,
      record.content_type,
      record.title || null,
      record.source_url,
      record.content || null,
      record.extraction_status
    )
    .run();

  return inserted.meta?.last_row_id || null;
}
