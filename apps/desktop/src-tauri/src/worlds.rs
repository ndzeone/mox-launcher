use std::fs;
use std::io::Write;
use std::path::Path;

use chrono::Utc;
use serde::{Deserialize, Serialize};
use walkdir::WalkDir;
use zip::write::SimpleFileOptions;
use zip::{ZipArchive, ZipWriter};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorldInfo {
    pub name: String,
    pub size_bytes: u64,
    pub modified_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorldBackupInfo {
    pub filename: String,
    pub world_name: String,
    pub size_bytes: u64,
    pub created_at: String,
    pub path: String,
}

pub fn list_worlds(instance_dir: &Path) -> Result<Vec<WorldInfo>, String> {
    let saves = instance_dir.join("saves");
    if !saves.exists() {
        return Ok(vec![]);
    }
    let mut worlds = Vec::new();
    for entry in fs::read_dir(&saves).map_err(|e| e.to_string())?.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("world")
            .to_string();
        let size_bytes: u64 = WalkDir::new(&path)
            .into_iter()
            .flatten()
            .filter_map(|e| e.metadata().ok())
            .filter(|m| m.is_file())
            .map(|m| m.len())
            .sum();
        let modified_at = path
            .metadata()
            .and_then(|m| m.modified())
            .map(|t| chrono::DateTime::<Utc>::from(t).to_rfc3339())
            .unwrap_or_else(|_| Utc::now().to_rfc3339());
        worlds.push(WorldInfo {
            name,
            size_bytes,
            modified_at,
        });
    }
    worlds.sort_by(|a, b| b.modified_at.cmp(&a.modified_at));
    Ok(worlds)
}

pub fn create_world_backup(
    data_dir: &Path,
    instance_id: &str,
    instance_dir: &Path,
    world_name: &str,
    reason: Option<&str>,
) -> Result<WorldBackupInfo, String> {
    let world_dir = instance_dir.join("saves").join(world_name);
    if !world_dir.exists() {
        return Err(format!("Мир «{world_name}» не найден."));
    }

    let backup_dir = data_dir.join("backups").join(instance_id);
    fs::create_dir_all(&backup_dir).map_err(|e| e.to_string())?;

    let stamp = Utc::now().format("%Y%m%d-%H%M%S");
    let suffix = reason.map(|r| format!("-{r}")).unwrap_or_default();
    let safe_world: String = world_name
        .chars()
        .map(|c| if c.is_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
        .collect();
    let filename = format!("{safe_world}__{stamp}{suffix}.zip");
    let archive_path = backup_dir.join(&filename);

    let file = fs::File::create(&archive_path).map_err(|e| e.to_string())?;
    let mut zip = ZipWriter::new(file);
    let options = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);

    for entry in WalkDir::new(&world_dir).into_iter().flatten() {
        let p = entry.path();
        if !p.is_file() {
            continue;
        }
        let rel = p
            .strip_prefix(&world_dir)
            .map_err(|e| e.to_string())?
            .to_string_lossy()
            .replace('\\', "/");
        zip.start_file(&rel, options).map_err(|e| e.to_string())?;
        let data = fs::read(p).map_err(|e| e.to_string())?;
        zip.write_all(&data).map_err(|e| e.to_string())?;
    }
    zip.finish().map_err(|e| e.to_string())?;

    let size_bytes = archive_path.metadata().map(|m| m.len()).unwrap_or(0);
    Ok(WorldBackupInfo {
        filename,
        world_name: world_name.to_string(),
        size_bytes,
        created_at: Utc::now().to_rfc3339(),
        path: archive_path.to_string_lossy().to_string(),
    })
}

pub fn list_world_backups(
    data_dir: &Path,
    instance_id: &str,
) -> Result<Vec<WorldBackupInfo>, String> {
    let backup_dir = data_dir.join("backups").join(instance_id);
    if !backup_dir.exists() {
        return Ok(vec![]);
    }
    let mut list = Vec::new();
    for entry in fs::read_dir(&backup_dir).map_err(|e| e.to_string())?.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let filename = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("")
            .to_string();
        if !filename.ends_with(".zip") {
            continue;
        }
        let world_name = filename
            .split("__")
            .next()
            .unwrap_or(&filename)
            .to_string();
        let meta = path.metadata().map_err(|e| e.to_string())?;
        let created_at = meta
            .modified()
            .map(|t| chrono::DateTime::<Utc>::from(t).to_rfc3339())
            .unwrap_or_else(|_| Utc::now().to_rfc3339());
        list.push(WorldBackupInfo {
            filename,
            world_name,
            size_bytes: meta.len(),
            created_at,
            path: path.to_string_lossy().to_string(),
        });
    }
    list.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    Ok(list)
}

/// Restores a world backup, ALWAYS creating a safety backup of the current world first!
pub fn restore_world_backup(
    data_dir: &Path,
    instance_id: &str,
    instance_dir: &Path,
    backup_filename: &str,
    world_name: &str,
) -> Result<Option<WorldBackupInfo>, String> {
    let backup_path = data_dir
        .join("backups")
        .join(instance_id)
        .join(backup_filename);
    if !backup_path.exists() {
        return Err("Файл резервной копии не найден.".to_string());
    }

    let world_dir = instance_dir.join("saves").join(world_name);
    let mut safety_backup = None;
    if world_dir.exists() {
        safety_backup = Some(create_world_backup(
            data_dir,
            instance_id,
            instance_dir,
            world_name,
            Some("before-restore"),
        )?);
        fs::remove_dir_all(&world_dir).map_err(|e| e.to_string())?;
    }

    fs::create_dir_all(&world_dir).map_err(|e| e.to_string())?;
    let file = fs::File::open(&backup_path).map_err(|e| e.to_string())?;
    let mut archive = ZipArchive::new(file).map_err(|e| e.to_string())?;
    archive
        .extract(&world_dir)
        .map_err(|e| format!("Не удалось распаковать резервную копию мира: {e}"))?;

    Ok(safety_backup)
}
