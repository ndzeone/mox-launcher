use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Instant;

use chrono::Utc;
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use sha1::{Digest, Sha1};
use tauri::{AppHandle, Emitter};
use tokio::sync::Semaphore;
use zip::ZipArchive;

use crate::db::LocalDb;
use crate::models::{DownloadTask, Instance};
use crate::minecraft::versions::MOJANG_MANIFEST_URL;

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct VersionManifest {
    pub versions: Vec<VersionRef>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct VersionRef {
    pub id: String,
    pub url: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct VersionJson {
    pub id: String,
    #[serde(rename = "mainClass")]
    pub main_class: String,
    pub downloads: VersionDownloads,
    #[serde(rename = "assetIndex")]
    pub asset_index: AssetIndexRef,
    pub libraries: Vec<LibraryEntry>,
    #[serde(rename = "javaVersion")]
    pub java_version: Option<JavaVersionRef>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct JavaVersionRef {
    #[serde(rename = "majorVersion")]
    pub major_version: u32,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct VersionDownloads {
    pub client: ArtifactDownload,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct ArtifactDownload {
    pub sha1: Option<String>,
    pub size: Option<u64>,
    pub url: String,
    pub path: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct AssetIndexRef {
    pub id: String,
    pub sha1: String,
    pub size: u64,
    pub url: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct LibraryEntry {
    pub name: String,
    pub downloads: Option<LibraryDownloads>,
    pub rules: Option<Vec<LibraryRule>>,
    pub natives: Option<std::collections::HashMap<String, String>>,
    pub url: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct LibraryDownloads {
    pub artifact: Option<ArtifactDownload>,
    pub classifiers: Option<std::collections::HashMap<String, ArtifactDownload>>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct LibraryRule {
    pub action: String, // "allow" | "disallow"
    pub os: Option<OsRule>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct OsRule {
    pub name: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct AssetIndexFile {
    pub objects: std::collections::HashMap<String, AssetObject>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct AssetObject {
    pub hash: String,
    pub size: u64,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct FabricProfileJson {
    pub id: String,
    #[serde(rename = "mainClass")]
    pub main_class: String,
    pub libraries: Vec<FabricLibrary>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct FabricLibrary {
    pub name: String,
    pub url: String,
    pub sha1: Option<String>,
    pub size: Option<u64>,
}

pub fn current_mc_os() -> &'static str {
    if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "osx"
    } else {
        "linux"
    }
}

pub fn library_allowed(rules: &Option<Vec<LibraryRule>>) -> bool {
    let Some(rules) = rules else {
        return true;
    };
    let os = current_mc_os();
    let mut allowed = false;
    for rule in rules {
        let os_matches = match &rule.os {
            None => true,
            Some(o) => o.name.as_deref().map(|n| n == os).unwrap_or(true),
        };
        if os_matches {
            allowed = rule.action == "allow";
        }
    }
    allowed
}

pub fn sha1_file(path: &Path) -> Result<String, String> {
    let data = fs::read(path).map_err(|e| e.to_string())?;
    let mut hasher = Sha1::new();
    hasher.update(&data);
    Ok(hex::encode(hasher.finalize()))
}

pub fn file_matches_sha1(path: &Path, expected_sha1: Option<&str>) -> bool {
    if !path.exists() {
        return false;
    }
    let Some(expected) = expected_sha1 else {
        return path.metadata().map(|m| m.len() > 0).unwrap_or(false);
    };
    sha1_file(path)
        .map(|actual| actual.eq_ignore_ascii_case(expected))
        .unwrap_or(false)
}

pub fn maven_coords_to_path(coords: &str) -> Option<String> {
    let parts: Vec<&str> = coords.split(':').collect();
    if parts.len() < 3 {
        return None;
    }
    let group = parts[0].replace('.', "/");
    let artifact = parts[1];
    let version = parts[2];
    Some(format!("{group}/{artifact}/{version}/{artifact}-{version}.jar"))
}

pub async fn download_file_verified(
    client: &reqwest::Client,
    url: &str,
    dest: &Path,
    expected_sha1: Option<&str>,
    downloaded_counter: Option<&Arc<AtomicU64>>,
    cancel_flag: Option<&Arc<AtomicBool>>,
) -> Result<u64, String> {
    if file_matches_sha1(dest, expected_sha1) {
        let size = dest.metadata().map(|m| m.len()).unwrap_or(0);
        if let Some(counter) = downloaded_counter {
            counter.fetch_add(size, Ordering::Relaxed);
        }
        return Ok(size);
    }

    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }

    let tmp_path = dest.with_extension("part");
    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("Ошибка загрузки {url}: {e}"))?
        .error_for_status()
        .map_err(|e| format!("HTTP ошибка для {url}: {e}"))?;

    let mut stream = resp.bytes_stream();
    let mut file = fs::File::create(&tmp_path).map_err(|e| e.to_string())?;
    let mut written: u64 = 0;

    while let Some(chunk_res) = stream.next().await {
        if let Some(flag) = cancel_flag {
            if flag.load(Ordering::Relaxed) {
                drop(file);
                fs::remove_file(&tmp_path).ok();
                return Err("Загрузка отменена пользователем.".to_string());
            }
        }
        let chunk = chunk_res.map_err(|e| format!("Обрыв соединения: {e}"))?;
        std::io::Write::write_all(&mut file, &chunk).map_err(|e| e.to_string())?;
        written += chunk.len() as u64;
        if let Some(counter) = downloaded_counter {
            counter.fetch_add(chunk.len() as u64, Ordering::Relaxed);
        }
    }
    drop(file);

    if let Some(expected) = expected_sha1 {
        let actual = sha1_file(&tmp_path)?;
        if !actual.eq_ignore_ascii_case(expected) {
            fs::remove_file(&tmp_path).ok();
            return Err(format!(
                "Несовпадение SHA-1 для {}: ожидалось {expected}, получено {actual}",
                dest.display()
            ));
        }
    }

    fs::rename(&tmp_path, dest).map_err(|e| e.to_string())?;
    Ok(written)
}

#[derive(Clone)]
struct QueuedFile {
    url: String,
    dest: PathBuf,
    sha1: Option<String>,
    size: u64,
    extract_natives_to: Option<PathBuf>,
}

pub async fn install_instance(
    app: &AppHandle,
    db: &LocalDb,
    instance: &Instance,
    task_id: &str,
    cancel_flag: Arc<AtomicBool>,
) -> Result<(), String> {
    let client = reqwest::Client::builder()
        .user_agent("MokhLauncher/0.1.0")
        .build()
        .map_err(|e| e.to_string())?;

    let mut task = DownloadTask {
        id: task_id.to_string(),
        instance_id: Some(instance.id.clone()),
        title: format!("Установка «{}» ({})", instance.name, instance.game_version),
        stage: "Загрузка манифеста версии".to_string(),
        status: "running".to_string(),
        downloaded_bytes: 0,
        total_bytes: 0,
        speed_bps: 0,
        error: None,
        updated_at: Utc::now().to_rfc3339(),
    };

    db.set_instance_install_state(&instance.id, "downloading")?;
    emit_progress(app, db, &task);

    // 1. Fetch Mojang manifest & version JSON
    let manifest: VersionManifest = client
        .get(MOJANG_MANIFEST_URL)
        .send()
        .await
        .map_err(|e| fail_task(app, db, &instance.id, &mut task, format!("Ошибка загрузки манифеста Mojang: {e}")))?
        .json()
        .await
        .map_err(|e| fail_task(app, db, &instance.id, &mut task, e.to_string()))?;

    let ver_ref = manifest
        .versions
        .into_iter()
        .find(|v| v.id == instance.game_version)
        .ok_or_else(|| {
            fail_task(
                app,
                db,
                &instance.id,
                &mut task,
                format!("Версия Minecraft {} не найдена в манифесте Mojang.", instance.game_version),
            )
        })?;

    let version_dir = db.data_dir.join("versions").join(&instance.game_version);
    fs::create_dir_all(&version_dir).map_err(|e| e.to_string())?;
    let version_json_path = version_dir.join(format!("{}.json", instance.game_version));

    let version_json_text = client
        .get(&ver_ref.url)
        .send()
        .await
        .map_err(|e| fail_task(app, db, &instance.id, &mut task, e.to_string()))?
        .text()
        .await
        .map_err(|e| fail_task(app, db, &instance.id, &mut task, e.to_string()))?;

    fs::write(&version_json_path, &version_json_text).map_err(|e| e.to_string())?;
    let version_json: VersionJson = serde_json::from_str(&version_json_text)
        .map_err(|e| fail_task(app, db, &instance.id, &mut task, format!("Ошибка разбора version.json: {e}")))?;

    // 2. Fetch asset index
    let asset_index_path = db
        .data_dir
        .join("assets")
        .join("indexes")
        .join(format!("{}.json", version_json.asset_index.id));
    download_file_verified(
        &client,
        &version_json.asset_index.url,
        &asset_index_path,
        Some(&version_json.asset_index.sha1),
        None,
        Some(&cancel_flag),
    )
    .await
    .map_err(|e| fail_task(app, db, &instance.id, &mut task, e))?;

    let asset_index_text = fs::read_to_string(&asset_index_path).map_err(|e| e.to_string())?;
    let asset_index: AssetIndexFile = serde_json::from_str(&asset_index_text)
        .map_err(|e| fail_task(app, db, &instance.id, &mut task, e.to_string()))?;

    // 3. Collect all files to download (client jar, libraries, natives, assets, optional Fabric loader)
    let mut queue: Vec<QueuedFile> = Vec::new();
    let natives_dir = version_dir.join("natives");
    fs::create_dir_all(&natives_dir).ok();

    // Client JAR
    queue.push(QueuedFile {
        url: version_json.downloads.client.url.clone(),
        dest: version_dir.join(format!("{}.jar", instance.game_version)),
        sha1: version_json.downloads.client.sha1.clone(),
        size: version_json.downloads.client.size.unwrap_or(20_000_000),
        extract_natives_to: None,
    });

    // Vanilla Libraries
    let os_key = current_mc_os();
    for lib in &version_json.libraries {
        if !library_allowed(&lib.rules) {
            continue;
        }
        if let Some(dl) = &lib.downloads {
            if let Some(art) = &dl.artifact {
                let rel = art
                    .path
                    .clone()
                    .or_else(|| maven_coords_to_path(&lib.name))
                    .unwrap_or_default();
                if !rel.is_empty() {
                    queue.push(QueuedFile {
                        url: art.url.clone(),
                        dest: db.data_dir.join("libraries").join(&rel),
                        sha1: art.sha1.clone(),
                        size: art.size.unwrap_or(200_000),
                        extract_natives_to: None,
                    });
                }
            }
            if let (Some(natives_map), Some(classifiers)) = (&lib.natives, &dl.classifiers) {
                if let Some(classifier_key) = natives_map.get(os_key) {
                    let resolved_key = classifier_key.replace("${arch}", "64");
                    if let Some(nat_art) = classifiers.get(&resolved_key) {
                        let rel = nat_art
                            .path
                            .clone()
                            .unwrap_or_else(|| format!("natives/{resolved_key}.jar"));
                        queue.push(QueuedFile {
                            url: nat_art.url.clone(),
                            dest: db.data_dir.join("libraries").join(&rel),
                            sha1: nat_art.sha1.clone(),
                            size: nat_art.size.unwrap_or(200_000),
                            extract_natives_to: Some(natives_dir.clone()),
                        });
                    }
                }
            }
        }
    }

    // Fabric Loader profile & libraries
    if instance.loader == "fabric" {
        if let Some(loader_ver) = &instance.loader_version {
            task.stage = format!("Загрузка профиля Fabric {loader_ver}");
            emit_progress(app, db, &task);

            let fabric_url = format!(
                "https://meta.fabricmc.net/v2/versions/loader/{}/{}/profile/json",
                instance.game_version, loader_ver
            );
            let fabric_text = client
                .get(&fabric_url)
                .send()
                .await
                .map_err(|e| fail_task(app, db, &instance.id, &mut task, format!("Ошибка загрузки Fabric: {e}")))?
                .error_for_status()
                .map_err(|e| fail_task(app, db, &instance.id, &mut task, format!("Fabric API ошибка: {e}")))?
                .text()
                .await
                .map_err(|e| fail_task(app, db, &instance.id, &mut task, e.to_string()))?;

            let fabric_profile_path = db
                .data_dir
                .join("versions")
                .join(format!("fabric-{}-{}.json", instance.game_version, loader_ver));
            fs::write(&fabric_profile_path, &fabric_text).map_err(|e| e.to_string())?;

            let fabric_profile: FabricProfileJson = serde_json::from_str(&fabric_text)
                .map_err(|e| fail_task(app, db, &instance.id, &mut task, e.to_string()))?;

            for flib in fabric_profile.libraries {
                if let Some(rel) = maven_coords_to_path(&flib.name) {
                    let base = flib.url.trim_end_matches('/');
                    queue.push(QueuedFile {
                        url: format!("{base}/{rel}"),
                        dest: db.data_dir.join("libraries").join(&rel),
                        sha1: flib.sha1,
                        size: flib.size.unwrap_or(150_000),
                        extract_natives_to: None,
                    });
                }
            }
        }
    }

    // Assets
    for obj in asset_index.objects.values() {
        let prefix = &obj.hash[..2];
        queue.push(QueuedFile {
            url: format!(
                "https://resources.download.minecraft.net/{prefix}/{}",
                obj.hash
            ),
            dest: db
                .data_dir
                .join("assets")
                .join("objects")
                .join(prefix)
                .join(&obj.hash),
            sha1: Some(obj.hash.clone()),
            size: obj.size,
            extract_natives_to: None,
        });
    }

    let total_bytes: u64 = queue.iter().map(|q| q.size).sum();
    task.total_bytes = total_bytes;
    task.stage = "Загрузка и проверка файлов игры".to_string();
    emit_progress(app, db, &task);

    // 4. Download concurrently (up to 8 parallel streams) with live progress
    let downloaded = Arc::new(AtomicU64::new(0));
    let sem = Arc::new(Semaphore::new(8));
    let started = Instant::now();
    let mut handles = Vec::new();

    for item in queue {
        let client = client.clone();
        let downloaded = downloaded.clone();
        let cancel_flag = cancel_flag.clone();
        let sem = sem.clone();

        handles.push(tokio::spawn(async move {
            let _permit = sem.acquire_owned().await.map_err(|e| e.to_string())?;
            if cancel_flag.load(Ordering::Relaxed) {
                return Err("Загрузка отменена пользователем.".to_string());
            }
            download_file_verified(
                &client,
                &item.url,
                &item.dest,
                item.sha1.as_deref(),
                Some(&downloaded),
                Some(&cancel_flag),
            )
            .await?;

            if let Some(natives_out) = item.extract_natives_to {
                extract_natives_jar(&item.dest, &natives_out)?;
            }
            Ok::<(), String>(())
        }));
    }

    // Periodically emit progress while tasks run
    let mut finished = 0usize;
    let total_items = handles.len();
    for handle in handles {
        match handle.await {
            Ok(Ok(())) => {
                finished += 1;
                if finished % 15 == 0 || finished == total_items {
                    let dl_now = downloaded.load(Ordering::Relaxed);
                    let elapsed = started.elapsed().as_secs_f64().max(0.2);
                    task.downloaded_bytes = dl_now.min(total_bytes);
                    task.speed_bps = (dl_now as f64 / elapsed) as u64;
                    task.stage = format!("Загрузка файлов ({finished}/{total_items})");
                    task.updated_at = Utc::now().to_rfc3339();
                    emit_progress(app, db, &task);
                }
            }
            Ok(Err(err)) => {
                cancel_flag.store(true, Ordering::Relaxed);
                let is_cancelled = err.contains("отменена");
                task.status = if is_cancelled { "cancelled" } else { "failed" }.to_string();
                task.error = Some(err.clone());
                task.updated_at = Utc::now().to_rfc3339();
                db.set_instance_install_state(
                    &instance.id,
                    if is_cancelled { "not_installed" } else { "error" },
                )
                .ok();
                emit_progress(app, db, &task);
                return Err(err);
            }
            Err(join_err) => {
                return Err(fail_task(
                    app,
                    db,
                    &instance.id,
                    &mut task,
                    format!("Внутренняя ошибка загрузки: {join_err}"),
                ));
            }
        }
    }

    task.status = "completed".to_string();
    task.stage = "Готово к запуску".to_string();
    task.downloaded_bytes = total_bytes;
    task.speed_bps = 0;
    task.updated_at = Utc::now().to_rfc3339();
    db.set_instance_install_state(&instance.id, "ready")?;
    emit_progress(app, db, &task);

    Ok(())
}

fn extract_natives_jar(jar_path: &Path, out_dir: &Path) -> Result<(), String> {
    let file = fs::File::open(jar_path).map_err(|e| e.to_string())?;
    let mut archive = ZipArchive::new(file).map_err(|e| e.to_string())?;
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let name = entry.name().to_string();
        if name.starts_with("META-INF") || entry.is_dir() {
            continue;
        }
        let target = out_dir.join(Path::new(&name).file_name().unwrap_or_default());
        let mut out = fs::File::create(&target).map_err(|e| e.to_string())?;
        std::io::copy(&mut entry, &mut out).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn emit_progress(app: &AppHandle, db: &LocalDb, task: &DownloadTask) {
    db.upsert_download_task(task).ok();
    let _ = app.emit("download-progress", task);
}

fn fail_task(
    app: &AppHandle,
    db: &LocalDb,
    instance_id: &str,
    task: &mut DownloadTask,
    err: String,
) -> String {
    task.status = "failed".to_string();
    task.error = Some(err.clone());
    task.updated_at = Utc::now().to_rfc3339();
    db.set_instance_install_state(instance_id, "error").ok();
    emit_progress(app, db, task);
    err
}
