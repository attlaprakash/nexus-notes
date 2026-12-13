pub mod db;
pub mod error;
pub mod markdown;
pub mod models;
pub mod search;
pub mod security;
pub mod vault;

use crate::error::{NexusError, NexusResult};
use crate::models::{
    BackupPayload, BookmarkItem, CalendarEntry, FileEntry, FolderDatabaseSummary, GraphData,
    IntegrityReport, NoteDocument, NoteVersionInfo, ReminderItem, RenameResult, SearchHit,
    SearchQuery, SystemProfile, TagCount, VaultStats, WorkspaceSettings,
};
use crate::vault::{detect_system_profile, VaultEngine};
use notify::RecommendedWatcher;
use serde::Serialize;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Manager, State};
use tokio::sync::RwLock;
use tracing::warn;
use tracing_subscriber::EnvFilter;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultInitResult {
    pub vault_path: String,
    pub stats: VaultStats,
    pub settings: WorkspaceSettings,
    pub tree: Vec<FileEntry>,
}

pub struct AppState {
    engine: RwLock<Option<Arc<VaultEngine>>>,
    watcher: Mutex<Option<RecommendedWatcher>>,
}

impl Default for AppState {
    fn default() -> Self {
        Self::new()
    }
}

impl AppState {
    pub fn new() -> Self {
        Self {
            engine: RwLock::new(None),
            watcher: Mutex::new(None),
        }
    }

    async fn get_engine(&self) -> NexusResult<Arc<VaultEngine>> {
        let guard = self.engine.read().await;
        guard
            .as_ref()
            .cloned()
            .ok_or_else(|| NexusError::InvalidInput("No vault is currently open".into()))
    }
}

fn default_vault_dir(app: &AppHandle) -> PathBuf {
    #[cfg(target_os = "android")]
    {
        if let Ok(local_dir) = app.path().app_local_data_dir() {
            return local_dir.join("NexusNotesVault");
        }
        if let Ok(data_dir) = app.path().app_data_dir() {
            return data_dir.join("NexusNotesVault");
        }
    }
    #[cfg(target_os = "windows")]
    {
        let chinna_vault = PathBuf::from(r"D:\chinna\vault");
        if chinna_vault.exists() || PathBuf::from(r"D:\chinna").exists() {
            return chinna_vault;
        }
    }
    let base = dirs::document_dir()
        .or_else(dirs::home_dir)
        .or_else(|| app.path().app_local_data_dir().ok())
        .or_else(|| app.path().app_data_dir().ok())
        .unwrap_or_else(|| PathBuf::from("."));
    base.join("NexusNotesVault")
}

#[tauri::command]
fn get_default_vault_path(app: AppHandle) -> NexusResult<String> {
    Ok(default_vault_dir(&app).to_string_lossy().to_string())
}

#[tauri::command]
async fn open_vault(
    app: AppHandle,
    state: State<'_, AppState>,
    vault_path: Option<String>,
) -> NexusResult<VaultInitResult> {
    let root = vault_path
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| default_vault_dir(&app));

    let engine = Arc::new(VaultEngine::open_or_init_fast(root.clone(), Some(app.clone())).await?);
    let watcher = match engine.spawn_watcher(app) {
        Ok(w) => Some(w),
        Err(e) => {
            warn!("File watcher unavailable on {}: {e}", root.display());
            None
        }
    };

    {
        let mut eng_guard = state.engine.write().await;
        *eng_guard = Some(Arc::clone(&engine));
    }
    if let Ok(mut w_guard) = state.watcher.lock() {
        *w_guard = watcher;
    }

    let settings = engine.get_settings().await?;
    let tree = engine.list_file_tree(&settings.sort_order_or_default())?;
    let stats = engine.get_vault_stats().await?;

    Ok(VaultInitResult {
        vault_path: root.to_string_lossy().to_string(),
        stats,
        settings,
        tree,
    })
}

trait SortOrderExt {
    fn sort_order_or_default(&self) -> String;
}

impl SortOrderExt for WorkspaceSettings {
    fn sort_order_or_default(&self) -> String {
        if self.sort_order.is_empty() {
            "name-asc".to_string()
        } else {
            self.sort_order.clone()
        }
    }
}

#[tauri::command]
async fn get_vault_stats(state: State<'_, AppState>) -> NexusResult<VaultStats> {
    let eng = state.get_engine().await?;
    eng.get_vault_stats().await
}

#[tauri::command]
async fn reindex_vault(state: State<'_, AppState>) -> NexusResult<VaultStats> {
    let eng = state.get_engine().await?;
    eng.full_reindex().await?;
    eng.get_vault_stats().await
}

#[tauri::command]
async fn list_file_tree(
    state: State<'_, AppState>,
    sort_order: String,
) -> NexusResult<Vec<FileEntry>> {
    let eng = state.get_engine().await?;
    eng.list_file_tree(&sort_order)
}

#[tauri::command]
async fn read_note(state: State<'_, AppState>, path: String) -> NexusResult<NoteDocument> {
    let eng = state.get_engine().await?;
    eng.read_note(&path).await
}

#[tauri::command]
async fn create_note(
    state: State<'_, AppState>,
    path: String,
    content: String,
) -> NexusResult<NoteDocument> {
    let eng = state.get_engine().await?;
    eng.create_note(&path, &content).await
}

#[tauri::command]
async fn save_note(
    state: State<'_, AppState>,
    path: String,
    content: String,
) -> NexusResult<NoteDocument> {
    let eng = state.get_engine().await?;
    eng.save_note(&path, &content).await
}

#[tauri::command]
async fn save_note_checked(
    state: State<'_, AppState>,
    path: String,
    content: String,
    expected_hash: Option<String>,
    force: Option<bool>,
) -> NexusResult<NoteDocument> {
    let eng = state.get_engine().await?;
    eng.save_note_checked(&path, &content, expected_hash.as_deref(), force.unwrap_or(false))
        .await
}

#[tauri::command]
async fn list_note_versions(
    state: State<'_, AppState>,
    path: String,
) -> NexusResult<Vec<NoteVersionInfo>> {
    let eng = state.get_engine().await?;
    eng.list_note_versions(&path).await
}

#[tauri::command]
async fn restore_note_version(
    state: State<'_, AppState>,
    version_id: String,
) -> NexusResult<NoteDocument> {
    let eng = state.get_engine().await?;
    eng.restore_note_version(&version_id).await
}

#[tauri::command]
fn get_system_profile() -> NexusResult<SystemProfile> {
    Ok(detect_system_profile())
}

#[tauri::command]
async fn write_auto_backup(state: State<'_, AppState>) -> NexusResult<String> {
    let eng = state.get_engine().await?;
    eng.write_auto_backup().await
}

#[tauri::command]
async fn rebuild_database(state: State<'_, AppState>) -> NexusResult<VaultStats> {
    let eng = state.get_engine().await?;
    eng.rebuild_database().await
}

#[tauri::command]
async fn create_folder(state: State<'_, AppState>, path: String) -> NexusResult<()> {
    let eng = state.get_engine().await?;
    eng.create_folder(&path).await
}

#[tauri::command]
async fn rename_or_move(
    state: State<'_, AppState>,
    old_path: String,
    new_path: String,
) -> NexusResult<RenameResult> {
    let eng = state.get_engine().await?;
    eng.rename_or_move(&old_path, &new_path).await
}

#[tauri::command]
async fn delete_item(state: State<'_, AppState>, path: String) -> NexusResult<()> {
    let eng = state.get_engine().await?;
    eng.delete_item(&path).await
}

#[tauri::command]
async fn duplicate_note(state: State<'_, AppState>, path: String) -> NexusResult<NoteDocument> {
    let eng = state.get_engine().await?;
    eng.duplicate_note(&path).await
}

#[tauri::command]
async fn toggle_task_checkbox(
    state: State<'_, AppState>,
    path: String,
    task_index: usize,
) -> NexusResult<NoteDocument> {
    let eng = state.get_engine().await?;
    eng.toggle_task_checkbox(&path, task_index).await
}

#[tauri::command]
async fn update_frontmatter(
    state: State<'_, AppState>,
    path: String,
    frontmatter: serde_json::Value,
) -> NexusResult<NoteDocument> {
    let eng = state.get_engine().await?;
    eng.update_frontmatter(&path, frontmatter).await
}

#[tauri::command]
async fn open_daily_note(
    state: State<'_, AppState>,
    folder: String,
    date_format: String,
    template_path: Option<String>,
) -> NexusResult<NoteDocument> {
    let eng = state.get_engine().await?;
    eng.open_or_create_daily_note(&folder, &date_format, template_path.as_deref())
        .await
}

#[tauri::command]
async fn list_templates(
    state: State<'_, AppState>,
    templates_folder: String,
) -> NexusResult<Vec<String>> {
    let eng = state.get_engine().await?;
    eng.list_templates(&templates_folder)
}

#[tauri::command]
async fn render_template(
    state: State<'_, AppState>,
    template_path: String,
    title: String,
) -> NexusResult<String> {
    let eng = state.get_engine().await?;
    eng.render_template(&template_path, &title)
}

#[tauri::command]
async fn read_canvas(state: State<'_, AppState>, path: String) -> NexusResult<String> {
    let eng = state.get_engine().await?;
    eng.read_canvas(&path)
}

#[tauri::command]
async fn save_canvas(
    state: State<'_, AppState>,
    path: String,
    json_content: String,
) -> NexusResult<()> {
    let eng = state.get_engine().await?;
    eng.save_canvas(&path, &json_content)
}

#[tauri::command]
async fn save_attachment_base64(
    state: State<'_, AppState>,
    attachments_folder: String,
    filename: String,
    data_base64: String,
) -> NexusResult<String> {
    let eng = state.get_engine().await?;
    eng.save_attachment_base64(&attachments_folder, &filename, &data_base64)
}

#[tauri::command]
async fn read_attachment_data_url(
    state: State<'_, AppState>,
    path: String,
) -> NexusResult<String> {
    let eng = state.get_engine().await?;
    eng.read_attachment_data_url(&path)
}

#[tauri::command]
async fn search_notes(
    state: State<'_, AppState>,
    query: SearchQuery,
) -> NexusResult<Vec<SearchHit>> {
    let eng = state.get_engine().await?;
    eng.search(&query)
}

#[tauri::command]
async fn get_graph_data(
    state: State<'_, AppState>,
    local_root: Option<String>,
    depth: usize,
    hide_orphans: bool,
    include_unresolved: bool,
    tag_filter: Option<String>,
    folder_filter: Option<String>,
) -> NexusResult<GraphData> {
    let eng = state.get_engine().await?;
    eng.get_graph_data(
        local_root.as_deref(),
        depth,
        hide_orphans,
        include_unresolved,
        tag_filter.as_deref(),
        folder_filter.as_deref(),
    )
    .await
}

#[tauri::command]
async fn get_all_tags(state: State<'_, AppState>) -> NexusResult<Vec<TagCount>> {
    let eng = state.get_engine().await?;
    eng.get_all_tags().await
}

#[tauri::command]
async fn get_notes_by_tag(
    state: State<'_, AppState>,
    tag: String,
) -> NexusResult<Vec<String>> {
    let eng = state.get_engine().await?;
    eng.get_notes_by_tag(&tag).await
}

#[tauri::command]
async fn list_bookmarks(state: State<'_, AppState>) -> NexusResult<Vec<BookmarkItem>> {
    let eng = state.get_engine().await?;
    eng.list_bookmarks().await
}

#[tauri::command]
async fn add_bookmark(
    state: State<'_, AppState>,
    item_type: String,
    target: String,
    title: String,
) -> NexusResult<BookmarkItem> {
    let eng = state.get_engine().await?;
    eng.add_bookmark(&item_type, &target, &title).await
}

#[tauri::command]
async fn remove_bookmark(state: State<'_, AppState>, id: String) -> NexusResult<()> {
    let eng = state.get_engine().await?;
    eng.remove_bookmark(&id).await
}

#[tauri::command]
async fn get_settings(state: State<'_, AppState>) -> NexusResult<WorkspaceSettings> {
    let eng = state.get_engine().await?;
    eng.get_settings().await
}

#[tauri::command]
async fn save_settings(
    state: State<'_, AppState>,
    settings: WorkspaceSettings,
) -> NexusResult<()> {
    let eng = state.get_engine().await?;
    eng.save_settings(&settings).await
}

#[tauri::command]
async fn check_integrity(state: State<'_, AppState>) -> NexusResult<IntegrityReport> {
    let eng = state.get_engine().await?;
    eng.check_integrity().await
}

#[tauri::command]
async fn export_backup(state: State<'_, AppState>) -> NexusResult<BackupPayload> {
    let eng = state.get_engine().await?;
    eng.export_backup().await
}

#[tauri::command]
async fn import_backup(
    state: State<'_, AppState>,
    payload: BackupPayload,
) -> NexusResult<usize> {
    let eng = state.get_engine().await?;
    eng.import_backup(payload).await
}

#[tauri::command]
async fn import_markdown_files(
    state: State<'_, AppState>,
    files: Vec<(String, String)>,
) -> NexusResult<Vec<String>> {
    let eng = state.get_engine().await?;
    eng.import_markdown_files(files).await
}

#[tauri::command]
async fn list_database_records(
    state: State<'_, AppState>,
    folder_prefix: Option<String>,
) -> NexusResult<FolderDatabaseSummary> {
    let eng = state.get_engine().await?;
    eng.list_database_records(folder_prefix.as_deref()).await
}

#[tauri::command]
async fn get_calendar_entries(state: State<'_, AppState>) -> NexusResult<Vec<CalendarEntry>> {
    let eng = state.get_engine().await?;
    eng.get_calendar_entries().await
}

#[tauri::command]
async fn reschedule_note_date(
    state: State<'_, AppState>,
    path: String,
    new_date: String,
) -> NexusResult<NoteDocument> {
    let eng = state.get_engine().await?;
    eng.reschedule_note_date(&path, &new_date).await
}

#[tauri::command]
async fn list_reminders(
    state: State<'_, AppState>,
    include_completed: bool,
) -> NexusResult<Vec<ReminderItem>> {
    let eng = state.get_engine().await?;
    eng.list_reminders(include_completed).await
}

#[tauri::command]
async fn create_reminder(
    state: State<'_, AppState>,
    title: String,
    note_path: Option<String>,
    due_at: String,
    recurrence: String,
) -> NexusResult<ReminderItem> {
    let eng = state.get_engine().await?;
    eng.create_reminder(&title, note_path.as_deref(), &due_at, &recurrence)
        .await
}

#[tauri::command]
async fn toggle_reminder(
    state: State<'_, AppState>,
    id: String,
) -> NexusResult<Option<ReminderItem>> {
    let eng = state.get_engine().await?;
    eng.toggle_reminder(&id).await
}

#[tauri::command]
async fn delete_reminder(state: State<'_, AppState>, id: String) -> NexusResult<()> {
    let eng = state.get_engine().await?;
    eng.delete_reminder(&id).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::from_default_env()
                .add_directive("nexus_notes=info".parse().unwrap()),
        )
        .with_target(false)
        .init();

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::new())
        .invoke_handler(tauri::generate_handler![
            get_default_vault_path,
            open_vault,
            get_vault_stats,
            reindex_vault,
            list_file_tree,
            read_note,
            create_note,
            save_note,
            save_note_checked,
            list_note_versions,
            restore_note_version,
            get_system_profile,
            write_auto_backup,
            rebuild_database,
            create_folder,
            rename_or_move,
            delete_item,
            duplicate_note,
            toggle_task_checkbox,
            update_frontmatter,
            open_daily_note,
            list_templates,
            render_template,
            read_canvas,
            save_canvas,
            save_attachment_base64,
            read_attachment_data_url,
            search_notes,
            get_graph_data,
            get_all_tags,
            get_notes_by_tag,
            list_bookmarks,
            add_bookmark,
            remove_bookmark,
            get_settings,
            save_settings,
            check_integrity,
            export_backup,
            import_backup,
            import_markdown_files,
            list_database_records,
            get_calendar_entries,
            reschedule_note_date,
            list_reminders,
            create_reminder,
            toggle_reminder,
            delete_reminder,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Nexus Notes");
}
