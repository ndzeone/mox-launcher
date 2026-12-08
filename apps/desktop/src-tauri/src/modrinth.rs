use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::minecraft::installer::download_file_verified;

const MODRINTH_API: &str = "https://api.modrinth.com/v2";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModrinthHit {
    pub project_id: String,
    pub slug: String,
    pub title: String,
    pub description: String,
    pub icon_url: Option<String>,
    pub downloads: u64,
    pub author: String,
}

#[derive(Debug, Deserialize)]
struct ModrinthSearchResponse {
    hits: Vec<ModrinthHitRaw>,
}

#[derive(Debug, Deserialize)]
struct ModrinthHitRaw {
    project_id: String,
    slug: String,
    title: String,
    description: String,
    icon_url: Option<String>,
    downloads: u64,
    author: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModrinthDependencyPreview {
    pub project_id: String,
    pub title: String,
    pub dependency_type: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModrinthInstallPlan {
    pub project_id: String,
    pub version_id: String,
    pub version_number: String,
    pub filename: String,
    pub download_url: String,
    pub sha1: Option<String>,
    pub required_dependencies: Vec<ModrinthDependencyPreview>,
}

#[derive(Debug, Deserialize)]
struct ModrinthVersionRaw {
    id: String,
    version_number: String,
    files: Vec<ModrinthFileRaw>,
    dependencies: Vec<ModrinthDepRaw>,
}

#[derive(Debug, Deserialize)]
struct ModrinthFileRaw {
    url: String,
    filename: String,
    primary: bool,
    hashes: std::collections::HashMap<String, String>,
}

#[derive(Debug, Deserialize)]
struct ModrinthDepRaw {
    project_id: Option<String>,
    dependency_type: String,
}

#[derive(Debug, Deserialize)]
struct ModrinthProjectRaw {
    title: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledMod {
    pub filename: String,
    pub size_bytes: u64,
}

fn modrinth_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent("MokhLauncher/0.1.0 (https://github.com/ndze/mokh)")
        .build()
        .map_err(|e| e.to_string())
}

pub async fn search_mods(
    query: &str,
    game_version: &str,
    loader: &str,
) -> Result<Vec<ModrinthHit>, String> {
    let client = modrinth_client()?;
    let mut facets = vec![
        vec!["project_type:mod".to_string()],
        vec![format!("versions:{game_version}")],
    ];
    if loader != "vanilla" && !loader.is_empty() {
        facets.push(vec![format!("categories:{loader}")]);
    }
    let facets_json = serde_json::to_string(&facets).map_err(|e| e.to_string())?;

    let resp: ModrinthSearchResponse = client
        .get(format!("{MODRINTH_API}/search"))
        .query(&[
            ("query", query),
            ("facets", &facets_json),
            ("limit", "20"),
        ])
        .send()
        .await
        .map_err(|e| format!("Ошибка поиска Modrinth: {e}"))?
        .error_for_status()
        .map_err(|e| format!("Modrinth API вернул ошибку: {e}"))?
        .json()
        .await
        .map_err(|e| e.to_string())?;

    Ok(resp
        .hits
        .into_iter()
        .map(|h| ModrinthHit {
            project_id: h.project_id,
            slug: h.slug,
            title: h.title,
            description: h.description,
            icon_url: h.icon_url,
            downloads: h.downloads,
            author: h.author,
        })
        .collect())
}

pub async fn resolve_mod_install_plan(
    project_id: &str,
    game_version: &str,
    loader: &str,
) -> Result<ModrinthInstallPlan, String> {
    let client = modrinth_client()?;
    let loaders_json = serde_json::to_string(&[loader]).map_err(|e| e.to_string())?;
    let versions_json = serde_json::to_string(&[game_version]).map_err(|e| e.to_string())?;

    let versions: Vec<ModrinthVersionRaw> = client
        .get(format!("{MODRINTH_API}/project/{project_id}/version"))
        .query(&[
            ("loaders", loaders_json.as_str()),
            ("game_versions", versions_json.as_str()),
        ])
        .send()
        .await
        .map_err(|e| format!("Не удалось получить версии мода: {e}"))?
        .error_for_status()
        .map_err(|e| format!("Ошибка Modrinth API: {e}"))?
        .json()
        .await
        .map_err(|e| e.to_string())?;

    let chosen = versions
        .into_iter()
        .next()
        .ok_or_else(|| {
            format!("Нет совместимой версии мода для Minecraft {game_version} ({loader}).")
        })?;

    let file = chosen
        .files
        .iter()
        .find(|f| f.primary)
        .or_else(|| chosen.files.first())
        .ok_or_else(|| "У выбранной версии мода нет файла для загрузки.".to_string())?;

    let mut req_deps = Vec::new();
    for dep in &chosen.dependencies {
        if dep.dependency_type == "required" {
            if let Some(dep_id) = &dep.project_id {
                let title = match client
                    .get(format!("{MODRINTH_API}/project/{dep_id}"))
                    .send()
                    .await
                {
                    Ok(r) => r
                        .json::<ModrinthProjectRaw>()
                        .await
                        .map(|p| p.title)
                        .unwrap_or_else(|_| dep_id.clone()),
                    Err(_) => dep_id.clone(),
                };
                req_deps.push(ModrinthDependencyPreview {
                    project_id: dep_id.clone(),
                    title,
                    dependency_type: dep.dependency_type.clone(),
                });
            }
        }
    }

    Ok(ModrinthInstallPlan {
        project_id: project_id.to_string(),
        version_id: chosen.id,
        version_number: chosen.version_number,
        filename: file.filename.clone(),
        download_url: file.url.clone(),
        sha1: file.hashes.get("sha1").cloned(),
        required_dependencies: req_deps,
    })
}

pub async fn install_mod_with_dependencies(
    instance_dir: &Path,
    project_id: &str,
    game_version: &str,
    loader: &str,
) -> Result<Vec<String>, String> {
    let client = modrinth_client()?;
    let mods_dir = instance_dir.join("mods");
    fs::create_dir_all(&mods_dir).map_err(|e| e.to_string())?;

    let plan = resolve_mod_install_plan(project_id, game_version, loader).await?;
    let mut installed = Vec::new();

    // Install required dependencies first
    for dep in &plan.required_dependencies {
        if let Ok(dep_plan) =
            resolve_mod_install_plan(&dep.project_id, game_version, loader).await
        {
            let target = mods_dir.join(&dep_plan.filename);
            download_file_verified(
                &client,
                &dep_plan.download_url,
                &target,
                dep_plan.sha1.as_deref(),
                None,
                None,
            )
            .await?;
            installed.push(dep_plan.filename);
        }
    }

    // Install main mod
    let target = mods_dir.join(&plan.filename);
    download_file_verified(
        &client,
        &plan.download_url,
        &target,
        plan.sha1.as_deref(),
        None,
        None,
    )
    .await?;
    installed.push(plan.filename);

    Ok(installed)
}

pub fn list_installed_mods(instance_dir: &Path) -> Result<Vec<InstalledMod>, String> {
    let mods_dir = instance_dir.join("mods");
    if !mods_dir.exists() {
        return Ok(vec![]);
    }
    let mut out = Vec::new();
    for entry in fs::read_dir(&mods_dir).map_err(|e| e.to_string())?.flatten() {
        let path = entry.path();
        if path.is_file() {
            if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
                if name.ends_with(".jar") || name.ends_with(".jar.disabled") {
                    let size = path.metadata().map(|m| m.len()).unwrap_or(0);
                    out.push(InstalledMod {
                        filename: name.to_string(),
                        size_bytes: size,
                    });
                }
            }
        }
    }
    out.sort_by(|a, b| a.filename.cmp(&b.filename));
    Ok(out)
}
