import { invoke } from "@tauri-apps/api/core";
import type {
  BackupPayload,
  BookmarkItem,
  CalendarEntry,
  FileEntry,
  FolderDatabaseSummary,
  GraphData,
  IntegrityReport,
  NoteDocument,
  NoteVersionInfo,
  ReminderItem,
  RenameResult,
  SearchHit,
  SearchQuery,
  SystemProfile,
  TagCount,
  VaultInitResult,
  VaultStats,
  WorkspaceSettings,
} from "../types/nexus";

export const nexusApi = {
  getDefaultVaultPath: () => invoke<string>("get_default_vault_path"),

  openVault: (vaultPath?: string) =>
    invoke<VaultInitResult>("open_vault", { vaultPath: vaultPath ?? null }),

  getVaultStats: () => invoke<VaultStats>("get_vault_stats"),

  reindexVault: () => invoke<VaultStats>("reindex_vault"),

  listFileTree: (sortOrder: string) =>
    invoke<FileEntry[]>("list_file_tree", { sortOrder }),

  readNote: (path: string) => invoke<NoteDocument>("read_note", { path }),

  createNote: (path: string, content: string) =>
    invoke<NoteDocument>("create_note", { path, content }),

  saveNote: (path: string, content: string) =>
    invoke<NoteDocument>("save_note", { path, content }),

  saveNoteChecked: (
    path: string,
    content: string,
    expectedHash?: string | null,
    force?: boolean
  ) =>
    invoke<NoteDocument>("save_note_checked", {
      path,
      content,
      expectedHash: expectedHash ?? null,
      force: force ?? false,
    }),

  listNoteVersions: (path: string) =>
    invoke<NoteVersionInfo[]>("list_note_versions", { path }),

  restoreNoteVersion: (versionId: string) =>
    invoke<NoteDocument>("restore_note_version", { versionId }),

  getSystemProfile: () => invoke<SystemProfile>("get_system_profile"),

  writeAutoBackup: () => invoke<string>("write_auto_backup"),

  rebuildDatabase: () => invoke<VaultStats>("rebuild_database"),

  createFolder: (path: string) => invoke<void>("create_folder", { path }),

  renameOrMove: (oldPath: string, newPath: string) =>
    invoke<RenameResult>("rename_or_move", { oldPath, newPath }),

  deleteItem: (path: string) => invoke<void>("delete_item", { path }),

  duplicateNote: (path: string) =>
    invoke<NoteDocument>("duplicate_note", { path }),

  toggleTaskCheckbox: (path: string, taskIndex: number) =>
    invoke<NoteDocument>("toggle_task_checkbox", { path, taskIndex }),

  updateFrontmatter: (path: string, frontmatter: Record<string, unknown>) =>
    invoke<NoteDocument>("update_frontmatter", { path, frontmatter }),

  openDailyNote: (folder: string, dateFormat: string, templatePath?: string) =>
    invoke<NoteDocument>("open_daily_note", {
      folder,
      dateFormat,
      templatePath: templatePath ?? null,
    }),

  listTemplates: (templatesFolder: string) =>
    invoke<string[]>("list_templates", { templatesFolder }),

  renderTemplate: (templatePath: string, title: string) =>
    invoke<string>("render_template", { templatePath, title }),

  readCanvas: (path: string) => invoke<string>("read_canvas", { path }),

  saveCanvas: (path: string, jsonContent: string) =>
    invoke<void>("save_canvas", { path, jsonContent }),

  saveAttachmentBase64: (
    attachmentsFolder: string,
    filename: string,
    dataBase64: string
  ) =>
    invoke<string>("save_attachment_base64", {
      attachmentsFolder,
      filename,
      dataBase64,
    }),

  readAttachmentDataUrl: (path: string) =>
    invoke<string>("read_attachment_data_url", { path }),

  searchNotes: (query: SearchQuery) =>
    invoke<SearchHit[]>("search_notes", { query }),

  getGraphData: (params: {
    localRoot?: string | null;
    depth: number;
    hideOrphans: boolean;
    includeUnresolved: boolean;
    tagFilter?: string | null;
    folderFilter?: string | null;
  }) =>
    invoke<GraphData>("get_graph_data", {
      localRoot: params.localRoot ?? null,
      depth: params.depth,
      hideOrphans: params.hideOrphans,
      includeUnresolved: params.includeUnresolved,
      tagFilter: params.tagFilter ?? null,
      folderFilter: params.folderFilter ?? null,
    }),

  getAllTags: () => invoke<TagCount[]>("get_all_tags"),

  getNotesByTag: (tag: string) =>
    invoke<string[]>("get_notes_by_tag", { tag }),

  listBookmarks: () => invoke<BookmarkItem[]>("list_bookmarks"),

  addBookmark: (itemType: string, target: string, title: string) =>
    invoke<BookmarkItem>("add_bookmark", { itemType, target, title }),

  removeBookmark: (id: string) => invoke<void>("remove_bookmark", { id }),

  getSettings: () => invoke<WorkspaceSettings>("get_settings"),

  saveSettings: (settings: WorkspaceSettings) =>
    invoke<void>("save_settings", { settings }),

  checkIntegrity: () => invoke<IntegrityReport>("check_integrity"),

  exportBackup: () => invoke<BackupPayload>("export_backup"),

  importBackup: (payload: BackupPayload) =>
    invoke<number>("import_backup", { payload }),

  importMarkdownFiles: (files: Array<[string, string]>) =>
    invoke<string[]>("import_markdown_files", { files }),

  listDatabaseRecords: (folderPrefix?: string | null) =>
    invoke<FolderDatabaseSummary>("list_database_records", {
      folderPrefix: folderPrefix ?? null,
    }),

  getCalendarEntries: () => invoke<CalendarEntry[]>("get_calendar_entries"),

  rescheduleNoteDate: (path: string, newDate: string) =>
    invoke<NoteDocument>("reschedule_note_date", { path, newDate }),

  listReminders: (includeCompleted: boolean) =>
    invoke<ReminderItem[]>("list_reminders", { includeCompleted }),

  createReminder: (
    title: string,
    notePath: string | null,
    dueAt: string,
    recurrence: string
  ) =>
    invoke<ReminderItem>("create_reminder", {
      title,
      notePath,
      dueAt,
      recurrence,
    }),

  toggleReminder: (id: string) =>
    invoke<ReminderItem | null>("toggle_reminder", { id }),

  deleteReminder: (id: string) => invoke<void>("delete_reminder", { id }),
};
