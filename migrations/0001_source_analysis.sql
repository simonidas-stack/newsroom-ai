-- NEWSROOM AI
-- Migration 001: source analysis architecture
-- Five new tables. Existing article_contents and editorial_drafts
-- are not modified structurally.

-- 1. Required parent key for enforcing article ownership
-- of every source document.
CREATE UNIQUE INDEX idx_article_contents_article_id_id
ON article_contents(article_id, id);

-- 2. Analysis runs
CREATE TABLE analysis_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    article_id INTEGER NOT NULL,

    algorithm_version TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN (
            'pending',
            'processing',
            'completed',
            'error'
        )),

    config_json TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    started_at TEXT,
    completed_at TEXT,
    error_message TEXT,

    FOREIGN KEY (article_id)
        REFERENCES articles(id)
        ON DELETE CASCADE,

    UNIQUE (article_id, id)
);

CREATE INDEX idx_analysis_runs_article
ON analysis_runs(article_id, id DESC);

CREATE INDEX idx_analysis_runs_status
ON analysis_runs(status, created_at);

-- 3. Source documents
CREATE TABLE source_documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,

    article_id INTEGER NOT NULL,
    analysis_id INTEGER NOT NULL,
    article_content_id INTEGER NOT NULL,

    document_role TEXT NOT NULL,
    scope_key TEXT NOT NULL,

    issuer TEXT,
    document_date TEXT,
    document_title TEXT,

    classification_confidence REAL
        CHECK (
            classification_confidence IS NULL
            OR classification_confidence BETWEEN 0 AND 1
        ),

    notes TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (article_id, analysis_id)
        REFERENCES analysis_runs(article_id, id)
        ON DELETE CASCADE,

    FOREIGN KEY (article_id, article_content_id)
        REFERENCES article_contents(article_id, id)
        ON DELETE CASCADE,

    UNIQUE (analysis_id, article_content_id),
    UNIQUE (analysis_id, id)
);

CREATE INDEX idx_source_documents_analysis
ON source_documents(analysis_id, id);

CREATE INDEX idx_source_documents_scope
ON source_documents(analysis_id, scope_key);

-- 4. Source facts
CREATE TABLE source_facts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,

    analysis_id INTEGER NOT NULL,
    source_document_id INTEGER NOT NULL,

    fact_type TEXT NOT NULL,
    subject TEXT NOT NULL,
    predicate TEXT NOT NULL,

    value_text TEXT,
    value_number REAL,
    unit TEXT,

    numerator REAL,
    denominator REAL,

    date_from TEXT,
    date_to TEXT,

    scope_key TEXT NOT NULL,

    evidence_quote TEXT NOT NULL,
    char_start INTEGER,
    char_end INTEGER,

    confidence REAL
        CHECK (
            confidence IS NULL
            OR confidence BETWEEN 0 AND 1
        ),

    -- Verification of the extracted factual claim.
    verification_status TEXT NOT NULL DEFAULT 'unverified'
        CHECK (verification_status IN (
            'unverified',
            'supported',
            'disputed',
            'rejected'
        )),

    -- Result of a test or inspection, when applicable.
    -- NULL means that no test result is recorded.
    test_status TEXT
        CHECK (
            test_status IS NULL
            OR test_status IN (
                'not_tested',
                'passed',
                'failed',
                'not_applicable'
            )
        ),

    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (analysis_id, source_document_id)
        REFERENCES source_documents(analysis_id, id)
        ON DELETE CASCADE,

    CHECK (
        denominator IS NULL
        OR denominator <> 0
    ),

    CHECK (
        (char_start IS NULL AND char_end IS NULL)
        OR
        (
            char_start IS NOT NULL
            AND char_end IS NOT NULL
            AND char_start >= 0
            AND char_end >= char_start
        )
    ),

    CHECK (
        date_from IS NULL
        OR date_to IS NULL
        OR date_to >= date_from
    ),

    UNIQUE (analysis_id, id)
);

CREATE INDEX idx_source_facts_document
ON source_facts(analysis_id, source_document_id);

CREATE INDEX idx_source_facts_scope
ON source_facts(analysis_id, scope_key);

CREATE INDEX idx_source_facts_status
ON source_facts(analysis_id, verification_status);

CREATE INDEX idx_source_facts_type
ON source_facts(analysis_id, fact_type);

-- 5. Relations between facts
CREATE TABLE fact_relations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,

    analysis_id INTEGER NOT NULL,
    fact_id INTEGER NOT NULL,
    related_fact_id INTEGER NOT NULL,

    relation_type TEXT NOT NULL
        CHECK (relation_type IN (
            'confirms',
            'details',
            'repeats',
            'overlaps',
            'differs',
            'contradicts',
            'related'
        )),

    explanation TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (analysis_id, fact_id)
        REFERENCES source_facts(analysis_id, id)
        ON DELETE CASCADE,

    FOREIGN KEY (analysis_id, related_fact_id)
        REFERENCES source_facts(analysis_id, id)
        ON DELETE CASCADE,

    CHECK (fact_id <> related_fact_id),

    UNIQUE (
        analysis_id,
        fact_id,
        related_fact_id,
        relation_type
    )
);

CREATE INDEX idx_fact_relations_fact
ON fact_relations(analysis_id, fact_id);

CREATE INDEX idx_fact_relations_related
ON fact_relations(analysis_id, related_fact_id);

CREATE INDEX idx_fact_relations_type
ON fact_relations(analysis_id, relation_type);

-- 6. Editorial packages
CREATE TABLE editorial_packages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,

    article_id INTEGER NOT NULL,
    analysis_id INTEGER NOT NULL,

    package_version INTEGER NOT NULL DEFAULT 1
        CHECK (package_version > 0),

    status TEXT NOT NULL DEFAULT 'draft'
        CHECK (status IN (
            'draft',
            'ready',
            'used',
            'rejected'
        )),

    brief TEXT,
    source_context TEXT,
    warnings TEXT,

    package_json TEXT,
    selected_facts_json TEXT,

    character_count INTEGER
        CHECK (character_count IS NULL OR character_count >= 0),

    estimated_input_tokens INTEGER
        CHECK (
            estimated_input_tokens IS NULL
            OR estimated_input_tokens >= 0
        ),

    prompt_version TEXT,

    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (article_id, analysis_id)
        REFERENCES analysis_runs(article_id, id)
        ON DELETE CASCADE,

    UNIQUE (analysis_id, package_version)
);

CREATE INDEX idx_editorial_packages_article
ON editorial_packages(article_id, analysis_id);

CREATE INDEX idx_editorial_packages_status
ON editorial_packages(status, created_at);