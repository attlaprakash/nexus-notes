use crate::error::NexusResult;
use crate::models::{
    BookmarkItem, GraphData, GraphEdge, GraphNode, HeadingInfo, LinkInfo, NoteVersionInfo,
    ParsedMarkdown, ReminderItem, TagCount, TaskItem, WorkspaceSettings,
};
use chrono::Utc;
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous};
use sqlx::{Row, SqlitePool};
use std::collections::{HashMap, HashSet, VecDeque};
use std::path::Path;
use tracing::warn;
use uuid::Uuid;

#[derive(Clone)]
pub struct NexusDb {
    pool: SqlitePool,
}

#[derive(Debug, Clone)]
pub struct NoteMetaRow {
    pub id: String,
    pub path: String,
    pub title: String,
    pub folder: String,
    pub content_hash: String,
    pub frontmatter_json: String,
    pub headings_json: String,
    pub block_ids_json: String,
    pub excerpt: String,
    pub tasks_json: String,
    pub file_mtime_ns: i64,
    pub file_size: i64,
    pub word_count: i64,
    pub char_count: i64,
    pub reading_time_minutes: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone)]
pub struct NoteFingerprint {
    pub content_hash: String,
    pub file_mtime_ns: i64,
    pub file_size: i64,
}

#[derive(Debug, Clone)]
pub struct UpsertNoteItem {
    pub path: String,
    pub title: String,
    pub folder: String,
    pub content_hash: String,
    pub parsed: ParsedMarkdown,
    pub file_mtime_ns: i64,
    pub file_size: i64,
    pub created_at: String,
    pub updated_at: String,
}

impl NexusDb {
    pub async fn connect(db_path: &Path) -> NexusResult<Self> {
        let (db, _) = Self::connect_with_recovery(db_path, false).await?;
        Ok(db)
    }

    pub async fn connect_with_recovery(
        db_path: &Path,
        low_resource: bool,
    ) -> NexusResult<(Self, bool)> {
        if let Some(parent) = db_path.parent() {
            std::fs::create_dir_all(parent)?;
        }

        let mut header_corrupt = false;
        if db_path.exists() {
            if let Ok(meta) = std::fs::metadata(db_path) {
                if meta.len() > 0 {
                    use std::io::Read;
                    let mut buf = [0u8; 16];
                    let valid_header = std::fs::File::open(db_path)
                        .and_then(|mut f| f.read_exact(&mut buf))
                        .map(|_| &buf == b"SQLite format 3\0")
                        .unwrap_or(false);
                    if !valid_header {
                        header_corrupt = true;
                        warn!(
                            "Invalid SQLite header on {}; quarantining and rebuilding from Markdown",
                            db_path.display()
                        );
                    }
                }
            }
        }

        if !header_corrupt {
            match Self::try_open_and_migrate(db_path, low_resource).await {
                Ok(db) => {
                    // Verify database integrity via SQLite quick_check
                    let ok = sqlx::query_scalar::<_, String>("PRAGMA quick_check(1)")
                        .fetch_one(&db.pool)
                        .await
                        .map(|s| s.eq_ignore_ascii_case("ok"))
                        .unwrap_or(false);
                    if ok {
                        return Ok((db, false));
                    }
                    db.pool.close().await;
                    warn!("SQLite quick_check failed on {}; recreating from Markdown", db_path.display());
                }
                Err(e) => {
                    warn!(
                        "SQLite open/migrate failed on {} ({e}); recovering database",
                        db_path.display()
                    );
                }
            }
        }

        // Quarantine corrupt DB & WAL/SHM files and rebuild cleanly
        let stamp = Utc::now().format("%Y%m%d%H%M%S");
        let base_name = db_path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("nexus.db");
        for suffix in ["", "-wal", "-shm"] {
            let src = db_path.with_file_name(format!("{base_name}{suffix}"));
            if src.exists() {
                let dst = db_path.with_file_name(format!("{base_name}.corrupt.{stamp}{suffix}"));
                if let Err(e) = std::fs::rename(&src, &dst) {
                    warn!("Quarantine rename failed on {} ({e}); copying instead", src.display());
                    let _ = std::fs::copy(&src, &dst);
                    let _ = std::fs::remove_file(&src);
                }
            }
        }

        let db = Self::try_open_and_migrate(db_path, low_resource).await?;
        Ok((db, true))
    }

    async fn try_open_and_migrate(db_path: &Path, low_resource: bool) -> NexusResult<Self> {
        let cache_pragma = if low_resource { "-4000" } else { "-16000" };
        let opts = SqliteConnectOptions::new()
            .filename(db_path)
            .create_if_missing(true)
            .journal_mode(SqliteJournalMode::Wal)
            .synchronous(SqliteSynchronous::Normal)
            .foreign_keys(true)
            .pragma("temp_store", "MEMORY")
            .pragma("cache_size", cache_pragma);

        let max_conns = if low_resource { 4 } else { 8 };
        let pool = SqlitePoolOptions::new()
            .max_connections(max_conns)
            .connect_with(opts)
            .await?;

        if let Err(e) = sqlx::migrate!("./migrations").run(&pool).await {
            pool.close().await;
            return Err(e.into());
        }
        Ok(Self { pool })
    }

    pub async fn close(&self) {
        self.pool.close().await;
    }

    pub fn pool(&self) -> &SqlitePool {
        &self.pool
    }

    pub async fn list_note_fingerprints(&self) -> NexusResult<HashMap<String, NoteFingerprint>> {
        let rows = sqlx::query("SELECT path, content_hash, file_mtime_ns, file_size FROM notes")
            .fetch_all(&self.pool)
            .await?;
        let mut map = HashMap::with_capacity(rows.len());
        for r in rows {
            let path: String = r.get("path");
            map.insert(
                path,
                NoteFingerprint {
                    content_hash: r.get("content_hash"),
                    file_mtime_ns: r.get("file_mtime_ns"),
                    file_size: r.get("file_size"),
                },
            );
        }
        Ok(map)
    }

    pub async fn upsert_note(&self, item: &UpsertNoteItem) -> NexusResult<String> {
        let ids = self.upsert_notes_batch(std::slice::from_ref(item)).await?;
        Ok(ids.into_iter().next().unwrap_or_else(|| Uuid::new_v4().to_string()))
    }

    pub async fn upsert_notes_batch(&self, items: &[UpsertNoteItem]) -> NexusResult<Vec<String>> {
        if items.is_empty() {
            return Ok(Vec::new());
        }

        // Load existing note IDs + titles once so links can resolve inline without N+1 SELECTs
        let note_rows = sqlx::query("SELECT id, path, title FROM notes")
            .fetch_all(&self.pool)
            .await?;

        let mut existing_ids: HashMap<String, String> = HashMap::with_capacity(note_rows.len());
        let mut exact_no_ext: HashMap<String, String> =
            HashMap::with_capacity(note_rows.len() + items.len());
        let mut by_stem: HashMap<String, Vec<String>> =
            HashMap::with_capacity(note_rows.len() + items.len());
        let mut by_title: HashMap<String, Vec<String>> =
            HashMap::with_capacity(note_rows.len() + items.len());

        for r in &note_rows {
            let id: String = r.get("id");
            let path: String = r.get("path");
            let title: String = r.get("title");
            existing_ids.insert(path.clone(), id);
            register_resolution_target(&path, &title, &mut exact_no_ext, &mut by_stem, &mut by_title);
        }
        for item in items {
            if !existing_ids.contains_key(&item.path) {
                register_resolution_target(
                    &item.path,
                    &item.title,
                    &mut exact_no_ext,
                    &mut by_stem,
                    &mut by_title,
                );
            }
        }

        let mut tx = self.pool.begin().await?;
        let mut out_ids = Vec::with_capacity(items.len());
        let mut all_links: Vec<(&str, &crate::models::ParsedLink, Option<String>)> = Vec::new();
        let mut all_tags: Vec<(&str, &str)> = Vec::new();

        for item in items {
            let id = existing_ids
                .get(&item.path)
                .cloned()
                .unwrap_or_else(|| Uuid::new_v4().to_string());

            let fm_json = serde_json::to_string(&item.parsed.frontmatter)?;
            let headings_json = serde_json::to_string(&item.parsed.headings)?;
            let block_ids_json = serde_json::to_string(&item.parsed.block_ids)?;
            let tasks_json = serde_json::to_string(&item.parsed.tasks)?;

            sqlx::query(
                r#"
                INSERT INTO notes (
                    id, path, title, folder, content_hash, frontmatter_json,
                    headings_json, block_ids_json, excerpt, tasks_json,
                    file_mtime_ns, file_size, word_count, char_count,
                    reading_time_minutes, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(path) DO UPDATE SET
                    title = excluded.title,
                    folder = excluded.folder,
                    content_hash = excluded.content_hash,
                    frontmatter_json = excluded.frontmatter_json,
                    headings_json = excluded.headings_json,
                    block_ids_json = excluded.block_ids_json,
                    excerpt = excluded.excerpt,
                    tasks_json = excluded.tasks_json,
                    file_mtime_ns = excluded.file_mtime_ns,
                    file_size = excluded.file_size,
                    word_count = excluded.word_count,
                    char_count = excluded.char_count,
                    reading_time_minutes = excluded.reading_time_minutes,
                    updated_at = excluded.updated_at
                "#,
            )
            .bind(&id)
            .bind(&item.path)
            .bind(&item.title)
            .bind(&item.folder)
            .bind(&item.content_hash)
            .bind(&fm_json)
            .bind(&headings_json)
            .bind(&block_ids_json)
            .bind(&item.parsed.excerpt)
            .bind(&tasks_json)
            .bind(item.file_mtime_ns)
            .bind(item.file_size)
            .bind(item.parsed.word_count as i64)
            .bind(item.parsed.char_count as i64)
            .bind(item.parsed.reading_time_minutes as i64)
            .bind(&item.created_at)
            .bind(&item.updated_at)
            .execute(&mut *tx)
            .await?;

            for link in &item.parsed.links {
                let resolved = compute_resolved_target(
                    &item.path,
                    &link.target_note,
                    &exact_no_ext,
                    &by_stem,
                    &by_title,
                );
                all_links.push((&item.path, link, resolved));
            }
            for tag in &item.parsed.tags {
                all_tags.push((&item.path, tag));
            }

            out_ids.push(id);
        }

        // Batch-clear previous links & tags for all paths in this batch
        for path_chunk in items.chunks(400) {
            let placeholders = vec!["?"; path_chunk.len()].join(",");
            let del_links_sql = format!("DELETE FROM links WHERE source_path IN ({placeholders})");
            let mut q_links = sqlx::query(&del_links_sql);
            for it in path_chunk {
                q_links = q_links.bind(&it.path);
            }
            q_links.execute(&mut *tx).await?;

            let del_tags_sql = format!("DELETE FROM tags WHERE note_path IN ({placeholders})");
            let mut q_tags = sqlx::query(&del_tags_sql);
            for it in path_chunk {
                q_tags = q_tags.bind(&it.path);
            }
            q_tags.execute(&mut *tx).await?;
        }

        // Multi-row INSERT for links (80 rows * 10 cols = 800 bind vars < SQLite 999 max)
        for link_chunk in all_links.chunks(80) {
            let row_ph = "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)";
            let values_ph = vec![row_ph; link_chunk.len()].join(", ");
            let sql = format!(
                "INSERT INTO links (source_path, target_raw, target_note, resolved_path, alias, heading, block_ref, is_embed, line_number, context_snippet) VALUES {values_ph}"
            );
            let mut q = sqlx::query(&sql);
            for (source_path, link, resolved) in link_chunk {
                q = q
                    .bind(*source_path)
                    .bind(&link.target_raw)
                    .bind(&link.target_note)
                    .bind(resolved)
                    .bind(&link.alias)
                    .bind(&link.heading)
                    .bind(&link.block_ref)
                    .bind(if link.is_embed { 1i64 } else { 0i64 })
                    .bind(link.line_number as i64)
                    .bind(&link.context_snippet);
            }
            q.execute(&mut *tx).await?;
        }

        // Multi-row INSERT for tags (400 rows * 2 cols = 800 bind vars)
        for tag_chunk in all_tags.chunks(400) {
            let values_ph = vec!["(?, ?)"; tag_chunk.len()].join(", ");
            let sql = format!("INSERT INTO tags (note_path, tag) VALUES {values_ph}");
            let mut q = sqlx::query(&sql);
            for (note_path, tag) in tag_chunk {
                q = q.bind(*note_path).bind(*tag);
            }
            q.execute(&mut *tx).await?;
        }

        tx.commit().await?;
        Ok(out_ids)
    }

    pub async fn delete_note(&self, path: &str) -> NexusResult<()> {
        let mut tx = self.pool.begin().await?;
        sqlx::query("DELETE FROM notes WHERE path = ?")
            .bind(path)
            .execute(&mut *tx)
            .await?;
        sqlx::query("UPDATE links SET resolved_path = NULL WHERE resolved_path = ?")
            .bind(path)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(())
    }

    pub async fn delete_notes_not_in(&self, live_paths: &HashSet<String>) -> NexusResult<usize> {
        let rows = sqlx::query("SELECT path FROM notes")
            .fetch_all(&self.pool)
            .await?;
        let mut removed = Vec::new();
        for row in rows {
            let path: String = row.get("path");
            if !live_paths.contains(&path) {
                removed.push(path);
            }
        }
        if removed.is_empty() {
            return Ok(0);
        }
        let mut tx = self.pool.begin().await?;
        for path in &removed {
            sqlx::query("DELETE FROM notes WHERE path = ?")
                .bind(path)
                .execute(&mut *tx)
                .await?;
            sqlx::query("UPDATE links SET resolved_path = NULL WHERE resolved_path = ?")
                .bind(path)
                .execute(&mut *tx)
                .await?;
        }
        tx.commit().await?;
        Ok(removed.len())
    }

    /// Re-resolve links whose resolved_path changed, skipping unchanged rows.
    pub async fn resolve_all_links(&self) -> NexusResult<()> {
        let note_rows = sqlx::query("SELECT path, title FROM notes")
            .fetch_all(&self.pool)
            .await?;

        let (exact_no_ext, by_stem, by_title) = build_resolution_maps(&note_rows);

        let link_rows =
            sqlx::query("SELECT id, source_path, target_note, resolved_path FROM links")
                .fetch_all(&self.pool)
                .await?;

        let mut updates: Vec<(i64, Option<String>)> = Vec::new();
        for row in link_rows {
            let id: i64 = row.get("id");
            let source_path: String = row.get("source_path");
            let target_note: String = row.get("target_note");
            let current_resolved: Option<String> = row.get("resolved_path");

            let new_resolved =
                compute_resolved_target(&source_path, &target_note, &exact_no_ext, &by_stem, &by_title);

            if new_resolved != current_resolved {
                updates.push((id, new_resolved));
            }
        }

        if updates.is_empty() {
            return Ok(());
        }

        let mut null_ids: Vec<i64> = Vec::new();
        let mut by_target: HashMap<String, Vec<i64>> = HashMap::new();
        for (id, resolved) in updates {
            match resolved {
                Some(t) => by_target.entry(t).or_default().push(id),
                None => null_ids.push(id),
            }
        }

        let mut tx = self.pool.begin().await?;
        for chunk in null_ids.chunks(500) {
            let ph = vec!["?"; chunk.len()].join(",");
            let sql = format!("UPDATE links SET resolved_path = NULL WHERE id IN ({ph})");
            let mut q = sqlx::query(&sql);
            for id in chunk {
                q = q.bind(*id);
            }
            q.execute(&mut *tx).await?;
        }
        for (target, ids) in by_target {
            for chunk in ids.chunks(500) {
                let ph = vec!["?"; chunk.len()].join(",");
                let sql = format!("UPDATE links SET resolved_path = ? WHERE id IN ({ph})");
                let mut q = sqlx::query(&sql).bind(&target);
                for id in chunk {
                    q = q.bind(*id);
                }
                q.execute(&mut *tx).await?;
            }
        }
        tx.commit().await?;
        Ok(())
    }

    /// Fast incremental link resolution for a single saved note: resolves its outgoing links
    /// plus any previously unresolved links targeting this note.
    pub async fn resolve_links_for_note(&self, note_path: &str, note_title: &str) -> NexusResult<()> {
        let note_rows = sqlx::query("SELECT path, title FROM notes")
            .fetch_all(&self.pool)
            .await?;
        let (exact_no_ext, by_stem, by_title) = build_resolution_maps(&note_rows);

        let no_ext = note_path.strip_suffix(".md").unwrap_or(note_path).to_lowercase();
        let stem = no_ext.rsplit('/').next().unwrap_or(&no_ext).to_string();
        let title_lower = note_title.to_lowercase();

        let link_rows = sqlx::query(
            "SELECT id, source_path, target_note, resolved_path FROM links WHERE source_path = ? OR resolved_path IS NULL",
        )
        .bind(note_path)
        .fetch_all(&self.pool)
        .await?;

        let mut updates: Vec<(i64, Option<String>)> = Vec::new();
        for row in link_rows {
            let id: i64 = row.get("id");
            let source_path: String = row.get("source_path");
            let target_note: String = row.get("target_note");
            let current_resolved: Option<String> = row.get("resolved_path");

            if source_path != note_path {
                let clean = target_note
                    .trim()
                    .replace('\\', "/")
                    .strip_suffix(".md")
                    .unwrap_or(target_note.trim())
                    .to_lowercase();
                if clean != no_ext && clean != stem && clean != title_lower {
                    continue;
                }
            }

            let new_resolved =
                compute_resolved_target(&source_path, &target_note, &exact_no_ext, &by_stem, &by_title);
            if new_resolved != current_resolved {
                updates.push((id, new_resolved));
            }
        }

        if updates.is_empty() {
            return Ok(());
        }

        let mut null_ids: Vec<i64> = Vec::new();
        let mut by_target: HashMap<String, Vec<i64>> = HashMap::new();
        for (id, resolved) in updates {
            match resolved {
                Some(t) => by_target.entry(t).or_default().push(id),
                None => null_ids.push(id),
            }
        }

        let mut tx = self.pool.begin().await?;
        for chunk in null_ids.chunks(500) {
            let ph = vec!["?"; chunk.len()].join(",");
            let sql = format!("UPDATE links SET resolved_path = NULL WHERE id IN ({ph})");
            let mut q = sqlx::query(&sql);
            for id in chunk {
                q = q.bind(*id);
            }
            q.execute(&mut *tx).await?;
        }
        for (target, ids) in by_target {
            for chunk in ids.chunks(500) {
                let ph = vec!["?"; chunk.len()].join(",");
                let sql = format!("UPDATE links SET resolved_path = ? WHERE id IN ({ph})");
                let mut q = sqlx::query(&sql).bind(&target);
                for id in chunk {
                    q = q.bind(*id);
                }
                q.execute(&mut *tx).await?;
            }
        }
        tx.commit().await?;
        Ok(())
    }

    pub async fn get_note_meta(&self, path: &str) -> NexusResult<Option<NoteMetaRow>> {
        let row = sqlx::query(
            "SELECT id, path, title, folder, content_hash, frontmatter_json, headings_json, block_ids_json, excerpt, tasks_json, file_mtime_ns, file_size, word_count, char_count, reading_time_minutes, created_at, updated_at FROM notes WHERE path = ?",
        )
        .bind(path)
        .fetch_optional(&self.pool)
        .await?;

        Ok(row.map(row_to_note_meta))
    }

    pub async fn list_all_notes_meta(&self) -> NexusResult<Vec<NoteMetaRow>> {
        let rows = sqlx::query(
            "SELECT id, path, title, folder, content_hash, frontmatter_json, headings_json, block_ids_json, excerpt, tasks_json, file_mtime_ns, file_size, word_count, char_count, reading_time_minutes, created_at, updated_at FROM notes ORDER BY path ASC",
        )
        .fetch_all(&self.pool)
        .await?;

        Ok(rows.into_iter().map(row_to_note_meta).collect())
    }

    pub async fn list_all_tags_map(&self) -> NexusResult<HashMap<String, Vec<String>>> {
        let rows = sqlx::query("SELECT note_path, tag FROM tags ORDER BY tag ASC")
            .fetch_all(&self.pool)
            .await?;
        let mut map: HashMap<String, Vec<String>> = HashMap::new();
        for r in rows {
            let np: String = r.get("note_path");
            let tg: String = r.get("tag");
            map.entry(np).or_default().push(tg);
        }
        Ok(map)
    }

    pub async fn get_outgoing_links(&self, path: &str) -> NexusResult<Vec<LinkInfo>> {
        let rows = sqlx::query(
            "SELECT source_path, target_raw, target_note, resolved_path, alias, heading, block_ref, is_embed, line_number, context_snippet FROM links WHERE source_path = ? ORDER BY line_number ASC",
        )
        .bind(path)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows.into_iter().map(row_to_link_info).collect())
    }

    pub async fn get_backlinks(&self, path: &str) -> NexusResult<Vec<LinkInfo>> {
        let rows = sqlx::query(
            "SELECT source_path, target_raw, target_note, resolved_path, alias, heading, block_ref, is_embed, line_number, context_snippet FROM links WHERE resolved_path = ? AND source_path != ? ORDER BY source_path ASC, line_number ASC",
        )
        .bind(path)
        .bind(path)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows.into_iter().map(row_to_link_info).collect())
    }

    pub async fn get_broken_links(&self) -> NexusResult<Vec<LinkInfo>> {
        let rows = sqlx::query(
            "SELECT source_path, target_raw, target_note, resolved_path, alias, heading, block_ref, is_embed, line_number, context_snippet FROM links WHERE resolved_path IS NULL AND is_embed = 0 ORDER BY source_path ASC, line_number ASC",
        )
        .fetch_all(&self.pool)
        .await?;
        Ok(rows.into_iter().map(row_to_link_info).collect())
    }

    pub async fn get_note_tags(&self, path: &str) -> NexusResult<Vec<String>> {
        let rows = sqlx::query("SELECT tag FROM tags WHERE note_path = ? ORDER BY tag ASC")
            .bind(path)
            .fetch_all(&self.pool)
            .await?;
        Ok(rows.into_iter().map(|r| r.get("tag")).collect())
    }

    pub async fn get_all_tags(&self) -> NexusResult<Vec<TagCount>> {
        let rows = sqlx::query(
            "SELECT tag, COUNT(DISTINCT note_path) AS cnt FROM tags GROUP BY tag ORDER BY cnt DESC, tag ASC",
        )
        .fetch_all(&self.pool)
        .await?;
        Ok(rows
            .into_iter()
            .map(|r| TagCount {
                tag: r.get("tag"),
                count: r.get("cnt"),
            })
            .collect())
    }

    pub async fn get_notes_by_tag(&self, tag: &str) -> NexusResult<Vec<String>> {
        let rows =
            sqlx::query("SELECT DISTINCT note_path FROM tags WHERE tag = ? ORDER BY note_path ASC")
                .bind(tag)
                .fetch_all(&self.pool)
                .await?;
        Ok(rows.into_iter().map(|r| r.get("note_path")).collect())
    }

    /// Record a version snapshot in SQLite, pruning beyond the 20 most recent versions per note.
    pub async fn record_note_version(
        &self,
        note_path: &str,
        content_hash: &str,
        content: &str,
        reason: &str,
    ) -> NexusResult<()> {
        let latest: Option<(String, String)> = sqlx::query_as(
            "SELECT content_hash, created_at FROM note_versions WHERE note_path = ? ORDER BY created_at DESC LIMIT 1",
        )
        .bind(note_path)
        .fetch_optional(&self.pool)
        .await?;

        if let Some((last_hash, last_ts)) = latest {
            if last_hash == content_hash {
                return Ok(());
            }
            if reason == "auto-save" {
                if let Ok(dt) = chrono::DateTime::parse_from_rfc3339(&last_ts) {
                    if Utc::now().signed_duration_since(dt.with_timezone(&Utc)).num_seconds() < 60 {
                        return Ok(());
                    }
                }
            }
        }

        let id = Uuid::new_v4().to_string();
        let created_at = Utc::now().to_rfc3339();
        sqlx::query(
            "INSERT INTO note_versions (id, note_path, content_hash, content, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(id)
        .bind(note_path)
        .bind(content_hash)
        .bind(content)
        .bind(reason)
        .bind(created_at)
        .execute(&self.pool)
        .await?;

        sqlx::query(
            "DELETE FROM note_versions WHERE note_path = ? AND id NOT IN (SELECT id FROM note_versions WHERE note_path = ? ORDER BY created_at DESC LIMIT 20)",
        )
        .bind(note_path)
        .bind(note_path)
        .execute(&self.pool)
        .await?;

        Ok(())
    }

    pub async fn list_note_versions(&self, note_path: &str) -> NexusResult<Vec<NoteVersionInfo>> {
        let rows = sqlx::query(
            "SELECT id, note_path, content_hash, reason, created_at FROM note_versions WHERE note_path = ? ORDER BY created_at DESC LIMIT 20",
        )
        .bind(note_path)
        .fetch_all(&self.pool)
        .await?;

        Ok(rows
            .into_iter()
            .map(|r| NoteVersionInfo {
                id: r.get("id"),
                note_path: r.get("note_path"),
                content_hash: r.get("content_hash"),
                reason: r.get("reason"),
                created_at: r.get("created_at"),
            })
            .collect())
    }

    pub async fn get_note_version_content(&self, version_id: &str) -> NexusResult<Option<(String, String)>> {
        let row: Option<(String, String)> =
            sqlx::query_as("SELECT note_path, content FROM note_versions WHERE id = ?")
                .bind(version_id)
                .fetch_optional(&self.pool)
                .await?;
        Ok(row)
    }

    pub async fn get_graph_data(
        &self,
        local_root: Option<&str>,
        depth: usize,
        hide_orphans: bool,
        include_unresolved: bool,
        tag_filter: Option<&str>,
        folder_filter: Option<&str>,
    ) -> NexusResult<GraphData> {
        let notes = self.list_all_notes_meta().await?;
        let tags_map = self.list_all_tags_map().await?;

        let link_rows = sqlx::query(
            "SELECT source_path, target_note, resolved_path, is_embed FROM links",
        )
        .fetch_all(&self.pool)
        .await?;

        let mut all_edges: Vec<GraphEdge> = Vec::new();
        let mut degree: HashMap<String, usize> = HashMap::new();
        let mut adj: HashMap<String, Vec<String>> = HashMap::new();
        let mut unresolved_nodes: HashMap<String, String> = HashMap::new();

        for r in link_rows {
            let source: String = r.get("source_path");
            let target_note: String = r.get("target_note");
            let resolved: Option<String> = r.get("resolved_path");
            let is_embed: i64 = r.get("is_embed");

            if let Some(target) = resolved {
                if source != target {
                    *degree.entry(source.clone()).or_insert(0) += 1;
                    *degree.entry(target.clone()).or_insert(0) += 1;
                    adj.entry(source.clone()).or_default().push(target.clone());
                    adj.entry(target.clone()).or_default().push(source.clone());
                    all_edges.push(GraphEdge {
                        source,
                        target,
                        is_embed: is_embed != 0,
                    });
                }
            } else if include_unresolved && is_embed == 0 && !target_note.is_empty() {
                let ghost_id = format!("unresolved::{target_note}");
                unresolved_nodes.insert(ghost_id.clone(), target_note);
                *degree.entry(source.clone()).or_insert(0) += 1;
                *degree.entry(ghost_id.clone()).or_insert(0) += 1;
                adj.entry(source.clone()).or_default().push(ghost_id.clone());
                adj.entry(ghost_id.clone()).or_default().push(source.clone());
                all_edges.push(GraphEdge {
                    source,
                    target: ghost_id,
                    is_embed: false,
                });
            }
        }

        let local_allowed: Option<HashSet<String>> = local_root.map(|root| {
            let mut visited = HashSet::new();
            let mut queue = VecDeque::new();
            visited.insert(root.to_string());
            queue.push_back((root.to_string(), 0usize));
            while let Some((curr, d)) = queue.pop_front() {
                if d >= depth {
                    continue;
                }
                if let Some(neighbors) = adj.get(&curr) {
                    for n in neighbors {
                        if visited.insert(n.clone()) {
                            queue.push_back((n.clone(), d + 1));
                        }
                    }
                }
            }
            visited
        });

        let mut nodes: Vec<GraphNode> = Vec::new();
        let mut kept_ids: HashSet<String> = HashSet::new();

        for n in notes {
            if let Some(allowed) = &local_allowed {
                if !allowed.contains(&n.path) {
                    continue;
                }
            }
            let n_tags = tags_map.get(&n.path).cloned().unwrap_or_default();
            if let Some(tf) = tag_filter.filter(|s| !s.is_empty()) {
                let needle = tf.trim_start_matches('#').to_lowercase();
                if !n_tags.iter().any(|t| t.to_lowercase() == needle) {
                    continue;
                }
            }
            if let Some(ff) = folder_filter.filter(|s| !s.is_empty()) {
                if !n.folder.eq_ignore_ascii_case(ff) && !n.path.starts_with(&format!("{ff}/")) {
                    continue;
                }
            }

            let deg = degree.get(&n.path).copied().unwrap_or(0);
            let is_orphan = deg == 0;
            if hide_orphans && is_orphan && local_root != Some(n.path.as_str()) {
                continue;
            }

            kept_ids.insert(n.path.clone());
            nodes.push(GraphNode {
                id: n.path.clone(),
                path: n.path,
                title: n.title,
                folder: n.folder,
                tags: n_tags,
                link_count: deg,
                is_orphan,
                is_unresolved: false,
            });
        }

        if include_unresolved {
            for (ghost_id, title) in unresolved_nodes {
                if let Some(allowed) = &local_allowed {
                    if !allowed.contains(&ghost_id) {
                        continue;
                    }
                }
                let deg = degree.get(&ghost_id).copied().unwrap_or(0);
                kept_ids.insert(ghost_id.clone());
                nodes.push(GraphNode {
                    id: ghost_id.clone(),
                    path: ghost_id,
                    title,
                    folder: String::new(),
                    tags: Vec::new(),
                    link_count: deg,
                    is_orphan: false,
                    is_unresolved: true,
                });
            }
        }

        let mut seen_edges = HashSet::new();
        let edges = all_edges
            .into_iter()
            .filter(|e| kept_ids.contains(&e.source) && kept_ids.contains(&e.target))
            .filter(|e| seen_edges.insert((e.source.clone(), e.target.clone(), e.is_embed)))
            .collect();

        Ok(GraphData { nodes, edges })
    }

    pub async fn list_bookmarks(&self) -> NexusResult<Vec<BookmarkItem>> {
        let rows = sqlx::query(
            "SELECT id, item_type, target, title, sort_order, created_at FROM bookmarks ORDER BY sort_order ASC, created_at ASC",
        )
        .fetch_all(&self.pool)
        .await?;
        Ok(rows
            .into_iter()
            .map(|r| BookmarkItem {
                id: r.get("id"),
                item_type: r.get("item_type"),
                target: r.get("target"),
                title: r.get("title"),
                sort_order: r.get("sort_order"),
                created_at: r.get("created_at"),
            })
            .collect())
    }

    pub async fn add_bookmark(
        &self,
        item_type: &str,
        target: &str,
        title: &str,
    ) -> NexusResult<BookmarkItem> {
        let existing: Option<(String, i64, String)> = sqlx::query_as(
            "SELECT id, sort_order, created_at FROM bookmarks WHERE item_type = ? AND target = ?",
        )
        .bind(item_type)
        .bind(target)
        .fetch_optional(&self.pool)
        .await?;

        if let Some((id, sort_order, created_at)) = existing {
            return Ok(BookmarkItem {
                id,
                item_type: item_type.to_string(),
                target: target.to_string(),
                title: title.to_string(),
                sort_order,
                created_at,
            });
        }

        let max_order: (i64,) =
            sqlx::query_as("SELECT COALESCE(MAX(sort_order), 0) FROM bookmarks")
                .fetch_one(&self.pool)
                .await?;
        let id = Uuid::new_v4().to_string();
        let created_at = Utc::now().to_rfc3339();
        let sort_order = max_order.0 + 1;

        sqlx::query(
            "INSERT INTO bookmarks (id, item_type, target, title, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(&id)
        .bind(item_type)
        .bind(target)
        .bind(title)
        .bind(sort_order)
        .bind(&created_at)
        .execute(&self.pool)
        .await?;

        Ok(BookmarkItem {
            id,
            item_type: item_type.to_string(),
            target: target.to_string(),
            title: title.to_string(),
            sort_order,
            created_at,
        })
    }

    pub async fn remove_bookmark(&self, id: &str) -> NexusResult<()> {
        sqlx::query("DELETE FROM bookmarks WHERE id = ?")
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn get_settings(&self) -> NexusResult<WorkspaceSettings> {
        let row: Option<(String,)> =
            sqlx::query_as("SELECT value_json FROM settings WHERE key = 'workspace'")
                .fetch_optional(&self.pool)
                .await?;

        match row {
            Some((json,)) => Ok(serde_json::from_str(&json).unwrap_or_default()),
            None => Ok(WorkspaceSettings::default()),
        }
    }

    pub async fn save_settings(&self, settings: &WorkspaceSettings) -> NexusResult<()> {
        let json = serde_json::to_string(settings)?;
        let now = Utc::now().to_rfc3339();
        sqlx::query(
            r#"
            INSERT INTO settings (key, value_json, updated_at) VALUES ('workspace', ?, ?)
            ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
            "#,
        )
        .bind(json)
        .bind(now)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn get_counts(&self) -> NexusResult<(i64, i64, i64, i64)> {
        let note_count: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM notes")
            .fetch_one(&self.pool)
            .await?;
        let tag_count: (i64,) = sqlx::query_as("SELECT COUNT(DISTINCT tag) FROM tags")
            .fetch_one(&self.pool)
            .await?;
        let link_count: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM links")
            .fetch_one(&self.pool)
            .await?;
        let unresolved_count: (i64,) =
            sqlx::query_as("SELECT COUNT(*) FROM links WHERE resolved_path IS NULL AND is_embed = 0")
                .fetch_one(&self.pool)
                .await?;
        Ok((
            note_count.0,
            tag_count.0,
            link_count.0,
            unresolved_count.0,
        ))
    }

    pub fn parse_headings_json(raw: &str) -> Vec<HeadingInfo> {
        serde_json::from_str(raw).unwrap_or_default()
    }

    pub fn parse_tasks_json(raw: &str) -> Vec<TaskItem> {
        serde_json::from_str(raw).unwrap_or_default()
    }

    pub async fn create_reminder(
        &self,
        title: &str,
        note_path: Option<&str>,
        due_at: &str,
        recurrence: &str,
    ) -> NexusResult<ReminderItem> {
        let id = Uuid::new_v4().to_string();
        let now = Utc::now().to_rfc3339();
        let rec = match recurrence {
            "daily" | "weekly" | "monthly" => recurrence,
            _ => "none",
        };
        sqlx::query(
            "INSERT INTO reminders (id, title, note_path, due_at, recurrence, completed, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)",
        )
        .bind(&id)
        .bind(title.trim())
        .bind(note_path)
        .bind(due_at)
        .bind(rec)
        .bind(&now)
        .bind(&now)
        .execute(&self.pool)
        .await?;

        Ok(ReminderItem {
            id,
            title: title.trim().to_string(),
            note_path: note_path.map(|s| s.to_string()),
            due_at: due_at.to_string(),
            recurrence: rec.to_string(),
            completed: false,
            created_at: now.clone(),
            updated_at: now,
        })
    }

    pub async fn list_reminders(&self, include_completed: bool) -> NexusResult<Vec<ReminderItem>> {
        let sql = if include_completed {
            "SELECT id, title, note_path, due_at, recurrence, completed, created_at, updated_at FROM reminders ORDER BY completed ASC, due_at ASC"
        } else {
            "SELECT id, title, note_path, due_at, recurrence, completed, created_at, updated_at FROM reminders WHERE completed = 0 ORDER BY due_at ASC"
        };
        let rows = sqlx::query(sql).fetch_all(&self.pool).await?;
        Ok(rows
            .into_iter()
            .map(|r| ReminderItem {
                id: r.get("id"),
                title: r.get("title"),
                note_path: r.get("note_path"),
                due_at: r.get("due_at"),
                recurrence: r.get("recurrence"),
                completed: r.get::<i64, _>("completed") != 0,
                created_at: r.get("created_at"),
                updated_at: r.get("updated_at"),
            })
            .collect())
    }

    pub async fn toggle_reminder(&self, id: &str) -> NexusResult<Option<ReminderItem>> {
        let row = sqlx::query(
            "SELECT id, title, note_path, due_at, recurrence, completed, created_at, updated_at FROM reminders WHERE id = ?",
        )
        .bind(id)
        .fetch_optional(&self.pool)
        .await?;
        let Some(r) = row else {
            return Ok(None);
        };
        let completed = r.get::<i64, _>("completed") == 0;
        let updated_at = Utc::now().to_rfc3339();
        sqlx::query("UPDATE reminders SET completed = ?, updated_at = ? WHERE id = ?")
            .bind(if completed { 1i64 } else { 0i64 })
            .bind(&updated_at)
            .bind(id)
            .execute(&self.pool)
            .await?;

        Ok(Some(ReminderItem {
            id: r.get("id"),
            title: r.get("title"),
            note_path: r.get("note_path"),
            due_at: r.get("due_at"),
            recurrence: r.get("recurrence"),
            completed,
            created_at: r.get("created_at"),
            updated_at,
        }))
    }

    pub async fn delete_reminder(&self, id: &str) -> NexusResult<()> {
        sqlx::query("DELETE FROM reminders WHERE id = ?")
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }
}

type ResolutionMaps = (
    HashMap<String, String>,
    HashMap<String, Vec<String>>,
    HashMap<String, Vec<String>>,
);

fn register_resolution_target(
    path: &str,
    title: &str,
    exact_no_ext: &mut HashMap<String, String>,
    by_stem: &mut HashMap<String, Vec<String>>,
    by_title: &mut HashMap<String, Vec<String>>,
) {
    let no_ext = path.strip_suffix(".md").unwrap_or(path).to_lowercase();
    let stem = no_ext.rsplit('/').next().unwrap_or(&no_ext).to_string();

    exact_no_ext.insert(no_ext, path.to_string());
    by_stem.entry(stem).or_default().push(path.to_string());
    by_title
        .entry(title.to_lowercase())
        .or_default()
        .push(path.to_string());
}

fn build_resolution_maps(note_rows: &[sqlx::sqlite::SqliteRow]) -> ResolutionMaps {
    let mut exact_no_ext: HashMap<String, String> = HashMap::with_capacity(note_rows.len());
    let mut by_stem: HashMap<String, Vec<String>> = HashMap::with_capacity(note_rows.len());
    let mut by_title: HashMap<String, Vec<String>> = HashMap::with_capacity(note_rows.len());

    for row in note_rows {
        let path: String = row.get("path");
        let title: String = row.get("title");
        register_resolution_target(&path, &title, &mut exact_no_ext, &mut by_stem, &mut by_title);
    }
    (exact_no_ext, by_stem, by_title)
}

fn compute_resolved_target(
    source_path: &str,
    target_note: &str,
    exact_no_ext: &HashMap<String, String>,
    by_stem: &HashMap<String, Vec<String>>,
    by_title: &HashMap<String, Vec<String>>,
) -> Option<String> {
    if target_note.is_empty() {
        return Some(source_path.to_string());
    }
    let clean = target_note
        .trim()
        .replace('\\', "/")
        .strip_suffix(".md")
        .unwrap_or(target_note.trim())
        .to_lowercase();

    if let Some(p) = exact_no_ext.get(&clean) {
        Some(p.clone())
    } else if let Some(candidates) = by_stem.get(&clean) {
        candidates.iter().min_by_key(|p| p.len()).cloned()
    } else if let Some(candidates) = by_title.get(&clean) {
        candidates.iter().min_by_key(|p| p.len()).cloned()
    } else {
        None
    }
}

fn row_to_note_meta(r: sqlx::sqlite::SqliteRow) -> NoteMetaRow {
    NoteMetaRow {
        id: r.get("id"),
        path: r.get("path"),
        title: r.get("title"),
        folder: r.get("folder"),
        content_hash: r.get("content_hash"),
        frontmatter_json: r.get("frontmatter_json"),
        headings_json: r.get("headings_json"),
        block_ids_json: r.get("block_ids_json"),
        excerpt: r.get("excerpt"),
        tasks_json: r.get("tasks_json"),
        file_mtime_ns: r.get("file_mtime_ns"),
        file_size: r.get("file_size"),
        word_count: r.get("word_count"),
        char_count: r.get("char_count"),
        reading_time_minutes: r.get("reading_time_minutes"),
        created_at: r.get("created_at"),
        updated_at: r.get("updated_at"),
    }
}

fn row_to_link_info(r: sqlx::sqlite::SqliteRow) -> LinkInfo {
    LinkInfo {
        source_path: r.get("source_path"),
        target_raw: r.get("target_raw"),
        target_note: r.get("target_note"),
        resolved_path: r.get("resolved_path"),
        alias: r.get("alias"),
        heading: r.get("heading"),
        block_ref: r.get("block_ref"),
        is_embed: r.get::<i64, _>("is_embed") != 0,
        line_number: r.get::<i64, _>("line_number") as usize,
        context_snippet: r.get("context_snippet"),
    }
}
