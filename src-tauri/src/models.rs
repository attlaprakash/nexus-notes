use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    pub id: String,
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub extension: Option<String>,
    pub size: u64,
    pub created_at: String,
    pub updated_at: String,
    pub children: Vec<FileEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HeadingInfo {
    pub level: u8,
    pub text: String,
    pub slug: String,
    pub line: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkInfo {
    pub source_path: String,
    pub target_raw: String,
    pub target_note: String,
    pub resolved_path: Option<String>,
    pub alias: Option<String>,
    pub heading: Option<String>,
    pub block_ref: Option<String>,
    pub is_embed: bool,
    pub line_number: usize,
    pub context_snippet: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnlinkedMention {
    pub source_path: String,
    pub source_title: String,
    pub line_number: usize,
    pub context_snippet: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteDocument {
    pub id: String,
    pub path: String,
    pub title: String,
    pub folder: String,
    pub content: String,
    pub content_hash: String,
    pub html_preview: String,
    pub frontmatter: serde_json::Value,
    pub headings: Vec<HeadingInfo>,
    pub outgoing_links: Vec<LinkInfo>,
    pub backlinks: Vec<LinkInfo>,
    pub unlinked_mentions: Vec<UnlinkedMention>,
    pub tags: Vec<String>,
    pub block_ids: Vec<String>,
    pub word_count: usize,
    pub char_count: usize,
    pub reading_time_minutes: usize,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParsedMarkdown {
    pub title_override: Option<String>,
    pub frontmatter: serde_json::Value,
    pub body: String,
    pub html_preview: String,
    pub headings: Vec<HeadingInfo>,
    pub links: Vec<ParsedLink>,
    pub tags: Vec<String>,
    pub block_ids: Vec<String>,
    pub tasks: Vec<TaskItem>,
    pub excerpt: String,
    pub word_count: usize,
    pub char_count: usize,
    pub reading_time_minutes: usize,
    pub plain_text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParsedLink {
    pub target_raw: String,
    pub target_note: String,
    pub alias: Option<String>,
    pub heading: Option<String>,
    pub block_ref: Option<String>,
    pub is_embed: bool,
    pub line_number: usize,
    pub context_snippet: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchQuery {
    pub query: String,
    pub fuzzy: bool,
    pub exact_phrase: bool,
    pub tag_filter: Option<String>,
    pub folder_filter: Option<String>,
    pub limit: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub path: String,
    pub title: String,
    pub folder: String,
    pub snippet: String,
    pub score: f32,
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphNode {
    pub id: String,
    pub path: String,
    pub title: String,
    pub folder: String,
    pub tags: Vec<String>,
    pub link_count: usize,
    pub is_orphan: bool,
    pub is_unresolved: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphEdge {
    pub source: String,
    pub target: String,
    pub is_embed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphData {
    pub nodes: Vec<GraphNode>,
    pub edges: Vec<GraphEdge>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BookmarkItem {
    pub id: String,
    pub item_type: String,
    pub target: String,
    pub title: String,
    pub sort_order: i64,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TagCount {
    pub tag: String,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultStats {
    pub vault_path: String,
    pub vault_name: String,
    pub note_count: i64,
    pub folder_count: usize,
    pub tag_count: i64,
    pub link_count: i64,
    pub unresolved_link_count: i64,
    pub attachment_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceTab {
    pub id: String,
    pub kind: String, // "note" | "graph" | "canvas" | "search" | "settings" | "home" | "help" | "calendar" | "database"
    pub path: Option<String>,
    pub title: String,
}

fn default_theme_preset() -> String {
    "charcoal-forest".into()
}

fn default_secondary_accent() -> String {
    "#C93B4B".into()
}

fn default_performance_mode() -> String {
    "auto".into()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceSettings {
    pub theme: String,
    #[serde(default = "default_theme_preset")]
    pub theme_preset: String,
    pub accent_color: String,
    #[serde(default = "default_secondary_accent")]
    pub secondary_accent_color: String,
    pub font_size: u16,
    pub font_family: String,
    pub mono_font_family: String,
    pub editor_mode: String, // "source" | "live" | "reading"
    pub line_numbers: bool,
    pub line_width: u16,
    pub tab_size: u8,
    pub spellcheck: bool,
    pub daily_notes_folder: String,
    pub daily_notes_format: String,
    pub daily_notes_template: String,
    pub templates_folder: String,
    pub attachments_folder: String,
    pub sort_order: String,
    pub left_sidebar_open: bool,
    pub right_sidebar_open: bool,
    pub left_sidebar_width: u16,
    pub right_sidebar_width: u16,
    pub open_tabs: Vec<WorkspaceTab>,
    pub active_tab_id: Option<String>,
    pub split_pane_enabled: bool,
    pub secondary_tabs: Vec<WorkspaceTab>,
    pub secondary_active_tab_id: Option<String>,
    pub keybindings: HashMap<String, String>,
    pub enabled_plugins: Vec<String>,
    pub plugin_configs: serde_json::Value,
    pub custom_css: String,
    #[serde(default)]
    pub onboarding_completed_steps: Vec<String>,
    #[serde(default)]
    pub onboarding_dismissed: bool,
    #[serde(default = "default_performance_mode")]
    pub performance_mode: String, // "auto" | "balanced" | "low-resource"
}

impl Default for WorkspaceSettings {
    fn default() -> Self {
        let mut keybindings = HashMap::new();
        keybindings.insert("commandPalette".into(), "Ctrl+P".into());
        keybindings.insert("quickSwitcher".into(), "Ctrl+O".into());
        keybindings.insert("newNote".into(), "Ctrl+N".into());
        keybindings.insert("dailyNote".into(), "Ctrl+D".into());
        keybindings.insert("toggleSearch".into(), "Ctrl+Shift+F".into());
        keybindings.insert("toggleGraph".into(), "Ctrl+G".into());
        keybindings.insert("toggleCalendar".into(), "Ctrl+Shift+C".into());
        keybindings.insert("toggleMode".into(), "Ctrl+E".into());
        keybindings.insert("saveNote".into(), "Ctrl+S".into());
        keybindings.insert("toggleLeftSidebar".into(), "Ctrl+\\".into());
        keybindings.insert("toggleRightSidebar".into(), "Ctrl+Shift+\\".into());

        Self {
            theme: "dark".into(),
            theme_preset: "charcoal-forest".into(),
            accent_color: "#2E7D5B".into(),
            secondary_accent_color: "#C93B4B".into(),
            font_size: 15,
            font_family: "Inter, -apple-system, BlinkMacSystemFont, sans-serif".into(),
            mono_font_family: "'JetBrains Mono', 'Cascadia Code', Consolas, monospace".into(),
            editor_mode: "live".into(),
            line_numbers: true,
            line_width: 780,
            tab_size: 2,
            spellcheck: true,
            daily_notes_folder: "Daily Notes".into(),
            daily_notes_format: "%Y-%m-%d".into(),
            daily_notes_template: "".into(),
            templates_folder: "Templates".into(),
            attachments_folder: "Attachments".into(),
            sort_order: "name-asc".into(),
            left_sidebar_open: true,
            right_sidebar_open: true,
            left_sidebar_width: 268,
            right_sidebar_width: 300,
            open_tabs: Vec::new(),
            active_tab_id: None,
            split_pane_enabled: false,
            secondary_tabs: Vec::new(),
            secondary_active_tab_id: None,
            keybindings,
            enabled_plugins: vec![
                "reading-stats".into(),
                "pomodoro-timer".into(),
                "focus-mode".into(),
            ],
            plugin_configs: serde_json::json!({}),
            custom_css: String::new(),
            onboarding_completed_steps: Vec::new(),
            onboarding_dismissed: false,
            performance_mode: "auto".into(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IntegrityReport {
    pub total_notes: usize,
    pub broken_links: Vec<LinkInfo>,
    pub orphan_notes: Vec<String>,
    pub duplicate_titles: Vec<String>,
    pub invalid_frontmatter: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupNoteEntry {
    pub path: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupPayload {
    pub version: String,
    pub exported_at: String,
    pub vault_name: String,
    pub notes: Vec<BackupNoteEntry>,
    pub canvases: Vec<BackupNoteEntry>,
    pub bookmarks: Vec<BookmarkItem>,
    pub settings: WorkspaceSettings,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenameResult {
    pub old_path: String,
    pub new_path: String,
    pub updated_notes: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskItem {
    pub line_number: usize,
    pub text: String,
    pub checked: bool,
    pub task_index: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseRecord {
    pub path: String,
    pub title: String,
    pub folder: String,
    pub frontmatter: serde_json::Value,
    pub tags: Vec<String>,
    pub tasks: Vec<TaskItem>,
    pub tasks_total: usize,
    pub tasks_done: usize,
    pub excerpt: String,
    pub word_count: usize,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderDatabaseSummary {
    pub records: Vec<DatabaseRecord>,
    pub total_budget: f64,
    pub total_amount: f64,
    pub total_income: f64,
    pub total_expense: f64,
    pub net_balance: f64,
    pub total_tasks: usize,
    pub completed_tasks: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CalendarEntry {
    pub path: String,
    pub title: String,
    pub date: String,
    pub event_time: Option<String>,
    pub date_type: String,
    pub amount: Option<f64>,
    pub status: Option<String>,
    pub paid: Option<bool>,
    pub icon: Option<String>,
    pub tasks: Vec<TaskItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteVersionInfo {
    pub id: String,
    pub note_path: String,
    pub content_hash: String,
    pub reason: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemProfile {
    pub cpu_cores: usize,
    pub total_ram_mb: u64,
    pub os_name: String,
    pub recommended_mode: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReminderItem {
    pub id: String,
    pub title: String,
    pub note_path: Option<String>,
    pub due_at: String,
    pub recurrence: String,
    pub completed: bool,
    pub created_at: String,
    pub updated_at: String,
}
