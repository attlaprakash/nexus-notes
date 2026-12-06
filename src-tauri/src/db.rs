use crate::error::NexusResult;
use crate::models::{
    BookmarkItem, GraphData, GraphEdge, GraphNode, HeadingInfo, LinkInfo, ParsedMarkdown,
    TagCount, WorkspaceSettings,
};
use chrono::Utc;
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions};
use sqlx::{Row, SqlitePool};
use std::collections::{HashMap, HashSet, VecDeque};
use std::path::Path;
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
    pub word_count: i64,
    pub char_count: i64,
    pub reading_time_minutes: i64,
    pub created_at: String,
    pub updated_at: String,
}

impl NexusDb {
    pub async fn connect(db_path: &Path) -> NexusResult<Self> {
        if let Some(parent) = db_path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let opts = SqliteConnectOptions::new()
            .filename(db_path)
            .create_if_missing(true)
            .journal_mode(SqliteJournalMode::Wal)
            .foreign_keys(true);

        let pool = SqlitePoolOptions::new()
            .max_connections(8)
            .connect_with(opts)
            .await?;

        sqlx::migrate!("./migrations").run(&pool).await?;
        Ok(Self { pool })
    }

    pub fn pool(&self) -> &SqlitePool {
        &self.pool
    }

    pub async fn upsert_note(
        &self,
        path: &str,
        title: &str,
        folder: &str,
        content_hash: &str,
        parsed: &ParsedMarkdown,
        created_at: &str,
        updated_at: &str,
    ) -> NexusResult<String> {
        let mut tx = self.pool.begin().await?;

        let existing_id: Option<(String,)> =
            sqlx::query_as("SELECT id FROM notes WHERE path = ?")
                .bind(path)
                .fetch_optional(&mut *tx)
                .await?;

        let id = existing_id
            .map(|r| r.0)
            .unwrap_or_else(|| Uuid::new_v4().to_string());

        let fm_json = serde_json::to_string(&parsed.frontmatter)?;
        let headings_json = serde_json::to_string(&parsed.headings)?;
        let block_ids_json = serde_json::to_string(&parsed.block_ids)?;

        sqlx::query(
            r#"
            INSERT INTO notes (
                id, path, title, folder, content_hash, frontmatter_json,
                headings_json, block_ids_json, word_count, char_count,
                reading_time_minutes, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(path) DO UPDATE SET
                title = excluded.title,
                folder = excluded.folder,
                content_hash = excluded.content_hash,
                frontmatter_json = excluded.frontmatter_json,
                headings_json = excluded.headings_json,
                block_ids_json = excluded.block_ids_json,
                word_count = excluded.word_count,
                char_count = excluded.char_count,
                reading_time_minutes = excluded.reading_time_minutes,
                updated_at = excluded.updated_at
            "#,
        )
        .bind(&id)
        .bind(path)
        .bind(title)
        .bind(folder)
        .bind(content_hash)
        .bind(&fm_json)
        .bind(&headings_json)
        .bind(&block_ids_json)
        .bind(parsed.word_count as i64)
        .bind(parsed.char_count as i64)
        .bind(parsed.reading_time_minutes as i64)
        .bind(created_at)
        .bind(updated_at)
        .execute(&mut *tx)
        .await?;

        sqlx::query("DELETE FROM links WHERE source_path = ?")
            .bind(path)
            .execute(&mut *tx)
            .await?;

        for link in &parsed.links {
            sqlx::query(
                r#"
                INSERT INTO links (
                    source_path, target_raw, target_note, resolved_path,
                    alias, heading, block_ref, is_embed, line_number, context_snippet
                ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)
                "#,
            )
            .bind(path)
            .bind(&link.target_raw)
            .bind(&link.target_note)
            .bind(&link.alias)
            .bind(&link.heading)
            .bind(&link.block_ref)
            .bind(if link.is_embed { 1i64 } else { 0i64 })
            .bind(link.line_number as i64)
            .bind(&link.context_snippet)
            .execute(&mut *tx)
            .await?;
        }

        sqlx::query("DELETE FROM tags WHERE note_path = ?")
            .bind(path)
            .execute(&mut *tx)
            .await?;

        for tag in &parsed.tags {
            sqlx::query("INSERT INTO tags (note_path, tag) VALUES (?, ?)")
                .bind(path)
                .bind(tag)
                .execute(&mut *tx)
                .await?;
        }

        tx.commit().await?;
        Ok(id)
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

    pub async fn delete_all_notes_not_in(&self, live_paths: &HashSet<String>) -> NexusResult<()> {
        let rows = sqlx::query("SELECT path FROM notes")
            .fetch_all(&self.pool)
            .await?;
        for row in rows {
            let path: String = row.get("path");
            if !live_paths.contains(&path) {
                self.delete_note(&path).await?;
            }
        }
        Ok(())
    }

    /// Re-resolve every link's `resolved_path` against all known notes in the database.
    pub async fn resolve_all_links(&self) -> NexusResult<()> {
        let note_rows = sqlx::query("SELECT path, title FROM notes")
            .fetch_all(&self.pool)
            .await?;

        let mut exact_no_ext: HashMap<String, String> = HashMap::new();
        let mut by_stem: HashMap<String, Vec<String>> = HashMap::new();
        let mut by_title: HashMap<String, Vec<String>> = HashMap::new();

        for row in &note_rows {
            let path: String = row.get("path");
            let title: String = row.get("title");
            let no_ext = path.strip_suffix(".md").unwrap_or(&path).to_lowercase();
            let stem = no_ext.rsplit('/').next().unwrap_or(&no_ext).to_string();

            exact_no_ext.insert(no_ext, path.clone());
            by_stem.entry(stem).or_default().push(path.clone());
            by_title
                .entry(title.to_lowercase())
                .or_default()
                .push(path.clone());
        }

        let link_rows = sqlx::query("SELECT id, source_path, target_note FROM links")
            .fetch_all(&self.pool)
            .await?;

        let mut tx = self.pool.begin().await?;
        for row in link_rows {
            let id: i64 = row.get("id");
            let source_path: String = row.get("source_path");
            let target_note: String = row.get("target_note");

            let resolved = if target_note.is_empty() {
                Some(source_path.clone())
            } else {
                let clean = target_note
                    .trim()
                    .replace('\\', "/")
                    .strip_suffix(".md")
                    .unwrap_or(target_note.trim())
                    .to_lowercase();

                if let Some(p) = exact_no_ext.get(&clean) {
                    Some(p.clone())
                } else if let Some(candidates) = by_stem.get(&clean) {
                    candidates
                        .iter()
                        .min_by_key(|p| p.len())
                        .cloned()
                } else if let Some(candidates) = by_title.get(&clean) {
                    candidates
                        .iter()
                        .min_by_key(|p| p.len())
                        .cloned()
                } else {
                    None
                }
            };

            sqlx::query("UPDATE links SET resolved_path = ? WHERE id = ?")
                .bind(resolved)
                .bind(id)
                .execute(&mut *tx)
                .await?;
        }
        tx.commit().await?;
        Ok(())
    }

    pub async fn get_note_meta(&self, path: &str) -> NexusResult<Option<NoteMetaRow>> {
        let row = sqlx::query(
            "SELECT id, path, title, folder, content_hash, frontmatter_json, headings_json, block_ids_json, word_count, char_count, reading_time_minutes, created_at, updated_at FROM notes WHERE path = ?",
        )
        .bind(path)
        .fetch_optional(&self.pool)
        .await?;

        Ok(row.map(|r| NoteMetaRow {
            id: r.get("id"),
            path: r.get("path"),
            title: r.get("title"),
            folder: r.get("folder"),
            content_hash: r.get("content_hash"),
            frontmatter_json: r.get("frontmatter_json"),
            headings_json: r.get("headings_json"),
            block_ids_json: r.get("block_ids_json"),
            word_count: r.get("word_count"),
            char_count: r.get("char_count"),
            reading_time_minutes: r.get("reading_time_minutes"),
            created_at: r.get("created_at"),
            updated_at: r.get("updated_at"),
        }))
    }

    pub async fn list_all_notes_meta(&self) -> NexusResult<Vec<NoteMetaRow>> {
        let rows = sqlx::query(
            "SELECT id, path, title, folder, content_hash, frontmatter_json, headings_json, block_ids_json, word_count, char_count, reading_time_minutes, created_at, updated_at FROM notes ORDER BY path ASC",
        )
        .fetch_all(&self.pool)
        .await?;

        Ok(rows
            .into_iter()
            .map(|r| NoteMetaRow {
                id: r.get("id"),
                path: r.get("path"),
                title: r.get("title"),
                folder: r.get("folder"),
                content_hash: r.get("content_hash"),
                frontmatter_json: r.get("frontmatter_json"),
                headings_json: r.get("headings_json"),
                block_ids_json: r.get("block_ids_json"),
                word_count: r.get("word_count"),
                char_count: r.get("char_count"),
                reading_time_minutes: r.get("reading_time_minutes"),
                created_at: r.get("created_at"),
                updated_at: r.get("updated_at"),
            })
            .collect())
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
        let rows = sqlx::query("SELECT DISTINCT note_path FROM tags WHERE tag = ? ORDER BY note_path ASC")
            .bind(tag)
            .fetch_all(&self.pool)
            .await?;
        Ok(rows.into_iter().map(|r| r.get("note_path")).collect())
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
        let tag_rows = sqlx::query("SELECT note_path, tag FROM tags")
            .fetch_all(&self.pool)
            .await?;
        let mut tags_map: HashMap<String, Vec<String>> = HashMap::new();
        for r in tag_rows {
            let np: String = r.get("note_path");
            let tg: String = r.get("tag");
            tags_map.entry(np).or_default().push(tg);
        }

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

        // Determine allowed node IDs if local graph is requested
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

        // Deduplicate edges between kept nodes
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
