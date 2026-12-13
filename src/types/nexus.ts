export interface FileEntry {
  id: string;
  name: string;
  path: string;
  isDir: boolean;
  extension: string | null;
  size: number;
  createdAt: string;
  updatedAt: string;
  children: FileEntry[];
}

export interface HeadingInfo {
  level: number;
  text: string;
  slug: string;
  line: number;
}

export interface LinkInfo {
  sourcePath: string;
  targetRaw: string;
  targetNote: string;
  resolvedPath: string | null;
  alias: string | null;
  heading: string | null;
  blockRef: string | null;
  isEmbed: boolean;
  lineNumber: number;
  contextSnippet: string;
}

export interface UnlinkedMention {
  sourcePath: string;
  sourceTitle: string;
  lineNumber: number;
  contextSnippet: string;
}

export interface NoteDocument {
  id: string;
  path: string;
  title: string;
  folder: string;
  content: string;
  contentHash?: string;
  htmlPreview: string;
  frontmatter: Record<string, unknown>;
  headings: HeadingInfo[];
  outgoingLinks: LinkInfo[];
  backlinks: LinkInfo[];
  unlinkedMentions: UnlinkedMention[];
  tags: string[];
  blockIds: string[];
  wordCount: number;
  charCount: number;
  readingTimeMinutes: number;
  createdAt: string;
  updatedAt: string;
}

export interface SearchQuery {
  query: string;
  fuzzy: boolean;
  exactPhrase: boolean;
  tagFilter?: string | null;
  folderFilter?: string | null;
  limit?: number;
}

export interface SearchHit {
  path: string;
  title: string;
  folder: string;
  snippet: string;
  score: number;
  tags: string[];
}

export interface GraphNode {
  id: string;
  path: string;
  title: string;
  folder: string;
  tags: string[];
  linkCount: number;
  isOrphan: boolean;
  isUnresolved: boolean;
}

export interface GraphEdge {
  source: string;
  target: string;
  isEmbed: boolean;
}

export interface GraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface BookmarkItem {
  id: string;
  itemType: string;
  target: string;
  title: string;
  sortOrder: number;
  createdAt: string;
}

export interface TagCount {
  tag: string;
  count: number;
}

export interface VaultStats {
  vaultPath: string;
  vaultName: string;
  noteCount: number;
  folderCount: number;
  tagCount: number;
  linkCount: number;
  unresolvedLinkCount: number;
  attachmentCount: number;
}

export type TabKind =
  | "note"
  | "graph"
  | "canvas"
  | "search"
  | "settings"
  | "home"
  | "help"
  | "calendar"
  | "database";

export type ThemePreset =
  | "charcoal-forest"
  | "deep-moss"
  | "crimson-noir"
  | "warm-paper";

export interface WorkspaceTab {
  id: string;
  kind: TabKind;
  path?: string | null;
  title: string;
}

export type EditorMode = "source" | "live" | "reading";

export interface WorkspaceSettings {
  theme: "dark" | "light";
  themePreset: ThemePreset;
  accentColor: string;
  secondaryAccentColor: string;
  fontSize: number;
  fontFamily: string;
  monoFontFamily: string;
  editorMode: EditorMode;
  lineNumbers: boolean;
  lineWidth: number;
  tabSize: number;
  spellcheck: boolean;
  dailyNotesFolder: string;
  dailyNotesFormat: string;
  dailyNotesTemplate: string;
  templatesFolder: string;
  attachmentsFolder: string;
  sortOrder: string;
  leftSidebarOpen: boolean;
  rightSidebarOpen: boolean;
  leftSidebarWidth: number;
  rightSidebarWidth: number;
  openTabs: WorkspaceTab[];
  activeTabId: string | null;
  splitPaneEnabled: boolean;
  secondaryTabs: WorkspaceTab[];
  secondaryActiveTabId: string | null;
  keybindings: Record<string, string>;
  enabledPlugins: string[];
  pluginConfigs: Record<string, unknown>;
  customCss: string;
  onboardingCompletedSteps: string[];
  onboardingDismissed: boolean;
  performanceMode: "auto" | "balanced" | "low-resource";
}

export interface IntegrityReport {
  totalNotes: number;
  brokenLinks: LinkInfo[];
  orphanNotes: string[];
  duplicateTitles: string[];
  invalidFrontmatter: string[];
}

export interface BackupNoteEntry {
  path: string;
  content: string;
}

export interface BackupPayload {
  version: string;
  exportedAt: string;
  vaultName: string;
  notes: BackupNoteEntry[];
  canvases: BackupNoteEntry[];
  bookmarks: BookmarkItem[];
  settings: WorkspaceSettings;
}

export interface RenameResult {
  oldPath: string;
  newPath: string;
  updatedNotes: string[];
}

export interface TaskItem {
  lineNumber: number;
  text: string;
  checked: boolean;
  taskIndex: number;
}

export interface DatabaseRecord {
  path: string;
  title: string;
  folder: string;
  frontmatter: Record<string, unknown>;
  tags: string[];
  tasks: TaskItem[];
  tasksTotal: number;
  tasksDone: number;
  excerpt: string;
  wordCount: number;
  updatedAt: string;
}

export interface FolderDatabaseSummary {
  records: DatabaseRecord[];
  totalBudget: number;
  totalAmount: number;
  totalIncome: number;
  totalExpense: number;
  netBalance: number;
  totalTasks: number;
  completedTasks: number;
}

export interface CalendarEntry {
  path: string;
  title: string;
  date: string;
  eventTime: string | null;
  dateType: string;
  amount: number | null;
  status: string | null;
  paid: boolean | null;
  icon: string | null;
  tasks: TaskItem[];
}

export interface NoteVersionInfo {
  id: string;
  notePath: string;
  contentHash: string;
  reason: string;
  createdAt: string;
}

export interface SystemProfile {
  cpuCores: number;
  totalRamMb: number;
  osName: string;
  recommendedMode: "balanced" | "low-resource" | string;
}

export interface VaultInitResult {
  vaultPath: string;
  stats: VaultStats;
  settings: WorkspaceSettings;
  tree: FileEntry[];
}

export interface ReminderItem {
  id: string;
  title: string;
  notePath: string | null;
  dueAt: string;
  recurrence: "none" | "daily" | "weekly" | "monthly" | string;
  completed: boolean;
  createdAt: string;
  updatedAt: string;
}
