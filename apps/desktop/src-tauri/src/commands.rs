use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use sysinfo::System;
use tauri::{AppHandle, State};
use uuid::Uuid;

use crate::auth::microsoft::{self, MicrosoftAuthResult};
use crate::db::LocalDb;
use crate::minecraft::installer;
use crate::minecraft::java::{self, JavaInstallation};
use crate::minecraft::launcher;
use crate::minecraft::verify::{self, VerifyRepairReport};
use crate::minecraft::versions::{self, LoaderVersionEntry, MinecraftVersionEntry};
use crate::models::{
    CreateInstanceInput, DeviceInfo, DownloadTask, FavoriteServer, Instance, LaunchAccountInput,
    LaunchResult, SystemMemoryInfo, UpdateInstanceInput,
};
use crate::modrinth::{self, InstalledMod, ModrinthHit, ModrinthInstallPlan};
use crate::mrpack::{self, MrpackPreview};
use crate::secrets;
use crate::servers::{self, ServerPingResult};
use crate::worlds::{self, WorldBackupInfo, WorldInfo};

pub struct AppState {
    pub db: Arc<LocalDb>,
    pub active_downloads: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

#[tauri::command]
pub fn get_device_info(state: State<'_, AppState>) -> Result<DeviceInfo, String> {
    let device_id = state.db.get_or_create_device_id()?;
    let host = System::host_name().unwrap_or_else(|| "Устройство".to_string());
    let platform = if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else {
        "linux"
    };

    Ok(DeviceInfo {
        device_id,
        device_name: host,
        platform: platform.to_string(),
        data_dir: state.db.data_dir.to_string_lossy().to_string(),
    })
}

#[tauri::command]
pub fn get_system_memory() -> SystemMemoryInfo {
    let mut sys = System::new_all();
    sys.refresh_memory();
    let total_mb = sys.total_memory() / (1024 * 1024);
    let available_mb = sys.available_memory() / (1024 * 1024);
    let recommended_mb = ((total_mb / 3).clamp(2048, 8192) / 256 * 256) as u32;
    SystemMemoryInfo {
        total_mb,
        available_mb,
        recommended_mb,
    }
}

#[tauri::command]
pub fn get_local_setting(state: State<'_, AppState>, key: String) -> Result<Option<String>, String> {
    state.db.get_setting(&key)
}

#[tauri::command]
pub fn set_local_setting(
    state: State<'_, AppState>,
    key: String,
    value: String,
) -> Result<(), String> {
    state.db.set_setting(&key, &value)
}

#[tauri::command]
pub fn save_secret(key: String, value: String) -> Result<(), String> {
    secrets::set_secret(&key, &value)
}

#[tauri::command]
pub fn load_secret(key: String) -> Result<Option<String>, String> {
    secrets::get_secret(&key)
}

#[tauri::command]
pub fn remove_secret(key: String) -> Result<(), String> {
    secrets::delete_secret(&key)
}

#[tauri::command]
pub fn list_instances(state: State<'_, AppState>) -> Result<Vec<Instance>, String> {
    state.db.list_instances()
}

#[tauri::command]
pub fn create_instance(
    state: State<'_, AppState>,
    input: CreateInstanceInput,
) -> Result<Instance, String> {
    state.db.create_instance(input)
}

#[tauri::command]
pub fn update_instance(
    state: State<'_, AppState>,
    input: UpdateInstanceInput,
) -> Result<Instance, String> {
    state.db.update_instance(input)
}

#[tauri::command]
pub fn delete_instance(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.db.delete_instance(&id)
}

#[tauri::command]
pub async fn fetch_minecraft_versions(
    include_snapshots: bool,
) -> Result<Vec<MinecraftVersionEntry>, String> {
    versions::fetch_minecraft_versions(include_snapshots).await
}

#[tauri::command]
pub async fn fetch_loader_versions(
    loader: String,
    game_version: String,
) -> Result<Vec<LoaderVersionEntry>, String> {
    versions::fetch_loader_versions(&loader, &game_version).await
}

#[tauri::command]
pub fn list_java_installations(state: State<'_, AppState>) -> Vec<JavaInstallation> {
    java::discover_java_installations(&state.db.data_dir)
}

#[tauri::command]
pub fn get_required_java_version(game_version: String) -> u32 {
    java::required_java_major(&game_version)
}

#[tauri::command]
pub async fn download_java_runtime(
    state: State<'_, AppState>,
    major_version: u32,
) -> Result<JavaInstallation, String> {
    java::download_adoptium_java(&state.db.data_dir, major_version).await
}

#[tauri::command]
pub fn probe_java_path(path: String) -> Result<JavaInstallation, String> {
    java::probe_java(&PathBuf::from(&path), "custom")
        .ok_or_else(|| "Указанный файл не является рабочим исполняемым файлом Java.".to_string())
}

#[tauri::command]
pub async fn install_instance(
    app: AppHandle,
    state: State<'_, AppState>,
    instance_id: String,
) -> Result<String, String> {
    let instance = state
        .db
        .get_instance(&instance_id)?
        .ok_or_else(|| "Сборка не найдена.".to_string())?;
    let task_id = Uuid::new_v4().to_string();
    let cancel_flag = Arc::new(AtomicBool::new(false));
    {
        let mut guard = state
            .active_downloads
            .lock()
            .map_err(|_| "Lock error".to_string())?;
        guard.insert(task_id.clone(), cancel_flag.clone());
    }

    let db = state.db.clone();
    let task_id_clone = task_id.clone();
    let res = installer::install_instance(&app, &db, &instance, &task_id_clone, cancel_flag).await;

    if let Ok(mut guard) = state.active_downloads.lock() {
        guard.remove(&task_id);
    }

    res?;
    Ok(task_id)
}

#[tauri::command]
pub fn cancel_download(state: State<'_, AppState>, task_id: String) -> Result<bool, String> {
    let guard = state
        .active_downloads
        .lock()
        .map_err(|_| "Lock error".to_string())?;
    if let Some(flag) = guard.get(&task_id) {
        flag.store(true, Ordering::Relaxed);
        return Ok(true);
    }
    Ok(false)
}

#[tauri::command]
pub fn list_download_tasks(state: State<'_, AppState>) -> Result<Vec<DownloadTask>, String> {
    state.db.list_download_tasks()
}

#[tauri::command]
pub async fn verify_and_repair_instance(
    state: State<'_, AppState>,
    instance_id: String,
) -> Result<VerifyRepairReport, String> {
    let instance = state
        .db
        .get_instance(&instance_id)?
        .ok_or_else(|| "Сборка не найдена.".to_string())?;
    verify::verify_and_repair_instance(&state.db, &instance).await
}

#[tauri::command]
pub async fn launch_instance(
    state: State<'_, AppState>,
    instance_id: String,
    account: LaunchAccountInput,
    server_address: Option<String>,
) -> Result<LaunchResult, String> {
    let instance = state
        .db
        .get_instance(&instance_id)?
        .ok_or_else(|| "Сборка не найдена.".to_string())?;
    launcher::launch_instance(&state.db, &instance, &account, server_address).await
}

#[tauri::command]
pub async fn login_microsoft_account(
    state: State<'_, AppState>,
    storage_key: String,
) -> Result<MicrosoftAuthResult, String> {
    let custom_cid = state.db.get_setting("ms_client_id").ok().flatten();
    microsoft::login_microsoft_browser(&storage_key, custom_cid).await
}

#[tauri::command]
pub fn check_microsoft_account_local_auth(account_id: String) -> bool {
    microsoft::has_local_ms_token(&account_id)
}

#[tauri::command]
pub async fn search_modrinth_mods(
    query: String,
    game_version: String,
    loader: String,
) -> Result<Vec<ModrinthHit>, String> {
    modrinth::search_mods(&query, &game_version, &loader).await
}

#[tauri::command]
pub async fn get_modrinth_install_plan(
    project_id: String,
    game_version: String,
    loader: String,
) -> Result<ModrinthInstallPlan, String> {
    modrinth::resolve_mod_install_plan(&project_id, &game_version, &loader).await
}

#[tauri::command]
pub async fn install_modrinth_mod(
    state: State<'_, AppState>,
    instance_id: String,
    project_id: String,
) -> Result<Vec<String>, String> {
    let instance = state
        .db
        .get_instance(&instance_id)?
        .ok_or_else(|| "Сборка не найдена.".to_string())?;
    modrinth::install_mod_with_dependencies(
        &PathBuf::from(&instance.dir_path),
        &project_id,
        &instance.game_version,
        &instance.loader,
    )
    .await
}

#[tauri::command]
pub fn list_installed_mods(
    state: State<'_, AppState>,
    instance_id: String,
) -> Result<Vec<InstalledMod>, String> {
    let instance = state
        .db
        .get_instance(&instance_id)?
        .ok_or_else(|| "Сборка не найдена.".to_string())?;
    modrinth::list_installed_mods(&PathBuf::from(&instance.dir_path))
}

#[tauri::command]
pub fn preview_mrpack_file(path: String) -> Result<MrpackPreview, String> {
    mrpack::preview_mrpack(&PathBuf::from(path))
}

#[tauri::command]
pub async fn import_mrpack_file(
    state: State<'_, AppState>,
    path: String,
    custom_name: Option<String>,
) -> Result<Instance, String> {
    mrpack::import_mrpack(&state.db, &PathBuf::from(path), custom_name).await
}

#[tauri::command]
pub fn export_mrpack_file(
    state: State<'_, AppState>,
    instance_id: String,
    output_path: String,
) -> Result<usize, String> {
    let instance = state
        .db
        .get_instance(&instance_id)?
        .ok_or_else(|| "Сборка не найдена.".to_string())?;
    mrpack::export_mrpack(&instance, &PathBuf::from(output_path))
}

#[tauri::command]
pub fn list_favorite_servers(state: State<'_, AppState>) -> Result<Vec<FavoriteServer>, String> {
    state.db.list_favorite_servers()
}

#[tauri::command]
pub fn save_favorite_server(
    state: State<'_, AppState>,
    server: FavoriteServer,
) -> Result<FavoriteServer, String> {
    state.db.upsert_favorite_server(server)
}

#[tauri::command]
pub fn delete_favorite_server(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.db.delete_favorite_server(&id)
}

#[tauri::command]
pub async fn ping_server(address: String) -> ServerPingResult {
    servers::ping_minecraft_server(&address).await
}

#[tauri::command]
pub fn list_worlds(
    state: State<'_, AppState>,
    instance_id: String,
) -> Result<Vec<WorldInfo>, String> {
    let instance = state
        .db
        .get_instance(&instance_id)?
        .ok_or_else(|| "Сборка не найдена.".to_string())?;
    worlds::list_worlds(&PathBuf::from(&instance.dir_path))
}

#[tauri::command]
pub fn create_world_backup(
    state: State<'_, AppState>,
    instance_id: String,
    world_name: String,
    reason: Option<String>,
) -> Result<WorldBackupInfo, String> {
    let instance = state
        .db
        .get_instance(&instance_id)?
        .ok_or_else(|| "Сборка не найдена.".to_string())?;
    worlds::create_world_backup(
        &state.db.data_dir,
        &instance.id,
        &PathBuf::from(&instance.dir_path),
        &world_name,
        reason.as_deref(),
    )
}

#[tauri::command]
pub fn list_world_backups(
    state: State<'_, AppState>,
    instance_id: String,
) -> Result<Vec<WorldBackupInfo>, String> {
    worlds::list_world_backups(&state.db.data_dir, &instance_id)
}

#[tauri::command]
pub fn restore_world_backup(
    state: State<'_, AppState>,
    instance_id: String,
    backup_filename: String,
    world_name: String,
) -> Result<Option<WorldBackupInfo>, String> {
    let instance = state
        .db
        .get_instance(&instance_id)?
        .ok_or_else(|| "Сборка не найдена.".to_string())?;
    worlds::restore_world_backup(
        &state.db.data_dir,
        &instance.id,
        &PathBuf::from(&instance.dir_path),
        &backup_filename,
        &world_name,
    )
}
