use super::*;
use rusqlite::DatabaseName;
use std::path::Path;

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

#[derive(Serialize, Deserialize)]
struct Manifest {
    version: u32,
    database: String,
    preferences: String,
    assets: Vec<(String, String)>,
}

fn digest(path: &Path) -> Result<String> {
    Ok(sha256_file(&path.to_owned())?.0)
}

fn asset(root: &Path, filename: &str, hash: &str) -> Result<PathBuf> {
    if hash.len() != 64
        || !hash.bytes().all(|b| b.is_ascii_hexdigit())
        || filename.split('.').next() != Some(hash)
        || filename.contains(['/', '\\', ':'])
    {
        return Err("附件路径无效".into());
    }
    Ok(root.join(ATTACHMENTS_DIR).join(&hash[..2]).join(filename))
}

fn matches_asset_path(stored: &Path, expected: &Path, root: &Path, portable: bool) -> bool {
    stored == expected
        || (portable
            && expected
                .strip_prefix(root)
                .is_ok_and(|relative| stored.ends_with(relative)))
}

fn snapshot(db: &Connection, root: &Path, preferences: &str) -> Result<String> {
    let backups = root.join("backups");
    fs::create_dir_all(&backups)?;
    let mut stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)?
        .as_millis();
    while backups.join(stamp.to_string()).exists() {
        stamp += 1;
    }
    let id = stamp.to_string();
    let stage = backups.join(format!(".{id}.partial"));
    fs::create_dir(&stage)?;
    let result = (|| -> Result<()> {
        let path = stage.join(DATABASE_FILE);
        db.backup(DatabaseName::Main, &path, None)?;
        let copy = Connection::open(&path)?;
        copy.execute_batch("PRAGMA journal_mode=DELETE;")?;
        let mut assets = vec![];
        {
            let mut query = copy.prepare("SELECT stored_path,sha256 FROM attachments")?;
            let rows =
                query.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
            for row in rows {
                let (stored, hash) = row?;
                let name = stored.rsplit(['/', '\\']).next().unwrap_or_default();
                let target = asset(&stage, name, &hash)?;
                fs::create_dir_all(target.parent().unwrap())?;
                fs::copy(asset(root, name, &hash)?, &target)?;
                if digest(&target)? != hash {
                    return Err("附件校验失败".into());
                }
                assets.push((name.into(), hash));
            }
        }
        drop(copy);
        let settings = stage.join("preferences.json");
        fs::write(&settings, preferences)?;
        let manifest = Manifest {
            version: 1,
            database: digest(&path)?,
            preferences: digest(&settings)?,
            assets,
        };
        fs::write(stage.join("manifest.json"), serde_json::to_vec(&manifest)?)?;
        fs::rename(&stage, backups.join(&id))?;
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_dir_all(&stage);
    }
    result?;
    Ok(id)
}

fn restore(db: &mut Connection, root: &Path, id: &str, preferences: &str) -> Result<String> {
    if id.is_empty() || !id.bytes().all(|b| b.is_ascii_digit()) {
        return Err("无效备份".into());
    }
    let source = root.join("backups").join(id);
    let manifest: Manifest = serde_json::from_slice(&fs::read(source.join("manifest.json"))?)?;
    let path = source.join(DATABASE_FILE);
    let settings = source.join("preferences.json");
    if manifest.version != 1
        || digest(&path)? != manifest.database
        || digest(&settings)? != manifest.preferences
    {
        return Err("备份校验失败".into());
    }
    let prefs = fs::read_to_string(settings)?;
    serde_json::from_str::<HashMap<String, String>>(&prefs)?;
    let check = Connection::open_with_flags(&path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    if check.query_row("PRAGMA integrity_check", [], |r| r.get::<_, String>(0))? != "ok"
        || check.query_row("SELECT COUNT(*) FROM attachments", [], |r| {
            r.get::<_, usize>(0)
        })? != manifest.assets.len()
    {
        return Err("备份数据库不完整".into());
    }
    let mut seen = std::collections::HashSet::new();
    for (name, hash) in &manifest.assets {
        if !seen.insert(hash) {
            return Err("备份附件清单重复".into());
        }
        let stored: String = check.query_row(
            "SELECT stored_path FROM attachments WHERE sha256=?1",
            [hash],
            |r| r.get(0),
        )?;
        if !matches_asset_path(
            Path::new(&stored),
            &asset(root, name, hash)?,
            root,
            cfg!(target_os = "windows"),
        ) {
            return Err("备份与当前资料目录不匹配".into());
        }
    }
    drop(check);
    for (name, hash) in &manifest.assets {
        if digest(&asset(&source, name, hash)?)? != *hash {
            return Err("备份附件已损坏".into());
        }
    }
    // Keep the pre-restore library available and never overwrite an existing media file.
    snapshot(db, root, preferences)?;
    for (name, hash) in &manifest.assets {
        let dest = asset(root, name, hash)?;
        if !dest.exists() {
            fs::create_dir_all(dest.parent().unwrap())?;
            let temp = dest.with_extension("restore-partial");
            fs::copy(asset(&source, name, hash)?, &temp)?;
            if digest(&temp)? != *hash {
                return Err("附件复制失败".into());
            }
            fs::rename(temp, &dest)?;
        } else if digest(&dest)? != *hash {
            return Err("本机存在内容不同的同名附件".into());
        }
    }
    db.restore(
        DatabaseName::Main,
        path,
        None::<fn(rusqlite::backup::Progress)>,
    )?;
    Ok(prefs)
}

#[tauri::command]
pub(super) fn library_backups(app: AppHandle) -> std::result::Result<Vec<String>, String> {
    let root = app_data_dir(&app)?.join("backups");
    if !root.exists() {
        return Ok(vec![]);
    }
    let mut ids: Vec<_> = fs::read_dir(root)
        .map_err(|e| e.to_string())?
        .flatten()
        .filter(|e| e.path().join("manifest.json").is_file())
        .filter_map(|e| e.file_name().into_string().ok())
        .filter(|n| n.bytes().all(|b| b.is_ascii_digit()))
        .collect();
    ids.sort_unstable_by(|a, b| b.cmp(a));
    Ok(ids)
}

#[tauri::command]
pub(super) async fn archive_library(
    app: AppHandle,
    preferences: String,
    restore_id: Option<String>,
) -> std::result::Result<String, String> {
    if app.webview_windows().len() != 1 {
        return Err("请先关闭其他笔记窗口和置顶卡片".into());
    }
    let root = app_data_dir(&app)?;
    let mut db = open_database(&app)?;
    if let Some(id) = restore_id {
        let settings = restore(&mut db, &root, &id, &preferences).map_err(|e| e.to_string())?;
        database::prepare(&app)?;
        Ok(settings)
    } else {
        let id = snapshot(&db, &root, &preferences).map_err(|e| e.to_string())?;
        Ok(root.join("backups").join(id).to_string_lossy().into_owned())
    }
}

#[test]
fn restore_verifies_media_and_keeps_safety_copy() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let root = dir.path();
    let mut db = Connection::open(root.join(DATABASE_FILE))?;
    database::initialize_database(&db)?;
    let media = import_asset_bytes_into_store(
        &db,
        root.into(),
        "a.png".into(),
        "image/png".into(),
        vec![1, 2, 3],
    )?;
    let prefs = r#"{"folia.draft.1":"draft"}"#;
    let id = snapshot(&db, root, prefs)?;
    db.execute("DELETE FROM attachments", [])?;
    fs::remove_file(&media.stored_path)?;
    let copy = root
        .join("backups")
        .join(&id)
        .join(Path::new(&media.stored_path).strip_prefix(root)?);
    fs::write(&copy, [9])?;
    assert!(restore(&mut db, root, &id, "{}").is_err());
    let count = |db: &Connection| {
        db.query_row("SELECT COUNT(*) FROM attachments", [], |r| {
            r.get::<_, usize>(0)
        })
    };
    assert_eq!(count(&db)?, 0);
    fs::write(&copy, [1, 2, 3])?;
    assert_eq!(restore(&mut db, root, &id, "{}")?, prefs);
    assert_eq!(count(&db)?, 1);
    assert_eq!(fs::read(media.stored_path)?, vec![1, 2, 3]);
    let safety = fs::read_dir(root.join("backups"))?
        .flatten()
        .find(|e| e.file_name() != id.as_str())
        .unwrap();
    assert_eq!(
        count(&Connection::open(safety.path().join(DATABASE_FILE))?)?,
        0
    );
    Ok(())
}

#[test]
fn portable_backup_only_allows_root_to_change() {
    let root = Path::new("new/data");
    let expected = root.join("attachments/ab/abcd.png");
    let stored = Path::new("old/data/attachments/ab/abcd.png");
    assert!(matches_asset_path(stored, &expected, root, true));
    assert!(!matches_asset_path(stored, &expected, root, false));
    assert!(!matches_asset_path(
        Path::new("old/other/ab/abcd.png"),
        &expected,
        root,
        true
    ));
}
