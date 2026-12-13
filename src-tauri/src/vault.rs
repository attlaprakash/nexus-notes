use crate::db::{NexusDb, UpsertNoteItem};
use crate::error::{NexusError, NexusResult};
use crate::markdown::{
    parse_markdown, parse_markdown_opts, rewrite_links_for_rename, split_frontmatter,
};
use crate::models::{
    BackupNoteEntry, BackupPayload, BookmarkItem, CalendarEntry, DatabaseRecord, FileEntry,
    FolderDatabaseSummary, GraphData, IntegrityReport, LinkInfo, NoteDocument, NoteVersionInfo,
    ReminderItem, RenameResult, SearchHit, SearchQuery, SystemProfile, TagCount, UnlinkedMention,
    VaultStats, WorkspaceSettings,
};
use crate::search::{NexusSearch, SearchBatchItem};
use crate::security::{
    atomic_write, normalize_rel_path, resolve_normalized_vault_path, resolve_vault_path,
    to_rel_path, validate_attachment,
};
use base64::Engine;
use chrono::{DateTime, Local, Utc};
use notify::{EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};
use tauri::Emitter;
use tokio::sync::RwLock;
use tracing::{info, warn};
use uuid::Uuid;
use walkdir::WalkDir;

#[derive(Clone)]
pub struct VaultEngine {
    pub vault_root: PathBuf,
    pub db: NexusDb,
    pub search: Arc<NexusSearch>,
    io_lock: Arc<RwLock<()>>,
    recent_writes: Arc<Mutex<HashMap<String, Instant>>>,
    low_resource: bool,
}

impl VaultEngine {
    pub async fn open_or_init(vault_root: PathBuf) -> NexusResult<Self> {
        let (engine, needs_full_reindex) = Self::open_internal(vault_root).await?;
        if needs_full_reindex {
            engine.full_reindex().await?;
        } else {
            engine.incremental_sync().await?;
        }
        Ok(engine)
    }

    /// Fast startup path: returns immediately when DB + Tantivy exist, syncing changes in background.
    pub async fn open_or_init_fast(
        vault_root: PathBuf,
        app_handle: Option<tauri::AppHandle>,
    ) -> NexusResult<Self> {
        let (engine, needs_full_reindex) = Self::open_internal(vault_root).await?;
        if needs_full_reindex {
            engine.full_reindex().await?;
        } else {
            let bg = engine.clone();
            tauri::async_runtime::spawn(async move {
                if let Ok((updated, deleted)) = bg.incremental_sync_counts().await {
                    if updated > 0 || deleted > 0 {
                        if let Some(app) = app_handle {
                            let _ = app.emit("vault-changed", ());
                        }
                    }
                }
            });
        }
        Ok(engine)
    }

    async fn open_internal(vault_root: PathBuf) -> NexusResult<(Self, bool)> {
        fs::create_dir_all(&vault_root)?;
        let nexus_dir = vault_root.join(".nexus");
        fs::create_dir_all(&nexus_dir)?;

        let profile = detect_system_profile();
        let low_resource = profile.recommended_mode == "low-resource";

        let db_path = nexus_dir.join("nexus.db");
        let (db, recovered) = NexusDb::connect_with_recovery(&db_path, low_resource).await?;
        let settings = db.get_settings().await.unwrap_or_default();
        let effective_low = match settings.performance_mode.as_str() {
            "low-resource" => true,
            "balanced" => false,
            _ => low_resource,
        };

        let tantivy_dir = nexus_dir.join("tantivy_index");
        let tantivy_fresh = !tantivy_dir.join("meta.json").exists();
        let heap = if effective_low { 15_000_000 } else { 24_000_000 };
        let search = Arc::new(NexusSearch::open_with_budget(&tantivy_dir, heap)?);

        let engine = Self {
            vault_root,
            db,
            search,
            io_lock: Arc::new(RwLock::new(())),
            recent_writes: Arc::new(Mutex::new(HashMap::new())),
            low_resource: effective_low,
        };

        Ok((engine, recovered || tantivy_fresh))
    }

    fn mark_internal_write(&self, rel_path: &str) {
        if let Ok(mut map) = self.recent_writes.lock() {
            map.insert(rel_path.to_string(), Instant::now());
        }
    }

    fn was_recent_internal_write(&self, rel_path: &str) -> bool {
        if let Ok(mut map) = self.recent_writes.lock() {
            map.retain(|_, t| t.elapsed() < Duration::from_secs(2));
            if let Some(ts) = map.get(rel_path) {
                return ts.elapsed() < Duration::from_millis(1200);
            }
        }
        false
    }

    pub fn spawn_watcher(self: &Arc<Self>, app_handle: tauri::AppHandle) -> NexusResult<RecommendedWatcher> {
        let engine = Arc::clone(self);
        let root = self.vault_root.clone();
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<notify::Result<notify::Event>>();

        let mut watcher = notify::recommended_watcher(move |res| {
            let _ = tx.send(res);
        })
        .map_err(|e| NexusError::Watcher(e.to_string()))?;

        watcher
            .watch(&root, RecursiveMode::Recursive)
            .map_err(|e| NexusError::Watcher(e.to_string()))?;

        tauri::async_runtime::spawn(async move {
            while let Some(event_res) = rx.recv().await {
                let Ok(event) = event_res else { continue };
                match event.kind {
                    EventKind::Create(_) | EventKind::Modify(_) | EventKind::Remove(_) => {}
                    _ => continue,
                }

                let mut relevant = false;
                for path in &event.paths {
                    if path.components().any(|c| c.as_os_str() == ".nexus") {
                        continue;
                    }
                    if let Ok(rel) = to_rel_path(&engine.vault_root, path) {
                        if engine.was_recent_internal_write(&rel) {
                            continue;
                        }
                        relevant = true;
                        if path.is_file() && path.extension().and_then(|e| e.to_str()) == Some("md") {
                            let _ = engine.index_single_file(&rel, true).await;
                        } else if !path.exists() && rel.ends_with(".md") {
                            let _ = engine.db.delete_note(&rel).await;
                            let _ = engine.search.delete_note(&rel, true);
                            let _ = engine.db.resolve_all_links().await;
                        }
                    } else {
                        // Path may have just been deleted; trigger lightweight reindex
                        relevant = true;
                    }
                }

                if relevant {
                    let _ = app_handle.emit("vault-changed", ());
                }
            }
        });

        Ok(watcher)
    }

    pub async fn incremental_sync(&self) -> NexusResult<()> {
        let _ = self.incremental_sync_counts().await?;
        Ok(())
    }

    pub async fn incremental_sync_counts(&self) -> NexusResult<(usize, usize)> {
        let _guard = self.io_lock.write().await;
        let existing = self.db.list_note_fingerprints().await?;
        let mut live_paths = HashSet::with_capacity(existing.len());
        let mut to_index: Vec<(String, PathBuf, i64, i64, String, String, bool)> = Vec::new();

        for entry in WalkDir::new(&self.vault_root)
            .into_iter()
            .filter_entry(|e| {
                if e.depth() == 0 {
                    return true;
                }
                if e.file_type().is_symlink() {
                    return false;
                }
                let name = e.file_name().to_string_lossy();
                name != ".nexus" && !name.starts_with('.')
            })
        {
            let entry = match entry {
                Ok(e) => e,
                Err(e) => {
                    warn!("Walkdir skip: {e}");
                    continue;
                }
            };
            if !entry.file_type().is_file() {
                continue;
            }
            let path = entry.path();
            if path
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.eq_ignore_ascii_case("md"))
                != Some(true)
            {
                continue;
            }
            let Ok(rel) = to_rel_path(&self.vault_root, path) else {
                continue;
            };
            live_paths.insert(rel.clone());

            let Ok(meta) = entry.metadata() else {
                continue;
            };
            let mtime_ns = system_time_to_ns(meta.modified().unwrap_or_else(|_| SystemTime::now()));
            let fsize = meta.len() as i64;

            if let Some(fp) = existing.get(&rel) {
                if fp.file_mtime_ns == mtime_ns && fp.file_size == fsize {
                    continue;
                }
            }
            let created_at = format_system_time(meta.created().unwrap_or_else(|_| SystemTime::now()));
            let updated_at = format_system_time(meta.modified().unwrap_or_else(|_| SystemTime::now()));
            let is_new = !existing.contains_key(&rel);
            to_index.push((rel, path.to_path_buf(), mtime_ns, fsize, created_at, updated_at, is_new));
        }

        let deleted_count = self.db.delete_notes_not_in(&live_paths).await?;
        for rel in existing.keys() {
            if !live_paths.contains(rel) {
                let _ = self.search.delete_note(rel, false);
            }
        }

        let changed_count = to_index.len();
        if changed_count > 0 {
            self.index_paths_in_batches(to_index, false).await?;
        }

        if changed_count > 0 || deleted_count > 0 {
            self.db.resolve_all_links().await?;
            self.search.commit()?;
        }

        info!(
            "Incremental sync complete: {} live notes ({} updated, {} removed)",
            live_paths.len(),
            changed_count,
            deleted_count
        );
        Ok((changed_count, deleted_count))
    }

    pub async fn full_reindex(&self) -> NexusResult<()> {
        let _guard = self.io_lock.write().await;
        let mut live_paths = HashSet::new();
        self.search.clear_and_commit()?;
        let mut to_index: Vec<(String, PathBuf, i64, i64, String, String, bool)> = Vec::new();

        for entry in WalkDir::new(&self.vault_root)
            .into_iter()
            .filter_entry(|e| {
                if e.depth() == 0 {
                    return true;
                }
                if e.file_type().is_symlink() {
                    return false;
                }
                let name = e.file_name().to_string_lossy();
                name != ".nexus" && !name.starts_with('.')
            })
        {
            let entry = match entry {
                Ok(e) => e,
                Err(e) => {
                    warn!("Walkdir skip: {e}");
                    continue;
                }
            };
            if !entry.file_type().is_file() {
                continue;
            }
            let path = entry.path();
            if path
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.eq_ignore_ascii_case("md"))
                != Some(true)
            {
                continue;
            }
            if let Ok(rel) = to_rel_path(&self.vault_root, path) {
                live_paths.insert(rel.clone());
                if let Ok(meta) = entry.metadata() {
                    let mtime_ns =
                        system_time_to_ns(meta.modified().unwrap_or_else(|_| SystemTime::now()));
                    let fsize = meta.len() as i64;
                    let created_at =
                        format_system_time(meta.created().unwrap_or_else(|_| SystemTime::now()));
                    let updated_at =
                        format_system_time(meta.modified().unwrap_or_else(|_| SystemTime::now()));
                    to_index.push((
                        rel,
                        path.to_path_buf(),
                        mtime_ns,
                        fsize,
                        created_at,
                        updated_at,
                        true,
                    ));
                }
            }
        }

        self.db.delete_notes_not_in(&live_paths).await?;
        self.index_paths_in_batches(to_index, true).await?;
        self.db.resolve_all_links().await?;
        self.search.commit()?;
        info!("Full vault reindex complete: {} markdown notes", live_paths.len());
        Ok(())
    }

    async fn index_paths_in_batches(
        &self,
        items: Vec<(String, PathBuf, i64, i64, String, String, bool)>,
        all_new: bool,
    ) -> NexusResult<()> {
        let batch_size = if self.low_resource { 150 } else { 300 };
        for chunk in items.chunks(batch_size) {
            let chunk_owned = chunk.to_vec();
            let parsed_batch = tokio::task::spawn_blocking(move || {
                let mut out = Vec::with_capacity(chunk_owned.len());
                for (rel, abs, mtime_ns, fsize, created_at, updated_at, is_new) in chunk_owned {
                    let Ok(content) = fs::read_to_string(&abs) else {
                        continue;
                    };
                    let parsed = parse_markdown_opts(&content, false);
                    let default_title = Path::new(&rel)
                        .file_stem()
                        .and_then(|s| s.to_str())
                        .unwrap_or(&rel)
                        .to_string();
                    let title = parsed.title_override.clone().unwrap_or(default_title);
                    let folder = Path::new(&rel)
                        .parent()
                        .and_then(|p| p.to_str())
                        .unwrap_or("")
                        .replace('\\', "/");
                    let content_hash = sha256_hex(content.as_bytes());
                    out.push((
                        UpsertNoteItem {
                            path: rel,
                            title,
                            folder,
                            content_hash,
                            parsed,
                            file_mtime_ns: mtime_ns,
                            file_size: fsize,
                            created_at,
                            updated_at,
                        },
                        all_new || is_new,
                    ));
                }
                out
            })
            .await
            .map_err(|e| NexusError::InvalidInput(format!("Indexer task panicked: {e}")))?;

            let upsert_items: Vec<UpsertNoteItem> =
                parsed_batch.iter().map(|(u, _)| u.clone()).collect();
            self.db.upsert_notes_batch(&upsert_items).await?;

            let search_items: Vec<SearchBatchItem<'_>> = parsed_batch
                .iter()
                .map(|(u, is_new)| SearchBatchItem {
                    path: &u.path,
                    title: &u.title,
                    body: &u.parsed.plain_text,
                    tags: &u.parsed.tags,
                    folder: &u.folder,
                    is_new: *is_new,
                })
                .collect();
            self.search.index_notes_batch(&search_items)?;
        }
        Ok(())
    }

    async fn index_single_file(&self, rel_path: &str, commit_search: bool) -> NexusResult<()> {
        let _guard = self.io_lock.write().await;
        let title = self.index_single_file_locked(rel_path, commit_search).await?;
        self.db.resolve_links_for_note(rel_path, &title).await?;
        Ok(())
    }

    async fn index_single_file_locked(&self, rel_path: &str, commit_search: bool) -> NexusResult<String> {
        let abs = resolve_vault_path(&self.vault_root, rel_path)?;
        if !abs.exists() || !abs.is_file() {
            return Err(NexusError::NotFound(rel_path.to_string()));
        }

        let content = fs::read_to_string(&abs)?;
        let meta = fs::metadata(&abs)?;
        let mtime_ns = system_time_to_ns(meta.modified().unwrap_or_else(|_| SystemTime::now()));
        let fsize = meta.len() as i64;
        let created_at = format_system_time(meta.created().unwrap_or_else(|_| SystemTime::now()));
        let updated_at = format_system_time(meta.modified().unwrap_or_else(|_| SystemTime::now()));

        let parsed = parse_markdown_opts(&content, false);
        let default_title = Path::new(rel_path)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or(rel_path)
            .to_string();
        let title = parsed.title_override.clone().unwrap_or(default_title);
        let folder = Path::new(rel_path)
            .parent()
            .and_then(|p| p.to_str())
            .unwrap_or("")
            .replace('\\', "/");

        let hash = sha256_hex(content.as_bytes());
        let item = UpsertNoteItem {
            path: rel_path.to_string(),
            title: title.clone(),
            folder: folder.clone(),
            content_hash: hash,
            parsed: parsed.clone(),
            file_mtime_ns: mtime_ns,
            file_size: fsize,
            created_at,
            updated_at,
        };
        self.db.upsert_note(&item).await?;
        self.search.index_note(
            rel_path,
            &title,
            &parsed.plain_text,
            &parsed.tags,
            &folder,
            commit_search,
        )?;

        Ok(title)
    }

    pub fn list_file_tree(&self, sort_order: &str) -> NexusResult<Vec<FileEntry>> {
        let mut entries = self.read_dir_recursive(&self.vault_root, "")?;
        sort_entries(&mut entries, sort_order);
        Ok(entries)
    }

    fn read_dir_recursive(&self, abs_dir: &Path, rel_prefix: &str) -> NexusResult<Vec<FileEntry>> {
        let mut items = Vec::new();
        let rd = fs::read_dir(abs_dir)?;
        for entry_res in rd {
            let entry = entry_res?;
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with('.') {
                continue;
            }
            let abs_path = entry.path();
            let sym_meta = fs::symlink_metadata(&abs_path)?;
            if sym_meta.file_type().is_symlink() {
                continue;
            }
            let meta = sym_meta;
            let rel_path = if rel_prefix.is_empty() {
                name.clone()
            } else {
                format!("{rel_prefix}/{name}")
            };

            let is_dir = meta.is_dir();
            let children = if is_dir {
                self.read_dir_recursive(&abs_path, &rel_path)?
            } else {
                Vec::new()
            };

            let extension = if is_dir {
                None
            } else {
                abs_path
                    .extension()
                    .and_then(|e| e.to_str())
                    .map(|s| s.to_lowercase())
            };

            items.push(FileEntry {
                id: rel_path.clone(),
                name,
                path: rel_path,
                is_dir,
                extension,
                size: if is_dir { 0 } else { meta.len() },
                created_at: format_system_time(meta.created().unwrap_or_else(|_| SystemTime::now())),
                updated_at: format_system_time(meta.modified().unwrap_or_else(|_| SystemTime::now())),
                children,
            });
        }
        Ok(items)
    }

    pub async fn read_note(&self, rel_path: &str) -> NexusResult<NoteDocument> {
        let norm = normalize_rel_path(rel_path)?;
        let abs = resolve_vault_path(&self.vault_root, &norm)?;
        if !abs.exists() {
            return Err(NexusError::NotFound(norm));
        }
        let content = fs::read_to_string(&abs)?;
        let meta = fs::metadata(&abs)?;
        let created_at = format_system_time(meta.created().unwrap_or_else(|_| SystemTime::now()));
        let updated_at = format_system_time(meta.modified().unwrap_or_else(|_| SystemTime::now()));

        // Ensure indexed if file was never seen
        if self.db.get_note_meta(&norm).await?.is_none() {
            self.index_single_file(&norm, true).await?;
        }

        let parsed = parse_markdown(&content);
        let db_meta = self.db.get_note_meta(&norm).await?;
        let id = db_meta
            .as_ref()
            .map(|m| m.id.clone())
            .unwrap_or_else(|| Uuid::new_v4().to_string());
        let default_title = Path::new(&norm)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or(&norm)
            .to_string();
        let title = parsed.title_override.clone().unwrap_or(default_title);
        let folder = Path::new(&norm)
            .parent()
            .and_then(|p| p.to_str())
            .unwrap_or("")
            .replace('\\', "/");

        let outgoing_links = self.db.get_outgoing_links(&norm).await?;
        let backlinks = self.db.get_backlinks(&norm).await?;
        let unlinked_mentions = if self.low_resource {
            Vec::new()
        } else {
            self.find_unlinked_mentions(&norm, &title, &backlinks).await?
        };
        let content_hash = sha256_hex(content.as_bytes());

        Ok(NoteDocument {
            id,
            path: norm,
            title,
            folder,
            content,
            content_hash,
            html_preview: parsed.html_preview,
            frontmatter: parsed.frontmatter,
            headings: parsed.headings,
            outgoing_links,
            backlinks,
            unlinked_mentions,
            tags: parsed.tags,
            block_ids: parsed.block_ids,
            word_count: parsed.word_count,
            char_count: parsed.char_count,
            reading_time_minutes: parsed.reading_time_minutes,
            created_at,
            updated_at,
        })
    }

    async fn find_unlinked_mentions(
        &self,
        target_path: &str,
        target_title: &str,
        existing_backlinks: &[LinkInfo],
    ) -> NexusResult<Vec<UnlinkedMention>> {
        let needle = target_title.trim();
        if needle.len() < 3 {
            return Ok(Vec::new());
        }
        let stem = Path::new(target_path)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or(needle);
        let linked_sources: HashSet<&str> = existing_backlinks
            .iter()
            .map(|l| l.source_path.as_str())
            .collect();

        // Query Tantivy inverted index first so we never scan the entire vault on disk
        let candidate_paths = self.search.find_candidate_paths(needle, 30).unwrap_or_default();
        let needle_lower = needle.to_lowercase();
        let stem_lower = stem.to_lowercase();
        let mut mentions = Vec::new();

        for cand_path in candidate_paths {
            if cand_path == target_path || linked_sources.contains(cand_path.as_str()) {
                continue;
            }
            let Ok(abs) = resolve_normalized_vault_path(&self.vault_root, &cand_path) else {
                continue;
            };
            let Ok(content) = fs::read_to_string(abs) else {
                continue;
            };
            let cand_title = Path::new(&cand_path)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or(&cand_path)
                .to_string();
            for (idx, line) in content.lines().enumerate() {
                let lower = line.to_lowercase();
                if (lower.contains(&needle_lower) || lower.contains(&stem_lower))
                    && !line.contains("[[")
                {
                    mentions.push(UnlinkedMention {
                        source_path: cand_path.clone(),
                        source_title: cand_title,
                        line_number: idx + 1,
                        context_snippet: line.trim().chars().take(160).collect(),
                    });
                    break;
                }
            }
            if mentions.len() >= 15 {
                break;
            }
        }

        Ok(mentions)
    }

    pub async fn create_note(&self, rel_path: &str, content: &str) -> NexusResult<NoteDocument> {
        let mut norm = normalize_rel_path(rel_path)?;
        if !norm.to_lowercase().ends_with(".md") {
            norm.push_str(".md");
        }
        let abs = resolve_vault_path(&self.vault_root, &norm)?;
        if abs.exists() {
            return Err(NexusError::AlreadyExists(norm));
        }

        {
            let _guard = self.io_lock.write().await;
            self.mark_internal_write(&norm);
            atomic_write(&abs, content.as_bytes())?;
            let title = self.index_single_file_locked(&norm, true).await?;
            self.db.resolve_links_for_note(&norm, &title).await?;
            let hash = sha256_hex(content.as_bytes());
            let _ = self.db.record_note_version(&norm, &hash, content, "created").await;
        }
        self.read_note(&norm).await
    }

    pub async fn save_note(&self, rel_path: &str, content: &str) -> NexusResult<NoteDocument> {
        self.save_note_checked(rel_path, content, None, true).await
    }

    pub async fn save_note_checked(
        &self,
        rel_path: &str,
        content: &str,
        expected_hash: Option<&str>,
        force: bool,
    ) -> NexusResult<NoteDocument> {
        let norm = normalize_rel_path(rel_path)?;
        let abs = resolve_vault_path(&self.vault_root, &norm)?;
        {
            let _guard = self.io_lock.write().await;
            if abs.exists() {
                if let Ok(disk_content) = fs::read_to_string(&abs) {
                    let disk_hash = sha256_hex(disk_content.as_bytes());
                    if let Some(exp) = expected_hash {
                        if !force && disk_hash != exp {
                            let _ = self
                                .db
                                .record_note_version(&norm, &disk_hash, &disk_content, "external-conflict")
                                .await;
                            return Err(NexusError::Conflict {
                                path: norm,
                                disk_hash,
                                disk_content,
                            });
                        }
                    }
                    let _ = self
                        .db
                        .record_note_version(&norm, &disk_hash, &disk_content, "auto-save")
                        .await;
                }
            }
            self.mark_internal_write(&norm);
            atomic_write(&abs, content.as_bytes())?;
            let title = self.index_single_file_locked(&norm, true).await?;
            self.db.resolve_links_for_note(&norm, &title).await?;
        }
        self.read_note(&norm).await
    }

    pub async fn list_note_versions(&self, rel_path: &str) -> NexusResult<Vec<NoteVersionInfo>> {
        let norm = normalize_rel_path(rel_path)?;
        self.db.list_note_versions(&norm).await
    }

    pub async fn restore_note_version(&self, version_id: &str) -> NexusResult<NoteDocument> {
        let Some((note_path, content)) = self.db.get_note_version_content(version_id).await? else {
            return Err(NexusError::NotFound(format!("Version {version_id}")));
        };
        self.save_note_checked(&note_path, &content, None, true).await
    }

    pub async fn create_folder(&self, rel_path: &str) -> NexusResult<()> {
        let norm = normalize_rel_path(rel_path)?;
        let abs = resolve_vault_path(&self.vault_root, &norm)?;
        if abs.exists() {
            return Err(NexusError::AlreadyExists(norm));
        }
        fs::create_dir_all(&abs)?;
        Ok(())
    }

    pub async fn rename_or_move(&self, old_rel: &str, new_rel: &str) -> NexusResult<RenameResult> {
        let old_norm = normalize_rel_path(old_rel)?;
        let mut new_norm = normalize_rel_path(new_rel)?;

        let old_abs = resolve_vault_path(&self.vault_root, &old_norm)?;
        if !old_abs.exists() {
            return Err(NexusError::NotFound(old_norm));
        }

        if old_abs.is_file() && old_norm.ends_with(".md") && !new_norm.to_lowercase().ends_with(".md") {
            new_norm.push_str(".md");
        }
        if old_abs.is_file() && old_norm.ends_with(".canvas") && !new_norm.to_lowercase().ends_with(".canvas") {
            new_norm.push_str(".canvas");
        }

        let new_abs = resolve_vault_path(&self.vault_root, &new_norm)?;
        if new_abs.exists() {
            return Err(NexusError::AlreadyExists(new_norm));
        }
        if let Some(parent) = new_abs.parent() {
            fs::create_dir_all(parent)?;
        }

        let mut updated_notes = Vec::new();
        {
            let _guard = self.io_lock.write().await;
            let is_dir = old_abs.is_dir();

            // Collect affected markdown paths if directory
            let mut moved_md_pairs: Vec<(String, String)> = Vec::new();
            if is_dir {
                for entry in WalkDir::new(&old_abs).into_iter().filter_map(Result::ok) {
                    if entry.file_type().is_file()
                        && entry.path().extension().and_then(|e| e.to_str()) == Some("md")
                    {
                        if let Ok(rel) = to_rel_path(&self.vault_root, entry.path()) {
                            let suffix = rel.strip_prefix(&format!("{old_norm}/")).unwrap_or(&rel);
                            moved_md_pairs.push((rel.clone(), format!("{new_norm}/{suffix}")));
                        }
                    }
                }
            } else if old_norm.ends_with(".md") {
                moved_md_pairs.push((old_norm.clone(), new_norm.clone()));
            }

            self.mark_internal_write(&old_norm);
            self.mark_internal_write(&new_norm);
            fs::rename(&old_abs, &new_abs)?;

            // Remove old DB & search records for moved notes
            for (old_p, _) in &moved_md_pairs {
                self.db.delete_note(old_p).await?;
                self.search.delete_note(old_p, false)?;
            }

            // Index moved notes at new paths
            for (_, new_p) in &moved_md_pairs {
                self.mark_internal_write(new_p);
                self.index_single_file_locked(new_p, false).await?;
            }

            // Rewrite wikilinks across all markdown notes in vault
            if !moved_md_pairs.is_empty() {
                let all_notes = self.db.list_all_notes_meta().await?;
                for note_meta in all_notes {
                    let Ok(note_abs) = resolve_vault_path(&self.vault_root, &note_meta.path) else {
                        continue;
                    };
                    let Ok(mut content) = fs::read_to_string(&note_abs) else {
                        continue;
                    };
                    let mut note_changed = false;
                    for (old_p, new_p) in &moved_md_pairs {
                        let (rewritten, ch) = rewrite_links_for_rename(&content, old_p, new_p);
                        if ch {
                            content = rewritten;
                            note_changed = true;
                        }
                    }
                    if note_changed {
                        self.mark_internal_write(&note_meta.path);
                        atomic_write(&note_abs, content.as_bytes())?;
                        self.index_single_file_locked(&note_meta.path, false).await?;
                        updated_notes.push(note_meta.path);
                    }
                }
            }

            // Update bookmarks pointing to old path(s)
            let bookmarks = self.db.list_bookmarks().await?;
            for bm in bookmarks {
                if bm.target == old_norm {
                    let new_title = Path::new(&new_norm)
                        .file_stem()
                        .and_then(|s| s.to_str())
                        .unwrap_or(&new_norm);
                    sqlx::query("UPDATE bookmarks SET target = ?, title = ? WHERE id = ?")
                        .bind(&new_norm)
                        .bind(new_title)
                        .bind(&bm.id)
                        .execute(self.db.pool())
                        .await?;
                }
            }

            self.db.resolve_all_links().await?;
            self.search.commit()?;
        }

        Ok(RenameResult {
            old_path: old_norm,
            new_path: new_norm,
            updated_notes,
        })
    }

    pub async fn delete_item(&self, rel_path: &str) -> NexusResult<()> {
        let norm = normalize_rel_path(rel_path)?;
        let abs = resolve_vault_path(&self.vault_root, &norm)?;
        if !abs.exists() {
            return Err(NexusError::NotFound(norm));
        }

        let _guard = self.io_lock.write().await;
        self.mark_internal_write(&norm);

        if abs.is_dir() {
            let mut to_remove = Vec::new();
            for entry in WalkDir::new(&abs).into_iter().filter_map(Result::ok) {
                if entry.file_type().is_file() {
                    if let Ok(rel) = to_rel_path(&self.vault_root, entry.path()) {
                        to_remove.push(rel);
                    }
                }
            }
            fs::remove_dir_all(&abs)?;
            for rel in to_remove {
                self.db.delete_note(&rel).await?;
                self.search.delete_note(&rel, false)?;
            }
        } else {
            fs::remove_file(&abs)?;
            if norm.ends_with(".md") {
                self.db.delete_note(&norm).await?;
                self.search.delete_note(&norm, false)?;
            }
        }

        sqlx::query("DELETE FROM bookmarks WHERE target = ? OR target LIKE ?")
            .bind(&norm)
            .bind(format!("{norm}/%"))
            .execute(self.db.pool())
            .await?;

        self.db.resolve_all_links().await?;
        self.search.commit()?;
        Ok(())
    }

    pub async fn duplicate_note(&self, rel_path: &str) -> NexusResult<NoteDocument> {
        let norm = normalize_rel_path(rel_path)?;
        let abs = resolve_vault_path(&self.vault_root, &norm)?;
        if !abs.exists() || !abs.is_file() {
            return Err(NexusError::NotFound(norm));
        }
        let content = fs::read_to_string(&abs)?;
        let stem = norm.strip_suffix(".md").unwrap_or(&norm);
        let mut idx = 1usize;
        let candidate = loop {
            let suffix = if idx == 1 {
                format!("{stem} Copy.md")
            } else {
                format!("{stem} Copy {idx}.md")
            };
            let cand_abs = resolve_vault_path(&self.vault_root, &suffix)?;
            if !cand_abs.exists() {
                break suffix;
            }
            idx += 1;
        };
        self.create_note(&candidate, &content).await
    }

    pub async fn toggle_task_checkbox(&self, rel_path: &str, task_index: usize) -> NexusResult<NoteDocument> {
        let norm = normalize_rel_path(rel_path)?;
        let abs = resolve_vault_path(&self.vault_root, &norm)?;
        if !abs.exists() {
            return Err(NexusError::NotFound(norm));
        }
        let content = fs::read_to_string(&abs)?;
        let mut seen = 0usize;
        let mut new_lines = Vec::new();
        let mut in_fence = false;

        for line in content.split_inclusive('\n') {
            let trimmed = line.trim_start();
            if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
                in_fence = !in_fence;
                new_lines.push(line.to_string());
                continue;
            }
            if !in_fence {
                if let Some(pos) = find_task_marker(line) {
                    if seen == task_index {
                        let mut updated = line.to_string();
                        let curr = updated.as_bytes()[pos];
                        let next = if curr == b' ' { "x" } else { " " };
                        updated.replace_range(pos..pos + 1, next);
                        new_lines.push(updated);
                        seen += 1;
                        continue;
                    }
                    seen += 1;
                }
            }
            new_lines.push(line.to_string());
        }

        self.save_note(&norm, &new_lines.concat()).await
    }

    pub async fn update_frontmatter(
        &self,
        rel_path: &str,
        frontmatter: serde_json::Value,
    ) -> NexusResult<NoteDocument> {
        let norm = normalize_rel_path(rel_path)?;
        let abs = resolve_vault_path(&self.vault_root, &norm)?;
        if !abs.exists() {
            return Err(NexusError::NotFound(norm));
        }
        let content = fs::read_to_string(&abs)?;
        let (_, _, body, _) = split_frontmatter(&content);
        let obj = frontmatter.as_object();
        let new_content = match obj {
            Some(map) if !map.is_empty() => {
                let yaml = serde_yaml::to_string(&frontmatter)?;
                let yaml_clean = yaml.strip_prefix("---\n").unwrap_or(&yaml).trim_end();
                format!("---\n{yaml_clean}\n---\n{}", body.trim_start_matches('\n'))
            }
            _ => body.to_string(),
        };
        self.save_note(&norm, &new_content).await
    }

    pub async fn open_or_create_daily_note(
        &self,
        folder: &str,
        date_format: &str,
        template_path: Option<&str>,
    ) -> NexusResult<NoteDocument> {
        let now = Local::now();
        let chrono_fmt = translate_date_format(date_format);
        let date_str = now.format(&chrono_fmt).to_string();
        let clean_folder = folder.trim().trim_matches('/');
        let rel_path = if clean_folder.is_empty() {
            format!("{date_str}.md")
        } else {
            format!("{clean_folder}/{date_str}.md")
        };

        if let Ok(abs) = resolve_vault_path(&self.vault_root, &rel_path) {
            if abs.exists() {
                return self.read_note(&rel_path).await;
            }
        }

        let initial_content = if let Some(tpl) = template_path.filter(|s| !s.trim().is_empty()) {
            self.render_template(tpl, &date_str)
                .unwrap_or_else(|_| format!("# {date_str}\n\n"))
        } else {
            format!("---\ndate: {date_str}\ntags: [daily]\n---\n\n# {date_str}\n\n## Tasks\n- [ ] \n\n## Notes\n\n")
        };

        self.create_note(&rel_path, &initial_content).await
    }

    pub fn list_templates(&self, templates_folder: &str) -> NexusResult<Vec<String>> {
        let clean = templates_folder.trim().trim_matches('/');
        if clean.is_empty() {
            return Ok(Vec::new());
        }
        let Ok(abs) = resolve_vault_path(&self.vault_root, clean) else {
            return Ok(Vec::new());
        };
        if !abs.exists() || !abs.is_dir() {
            return Ok(Vec::new());
        }
        let mut results = Vec::new();
        for entry in WalkDir::new(abs).into_iter().filter_map(Result::ok) {
            if entry.file_type().is_file()
                && entry.path().extension().and_then(|e| e.to_str()) == Some("md")
            {
                if let Ok(rel) = to_rel_path(&self.vault_root, entry.path()) {
                    results.push(rel);
                }
            }
        }
        results.sort();
        Ok(results)
    }

    pub fn render_template(&self, template_rel: &str, title: &str) -> NexusResult<String> {
        let abs = resolve_vault_path(&self.vault_root, template_rel)?;
        if !abs.exists() {
            return Err(NexusError::NotFound(template_rel.to_string()));
        }
        let raw = fs::read_to_string(abs)?;
        let now = Local::now();
        let date_str = now.format("%Y-%m-%d").to_string();
        let time_str = now.format("%H:%M").to_string();
        let rendered = raw
            .replace("{{date}}", &date_str)
            .replace("{{time}}", &time_str)
            .replace("{{title}}", title);
        Ok(rendered)
    }

    pub fn read_canvas(&self, rel_path: &str) -> NexusResult<String> {
        let norm = normalize_rel_path(rel_path)?;
        let abs = resolve_vault_path(&self.vault_root, &norm)?;
        if !abs.exists() {
            return Err(NexusError::NotFound(norm));
        }
        Ok(fs::read_to_string(abs)?)
    }

    pub fn save_canvas(&self, rel_path: &str, json_content: &str) -> NexusResult<()> {
        let mut norm = normalize_rel_path(rel_path)?;
        if !norm.to_lowercase().ends_with(".canvas") {
            norm.push_str(".canvas");
        }
        // Validate JSON
        let _: serde_json::Value = serde_json::from_str(json_content)?;
        let abs = resolve_vault_path(&self.vault_root, &norm)?;
        self.mark_internal_write(&norm);
        atomic_write(&abs, json_content.as_bytes())
    }

    pub fn save_attachment_base64(
        &self,
        attachments_folder: &str,
        filename: &str,
        data_base64: &str,
    ) -> NexusResult<String> {
        let safe_name = Path::new(filename)
            .file_name()
            .and_then(|s| s.to_str())
            .ok_or_else(|| NexusError::InvalidInput("Invalid filename".into()))?;
        let clean_folder = attachments_folder.trim().trim_matches('/');
        let rel = if clean_folder.is_empty() {
            safe_name.to_string()
        } else {
            format!("{clean_folder}/{safe_name}")
        };
        let abs = resolve_vault_path(&self.vault_root, &rel)?;
        let payload = data_base64
            .split_once(',')
            .map(|(_, b)| b)
            .unwrap_or(data_base64);
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(payload)
            .map_err(|e| NexusError::InvalidInput(format!("Invalid base64 data: {e}")))?;
        let max_bytes = if self.low_resource {
            5 * 1024 * 1024
        } else {
            25 * 1024 * 1024
        };
        validate_attachment(safe_name, bytes.len(), max_bytes)?;
        self.mark_internal_write(&rel);
        atomic_write(&abs, &bytes)?;
        Ok(rel)
    }

    pub fn read_attachment_data_url(&self, rel_path: &str) -> NexusResult<String> {
        let norm = normalize_rel_path(rel_path)?;
        let abs = resolve_vault_path(&self.vault_root, &norm)?;
        if !abs.exists() {
            return Err(NexusError::NotFound(norm));
        }
        let bytes = fs::read(&abs)?;
        let ext = abs
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_lowercase();
        let mime = match ext.as_str() {
            "png" => "image/png",
            "jpg" | "jpeg" => "image/jpeg",
            "gif" => "image/gif",
            "webp" => "image/webp",
            "svg" => "image/svg+xml",
            "pdf" => "application/pdf",
            _ => "application/octet-stream",
        };
        let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
        Ok(format!("data:{mime};base64,{b64}"))
    }

    pub fn search(&self, query: &SearchQuery) -> NexusResult<Vec<SearchHit>> {
        self.search.search(query)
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
        self.db
            .get_graph_data(
                local_root,
                depth,
                hide_orphans,
                include_unresolved,
                tag_filter,
                folder_filter,
            )
            .await
    }

    pub async fn get_all_tags(&self) -> NexusResult<Vec<TagCount>> {
        self.db.get_all_tags().await
    }

    pub async fn get_notes_by_tag(&self, tag: &str) -> NexusResult<Vec<String>> {
        self.db.get_notes_by_tag(tag).await
    }

    pub async fn list_bookmarks(&self) -> NexusResult<Vec<BookmarkItem>> {
        self.db.list_bookmarks().await
    }

    pub async fn add_bookmark(
        &self,
        item_type: &str,
        target: &str,
        title: &str,
    ) -> NexusResult<BookmarkItem> {
        self.db.add_bookmark(item_type, target, title).await
    }

    pub async fn remove_bookmark(&self, id: &str) -> NexusResult<()> {
        self.db.remove_bookmark(id).await
    }

    pub async fn get_settings(&self) -> NexusResult<WorkspaceSettings> {
        self.db.get_settings().await
    }

    pub async fn save_settings(&self, settings: &WorkspaceSettings) -> NexusResult<()> {
        self.db.save_settings(settings).await
    }

    pub async fn get_vault_stats(&self) -> NexusResult<VaultStats> {
        let (note_count, tag_count, link_count, unresolved_link_count) =
            self.db.get_counts().await?;
        let mut folder_count = 0usize;
        let mut attachment_count = 0usize;
        for entry in WalkDir::new(&self.vault_root)
            .into_iter()
            .filter_entry(|e| {
                if e.depth() == 0 {
                    return true;
                }
                let name = e.file_name().to_string_lossy();
                name != ".nexus" && !name.starts_with('.')
            })
            .filter_map(Result::ok)
        {
            if entry.path() == self.vault_root {
                continue;
            }
            if entry.file_type().is_dir() {
                folder_count += 1;
            } else if entry.path().extension().and_then(|e| e.to_str()) != Some("md")
                && entry.path().extension().and_then(|e| e.to_str()) != Some("canvas")
            {
                attachment_count += 1;
            }
        }

        let vault_name = self
            .vault_root
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("Nexus Vault")
            .to_string();

        Ok(VaultStats {
            vault_path: self.vault_root.to_string_lossy().to_string(),
            vault_name,
            note_count,
            folder_count,
            tag_count,
            link_count,
            unresolved_link_count,
            attachment_count,
        })
    }

    pub async fn check_integrity(&self) -> NexusResult<IntegrityReport> {
        let notes = self.db.list_all_notes_meta().await?;
        let broken_links = self.db.get_broken_links().await?;
        let graph = self
            .db
            .get_graph_data(None, 1, false, false, None, None)
            .await?;

        let orphan_notes = graph
            .nodes
            .into_iter()
            .filter(|n| n.is_orphan)
            .map(|n| n.path)
            .collect();

        let mut title_counts: HashMap<String, usize> = HashMap::new();
        let mut invalid_frontmatter = Vec::new();
        for n in &notes {
            *title_counts.entry(n.title.to_lowercase()).or_insert(0) += 1;
            if let Ok(abs) = resolve_vault_path(&self.vault_root, &n.path) {
                if let Ok(raw) = fs::read_to_string(abs) {
                    if raw.starts_with("---\n") || raw.starts_with("---\r\n") {
                        let (fm, _, _, start_line) = split_frontmatter(&raw);
                        if start_line > 1 && fm == serde_json::json!({}) {
                            // Could be empty or invalid YAML
                            let lines: Vec<&str> = raw.lines().collect();
                            if lines.len() > 2 && !lines[1].trim().is_empty() && lines[1].trim() != "---" {
                                invalid_frontmatter.push(n.path.clone());
                            }
                        }
                    }
                }
            }
        }

        let duplicate_titles = title_counts
            .into_iter()
            .filter(|(_, c)| *c > 1)
            .map(|(t, _)| t)
            .collect();

        Ok(IntegrityReport {
            total_notes: notes.len(),
            broken_links,
            orphan_notes,
            duplicate_titles,
            invalid_frontmatter,
        })
    }

    pub async fn export_backup(&self) -> NexusResult<BackupPayload> {
        let mut notes = Vec::new();
        let mut canvases = Vec::new();

        for entry in WalkDir::new(&self.vault_root)
            .into_iter()
            .filter_entry(|e| {
                e.depth() == 0 || !e.file_name().to_string_lossy().starts_with('.')
            })
            .filter_map(Result::ok)
        {
            if !entry.file_type().is_file() {
                continue;
            }
            let Ok(rel) = to_rel_path(&self.vault_root, entry.path()) else {
                continue;
            };
            if rel.ends_with(".md") {
                if let Ok(content) = fs::read_to_string(entry.path()) {
                    notes.push(BackupNoteEntry { path: rel, content });
                }
            } else if rel.ends_with(".canvas") {
                if let Ok(content) = fs::read_to_string(entry.path()) {
                    canvases.push(BackupNoteEntry { path: rel, content });
                }
            }
        }

        let bookmarks = self.db.list_bookmarks().await?;
        let settings = self.db.get_settings().await?;
        let vault_name = self
            .vault_root
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("Nexus Vault")
            .to_string();

        Ok(BackupPayload {
            version: "1.0.0".into(),
            exported_at: Utc::now().to_rfc3339(),
            vault_name,
            notes,
            canvases,
            bookmarks,
            settings,
        })
    }

    pub async fn import_backup(&self, payload: BackupPayload) -> NexusResult<usize> {
        let mut count = 0usize;
        for note in payload.notes {
            let norm = normalize_rel_path(&note.path)?;
            let abs = resolve_vault_path(&self.vault_root, &norm)?;
            self.mark_internal_write(&norm);
            atomic_write(&abs, note.content.as_bytes())?;
            count += 1;
        }
        for canvas in payload.canvases {
            let norm = normalize_rel_path(&canvas.path)?;
            let abs = resolve_vault_path(&self.vault_root, &norm)?;
            self.mark_internal_write(&norm);
            atomic_write(&abs, canvas.content.as_bytes())?;
        }
        for bm in payload.bookmarks {
            let _ = self
                .db
                .add_bookmark(&bm.item_type, &bm.target, &bm.title)
                .await;
        }
        self.db.save_settings(&payload.settings).await?;
        self.full_reindex().await?;
        Ok(count)
    }

    pub async fn import_markdown_files(
        &self,
        files: Vec<(String, String)>,
    ) -> NexusResult<Vec<String>> {
        let mut imported = Vec::new();
        for (raw_name, content) in files {
            let mut norm = normalize_rel_path(&raw_name)?;
            if !norm.to_lowercase().ends_with(".md") {
                norm.push_str(".md");
            }
            let abs = resolve_vault_path(&self.vault_root, &norm)?;
            self.mark_internal_write(&norm);
            atomic_write(&abs, content.as_bytes())?;
            imported.push(norm);
        }
        self.full_reindex().await?;
        Ok(imported)
    }

    pub async fn list_database_records(
        &self,
        folder_prefix: Option<&str>,
    ) -> NexusResult<FolderDatabaseSummary> {
        let notes = self.db.list_all_notes_meta().await?;
        let tags_map = self.db.list_all_tags_map().await?;
        let clean_folder = folder_prefix
            .map(|s| s.trim().trim_matches('/').replace('\\', "/"))
            .unwrap_or_default();

        let mut records = Vec::new();
        let mut total_budget = 0.0f64;
        let mut total_amount = 0.0f64;
        let mut total_income = 0.0f64;
        let mut total_expense = 0.0f64;
        let mut total_tasks = 0usize;
        let mut completed_tasks = 0usize;

        for n in notes {
            if !clean_folder.is_empty()
                && !n.folder.eq_ignore_ascii_case(&clean_folder)
                && !n.path.starts_with(&format!("{clean_folder}/"))
            {
                continue;
            }

            let fm: serde_json::Value =
                serde_json::from_str(&n.frontmatter_json).unwrap_or_else(|_| serde_json::json!({}));
            let tags = tags_map.get(&n.path).cloned().unwrap_or_default();
            let tasks = NexusDb::parse_tasks_json(&n.tasks_json);
            let excerpt = n.excerpt.clone();

            let t_done = tasks.iter().filter(|t| t.checked).count();
            let t_tot = tasks.len();
            total_tasks += t_tot;
            completed_tasks += t_done;

            let budget = json_num(fm.get("budget"));
            let amount = json_num(fm.get("amount"));
            let income = json_num(fm.get("income"));
            let expense = json_num(fm.get("expense"));
            let cat = fm
                .get("category")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_ascii_lowercase();

            total_budget += budget;
            total_amount += amount;
            if income > 0.0 {
                total_income += income;
            } else if cat == "income" {
                total_income += amount;
            }
            if expense > 0.0 {
                total_expense += expense;
            } else if cat != "income" && amount > 0.0 {
                total_expense += amount;
            }

            records.push(DatabaseRecord {
                path: n.path,
                title: n.title,
                folder: n.folder,
                frontmatter: fm,
                tags,
                tasks,
                tasks_total: t_tot,
                tasks_done: t_done,
                excerpt,
                word_count: n.word_count as usize,
                updated_at: n.updated_at,
            });
        }

        Ok(FolderDatabaseSummary {
            records,
            total_budget,
            total_amount,
            total_income,
            total_expense,
            net_balance: total_income - total_expense,
            total_tasks,
            completed_tasks,
        })
    }

    pub async fn get_calendar_entries(&self) -> NexusResult<Vec<CalendarEntry>> {
        let summary = self.list_database_records(None).await?;
        let mut entries = Vec::new();

        for rec in summary.records {
            let fm = &rec.frontmatter;
            let raw_date = fm
                .get("date")
                .or_else(|| fm.get("dueDate"))
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string())
                .filter(|s| looks_like_iso_date(s))
                .or_else(|| extract_date_from_filename(&rec.path));

            let Some(date) = raw_date else {
                continue;
            };

            let date_type = fm
                .get("dateType")
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_ascii_lowercase())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| {
                    if rec.path.to_ascii_lowercase().starts_with("daily notes/") {
                        "daily".to_string()
                    } else {
                        "note".to_string()
                    }
                });

            let event_time = fm
                .get("eventTime")
                .or_else(|| fm.get("time"))
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());

            let amount = fm.get("amount").map(|_| json_num(fm.get("amount"))).filter(|&v| v > 0.0);
            let status = fm
                .get("status")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let paid = fm.get("paid").and_then(|v| v.as_bool());
            let icon = fm
                .get("icon")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());

            entries.push(CalendarEntry {
                path: rec.path,
                title: rec.title,
                date,
                event_time,
                date_type,
                amount,
                status,
                paid,
                icon,
                tasks: rec.tasks,
            });
        }

        entries.sort_by(|a, b| a.date.cmp(&b.date).then_with(|| a.title.cmp(&b.title)));
        Ok(entries)
    }

    pub async fn reschedule_note_date(
        &self,
        rel_path: &str,
        new_date: &str,
    ) -> NexusResult<NoteDocument> {
        if !looks_like_iso_date(new_date.trim()) {
            return Err(NexusError::InvalidInput(format!(
                "Expected YYYY-MM-DD date, got: {new_date}"
            )));
        }
        let doc = self.read_note(rel_path).await?;
        let mut fm = doc.frontmatter.clone();
        if let Some(obj) = fm.as_object_mut() {
            if obj.contains_key("dueDate") && !obj.contains_key("date") {
                obj.insert("dueDate".into(), serde_json::json!(new_date.trim()));
            } else {
                obj.insert("date".into(), serde_json::json!(new_date.trim()));
            }
        } else {
            fm = serde_json::json!({ "date": new_date.trim() });
        }
        self.update_frontmatter(rel_path, fm).await
    }

    pub async fn create_reminder(
        &self,
        title: &str,
        note_path: Option<&str>,
        due_at: &str,
        recurrence: &str,
    ) -> NexusResult<ReminderItem> {
        self.db
            .create_reminder(title, note_path, due_at, recurrence)
            .await
    }

    pub async fn list_reminders(&self, include_completed: bool) -> NexusResult<Vec<ReminderItem>> {
        self.db.list_reminders(include_completed).await
    }

    pub async fn toggle_reminder(&self, id: &str) -> NexusResult<Option<ReminderItem>> {
        self.db.toggle_reminder(id).await
    }

    pub async fn delete_reminder(&self, id: &str) -> NexusResult<()> {
        self.db.delete_reminder(id).await
    }

    pub async fn write_auto_backup(&self) -> NexusResult<String> {
        let backup = self.export_backup().await?;
        let json = serde_json::to_vec(&backup)?;
        let rel = ".nexus/auto-backup.json";
        let abs = self.vault_root.join(".nexus").join("auto-backup.json");
        atomic_write(&abs, &json)?;
        Ok(rel.to_string())
    }

    pub async fn rebuild_database(&self) -> NexusResult<VaultStats> {
        self.full_reindex().await?;
        self.get_vault_stats().await
    }

    pub async fn close(&self) {
        let _ = self.search.commit();
        self.db.close().await;
    }
}

pub fn detect_system_profile() -> SystemProfile {
    let cpu_cores = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(2);
    let total_ram_mb = detect_total_ram_mb();
    let recommended_mode = if cpu_cores <= 2 || (total_ram_mb > 0 && total_ram_mb <= 6144) {
        "low-resource".to_string()
    } else {
        "balanced".to_string()
    };
    SystemProfile {
        cpu_cores,
        total_ram_mb,
        os_name: std::env::consts::OS.to_string(),
        recommended_mode,
    }
}

#[cfg(target_os = "linux")]
fn detect_total_ram_mb() -> u64 {
    fs::read_to_string("/proc/meminfo")
        .ok()
        .and_then(|s| {
            s.lines()
                .find(|l| l.starts_with("MemTotal:"))
                .and_then(|l| l.split_whitespace().nth(1))
                .and_then(|v| v.parse::<u64>().ok())
                .map(|kb| kb / 1024)
        })
        .unwrap_or(0)
}

#[cfg(not(target_os = "linux"))]
fn detect_total_ram_mb() -> u64 {
    0
}

fn system_time_to_ns(st: SystemTime) -> i64 {
    st.duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos().min(i64::MAX as u128) as i64)
        .unwrap_or(0)
}

fn looks_like_iso_date(s: &str) -> bool {
    let bytes = s.as_bytes();
    bytes.len() >= 10
        && bytes[0..4].iter().all(|b| b.is_ascii_digit())
        && bytes[4] == b'-'
        && bytes[5..7].iter().all(|b| b.is_ascii_digit())
        && bytes[7] == b'-'
        && bytes[8..10].iter().all(|b| b.is_ascii_digit())
}

fn extract_date_from_filename(path: &str) -> Option<String> {
    let stem = Path::new(path).file_stem()?.to_str()?;
    if stem.len() >= 10 && looks_like_iso_date(&stem[..10]) {
        return Some(stem[..10].to_string());
    }
    None
}

fn json_num(val: Option<&serde_json::Value>) -> f64 {
    match val {
        Some(serde_json::Value::Number(n)) => n.as_f64().unwrap_or(0.0),
        Some(serde_json::Value::String(s)) => s.trim().trim_start_matches('$').parse::<f64>().unwrap_or(0.0),
        _ => 0.0,
    }
}

fn find_task_marker(line: &str) -> Option<usize> {
    let bytes = line.as_bytes();
    let trimmed = line.trim_start();
    let indent = line.len() - trimmed.len();
    for prefix in ["- [ ] ", "- [x] ", "- [X] ", "* [ ] ", "* [x] ", "* [X] "] {
        if trimmed.starts_with(prefix) {
            let offset = indent + 3;
            if offset < bytes.len() {
                return Some(offset);
            }
        }
    }
    None
}

fn translate_date_format(fmt: &str) -> String {
    if fmt.contains('%') {
        return fmt.to_string();
    }
    fmt.replace("YYYY", "%Y")
        .replace("MM", "%m")
        .replace("DD", "%d")
}

fn format_system_time(st: SystemTime) -> String {
    let dt: DateTime<Utc> = st.into();
    dt.to_rfc3339()
}

fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let result = hasher.finalize();
    result.iter().map(|b| format!("{b:02x}")).collect()
}

fn sort_entries(entries: &mut [FileEntry], sort_order: &str) {
    for entry in entries.iter_mut() {
        if entry.is_dir {
            sort_entries(&mut entry.children, sort_order);
        }
    }
    entries.sort_by(|a, b| {
        if a.is_dir != b.is_dir {
            return b.is_dir.cmp(&a.is_dir);
        }
        match sort_order {
            "name-desc" => b.name.to_lowercase().cmp(&a.name.to_lowercase()),
            "modified-desc" => b.updated_at.cmp(&a.updated_at),
            "modified-asc" => a.updated_at.cmp(&b.updated_at),
            "created-desc" => b.created_at.cmp(&a.created_at),
            "created-asc" => a.created_at.cmp(&b.created_at),
            _ => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[tokio::test]
    async fn full_vault_lifecycle_and_link_rewriting() {
        let dir = tempdir().unwrap();
        let engine = VaultEngine::open_or_init(dir.path().to_path_buf()).await.unwrap();

        engine
            .create_note("Alpha.md", "# Alpha\n\nLinks to [[Beta]] and #project")
            .await
            .unwrap();
        engine
            .create_note("Beta.md", "# Beta\n\nBack reference to [[Alpha|A]]")
            .await
            .unwrap();

        let beta = engine.read_note("Beta.md").await.unwrap();
        assert_eq!(beta.backlinks.len(), 1);
        assert_eq!(beta.backlinks[0].source_path, "Alpha.md");

        let hits = engine
            .search(&SearchQuery {
                query: "project".into(),
                fuzzy: false,
                exact_phrase: false,
                tag_filter: None,
                folder_filter: None,
                limit: Some(10),
            })
            .unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].path, "Alpha.md");

        let rename_res = engine.rename_or_move("Beta.md", "Gamma.md").await.unwrap();
        assert_eq!(rename_res.updated_notes, vec!["Alpha.md".to_string()]);

        let alpha = engine.read_note("Alpha.md").await.unwrap();
        assert!(alpha.content.contains("[[Gamma]]"));

        let graph = engine
            .get_graph_data(None, 2, false, true, None, None)
            .await
            .unwrap();
        assert_eq!(graph.nodes.len(), 2);
        assert_eq!(graph.edges.len(), 2);

        engine.delete_item("Gamma.md").await.unwrap();
        let integrity = engine.check_integrity().await.unwrap();
        assert_eq!(integrity.broken_links.len(), 1);
    }

    #[tokio::test]
    async fn daily_notes_templates_tasks_frontmatter_and_backup() {
        let dir = tempdir().unwrap();
        let engine = VaultEngine::open_or_init(dir.path().to_path_buf()).await.unwrap();

        engine
            .create_note("Templates/Meeting.md", "# {{title}}\nDate: {{date}}\n\n- [ ] Action item\n")
            .await
            .unwrap();
        let templates = engine.list_templates("Templates").unwrap();
        assert_eq!(templates, vec!["Templates/Meeting.md".to_string()]);

        let daily = engine
            .open_or_create_daily_note("Daily Notes", "%Y-%m-%d", Some("Templates/Meeting.md"))
            .await
            .unwrap();
        assert!(daily.content.contains("- [ ] Action item"));

        let toggled = engine.toggle_task_checkbox(&daily.path, 0).await.unwrap();
        assert!(toggled.content.contains("- [x] Action item"));

        let fm_updated = engine
            .update_frontmatter(&daily.path, serde_json::json!({"status": "reviewed", "tags": ["daily", "log"]}))
            .await
            .unwrap();
        assert!(fm_updated.tags.contains(&"daily".to_string()));
        assert!(fm_updated.tags.contains(&"log".to_string()));

        engine
            .save_canvas("Boards/Main.canvas", r#"{"nodes":[],"edges":[]}"#)
            .unwrap();
        assert!(engine.read_canvas("Boards/Main.canvas").unwrap().contains("nodes"));

        let backup = engine.export_backup().await.unwrap();
        assert!(backup.notes.len() >= 2);
        assert_eq!(backup.canvases.len(), 1);

        let dir2 = tempdir().unwrap();
        let engine2 = VaultEngine::open_or_init(dir2.path().to_path_buf()).await.unwrap();
        let restored = engine2.import_backup(backup).await.unwrap();
        assert!(restored >= 2);
    }

    #[tokio::test]
    async fn database_finance_calculations_and_calendar_reschedule() {
        let dir = tempdir().unwrap();
        let engine = VaultEngine::open_or_init(dir.path().to_path_buf()).await.unwrap();

        engine
            .create_note(
                "Finance/Internet Bill.md",
                "---\ndate: \"2026-12-10\"\ndateType: \"payment\"\ncategory: \"Expense\"\nbudget: 100\namount: 65\npaid: false\n---\n\n# Internet\n\n- [ ] Pay bill\n",
            )
            .await
            .unwrap();
        engine
            .create_note(
                "Finance/Salary.md",
                "---\ndate: \"2026-12-01\"\ndateType: \"note\"\ncategory: \"Income\"\namount: 2000\n---\n\n# Salary\n",
            )
            .await
            .unwrap();

        let db_summary = engine.list_database_records(Some("Finance")).await.unwrap();
        assert_eq!(db_summary.records.len(), 2);
        assert_eq!(db_summary.total_budget, 100.0);
        assert_eq!(db_summary.total_expense, 65.0);
        assert_eq!(db_summary.total_income, 2000.0);
        assert_eq!(db_summary.net_balance, 1935.0);
        assert_eq!(db_summary.total_tasks, 1);

        let cal = engine.get_calendar_entries().await.unwrap();
        assert_eq!(cal.len(), 2);
        assert_eq!(cal[1].date_type, "payment");

        let moved = engine
            .reschedule_note_date("Finance/Internet Bill.md", "2026-12-15")
            .await
            .unwrap();
        assert_eq!(moved.frontmatter.get("date").and_then(|v| v.as_str()), Some("2026-12-15"));
    }

    #[tokio::test]
    async fn fast_open_and_reminders_crud() {
        let dir = tempdir().unwrap();
        let engine = VaultEngine::open_or_init_fast(dir.path().to_path_buf(), None)
            .await
            .unwrap();

        let rem = engine
            .create_reminder("Review weekly notes", Some("Welcome.md"), "2026-12-14 09:00", "weekly")
            .await
            .unwrap();
        assert_eq!(rem.title, "Review weekly notes");
        assert_eq!(rem.recurrence, "weekly");
        assert!(!rem.completed);

        let pending = engine.list_reminders(false).await.unwrap();
        assert_eq!(pending.len(), 1);

        let toggled = engine.toggle_reminder(&rem.id).await.unwrap().unwrap();
        assert!(toggled.completed);
        assert!(engine.list_reminders(false).await.unwrap().is_empty());
        assert_eq!(engine.list_reminders(true).await.unwrap().len(), 1);

        engine.delete_reminder(&rem.id).await.unwrap();
        assert!(engine.list_reminders(true).await.unwrap().is_empty());
    }
}
