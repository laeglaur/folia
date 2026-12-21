use super::*;
fn database_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app_data_dir(app)?.join(DATABASE_FILE))
}

pub(super) fn open_database(app: &AppHandle) -> Result<Connection, String> {
    let connection = Connection::open(database_path(app)?).map_err(|error| error.to_string())?;
    configure_connection(&connection)?;
    Ok(connection)
}

fn configure_connection(connection: &Connection) -> Result<(), String> {
    connection
        .execute_batch(
            "PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;",
        )
        .map_err(|e| e.to_string())
}

pub(super) fn prepare(app: &AppHandle) -> Result<(), String> {
    let connection = open_database(app)?;
    initialize_database(&connection)?;
    #[cfg(target_os = "windows")]
    {
        let root = app_data_dir(app)?;
        let mut statement = connection
            .prepare("SELECT id, stored_path FROM attachments")
            .map_err(|e| e.to_string())?;
        let rows = statement
            .query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        drop(statement);
        for (id, old_path) in rows {
            let normalized = old_path.replace('\\', "/");
            if let Some((_, suffix)) = normalized.rsplit_once("/attachments/") {
                let relative = std::path::Path::new(suffix);
                if relative
                    .components()
                    .all(|part| matches!(part, std::path::Component::Normal(_)))
                {
                    let new_path = root.join(ATTACHMENTS_DIR).join(relative);
                    if new_path != std::path::Path::new(&old_path) && new_path.is_file() {
                        connection.execute("UPDATE attachments SET stored_path = ?1 WHERE id = ?2 AND stored_path != ?1", params![new_path.to_string_lossy(), id]).map_err(|e| e.to_string())?;
                    }
                }
            }
        }
    }
    Ok(())
}

pub(super) fn initialize_database(connection: &Connection) -> Result<(), String> {
    connection
        .execute_batch(
            "
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = NORMAL;
            PRAGMA busy_timeout = 5000;
            PRAGMA foreign_keys = ON;

            CREATE TABLE IF NOT EXISTS app_state (
              id INTEGER PRIMARY KEY CHECK (id = 1),
              state_json TEXT NOT NULL,
              updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS workspace_preferences (
              id INTEGER PRIMARY KEY CHECK (id = 1),
              active_notebook_id TEXT NOT NULL DEFAULT '',
              active_page_id TEXT NOT NULL DEFAULT '',
              shell TEXT NOT NULL DEFAULT 'typora-tilted',
              theme TEXT NOT NULL DEFAULT 'garden',
              content_theme TEXT NOT NULL DEFAULT 'notebook',
              open_card_window_block_id TEXT,
              expanded_page_ids_json TEXT NOT NULL DEFAULT '[]',
              show_page_metadata INTEGER NOT NULL DEFAULT 0,
              updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS notebooks (
              id TEXT PRIMARY KEY,
              name TEXT NOT NULL,
              page_ids_json TEXT NOT NULL DEFAULT '[]',
              metadata_json TEXT NOT NULL DEFAULT '{}',
              created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
              updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS pages (
              id TEXT PRIMARY KEY,
              notebook_id TEXT NOT NULL,
              parent_id TEXT,
              title TEXT NOT NULL,
              block_ids_json TEXT NOT NULL DEFAULT '[]',
              block_order TEXT NOT NULL DEFAULT 'asc',
              metadata_json TEXT NOT NULL DEFAULT '{}',
              content_json TEXT NOT NULL DEFAULT '{}',
              search_text TEXT NOT NULL DEFAULT '',
              created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
              updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );

            CREATE INDEX IF NOT EXISTS idx_pages_notebook_id ON pages(notebook_id);
            CREATE INDEX IF NOT EXISTS idx_pages_parent_id ON pages(parent_id);

            CREATE TABLE IF NOT EXISTS page_block_index (
              block_id TEXT PRIMARY KEY,
              page_id TEXT NOT NULL,
              notebook_id TEXT NOT NULL,
              sort_index INTEGER NOT NULL,
              created_at TEXT NOT NULL,
              updated_at TEXT NOT NULL,
              pinned INTEGER NOT NULL DEFAULT 0,
              collapsed INTEGER NOT NULL DEFAULT 0,
              plain_text TEXT NOT NULL DEFAULT '',
              block_json TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_page_block_index_page_id ON page_block_index(page_id);
            CREATE INDEX IF NOT EXISTS idx_page_block_index_pinned ON page_block_index(pinned, page_id);
            CREATE INDEX IF NOT EXISTS idx_page_block_index_calendar ON page_block_index(notebook_id, created_at);

            CREATE VIRTUAL TABLE IF NOT EXISTS fts_pages USING fts5(
              page_id UNINDEXED,
              title,
              search_text,
              metadata_text
            );

            CREATE TABLE IF NOT EXISTS operation_log (
              id TEXT PRIMARY KEY,
              timestamp TEXT NOT NULL,
              entity TEXT NOT NULL,
              entity_id TEXT NOT NULL,
              kind TEXT NOT NULL,
              payload_json TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS page_revisions (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              page_id TEXT NOT NULL,
              title TEXT NOT NULL,
              block_ids_json TEXT NOT NULL,
              block_order TEXT NOT NULL DEFAULT 'asc',
              metadata_json TEXT NOT NULL DEFAULT '{}',
              content_json TEXT NOT NULL,
              content_sha256 TEXT NOT NULL,
              size_bytes INTEGER NOT NULL DEFAULT 0,
              reason TEXT,
              page_updated_at TEXT NOT NULL,
              created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );

            CREATE INDEX IF NOT EXISTS idx_page_revisions_page_created
              ON page_revisions(page_id, created_at DESC, id DESC);

            CREATE TABLE IF NOT EXISTS trash_items (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              item_type TEXT NOT NULL,
              source_id TEXT NOT NULL,
              title TEXT NOT NULL,
              parent_id TEXT,
              snapshot_json TEXT NOT NULL,
              size_bytes INTEGER NOT NULL DEFAULT 0,
              deleted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );

            CREATE INDEX IF NOT EXISTS idx_trash_items_deleted_at
              ON trash_items(deleted_at DESC, id DESC);

            CREATE TABLE IF NOT EXISTS attachments (
              id TEXT PRIMARY KEY,
              original_path TEXT NOT NULL,
              stored_path TEXT NOT NULL,
              mime_type TEXT NOT NULL,
              size INTEGER NOT NULL,
              sha256 TEXT NOT NULL UNIQUE,
              created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS orphan_candidates (
              id TEXT PRIMARY KEY,
              first_seen TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TRIGGER IF NOT EXISTS reset_reimported_attachment
            AFTER UPDATE OF original_path ON attachments
            BEGIN
              DELETE FROM orphan_candidates WHERE id = NEW.id;
            END;
            ",
        )
        .map_err(|error| error.to_string())?;
    ensure_column(
        connection,
        "notebooks",
        "metadata_json",
        "TEXT NOT NULL DEFAULT '{}'",
    )?;
    ensure_column(
        connection,
        "workspace_preferences",
        "show_page_metadata",
        "INTEGER NOT NULL DEFAULT 0",
    )?;
    ensure_page_block_index_backfilled(connection)?;
    Ok(())
}

fn ensure_column(
    connection: &Connection,
    table: &str,
    column: &str,
    definition: &str,
) -> Result<(), String> {
    let mut statement = connection
        .prepare(&format!("PRAGMA table_info({table})"))
        .map_err(|error| error.to_string())?;
    let column_rows = statement
        .query_map([], |row| row.get::<_, String>(1))
        .map_err(|error| error.to_string())?;
    let columns = column_rows
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| error.to_string())?;
    if columns.iter().any(|name| name == column) {
        return Ok(());
    }
    connection
        .execute(
            &format!("ALTER TABLE {table} ADD COLUMN {column} {definition}"),
            [],
        )
        .map_err(|error| error.to_string())?;
    Ok(())
}
