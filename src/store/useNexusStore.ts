import { create } from "zustand";
import { nexusApi } from "../services/tauriClient";
import type {
  BookmarkItem,
  EditorMode,
  FileEntry,
  NoteDocument,
  SystemProfile,
  TabKind,
  TagCount,
  VaultStats,
  WorkspaceSettings,
  WorkspaceTab,
} from "../types/nexus";

export type PaneId = "primary" | "secondary";
export type LeftSidebarView = "files" | "search" | "bookmarks" | "tags";
export type RightSidebarView = "backlinks" | "outline" | "properties" | "local-graph";

const DEFAULT_SETTINGS: WorkspaceSettings = {
  theme: "dark",
  themePreset: "charcoal-forest",
  accentColor: "#2E7D5B",
  secondaryAccentColor: "#C93B4B",
  fontSize: 15,
  fontFamily: "Inter, -apple-system, BlinkMacSystemFont, sans-serif",
  monoFontFamily: "'JetBrains Mono', 'Cascadia Code', Consolas, monospace",
  editorMode: "live",
  lineNumbers: true,
  lineWidth: 780,
  tabSize: 2,
  spellcheck: true,
  dailyNotesFolder: "Daily Notes",
  dailyNotesFormat: "%Y-%m-%d",
  dailyNotesTemplate: "",
  templatesFolder: "Templates",
  attachmentsFolder: "Attachments",
  sortOrder: "name-asc",
  leftSidebarOpen: true,
  rightSidebarOpen: true,
  leftSidebarWidth: 268,
  rightSidebarWidth: 300,
  openTabs: [],
  activeTabId: null,
  splitPaneEnabled: false,
  secondaryTabs: [],
  secondaryActiveTabId: null,
  keybindings: {
    commandPalette: "Ctrl+P",
    quickSwitcher: "Ctrl+O",
    newNote: "Ctrl+N",
    dailyNote: "Ctrl+D",
    toggleSearch: "Ctrl+Shift+F",
    toggleGraph: "Ctrl+G",
    toggleCalendar: "Ctrl+Shift+C",
    toggleMode: "Ctrl+E",
    saveNote: "Ctrl+S",
    toggleLeftSidebar: "Ctrl+\\",
    toggleRightSidebar: "Ctrl+Shift+\\",
  },
  enabledPlugins: ["reading-stats", "pomodoro-timer", "focus-mode"],
  pluginConfigs: {},
  customCss: "",
  onboardingCompletedSteps: [],
  onboardingDismissed: false,
  performanceMode: "auto",
};

export interface NoteConflictState {
  diskHash: string;
  diskContent: string;
}

interface NexusState {
  loading: boolean;
  error: string | null;
  toast: string | null;
  vaultPath: string | null;
  stats: VaultStats | null;
  systemProfile: SystemProfile | null;
  fileTree: FileEntry[];
  tags: TagCount[];
  bookmarks: BookmarkItem[];
  settings: WorkspaceSettings;

  activePane: PaneId;
  leftSidebarView: LeftSidebarView;
  rightSidebarView: RightSidebarView;
  notesByPath: Record<string, NoteDocument>;
  draftContentByPath: Record<string, string>;
  noteConflicts: Record<string, NoteConflictState>;
  savingPaths: Record<string, boolean>;
  expandedFolders: Record<string, boolean>;
  jumpRequest: { path: string; line: number; ts: number } | null;

  commandPaletteOpen: boolean;
  quickSwitcherOpen: boolean;
  zenMode: boolean;

  pomodoroRunning: boolean;
  pomodoroSecondsLeft: number;

  initVault: (vaultPath?: string) => Promise<void>;
  refreshVault: () => Promise<void>;
  setToast: (msg: string | null) => void;
  setError: (err: string | null) => void;

  setLeftSidebarView: (view: LeftSidebarView) => void;
  setRightSidebarView: (view: RightSidebarView) => void;
  toggleFolderExpanded: (path: string) => void;
  setFolderExpanded: (path: string, expanded: boolean) => void;
  setActivePane: (pane: PaneId) => void;

  openNote: (path: string, opts?: { pane?: PaneId; line?: number }) => Promise<void>;
  openCanvas: (path: string, pane?: PaneId) => void;
  openDatabaseTab: (folderPath: string, pane?: PaneId) => void;
  openSpecialTab: (kind: Exclude<TabKind, "note" | "canvas" | "database">, title: string, pane?: PaneId) => void;
  completeOnboardingStep: (stepId: string) => void;
  setActiveTab: (pane: PaneId, tabId: string) => void;
  closeTab: (pane: PaneId, tabId: string) => void;
  toggleSplitPane: () => void;

  createNote: (path: string, content?: string) => Promise<NoteDocument | null>;
  updateDraftContent: (path: string, content: string) => void;
  saveNoteNow: (path: string, content?: string, opts?: { force?: boolean }) => Promise<void>;
  resolveNoteConflict: (path: string, resolution: "reload" | "overwrite") => Promise<void>;
  restoreNoteVersion: (versionId: string) => Promise<void>;
  createFolder: (path: string) => Promise<void>;
  renameOrMove: (oldPath: string, newPath: string) => Promise<void>;
  deleteItem: (path: string) => Promise<void>;
  duplicateNote: (path: string) => Promise<void>;
  toggleTaskCheckbox: (path: string, taskIndex: number) => Promise<void>;
  updateFrontmatter: (path: string, fm: Record<string, unknown>) => Promise<void>;
  openDailyNote: () => Promise<void>;
  createCanvasFile: (path: string) => Promise<void>;

  addBookmark: (itemType: string, target: string, title: string) => Promise<void>;
  removeBookmark: (id: string) => Promise<void>;

  updateSettings: (patch: Partial<WorkspaceSettings>) => Promise<void>;
  setEditorMode: (mode: EditorMode) => void;
  cycleEditorMode: () => void;

  setCommandPaletteOpen: (open: boolean) => void;
  setQuickSwitcherOpen: (open: boolean) => void;
  toggleZenMode: () => void;

  togglePomodoro: () => void;
  tickPomodoro: () => void;
}

let settingsSaveTimer: ReturnType<typeof setTimeout> | null = null;
const noteSaveTimers: Record<string, ReturnType<typeof setTimeout>> = {};

function persistSettingsDebounced(settings: WorkspaceSettings) {
  if (settingsSaveTimer) clearTimeout(settingsSaveTimer);
  settingsSaveTimer = setTimeout(() => {
    nexusApi.saveSettings(settings).catch(() => {});
  }, 250);
}

function makeTabId(kind: TabKind, path?: string | null): string {
  return path ? `${kind}::${path}` : `special::${kind}`;
}

export function isLowResourceEffective(
  settings: WorkspaceSettings,
  profile: SystemProfile | null
): boolean {
  if (settings.performanceMode === "low-resource") return true;
  if (settings.performanceMode === "balanced") return false;
  return profile?.recommendedMode === "low-resource";
}

function pruneNoteCache(
  notesByPath: Record<string, NoteDocument>,
  draftContentByPath: Record<string, string>,
  settings: WorkspaceSettings,
  maxCached: number
): {
  notesByPath: Record<string, NoteDocument>;
  draftContentByPath: Record<string, string>;
} {
  const keys = Object.keys(notesByPath);
  if (keys.length <= maxCached) {
    return { notesByPath, draftContentByPath };
  }
  const pinned = new Set<string>();
  for (const t of [...settings.openTabs, ...settings.secondaryTabs]) {
    if (t.kind === "note" && t.path) pinned.add(t.path);
  }
  const keepSet = new Set<string>(pinned);
  for (let i = keys.length - 1; i >= 0 && keepSet.size < maxCached; i--) {
    keepSet.add(keys[i]);
  }
  const nextNotes: Record<string, NoteDocument> = {};
  const nextDrafts: Record<string, string> = {};
  for (const k of keys) {
    if (keepSet.has(k)) {
      nextNotes[k] = notesByPath[k];
      if (draftContentByPath[k] !== undefined) {
        nextDrafts[k] = draftContentByPath[k];
      }
    }
  }
  return { notesByPath: nextNotes, draftContentByPath: nextDrafts };
}

export const useNexusStore = create<NexusState>((set, get) => ({
  loading: true,
  error: null,
  toast: null,
  vaultPath: null,
  stats: null,
  systemProfile: null,
  fileTree: [],
  tags: [],
  bookmarks: [],
  settings: DEFAULT_SETTINGS,

  activePane: "primary",
  leftSidebarView: "files",
  rightSidebarView: "backlinks",
  notesByPath: {},
  draftContentByPath: {},
  noteConflicts: {},
  savingPaths: {},
  expandedFolders: {},
  jumpRequest: null,

  commandPaletteOpen: false,
  quickSwitcherOpen: false,
  zenMode: false,

  pomodoroRunning: false,
  pomodoroSecondsLeft: 25 * 60,

  setToast: (toast) => set({ toast }),
  setError: (error) => set({ error }),

  initVault: async (vaultPath) => {
    set({ loading: true, error: null });
    try {
      const res = await nexusApi.openVault(vaultPath);
      const [tags, bookmarks, systemProfile] = await Promise.all([
        nexusApi.getAllTags(),
        nexusApi.listBookmarks(),
        nexusApi.getSystemProfile().catch(() => null),
      ]);

      const isNarrowViewport =
        typeof window !== "undefined" && window.innerWidth < 768;
      const mergedSettings: WorkspaceSettings = {
        ...DEFAULT_SETTINGS,
        ...res.settings,
        leftSidebarOpen: isNarrowViewport
          ? false
          : res.settings?.leftSidebarOpen ?? DEFAULT_SETTINGS.leftSidebarOpen,
        rightSidebarOpen: isNarrowViewport
          ? false
          : res.settings?.rightSidebarOpen ?? DEFAULT_SETTINGS.rightSidebarOpen,
        keybindings: {
          ...DEFAULT_SETTINGS.keybindings,
          ...(res.settings?.keybindings ?? {}),
        },
      };

      localStorage.setItem("nexus.lastVaultPath", res.vaultPath);

      set({
        loading: false,
        vaultPath: res.vaultPath,
        stats: res.stats,
        systemProfile,
        fileTree: res.tree,
        tags,
        bookmarks,
        settings: mergedSettings,
      });

      // Restore previously open note tabs
      const tabsToRestore = [
        ...(mergedSettings.openTabs ?? []),
        ...(mergedSettings.secondaryTabs ?? []),
      ];
      for (const tab of tabsToRestore) {
        if (tab.kind === "note" && tab.path) {
          nexusApi
            .readNote(tab.path)
            .then((doc) => {
              set((s) => ({
                notesByPath: { ...s.notesByPath, [doc.path]: doc },
                draftContentByPath: {
                  ...s.draftContentByPath,
                  [doc.path]: doc.content,
                },
              }));
            })
            .catch(() => {
              // Remove stale tab if deleted outside app
              get().closeTab("primary", tab.id);
              get().closeTab("secondary", tab.id);
            });
        }
      }
    } catch (e: unknown) {
      const msg =
        typeof e === "object" && e !== null && "message" in e
          ? String((e as { message: unknown }).message)
          : String(e);
      set({ loading: false, error: msg });
    }
  },

  refreshVault: async () => {
    const sortOrder = get().settings.sortOrder;
    try {
      const [stats, tree, tags, bookmarks] = await Promise.all([
        nexusApi.getVaultStats(),
        nexusApi.listFileTree(sortOrder),
        nexusApi.getAllTags(),
        nexusApi.listBookmarks(),
      ]);
      set({ stats, fileTree: tree, tags, bookmarks });
    } catch (e) {
      console.error("Failed to refresh vault", e);
    }
  },

  setLeftSidebarView: (leftSidebarView) => {
    set({ leftSidebarView });
    if (!get().settings.leftSidebarOpen) {
      get().updateSettings({ leftSidebarOpen: true });
    }
  },

  setRightSidebarView: (rightSidebarView) => {
    set({ rightSidebarView });
    if (!get().settings.rightSidebarOpen) {
      get().updateSettings({ rightSidebarOpen: true });
    }
  },

  toggleFolderExpanded: (path) =>
    set((s) => ({
      expandedFolders: {
        ...s.expandedFolders,
        [path]: !s.expandedFolders[path],
      },
    })),

  setFolderExpanded: (path, expanded) =>
    set((s) => ({
      expandedFolders: { ...s.expandedFolders, [path]: expanded },
    })),

  setActivePane: (activePane) => set({ activePane }),

  openNote: async (path, opts) => {
    const pane = opts?.pane ?? get().activePane;
    try {
      const doc = await nexusApi.readNote(path);
      const tabId = makeTabId("note", doc.path);
      const newTab: WorkspaceTab = {
        id: tabId,
        kind: "note",
        path: doc.path,
        title: doc.title,
      };

      set((s) => {
        const nextNotes = { ...s.notesByPath, [doc.path]: doc };
        const nextDrafts = {
          ...s.draftContentByPath,
          [doc.path]: s.draftContentByPath[doc.path] ?? doc.content,
        };
        // Expand parent folders automatically
        const nextExpanded = { ...s.expandedFolders };
        const parts = doc.path.split("/");
        for (let i = 1; i < parts.length; i++) {
          nextExpanded[parts.slice(0, i).join("/")] = true;
        }

        const key = pane === "primary" ? "openTabs" : "secondaryTabs";
        const activeKey =
          pane === "primary" ? "activeTabId" : "secondaryActiveTabId";
        const existing = s.settings[key];
        const nextTabs = existing.some((t) => t.id === tabId)
          ? existing.map((t) => (t.id === tabId ? newTab : t))
          : [...existing, newTab];

        const isNarrow =
          typeof window !== "undefined" && window.innerWidth < 768;
        const nextSettings: WorkspaceSettings = {
          ...s.settings,
          [key]: nextTabs,
          [activeKey]: tabId,
          leftSidebarOpen: isNarrow ? false : s.settings.leftSidebarOpen,
          splitPaneEnabled:
            pane === "secondary" ? true : s.settings.splitPaneEnabled,
        };
        persistSettingsDebounced(nextSettings);

        const maxCache = isLowResourceEffective(nextSettings, s.systemProfile)
          ? 15
          : 40;
        const pruned = pruneNoteCache(
          nextNotes,
          nextDrafts,
          nextSettings,
          maxCache
        );

        return {
          activePane: pane,
          notesByPath: pruned.notesByPath,
          draftContentByPath: pruned.draftContentByPath,
          expandedFolders: nextExpanded,
          settings: nextSettings,
          jumpRequest: opts?.line
            ? { path: doc.path, line: opts.line, ts: Date.now() }
            : s.jumpRequest,
        };
      });
    } catch (e: unknown) {
      const msg =
        typeof e === "object" && e !== null && "message" in e
          ? String((e as { message: unknown }).message)
          : String(e);
      set({ toast: `Could not open note: ${msg}` });
    }
  },

  openCanvas: (path, explicitPane) => {
    const pane = explicitPane ?? get().activePane;
    const tabId = makeTabId("canvas", path);
    const title = path.split("/").pop()?.replace(/\.canvas$/i, "") || path;
    const tab: WorkspaceTab = { id: tabId, kind: "canvas", path, title };

    set((s) => {
      const key = pane === "primary" ? "openTabs" : "secondaryTabs";
      const activeKey =
        pane === "primary" ? "activeTabId" : "secondaryActiveTabId";
      const existing = s.settings[key];
      const nextTabs = existing.some((t) => t.id === tabId)
        ? existing
        : [...existing, tab];
      const nextSettings: WorkspaceSettings = {
        ...s.settings,
        [key]: nextTabs,
        [activeKey]: tabId,
        splitPaneEnabled:
          pane === "secondary" ? true : s.settings.splitPaneEnabled,
      };
      persistSettingsDebounced(nextSettings);
      return { activePane: pane, settings: nextSettings };
    });
  },

  openSpecialTab: (kind, title, explicitPane) => {
    const pane = explicitPane ?? get().activePane;
    const tabId = makeTabId(kind, null);
    const tab: WorkspaceTab = { id: tabId, kind, title };

    set((s) => {
      const key = pane === "primary" ? "openTabs" : "secondaryTabs";
      const activeKey =
        pane === "primary" ? "activeTabId" : "secondaryActiveTabId";
      const existing = s.settings[key];
      const nextTabs = existing.some((t) => t.id === tabId)
        ? existing
        : [...existing, tab];
      const completed = [...(s.settings.onboardingCompletedSteps ?? [])];
      if (kind === "graph" && !completed.includes("graph")) completed.push("graph");
      if (kind === "calendar" && !completed.includes("calendar")) completed.push("calendar");
      const nextSettings: WorkspaceSettings = {
        ...s.settings,
        [key]: nextTabs,
        [activeKey]: tabId,
        splitPaneEnabled:
          pane === "secondary" ? true : s.settings.splitPaneEnabled,
        onboardingCompletedSteps: completed,
      };
      persistSettingsDebounced(nextSettings);
      return { activePane: pane, settings: nextSettings };
    });
  },

  openDatabaseTab: (folderPath, explicitPane) => {
    const pane = explicitPane ?? get().activePane;
    const norm = folderPath.trim();
    const tabId = makeTabId("database", norm || "__root__");
    const title = norm ? `${norm.split("/").pop()} Board` : "Vault Database";
    const tab: WorkspaceTab = { id: tabId, kind: "database", path: norm, title };

    set((s) => {
      const key = pane === "primary" ? "openTabs" : "secondaryTabs";
      const activeKey =
        pane === "primary" ? "activeTabId" : "secondaryActiveTabId";
      const existing = s.settings[key];
      const nextTabs = existing.some((t) => t.id === tabId)
        ? existing
        : [...existing, tab];
      const nextSettings: WorkspaceSettings = {
        ...s.settings,
        [key]: nextTabs,
        [activeKey]: tabId,
        splitPaneEnabled:
          pane === "secondary" ? true : s.settings.splitPaneEnabled,
      };
      persistSettingsDebounced(nextSettings);
      return { activePane: pane, settings: nextSettings };
    });
  },

  completeOnboardingStep: (stepId) => {
    set((s) => {
      const curr = s.settings.onboardingCompletedSteps ?? [];
      if (curr.includes(stepId)) return s;
      const nextSettings = {
        ...s.settings,
        onboardingCompletedSteps: [...curr, stepId],
      };
      persistSettingsDebounced(nextSettings);
      return { settings: nextSettings };
    });
  },

  setActiveTab: (pane, tabId) => {
    set((s) => {
      const activeKey =
        pane === "primary" ? "activeTabId" : "secondaryActiveTabId";
      const nextSettings = { ...s.settings, [activeKey]: tabId };
      persistSettingsDebounced(nextSettings);
      return { activePane: pane, settings: nextSettings };
    });
  },

  closeTab: (pane, tabId) => {
    set((s) => {
      const key = pane === "primary" ? "openTabs" : "secondaryTabs";
      const activeKey =
        pane === "primary" ? "activeTabId" : "secondaryActiveTabId";
      const existing = s.settings[key];
      const idx = existing.findIndex((t) => t.id === tabId);
      if (idx === -1) return s;

      const nextTabs = existing.filter((t) => t.id !== tabId);
      let nextActive = s.settings[activeKey];
      if (nextActive === tabId) {
        const fallback = nextTabs[idx] ?? nextTabs[idx - 1] ?? null;
        nextActive = fallback ? fallback.id : null;
      }

      const splitStillOpen =
        pane === "secondary" && nextTabs.length === 0
          ? false
          : s.settings.splitPaneEnabled;

      const nextSettings: WorkspaceSettings = {
        ...s.settings,
        [key]: nextTabs,
        [activeKey]: nextActive,
        splitPaneEnabled: splitStillOpen,
      };
      persistSettingsDebounced(nextSettings);
      const maxCache = isLowResourceEffective(nextSettings, s.systemProfile)
        ? 15
        : 40;
      const pruned = pruneNoteCache(
        s.notesByPath,
        s.draftContentByPath,
        nextSettings,
        maxCache
      );
      return {
        settings: nextSettings,
        notesByPath: pruned.notesByPath,
        draftContentByPath: pruned.draftContentByPath,
        activePane: !splitStillOpen ? "primary" : s.activePane,
      };
    });
  },

  toggleSplitPane: () => {
    const s = get();
    const nextSplit = !s.settings.splitPaneEnabled;
    if (nextSplit && s.settings.secondaryTabs.length === 0) {
      // Clone current active tab into secondary pane if available
      const primaryActive = s.settings.openTabs.find(
        (t) => t.id === s.settings.activeTabId
      );
      if (primaryActive) {
        const nextSettings = {
          ...s.settings,
          splitPaneEnabled: true,
          secondaryTabs: [primaryActive],
          secondaryActiveTabId: primaryActive.id,
        };
        persistSettingsDebounced(nextSettings);
        set({ settings: nextSettings, activePane: "secondary" });
        return;
      }
    }
    const nextSettings = { ...s.settings, splitPaneEnabled: nextSplit };
    persistSettingsDebounced(nextSettings);
    set({
      settings: nextSettings,
      activePane: nextSplit ? s.activePane : "primary",
    });
  },

  createNote: async (path, content) => {
    try {
      const cleanName = path.split("/").pop()?.replace(/\.md$/i, "") ?? "Untitled";
      const body = content ?? `# ${cleanName}\n\n`;
      const doc = await nexusApi.createNote(path, body);
      await get().refreshVault();
      await get().openNote(doc.path);
      return doc;
    } catch (e: unknown) {
      const msg =
        typeof e === "object" && e !== null && "message" in e
          ? String((e as { message: unknown }).message)
          : String(e);
      set({ toast: `Failed to create note: ${msg}` });
      return null;
    }
  },

  updateDraftContent: (path, content) => {
    set((s) => ({
      draftContentByPath: { ...s.draftContentByPath, [path]: content },
    }));

    if (noteSaveTimers[path]) clearTimeout(noteSaveTimers[path]);
    noteSaveTimers[path] = setTimeout(() => {
      get().saveNoteNow(path, content);
    }, 350);
  },

  saveNoteNow: async (path, explicitContent, opts) => {
    if (noteSaveTimers[path]) {
      clearTimeout(noteSaveTimers[path]);
      delete noteSaveTimers[path];
    }
    const content = explicitContent ?? get().draftContentByPath[path];
    if (content === undefined) return;
    const expectedHash = get().notesByPath[path]?.contentHash ?? null;

    set((s) => ({
      savingPaths: { ...s.savingPaths, [path]: true },
    }));

    try {
      const updated = await nexusApi.saveNoteChecked(
        path,
        content,
        expectedHash,
        opts?.force ?? false
      );
      set((s) => {
        const updateTabs = (tabs: WorkspaceTab[]) =>
          tabs.map((t) =>
            t.kind === "note" && t.path === path
              ? { ...t, title: updated.title }
              : t
          );
        const nextSettings = {
          ...s.settings,
          openTabs: updateTabs(s.settings.openTabs),
          secondaryTabs: updateTabs(s.settings.secondaryTabs),
        };
        const nextConflicts = { ...s.noteConflicts };
        delete nextConflicts[path];
        return {
          notesByPath: { ...s.notesByPath, [path]: updated },
          noteConflicts: nextConflicts,
          savingPaths: { ...s.savingPaths, [path]: false },
          settings: nextSettings,
        };
      });
      // Refresh tags & stats softly
      const [stats, tags] = await Promise.all([
        nexusApi.getVaultStats(),
        nexusApi.getAllTags(),
      ]);
      set({ stats, tags });
    } catch (e: unknown) {
      const errObj =
        typeof e === "object" && e !== null
          ? (e as { code?: string; diskHash?: string; diskContent?: string; message?: string })
          : null;
      if (
        errObj?.code === "CONFLICT" &&
        typeof errObj.diskHash === "string" &&
        typeof errObj.diskContent === "string"
      ) {
        set((s) => ({
          savingPaths: { ...s.savingPaths, [path]: false },
          noteConflicts: {
            ...s.noteConflicts,
            [path]: {
              diskHash: errObj.diskHash!,
              diskContent: errObj.diskContent!,
            },
          },
          toast: `External edit conflict on ${path}. Choose Reload or Keep Mine.`,
        }));
        return;
      }
      set((s) => ({
        savingPaths: { ...s.savingPaths, [path]: false },
        toast: `Save error: ${errObj?.message ?? String(e)}`,
      }));
    }
  },

  resolveNoteConflict: async (path, resolution) => {
    if (resolution === "reload") {
      const doc = await nexusApi.readNote(path);
      set((s) => {
        const nextConflicts = { ...s.noteConflicts };
        delete nextConflicts[path];
        return {
          notesByPath: { ...s.notesByPath, [path]: doc },
          draftContentByPath: { ...s.draftContentByPath, [path]: doc.content },
          noteConflicts: nextConflicts,
          toast: `Reloaded ${path} from disk`,
        };
      });
    } else {
      await get().saveNoteNow(path, undefined, { force: true });
      set({ toast: `Saved your version to ${path}` });
    }
  },

  restoreNoteVersion: async (versionId) => {
    try {
      const doc = await nexusApi.restoreNoteVersion(versionId);
      set((s) => {
        const nextConflicts = { ...s.noteConflicts };
        delete nextConflicts[doc.path];
        return {
          notesByPath: { ...s.notesByPath, [doc.path]: doc },
          draftContentByPath: { ...s.draftContentByPath, [doc.path]: doc.content },
          noteConflicts: nextConflicts,
          toast: `Restored previous version of ${doc.title}`,
        };
      });
      await get().refreshVault();
    } catch (e) {
      set({ toast: `Failed to restore version: ${String(e)}` });
    }
  },

  createFolder: async (path) => {
    try {
      await nexusApi.createFolder(path);
      set((s) => ({
        expandedFolders: { ...s.expandedFolders, [path]: true },
      }));
      await get().refreshVault();
    } catch (e: unknown) {
      const msg =
        typeof e === "object" && e !== null && "message" in e
          ? String((e as { message: unknown }).message)
          : String(e);
      set({ toast: `Failed to create folder: ${msg}` });
    }
  },

  renameOrMove: async (oldPath, newPath) => {
    if (oldPath === newPath) return;
    try {
      const res = await nexusApi.renameOrMove(oldPath, newPath);
      await get().refreshVault();

      // Update tabs & cached note paths
      set((s) => {
        const remapPath = (p: string) => {
          if (p === res.oldPath) return res.newPath;
          if (p.startsWith(`${res.oldPath}/`)) {
            return `${res.newPath}${p.slice(res.oldPath.length)}`;
          }
          return p;
        };

        const remapTabs = (tabs: WorkspaceTab[]) =>
          tabs.map((t) => {
            if (!t.path) return t;
            const nextP = remapPath(t.path);
            if (nextP === t.path) return t;
            const nextTitle =
              nextP.split("/").pop()?.replace(/\.(md|canvas)$/i, "") ?? t.title;
            return {
              ...t,
              id: makeTabId(t.kind, nextP),
              path: nextP,
              title: nextTitle,
            };
          });

        const nextOpen = remapTabs(s.settings.openTabs);
        const nextSec = remapTabs(s.settings.secondaryTabs);
        const nextActive = s.settings.activeTabId
          ? nextOpen.find((t) =>
              t.id.includes(remapPath(s.settings.activeTabId!.split("::")[1] ?? ""))
            )?.id ?? nextOpen[0]?.id ?? null
          : null;
        const nextSecActive = s.settings.secondaryActiveTabId
          ? nextSec.find((t) =>
              t.id.includes(
                remapPath(s.settings.secondaryActiveTabId!.split("::")[1] ?? "")
              )
            )?.id ?? nextSec[0]?.id ?? null
          : null;

        const nextSettings = {
          ...s.settings,
          openTabs: nextOpen,
          secondaryTabs: nextSec,
          activeTabId: nextActive,
          secondaryActiveTabId: nextSecActive,
        };
        persistSettingsDebounced(nextSettings);

        const nextNotes = { ...s.notesByPath };
        const nextDrafts = { ...s.draftContentByPath };
        delete nextNotes[res.oldPath];
        delete nextDrafts[res.oldPath];

        return {
          settings: nextSettings,
          notesByPath: nextNotes,
          draftContentByPath: nextDrafts,
          toast:
            res.updatedNotes.length > 0
              ? `Renamed & updated ${res.updatedNotes.length} linked note(s)`
              : `Moved to ${res.newPath}`,
        };
      });

      if (res.newPath.endsWith(".md")) {
        await get().openNote(res.newPath);
      }
    } catch (e: unknown) {
      const msg =
        typeof e === "object" && e !== null && "message" in e
          ? String((e as { message: unknown }).message)
          : String(e);
      set({ toast: `Rename failed: ${msg}` });
    }
  },

  deleteItem: async (path) => {
    try {
      await nexusApi.deleteItem(path);
      // Close any open tabs for deleted item or children
      const s = get();
      for (const tab of s.settings.openTabs) {
        if (tab.path === path || tab.path?.startsWith(`${path}/`)) {
          get().closeTab("primary", tab.id);
        }
      }
      for (const tab of s.settings.secondaryTabs) {
        if (tab.path === path || tab.path?.startsWith(`${path}/`)) {
          get().closeTab("secondary", tab.id);
        }
      }
      await get().refreshVault();
      set({ toast: `Deleted ${path}` });
    } catch (e: unknown) {
      const msg =
        typeof e === "object" && e !== null && "message" in e
          ? String((e as { message: unknown }).message)
          : String(e);
      set({ toast: `Delete failed: ${msg}` });
    }
  },

  duplicateNote: async (path) => {
    try {
      const doc = await nexusApi.duplicateNote(path);
      await get().refreshVault();
      await get().openNote(doc.path);
    } catch (e: unknown) {
      set({ toast: `Duplicate failed: ${String(e)}` });
    }
  },

  toggleTaskCheckbox: async (path, taskIndex) => {
    try {
      const updated = await nexusApi.toggleTaskCheckbox(path, taskIndex);
      set((s) => ({
        notesByPath: { ...s.notesByPath, [path]: updated },
        draftContentByPath: { ...s.draftContentByPath, [path]: updated.content },
      }));
    } catch (e) {
      set({ toast: `Failed to toggle task: ${String(e)}` });
    }
  },

  updateFrontmatter: async (path, fm) => {
    try {
      const updated = await nexusApi.updateFrontmatter(path, fm);
      set((s) => ({
        notesByPath: { ...s.notesByPath, [path]: updated },
        draftContentByPath: { ...s.draftContentByPath, [path]: updated.content },
      }));
      await get().refreshVault();
    } catch (e) {
      set({ toast: `Failed to update properties: ${String(e)}` });
    }
  },

  openDailyNote: async () => {
    const { dailyNotesFolder, dailyNotesFormat, dailyNotesTemplate } =
      get().settings;
    try {
      const doc = await nexusApi.openDailyNote(
        dailyNotesFolder,
        dailyNotesFormat,
        dailyNotesTemplate || undefined
      );
      await get().refreshVault();
      await get().openNote(doc.path);
    } catch (e) {
      set({ toast: `Daily note failed: ${String(e)}` });
    }
  },

  createCanvasFile: async (path) => {
    const norm = path.endsWith(".canvas") ? path : `${path}.canvas`;
    const initial = JSON.stringify(
      {
        nodes: [],
        edges: [],
        viewport: { x: 0, y: 0, zoom: 1 },
      },
      null,
      2
    );
    await nexusApi.saveCanvas(norm, initial);
    await get().refreshVault();
    get().openCanvas(norm);
  },

  addBookmark: async (itemType, target, title) => {
    await nexusApi.addBookmark(itemType, target, title);
    const bookmarks = await nexusApi.listBookmarks();
    set({ bookmarks, toast: `Bookmarked ${title}` });
  },

  removeBookmark: async (id) => {
    await nexusApi.removeBookmark(id);
    const bookmarks = await nexusApi.listBookmarks();
    set({ bookmarks });
  },

  updateSettings: async (patch) => {
    const nextSettings = { ...get().settings, ...patch };
    set({ settings: nextSettings });
    persistSettingsDebounced(nextSettings);
    if (patch.sortOrder !== undefined) {
      const tree = await nexusApi.listFileTree(patch.sortOrder);
      set({ fileTree: tree });
    }
  },

  setEditorMode: (editorMode) => {
    get().updateSettings({ editorMode });
  },

  cycleEditorMode: () => {
    const order: EditorMode[] = ["live", "source", "reading"];
    const curr = get().settings.editorMode;
    const next = order[(order.indexOf(curr) + 1) % order.length];
    get().updateSettings({ editorMode: next });
  },

  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  setQuickSwitcherOpen: (quickSwitcherOpen) => set({ quickSwitcherOpen }),
  toggleZenMode: () => set((s) => ({ zenMode: !s.zenMode })),

  togglePomodoro: () =>
    set((s) => ({
      pomodoroRunning: !s.pomodoroRunning,
      pomodoroSecondsLeft:
        s.pomodoroSecondsLeft <= 0 ? 25 * 60 : s.pomodoroSecondsLeft,
    })),

  tickPomodoro: () =>
    set((s) => {
      if (!s.pomodoroRunning) return s;
      if (s.pomodoroSecondsLeft <= 1) {
        return {
          pomodoroRunning: false,
          pomodoroSecondsLeft: 25 * 60,
          toast: "Focus sprint complete! Take a short break.",
        };
      }
      return { pomodoroSecondsLeft: s.pomodoroSecondsLeft - 1 };
    }),
}));
