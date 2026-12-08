use std::collections::HashMap;
use std::fs;
use std::io::{Read, Write};
use std::path::Path;

use serde::{Deserialize, Serialize};
use walkdir::WalkDir;
use zip::write::SimpleFileOptions;
use zip::{ZipArchive, ZipWriter};

use crate::db::LocalDb;
use crate::minecraft::installer::download_file_verified;
use crate::models::{CreateInstanceInput, Instance};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MrpackIndex {
    pub format_version: u32,
    pub game: String,
    pub version_id: String,
    pub name: String,
    pub summary: Option<String>,
    pub files: Vec<MrpackFile>,
    pub dependencies: HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MrpackFile {
    pub path: String,
    pub hashes: HashMap<String, String>,
    pub downloads: Vec<String>,
    pub file_size: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MrpackPreview {
    pub name: String,
    pub version_id: String,
    pub summary: String,
    pub game_version: String,
    pub loader: String,
    pub loader_version: Option<String>,
    pub files_count: usize,
    pub overrides_count: usize,
    pub total_download_bytes: u64,
    pub file_paths: Vec<String>,
}

fn detect_loader(deps: &HashMap<String, String>) -> (String, Option<String>) {
    if let Some(v) = deps.get("fabric-loader") {
        return ("fabric".to_string(), Some(v.clone()));
    }
    if let Some(v) = deps.get("neoforge") {
        return ("neoforge".to_string(), Some(v.clone()));
    }
    if let Some(v) = deps.get("forge") {
        return ("forge".to_string(), Some(v.clone()));
    }
    ("vanilla".to_string(), None)
}

pub fn preview_mrpack(mrpack_path: &Path) -> Result<MrpackPreview, String> {
    let file = fs::File::open(mrpack_path)
        .map_err(|e| format!("Не удалось открыть .mrpack: {e}"))?;
    let mut archive = ZipArchive::new(file)
        .map_err(|e| format!("Файл не является корректным zip/.mrpack архивом: {e}"))?;

    let mut index_json = String::new();
    {
        let mut idx_entry = archive
            .by_name("modrinth.index.json")
            .map_err(|_| "В архиве отсутствует modrinth.index.json.".to_string())?;
        idx_entry
            .read_to_string(&mut index_json)
            .map_err(|e| e.to_string())?;
    }

    let index: MrpackIndex = serde_json::from_str(&index_json)
        .map_err(|e| format!("Ошибка разбора modrinth.index.json: {e}"))?;

    let game_version = index
        .dependencies
        .get("minecraft")
        .cloned()
        .ok_or_else(|| "В .mrpack не указана версия Minecraft.".to_string())?;
    let (loader, loader_version) = detect_loader(&index.dependencies);

    let mut overrides_count = 0usize;
    for i in 0..archive.len() {
        if let Ok(entry) = archive.by_index(i) {
            if !entry.is_dir() && entry.name().starts_with("overrides/") {
                overrides_count += 1;
            }
        }
    }

    let total_download_bytes = index.files.iter().map(|f| f.file_size).sum();
    let file_paths = index.files.iter().map(|f| f.path.clone()).collect();

    Ok(MrpackPreview {
        name: index.name,
        version_id: index.version_id,
        summary: index.summary.unwrap_or_default(),
        game_version,
        loader,
        loader_version,
        files_count: index.files.len(),
        overrides_count,
        total_download_bytes,
        file_paths,
    })
}

pub async fn import_mrpack(
    db: &LocalDb,
    mrpack_path: &Path,
    custom_name: Option<String>,
) -> Result<Instance, String> {
    let preview = preview_mrpack(mrpack_path)?;
    let instance = db.create_instance(CreateInstanceInput {
        id: None,
        name: custom_name
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| preview.name.clone()),
        game_version: preview.game_version.clone(),
        loader: preview.loader.clone(),
        loader_version: preview.loader_version.clone(),
        selected_account_id: None,
        ram_mb: None,
    })?;

    let instance_dir = Path::new(&instance.dir_path);
    let file = fs::File::open(mrpack_path).map_err(|e| e.to_string())?;
    let mut archive = ZipArchive::new(file).map_err(|e| e.to_string())?;

    let mut index_json = String::new();
    archive
        .by_name("modrinth.index.json")
        .map_err(|e| e.to_string())?
        .read_to_string(&mut index_json)
        .map_err(|e| e.to_string())?;
    let index: MrpackIndex = serde_json::from_str(&index_json).map_err(|e| e.to_string())?;

    // Extract overrides safely (prevent zip-slip path traversal)
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let name = entry.name().to_string();
        if entry.is_dir() {
            continue;
        }
        let rel = if let Some(r) = name.strip_prefix("overrides/") {
            r
        } else if let Some(r) = name.strip_prefix("client-overrides/") {
            r
        } else {
            continue;
        };
        if rel.contains("..") || rel.starts_with('/') || rel.starts_with('\\') {
            continue;
        }
        let target = instance_dir.join(rel);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).ok();
        }
        let mut out = fs::File::create(&target).map_err(|e| e.to_string())?;
        std::io::copy(&mut entry, &mut out).map_err(|e| e.to_string())?;
    }

    // Download all referenced files
    let client = reqwest::Client::builder()
        .user_agent("MokhLauncher/0.1.0")
        .build()
        .map_err(|e| e.to_string())?;

    for f in &index.files {
        if f.path.contains("..") || f.path.starts_with('/') || f.path.starts_with('\\') {
            continue;
        }
        if let Some(url) = f.downloads.first() {
            let target = instance_dir.join(&f.path);
            let sha1 = f.hashes.get("sha1").map(|s| s.as_str());
            download_file_verified(&client, url, &target, sha1, None, None).await?;
        }
    }

    Ok(instance)
}

/// Sensitive filenames & folders that MUST NEVER be included when exporting a .mrpack to a friend.
fn is_excluded_from_export(rel_path: &str) -> bool {
    let lower = rel_path.replace('\\', "/").to_lowercase();
    let blocked_prefixes = [
        "logs/",
        "crash-reports/",
        "saves/",
        "screenshots/",
        ".fabric/",
        ".mixin.out/",
    ];
    if blocked_prefixes.iter().any(|p| lower.starts_with(p)) {
        return true;
    }
    let blocked_keywords = [
        "token",
        "secret",
        "session",
        "account",
        "auth",
        "credential",
        "launcher_accounts",
        "usercache.json",
        "realms_persistence",
        "servers.dat",
        ".env",
        ".key",
        ".pem",
    ];
    blocked_keywords.iter().any(|k| lower.contains(k))
}

pub fn export_mrpack(instance: &Instance, output_path: &Path) -> Result<usize, String> {
    let instance_dir = Path::new(&instance.dir_path);
    if !instance_dir.exists() {
        return Err("Папка сборки не найдена.".to_string());
    }

    let mut deps = HashMap::new();
    deps.insert("minecraft".to_string(), instance.game_version.clone());
    if let Some(lv) = &instance.loader_version {
        match instance.loader.as_str() {
            "fabric" => {
                deps.insert("fabric-loader".to_string(), lv.clone());
            }
            "forge" => {
                deps.insert("forge".to_string(), lv.clone());
            }
            "neoforge" => {
                deps.insert("neoforge".to_string(), lv.clone());
            }
            _ => {}
        }
    }

    let index = MrpackIndex {
        format_version: 1,
        game: "minecraft".to_string(),
        version_id: "1.0.0".to_string(),
        name: instance.name.clone(),
        summary: Some("Экспортировано из лаунчера Мох (без личных данных и сессий)".to_string()),
        files: vec![],
        dependencies: deps,
    };

    let out_file = fs::File::create(output_path)
        .map_err(|e| format!("Не удалось создать файл экспорта: {e}"))?;
    let mut zip = ZipWriter::new(out_file);
    let options = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);

    zip.start_file("modrinth.index.json", options)
        .map_err(|e| e.to_string())?;
    let index_bytes = serde_json::to_vec_pretty(&index).map_err(|e| e.to_string())?;
    zip.write_all(&index_bytes).map_err(|e| e.to_string())?;

    let mut exported_count = 0usize;
    for entry in WalkDir::new(instance_dir).into_iter().flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let rel = match path.strip_prefix(instance_dir) {
            Ok(r) => r.to_string_lossy().replace('\\', "/"),
            Err(_) => continue,
        };
        if is_excluded_from_export(&rel) {
            continue;
        }
        let zip_entry_name = format!("overrides/{rel}");
        zip.start_file(&zip_entry_name, options)
            .map_err(|e| e.to_string())?;
        let data = fs::read(path).map_err(|e| e.to_string())?;
        zip.write_all(&data).map_err(|e| e.to_string())?;
        exported_count += 1;
    }

    zip.finish().map_err(|e| e.to_string())?;
    Ok(exported_count)
}
