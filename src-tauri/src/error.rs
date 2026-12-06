use serde::Serialize;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum NexusError {
    #[error("Invalid path: {0}")]
    InvalidPath(String),

    #[error("Resource not found: {0}")]
    NotFound(String),

    #[error("Resource already exists: {0}")]
    AlreadyExists(String),

    #[error("Invalid input: {0}")]
    InvalidInput(String),

    #[error("Conflict detected on {path}: file was modified externally")]
    Conflict {
        path: String,
        disk_hash: String,
        disk_content: String,
    },

    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),

    #[error("Database error: {0}")]
    Database(#[from] sqlx::Error),

    #[error("Migration error: {0}")]
    Migration(#[from] sqlx::migrate::MigrateError),

    #[error("Search engine error: {0}")]
    Search(String),

    #[error("YAML parse error: {0}")]
    Yaml(#[from] serde_yaml::Error),

    #[error("JSON error: {0}")]
    Json(#[from] serde_json::Error),

    #[error("Watcher error: {0}")]
    Watcher(String),
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SerializableError {
    pub code: &'static str,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub disk_hash: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub disk_content: Option<String>,
}

impl From<&NexusError> for SerializableError {
    fn from(err: &NexusError) -> Self {
        match err {
            NexusError::Conflict {
                disk_hash,
                disk_content,
                ..
            } => Self {
                code: "CONFLICT",
                message: err.to_string(),
                disk_hash: Some(disk_hash.clone()),
                disk_content: Some(disk_content.clone()),
            },
            _ => {
                let code = match err {
                    NexusError::InvalidPath(_) => "INVALID_PATH",
                    NexusError::NotFound(_) => "NOT_FOUND",
                    NexusError::AlreadyExists(_) => "ALREADY_EXISTS",
                    NexusError::InvalidInput(_) => "INVALID_INPUT",
                    NexusError::Conflict { .. } => "CONFLICT",
                    NexusError::Io(_) => "IO_ERROR",
                    NexusError::Database(_) => "DATABASE_ERROR",
                    NexusError::Migration(_) => "MIGRATION_ERROR",
                    NexusError::Search(_) => "SEARCH_ERROR",
                    NexusError::Yaml(_) => "YAML_ERROR",
                    NexusError::Json(_) => "JSON_ERROR",
                    NexusError::Watcher(_) => "WATCHER_ERROR",
                };
                Self {
                    code,
                    message: err.to_string(),
                    disk_hash: None,
                    disk_content: None,
                }
            }
        }
    }
}

impl Serialize for NexusError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        SerializableError::from(self).serialize(serializer)
    }
}

pub type NexusResult<T> = Result<T, NexusError>;
