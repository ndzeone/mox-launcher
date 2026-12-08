use std::fs;
use serde::{Deserialize, Serialize};

use crate::db::LocalDb;
use crate::minecraft::installer::{
    download_file_verified, file_matches_sha1, library_allowed, maven_coords_to_path,
    AssetIndexFile, VersionJson,
};
use crate::models::Instance;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VerifyRepairReport {
    pub checked_files: usize,
    pub repaired_files: usize,
    pub preserved_user_data: bool,
    pub message: String,
}

/// Verifies client JAR, libraries, and assets against SHA-1 hashes in the version manifest,
/// re-downloading any missing or corrupted files while strictly preserving saves, mods, and options.
pub async fn verify_and_repair_instance(
    db: &LocalDb,
    instance: &Instance,
) -> Result<VerifyRepairReport, String> {
    let version_dir = db.data_dir.join("versions").join(&instance.game_version);
    let version_json_path = version_dir.join(format!("{}.json", instance.game_version));
    if !version_json_path.exists() {
        return Err("Манифест версии не найден. Сначала установите сборку.".to_string());
    }

    let version_json: VersionJson = serde_json::from_str(
        &fs::read_to_string(&version_json_path).map_err(|e| e.to_string())?,
    )
    .map_err(|e| format!("Повреждён version.json: {e}"))?;

    let client = reqwest::Client::builder()
        .user_agent("MokhLauncher/0.1.0")
        .build()
        .map_err(|e| e.to_string())?;

    let mut checked = 0usize;
    let mut repaired = 0usize;

    // 1. Check client JAR
    let client_jar = version_dir.join(format!("{}.jar", instance.game_version));
    checked += 1;
    if !file_matches_sha1(&client_jar, version_json.downloads.client.sha1.as_deref()) {
        download_file_verified(
            &client,
            &version_json.downloads.client.url,
            &client_jar,
            version_json.downloads.client.sha1.as_deref(),
            None,
            None,
        )
        .await?;
        repaired += 1;
    }

    // 2. Check libraries
    for lib in &version_json.libraries {
        if !library_allowed(&lib.rules) {
            continue;
        }
        if let Some(art) = lib.downloads.as_ref().and_then(|d| d.artifact.as_ref()) {
            let rel = art
                .path
                .clone()
                .or_else(|| maven_coords_to_path(&lib.name))
                .unwrap_or_default();
            if rel.is_empty() {
                continue;
            }
            let target = db.data_dir.join("libraries").join(&rel);
            checked += 1;
            if !file_matches_sha1(&target, art.sha1.as_deref()) {
                download_file_verified(
                    &client,
                    &art.url,
                    &target,
                    art.sha1.as_deref(),
                    None,
                    None,
                )
                .await?;
                repaired += 1;
            }
        }
    }

    // 3. Check assets
    let asset_index_path = db
        .data_dir
        .join("assets")
        .join("indexes")
        .join(format!("{}.json", version_json.asset_index.id));
    if !file_matches_sha1(&asset_index_path, Some(&version_json.asset_index.sha1)) {
        download_file_verified(
            &client,
            &version_json.asset_index.url,
            &asset_index_path,
            Some(&version_json.asset_index.sha1),
            None,
            None,
        )
        .await?;
        repaired += 1;
    }

    if asset_index_path.exists() {
        let asset_index: AssetIndexFile = serde_json::from_str(
            &fs::read_to_string(&asset_index_path).map_err(|e| e.to_string())?,
        )
        .map_err(|e| e.to_string())?;

        for obj in asset_index.objects.values() {
            let prefix = &obj.hash[..2];
            let target = db
                .data_dir
                .join("assets")
                .join("objects")
                .join(prefix)
                .join(&obj.hash);
            checked += 1;
            if !file_matches_sha1(&target, Some(&obj.hash)) {
                let url = format!(
                    "https://resources.download.minecraft.net/{prefix}/{}",
                    obj.hash
                );
                download_file_verified(&client, &url, &target, Some(&obj.hash), None, None).await?;
                repaired += 1;
            }
        }
    }

    db.set_instance_install_state(&instance.id, "ready")?;

    let message = if repaired == 0 {
        format!("Проверено файлов: {checked}. Повреждений не обнаружено.")
    } else {
        format!("Проверено файлов: {checked}. Восстановлено: {repaired}. Миры и настройки сохранены.")
    };

    Ok(VerifyRepairReport {
        checked_files: checked,
        repaired_files: repaired,
        preserved_user_data: true,
        message,
    })
}
