use serde::{Deserialize, Serialize};

pub const MOJANG_MANIFEST_URL: &str =
    "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MinecraftVersionEntry {
    pub id: String,
    #[serde(rename = "type")]
    pub version_type: String, // "release" | "snapshot" | "old_beta" | "old_alpha"
    pub url: String,
    pub release_time: String,
}

#[derive(Debug, Clone, Deserialize)]
struct MojangManifest {
    versions: Vec<MinecraftVersionEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoaderVersionEntry {
    pub version: String,
    pub stable: bool,
}

pub async fn fetch_minecraft_versions(
    include_snapshots: bool,
) -> Result<Vec<MinecraftVersionEntry>, String> {
    let client = reqwest::Client::new();
    let manifest: MojangManifest = client
        .get(MOJANG_MANIFEST_URL)
        .send()
        .await
        .map_err(|e| format!("Не удалось загрузить манифест версий Mojang: {e}"))?
        .error_for_status()
        .map_err(|e| format!("Ошибка ответа Mojang API: {e}"))?
        .json()
        .await
        .map_err(|e| format!("Ошибка разбора манифеста Mojang: {e}"))?;

    let filtered = manifest
        .versions
        .into_iter()
        .filter(|v| {
            if include_snapshots {
                v.version_type == "release" || v.version_type == "snapshot"
            } else {
                v.version_type == "release"
            }
        })
        .collect();

    Ok(filtered)
}

#[derive(Debug, Deserialize)]
struct FabricLoaderResponse {
    loader: FabricLoaderMeta,
}

#[derive(Debug, Deserialize)]
struct FabricLoaderMeta {
    version: String,
    stable: bool,
}

pub async fn fetch_loader_versions(
    loader: &str,
    game_version: &str,
) -> Result<Vec<LoaderVersionEntry>, String> {
    let client = reqwest::Client::builder()
        .user_agent("MokhLauncher/0.1.0")
        .build()
        .map_err(|e| e.to_string())?;

    match loader {
        "vanilla" => Ok(vec![]),
        "fabric" => {
            let url = format!(
                "https://meta.fabricmc.net/v2/versions/loader/{game_version}"
            );
            let res: Vec<FabricLoaderResponse> = client
                .get(&url)
                .send()
                .await
                .map_err(|e| format!("Не удалось получить версии Fabric: {e}"))?
                .error_for_status()
                .map_err(|_| format!("Fabric не поддерживает версию {game_version}."))?
                .json()
                .await
                .map_err(|e| format!("Ошибка разбора ответа Fabric Meta: {e}"))?;

            Ok(res
                .into_iter()
                .take(25)
                .map(|r| LoaderVersionEntry {
                    version: r.loader.version,
                    stable: r.loader.stable,
                })
                .collect())
        }
        "neoforge" => {
            // Official NeoForge Maven metadata XML
            let url = "https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml";
            let xml = client
                .get(url)
                .send()
                .await
                .map_err(|e| format!("Не удалось получить версии NeoForge: {e}"))?
                .text()
                .await
                .map_err(|e| e.to_string())?;

            // NeoForge versions for 1.20.4+ start with minor.patch (e.g. 21.4.x for 1.21.4)
            let mc_parts: Vec<&str> = game_version.split('.').collect();
            let prefix = if mc_parts.len() >= 3 && mc_parts[0] == "1" {
                format!("{}.{}.", mc_parts[1], mc_parts[2])
            } else if mc_parts.len() == 2 && mc_parts[0] == "1" {
                format!("{}.0.", mc_parts[1])
            } else {
                String::new()
            };

            let mut versions = extract_xml_versions(&xml)
                .into_iter()
                .filter(|v| prefix.is_empty() || v.starts_with(&prefix))
                .collect::<Vec<_>>();
            versions.reverse();

            Ok(versions
                .into_iter()
                .take(25)
                .map(|v| LoaderVersionEntry {
                    stable: !v.contains("beta") && !v.contains("alpha"),
                    version: v,
                })
                .collect())
        }
        "forge" => {
            // Official Forge Maven metadata XML
            let url = "https://maven.minecraftforge.net/net/minecraftforge/forge/maven-metadata.xml";
            let xml = client
                .get(url)
                .send()
                .await
                .map_err(|e| format!("Не удалось получить версии Forge: {e}"))?
                .text()
                .await
                .map_err(|e| e.to_string())?;

            let prefix = format!("{game_version}-");
            let mut versions = extract_xml_versions(&xml)
                .into_iter()
                .filter(|v| v.starts_with(&prefix))
                .map(|v| v.trim_start_matches(&prefix).to_string())
                .collect::<Vec<_>>();
            versions.reverse();

            Ok(versions
                .into_iter()
                .take(25)
                .map(|v| LoaderVersionEntry {
                    stable: true,
                    version: v,
                })
                .collect())
        }
        _ => Err(format!("Неизвестный загрузчик: {loader}")),
    }
}

fn extract_xml_versions(xml: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut rest = xml;
    while let Some(start) = rest.find("<version>") {
        let after = &rest[start + 9..];
        if let Some(end) = after.find("</version>") {
            out.push(after[..end].trim().to_string());
            rest = &after[end + 10..];
        } else {
            break;
        }
    }
    out
}
