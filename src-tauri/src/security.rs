use crate::error::{NexusError, NexusResult};
use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use tempfile::NamedTempFile;

const RESERVED_WINDOWS_NAMES: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

/// Normalize relative vault paths to forward-slash strings and reject traversal or invalid segments.
pub fn normalize_rel_path(rel_path: &str) -> NexusResult<String> {
    let trimmed = rel_path.trim().replace('\\', "/");
    if trimmed.is_empty() {
        return Err(NexusError::InvalidPath("Path cannot be empty".into()));
    }
    if trimmed.contains('\0') {
        return Err(NexusError::InvalidPath("Path contains null byte".into()));
    }
    if trimmed.starts_with('/') || (trimmed.len() >= 2 && trimmed.as_bytes()[1] == b':') {
        return Err(NexusError::InvalidPath(format!(
            "Absolute paths are not allowed: {rel_path}"
        )));
    }

    let mut clean_parts: Vec<&str> = Vec::new();
    for part in trimmed.split('/') {
        if part.is_empty() || part == "." {
            continue;
        }
        if part == ".." {
            return Err(NexusError::InvalidPath(format!(
                "Path traversal ('..') is forbidden: {rel_path}"
            )));
        }
        let stem = part.split('.').next().unwrap_or(part).to_ascii_uppercase();
        if RESERVED_WINDOWS_NAMES.contains(&stem.as_str()) {
            return Err(NexusError::InvalidPath(format!(
                "Reserved filename is not allowed: {part}"
            )));
        }
        if part.chars().any(|c| matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*')) {
            return Err(NexusError::InvalidPath(format!(
                "Invalid character in path segment: {part}"
            )));
        }
        clean_parts.push(part);
    }

    if clean_parts.is_empty() {
        return Err(NexusError::InvalidPath("Path resolved to empty".into()));
    }

    // Disallow touching internal .nexus metadata directory directly
    if clean_parts[0] == ".nexus" {
        return Err(NexusError::InvalidPath(
            "Access to internal .nexus directory is restricted".into(),
        ));
    }

    Ok(clean_parts.join("/"))
}

/// Resolve a relative vault path against `vault_root` and guarantee it remains inside `vault_root`.
pub fn resolve_vault_path(vault_root: &Path, rel_path: &str) -> NexusResult<PathBuf> {
    let normalized = normalize_rel_path(rel_path)?;
    let canonical_root = fs::canonicalize(vault_root)?;

    let mut candidate = canonical_root.clone();
    for segment in normalized.split('/') {
        candidate.push(segment);
    }

    // Verify every existing ancestor does not escape via symlink/junction
    let mut probe = candidate.as_path();
    while !probe.exists() {
        match probe.parent() {
            Some(p) => probe = p,
            None => break,
        }
    }
    let canonical_existing = fs::canonicalize(probe)?;
    if !canonical_existing.starts_with(&canonical_root) {
        return Err(NexusError::InvalidPath(
            "Resolved path escapes vault boundary".into(),
        ));
    }

    // Extra component check on the joined path
    for comp in candidate.strip_prefix(&canonical_root).map_err(|_| {
        NexusError::InvalidPath("Candidate path is outside vault root".into())
    })?.components() {
        if matches!(comp, Component::ParentDir | Component::RootDir | Component::Prefix(_)) {
            return Err(NexusError::InvalidPath("Invalid path component".into()));
        }
    }

    Ok(candidate)
}

/// Atomically write bytes to `target_path` by writing to a temporary file in the same directory
/// and persisting over the destination.
pub fn atomic_write(target_path: &Path, bytes: &[u8]) -> NexusResult<()> {
    let parent = target_path.parent().ok_or_else(|| {
        NexusError::InvalidPath("Target path has no parent directory".into())
    })?;
    fs::create_dir_all(parent)?;

    let mut tmp = NamedTempFile::new_in(parent)?;
    tmp.write_all(bytes)?;
    tmp.flush()?;
    tmp.as_file().sync_all()?;
    tmp.persist(target_path)
        .map_err(|e| NexusError::Io(e.error))?;
    Ok(())
}

/// Convert an absolute file path inside `vault_root` back to normalized forward-slash relative path.
pub fn to_rel_path(vault_root: &Path, abs_path: &Path) -> NexusResult<String> {
    let canonical_root = fs::canonicalize(vault_root)?;
    let canonical_abs = fs::canonicalize(abs_path)?;
    let rel = canonical_abs.strip_prefix(&canonical_root).map_err(|_| {
        NexusError::InvalidPath("Path is outside the active vault".into())
    })?;
    let s = rel
        .components()
        .filter_map(|c| match c {
            Component::Normal(os) => os.to_str(),
            _ => None,
        })
        .collect::<Vec<_>>()
        .join("/");
    Ok(s)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn rejects_path_traversal() {
        let dir = tempdir().unwrap();
        assert!(resolve_vault_path(dir.path(), "../secret.md").is_err());
        assert!(resolve_vault_path(dir.path(), "notes/../../secret.md").is_err());
        assert!(resolve_vault_path(dir.path(), "/etc/passwd").is_err());
        assert!(resolve_vault_path(dir.path(), "C:\\Windows\\system32").is_err());
        assert!(resolve_vault_path(dir.path(), ".nexus/nexus.db").is_err());
        assert!(resolve_vault_path(dir.path(), "CON.md").is_err());
    }

    #[test]
    fn resolves_valid_nested_path_and_atomic_writes() {
        let dir = tempdir().unwrap();
        let path = resolve_vault_path(dir.path(), "folder\\sub/note.md").unwrap();
        assert!(path.ends_with(Path::new("folder").join("sub").join("note.md")));
        atomic_write(&path, b"# Hello Nexus").unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "# Hello Nexus");
    }
}
