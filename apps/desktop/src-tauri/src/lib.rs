mod auth;
mod commands;
mod db;
mod minecraft;
mod models;
mod modrinth;
mod mrpack;
mod secrets;
mod servers;
mod worlds;

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use commands::AppState;
use db::LocalDb;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let data_dir = dirs::data_local_dir()
        .unwrap_or_else(|| std::env::temp_dir())
        .join("Mokh");

    let local_db = LocalDb::open(data_dir).expect("Failed to initialize local SQLite database");

    let state = AppState {
        db: Arc::new(local_db),
        active_downloads: Mutex::new(HashMap::new()),
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(state)
        .invoke_handler(tauri::generate_handler![
            commands::get_device_info,
            commands::get_system_memory,
            commands::get_local_setting,
            commands::set_local_setting,
            commands::save_secret,
            commands::load_secret,
            commands::remove_secret,
            commands::list_instances,
            commands::create_instance,
            commands::update_instance,
            commands::delete_instance,
            commands::fetch_minecraft_versions,
            commands::fetch_loader_versions,
            commands::list_java_installations,
            commands::get_required_java_version,
            commands::download_java_runtime,
            commands::probe_java_path,
            commands::install_instance,
            commands::cancel_download,
            commands::list_download_tasks,
            commands::verify_and_repair_instance,
            commands::launch_instance,
            commands::login_microsoft_account,
            commands::check_microsoft_account_local_auth,
            commands::search_modrinth_mods,
            commands::get_modrinth_install_plan,
            commands::install_modrinth_mod,
            commands::list_installed_mods,
            commands::preview_mrpack_file,
            commands::import_mrpack_file,
            commands::export_mrpack_file,
            commands::list_favorite_servers,
            commands::save_favorite_server,
            commands::delete_favorite_server,
            commands::ping_server,
            commands::list_worlds,
            commands::create_world_backup,
            commands::list_world_backups,
            commands::restore_world_backup,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Мох");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_crash_report_tokens_emails_and_paths() {
        let raw = "User player@example.com ran with --accessToken super_secret_token_12345 and jwt eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjMifQ.abc";
        let out = minecraft::launcher::sanitize_crash_report(
            raw,
            "super_secret_token_12345",
            1,
            "OutOfMemoryError",
        );
        assert!(!out.contains("super_secret_token_12345"));
        assert!(!out.contains("player@example.com"));
        assert!(!out.contains("eyJhbGci"));
        assert!(out.contains("Код выхода: 1"));
    }

    #[test]
    fn detects_required_java_versions() {
        assert_eq!(minecraft::java::required_java_major("1.21.4"), 21);
        assert_eq!(minecraft::java::required_java_major("1.20.4"), 17);
        assert_eq!(minecraft::java::required_java_major("1.16.5"), 8);
    }
}
