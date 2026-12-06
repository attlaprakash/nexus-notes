import React, { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  FolderOpen,
  Keyboard,
  Palette,
  Plug,
  RefreshCw,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { BUILTIN_PLUGINS } from "../plugins/pluginSystem";
import { nexusApi } from "../services/tauriClient";
import { useNexusStore } from "../store/useNexusStore";
import type { BackupPayload, IntegrityReport } from "../types/nexus";

const ACCENT_PRESETS = [
  "#6366f1",
  "#8b5cf6",
  "#0ea5e9",
  "#10b981",
  "#f59e0b",
  "#ec4899",
];

export const SettingsView: React.FC = () => {
  const {
    settings,
    stats,
    updateSettings,
    initVault,
    refreshVault,
    setToast,
  } = useNexusStore();

  const [section, setSection] = useState<
    "appearance" | "editor" | "vault" | "shortcuts" | "plugins" | "data"
  >("appearance");
  const [capturingKey, setCapturingKey] = useState<string | null>(null);
  const [integrity, setIntegrity] = useState<IntegrityReport | null>(null);
  const [checkingIntegrity, setCheckingIntegrity] = useState(false);

  const handleShortcutCapture = (
    e: React.KeyboardEvent,
    actionId: string
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const parts: string[] = [];
    if (e.ctrlKey || e.metaKey) parts.push("Ctrl");
    if (e.shiftKey) parts.push("Shift");
    if (e.altKey) parts.push("Alt");
    const key = e.key.length === 1 ? e.key.toUpperCase() : e.key;
    if (!["Control", "Shift", "Alt", "Meta"].includes(e.key)) {
      parts.push(key);
      const combo = parts.join("+");
      updateSettings({
        keybindings: { ...settings.keybindings, [actionId]: combo },
      });
      setCapturingKey(null);
    }
  };

  const togglePlugin = (pluginId: string) => {
    const enabled = settings.enabledPlugins.includes(pluginId);
    const next = enabled
      ? settings.enabledPlugins.filter((id) => id !== pluginId)
      : [...settings.enabledPlugins, pluginId];
    updateSettings({ enabledPlugins: next });
  };

  const handleRunIntegrityCheck = async () => {
    setCheckingIntegrity(true);
    try {
      const report = await nexusApi.checkIntegrity();
      setIntegrity(report);
    } catch (e) {
      setToast(`Integrity check failed: ${String(e)}`);
    } finally {
      setCheckingIntegrity(false);
    }
  };

  const handleExportBackup = async () => {
    try {
      const backup = await nexusApi.exportBackup();
      const blob = new Blob([JSON.stringify(backup, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `nexus-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setToast(`Exported ${backup.notes.length} note(s) to JSON backup`);
    } catch (e) {
      setToast(`Backup export failed: ${String(e)}`);
    }
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const raw = await file.text();
      const payload = JSON.parse(raw) as BackupPayload;
      const count = await nexusApi.importBackup(payload);
      await refreshVault();
      setToast(`Restored ${count} note(s) from backup`);
    } catch (err) {
      setToast(`Backup import failed: ${String(err)}`);
    }
    e.target.value = "";
  };

  const handleSwitchVault = async () => {
    try {
      const selected = await openDialog({
        directory: true,
        multiple: false,
        title: "Choose Vault Folder",
      });
      if (typeof selected === "string" && selected) {
        await initVault(selected);
      }
    } catch {
      // cancelled
    }
  };

  return (
    <div className="flex h-full overflow-hidden bg-[var(--bg-primary)]">
      {/* Settings Nav */}
      <aside className="w-52 shrink-0 border-r border-[var(--border-color)] bg-[var(--bg-secondary)] p-3 space-y-1">
        <div className="mb-3 px-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          Settings
        </div>
        {(
          [
            { id: "appearance", label: "Appearance", icon: Palette },
            { id: "editor", label: "Editor & Files", icon: FolderOpen },
            { id: "shortcuts", label: "Shortcuts", icon: Keyboard },
            { id: "plugins", label: "Plugins", icon: Plug },
            { id: "data", label: "Data & Integrity", icon: Database },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setSection(id)}
            className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition ${
              section === id
                ? "bg-[var(--accent)]/20 text-[var(--accent)]"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]"
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </aside>

      {/* Settings Body */}
      <div className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-2xl space-y-6">
          {section === "appearance" && (
            <>
              <h2 className="text-base font-semibold">Appearance & Theme</h2>

              <div className="space-y-4 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-sm font-medium">Color Theme</div>
                    <div className="text-xs text-[var(--text-muted)]">
                      Switch between dark obsidian and light paper mode
                    </div>
                  </div>
                  <div className="flex rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => updateSettings({ theme: "dark" })}
                      className={`rounded-md px-3 py-1 ${
                        settings.theme === "dark"
                          ? "bg-[var(--accent)] text-white"
                          : "text-[var(--text-secondary)]"
                      }`}
                    >
                      Dark
                    </button>
                    <button
                      type="button"
                      onClick={() => updateSettings({ theme: "light" })}
                      className={`rounded-md px-3 py-1 ${
                        settings.theme === "light"
                          ? "bg-[var(--accent)] text-white"
                          : "text-[var(--text-secondary)]"
                      }`}
                    >
                      Light
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-[var(--border-color)] pt-4">
                  <div>
                    <div className="text-sm font-medium">Accent Color</div>
                    <div className="text-xs text-[var(--text-muted)]">
                      Customize highlights, active tabs, and graph nodes
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {ACCENT_PRESETS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => updateSettings({ accentColor: c })}
                        style={{ backgroundColor: c }}
                        className={`h-5 w-5 rounded-full ring-offset-2 ring-offset-[var(--bg-secondary)] ${
                          settings.accentColor === c ? "ring-2 ring-white" : ""
                        }`}
                      />
                    ))}
                    <input
                      type="color"
                      value={settings.accentColor}
                      onChange={(e) =>
                        updateSettings({ accentColor: e.target.value })
                      }
                      className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-[var(--border-color)] pt-4">
                  <div>
                    <div className="text-sm font-medium">
                      Editor Font Size ({settings.fontSize}px)
                    </div>
                    <div className="text-xs text-[var(--text-muted)]">
                      Adjust body font size across editing and reading modes
                    </div>
                  </div>
                  <input
                    type="range"
                    min={12}
                    max={22}
                    value={settings.fontSize}
                    onChange={(e) =>
                      updateSettings({ fontSize: Number(e.target.value) })
                    }
                    className="w-36 accent-[var(--accent)]"
                  />
                </div>

                <div className="flex items-center justify-between border-t border-[var(--border-color)] pt-4">
                  <div>
                    <div className="text-sm font-medium">
                      Readable Line Width ({settings.lineWidth}px)
                    </div>
                  </div>
                  <input
                    type="range"
                    min={560}
                    max={1100}
                    step={20}
                    value={settings.lineWidth}
                    onChange={(e) =>
                      updateSettings({ lineWidth: Number(e.target.value) })
                    }
                    className="w-36 accent-[var(--accent)]"
                  />
                </div>

                <div className="border-t border-[var(--border-color)] pt-4">
                  <label className="mb-1.5 block text-sm font-medium">
                    Custom CSS Snippet
                  </label>
                  <textarea
                    rows={4}
                    value={settings.customCss}
                    onChange={(e) =>
                      updateSettings({ customCss: e.target.value })
                    }
                    placeholder="/* Optional workspace CSS overrides */"
                    className="w-full rounded-lg bg-[var(--bg-primary)] p-2.5 font-mono text-xs outline-none ring-1 ring-[var(--border-color)] focus:ring-[var(--accent)]"
                  />
                </div>
              </div>
            </>
          )}

          {section === "editor" && (
            <>
              <h2 className="text-base font-semibold">
                Editor, Daily Notes & Folders
              </h2>

              <div className="space-y-4 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-4 text-sm">
                <label className="flex items-center justify-between">
                  <span>Show Line Numbers</span>
                  <input
                    type="checkbox"
                    checked={settings.lineNumbers}
                    onChange={(e) =>
                      updateSettings({ lineNumbers: e.target.checked })
                    }
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                </label>

                <label className="flex items-center justify-between border-t border-[var(--border-color)] pt-3">
                  <span>Spellcheck</span>
                  <input
                    type="checkbox"
                    checked={settings.spellcheck}
                    onChange={(e) =>
                      updateSettings({ spellcheck: e.target.checked })
                    }
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                </label>

                <div className="grid grid-cols-2 gap-3 border-t border-[var(--border-color)] pt-3">
                  <div>
                    <label className="mb-1 block text-xs text-[var(--text-muted)]">
                      Daily Notes Folder
                    </label>
                    <input
                      value={settings.dailyNotesFolder}
                      onChange={(e) =>
                        updateSettings({ dailyNotesFolder: e.target.value })
                      }
                      className="w-full rounded bg-[var(--bg-primary)] px-2.5 py-1.5 text-xs outline-none ring-1 ring-[var(--border-color)]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[var(--text-muted)]">
                      Date Format (e.g. %Y-%m-%d or YYYY-MM-DD)
                    </label>
                    <input
                      value={settings.dailyNotesFormat}
                      onChange={(e) =>
                        updateSettings({ dailyNotesFormat: e.target.value })
                      }
                      className="w-full rounded bg-[var(--bg-primary)] px-2.5 py-1.5 text-xs outline-none ring-1 ring-[var(--border-color)]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[var(--text-muted)]">
                      Templates Folder
                    </label>
                    <input
                      value={settings.templatesFolder}
                      onChange={(e) =>
                        updateSettings({ templatesFolder: e.target.value })
                      }
                      className="w-full rounded bg-[var(--bg-primary)] px-2.5 py-1.5 text-xs outline-none ring-1 ring-[var(--border-color)]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[var(--text-muted)]">
                      Attachments Folder
                    </label>
                    <input
                      value={settings.attachmentsFolder}
                      onChange={(e) =>
                        updateSettings({ attachmentsFolder: e.target.value })
                      }
                      className="w-full rounded bg-[var(--bg-primary)] px-2.5 py-1.5 text-xs outline-none ring-1 ring-[var(--border-color)]"
                    />
                  </div>
                </div>
              </div>
            </>
          )}

          {section === "shortcuts" && (
            <>
              <h2 className="text-base font-semibold">Keyboard Shortcuts</h2>
              <p className="text-xs text-[var(--text-muted)]">
                Click any shortcut pill and press your desired key combination.
              </p>
              <div className="divide-y divide-[var(--border-color)] rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)]">
                {Object.entries(settings.keybindings).map(([action, combo]) => (
                  <div
                    key={action}
                    className="flex items-center justify-between px-4 py-2.5 text-xs"
                  >
                    <span className="font-medium capitalize">
                      {action.replace(/([A-Z])/g, " $1")}
                    </span>
                    <button
                      type="button"
                      onClick={() => setCapturingKey(action)}
                      onKeyDown={(e) =>
                        capturingKey === action &&
                        handleShortcutCapture(e, action)
                      }
                      className={`rounded-md px-3 py-1 font-mono text-[11px] ring-1 ${
                        capturingKey === action
                          ? "bg-[var(--accent)] text-white ring-[var(--accent)]"
                          : "bg-[var(--bg-primary)] text-[var(--text-secondary)] ring-[var(--border-color)]"
                      }`}
                    >
                      {capturingKey === action ? "Press keys..." : combo}
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}

          {section === "plugins" && (
            <>
              <h2 className="text-base font-semibold">
                Nexus Plugin Architecture
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Modular plugins extend the command palette, bottom status bar, and workspace styling.
              </p>
              <div className="space-y-2.5">
                {BUILTIN_PLUGINS.map((plugin) => {
                  const enabled = settings.enabledPlugins.includes(plugin.id);
                  return (
                    <div
                      key={plugin.id}
                      className="flex items-start justify-between gap-4 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-4"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold">
                            {plugin.name}
                          </span>
                          <span className="rounded bg-[var(--bg-primary)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                            v{plugin.version}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-[var(--text-secondary)]">
                          {plugin.description}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => togglePlugin(plugin.id)}
                        className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                          enabled
                            ? "bg-[var(--accent)] text-white"
                            : "border border-[var(--border-color)] bg-[var(--bg-primary)] text-[var(--text-secondary)]"
                        }`}
                      >
                        {enabled ? "Enabled" : "Enable"}
                      </button>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {section === "data" && (
            <>
              <h2 className="text-base font-semibold">
                Vault Storage, Backups & Integrity
              </h2>

              <div className="space-y-4 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-semibold uppercase text-[var(--text-muted)]">
                      Active Vault Directory
                    </div>
                    <div className="mt-0.5 font-mono text-xs text-[var(--text-primary)]">
                      {stats?.vaultPath}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSwitchVault}
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] px-2.5 py-1.5 text-xs hover:border-[var(--accent)]"
                    >
                      <FolderOpen className="h-3.5 w-3.5" /> Switch Vault
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await nexusApi.reindexVault();
                        await refreshVault();
                        setToast("Vault reindexed");
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] px-2.5 py-1.5 text-xs hover:border-[var(--accent)]"
                    >
                      <RefreshCw className="h-3.5 w-3.5" /> Reindex
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-color)] pt-4">
                  <button
                    type="button"
                    onClick={handleExportBackup}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"
                  >
                    <Download className="h-3.5 w-3.5" /> Export JSON Backup
                  </button>

                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-1.5 text-xs hover:border-[var(--accent)]">
                    <Upload className="h-3.5 w-3.5" /> Restore JSON Backup
                    <input
                      type="file"
                      accept=".json"
                      onChange={handleImportBackup}
                      className="hidden"
                    />
                  </label>

                  <button
                    type="button"
                    onClick={handleRunIntegrityCheck}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-1.5 text-xs hover:border-[var(--accent)]"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {checkingIntegrity
                      ? "Checking..."
                      : "Run Link Integrity Check"}
                  </button>
                </div>

                {integrity && (
                  <div className="space-y-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] p-3 text-xs">
                    <div className="flex items-center gap-2 font-semibold">
                      {integrity.brokenLinks.length === 0 ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                      ) : (
                        <AlertTriangle className="h-4 w-4 text-amber-400" />
                      )}
                      <span>
                        Scanned {integrity.totalNotes} notes ·{" "}
                        {integrity.brokenLinks.length} unresolved link(s) ·{" "}
                        {integrity.orphanNotes.length} orphan note(s)
                      </span>
                    </div>
                    {integrity.brokenLinks.length > 0 && (
                      <div className="max-h-36 overflow-y-auto space-y-1 text-[11px] text-amber-300">
                        {integrity.brokenLinks.map((bl, idx) => (
                          <div key={idx}>
                            {bl.sourcePath} (L{bl.lineNumber}) →{" "}
                            {bl.targetRaw}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
