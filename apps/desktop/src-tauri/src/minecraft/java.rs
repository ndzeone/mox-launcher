use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use serde::{Deserialize, Serialize};
#[cfg(target_os = "windows")]
use zip::ZipArchive;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JavaInstallation {
    pub path: String,
    pub major_version: u32,
    pub raw_version: String,
    pub source: String, // "mokh" | "system" | "custom"
}

pub fn required_java_major(game_version: &str) -> u32 {
    // Parse standard semantic version 1.X.Y
    let parts: Vec<u32> = game_version
        .split('.')
        .filter_map(|p| p.chars().take_while(|c| c.is_ascii_digit()).collect::<String>().parse().ok())
        .collect();

    if parts.len() >= 2 && parts[0] == 1 {
        let minor = parts[1];
        let patch = parts.get(2).copied().unwrap_or(0);
        if minor >= 21 || (minor == 20 && patch >= 5) {
            return 21;
        }
        if minor >= 18 {
            return 17;
        }
        if minor == 17 {
            return 16;
        }
        return 8;
    }
    // Snapshots (e.g. 24w14a / 25w.. / 26w..) default to Java 21
    21
}

pub fn probe_java(java_path: &Path, source: &str) -> Option<JavaInstallation> {
    if !java_path.exists() {
        return None;
    }
    let output = Command::new(java_path).arg("-version").output().ok()?;
    let text = format!(
        "{}\n{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
    let raw_version = text
        .lines()
        .find(|l| l.contains("version"))
        .unwrap_or("unknown")
        .trim()
        .to_string();

    let major = parse_java_major(&raw_version)?;
    Some(JavaInstallation {
        path: java_path.to_string_lossy().to_string(),
        major_version: major,
        raw_version,
        source: source.to_string(),
    })
}

fn parse_java_major(line: &str) -> Option<u32> {
    let quoted = line.split('"').nth(1)?;
    if let Some(rest) = quoted.strip_prefix("1.") {
        return rest.split('.').next()?.parse().ok();
    }
    quoted
        .split(|c: char| c == '.' || c == '-' || c == '_' || c == '+')
        .next()?
        .parse()
        .ok()
}

pub fn discover_java_installations(data_dir: &Path) -> Vec<JavaInstallation> {
    let mut candidates: Vec<(PathBuf, &str)> = Vec::new();
    let java_bin = if cfg!(windows) { "java.exe" } else { "java" };

    // 1. Mokh managed runtimes
    let runtime_dir = data_dir.join("runtime");
    if let Ok(entries) = fs::read_dir(&runtime_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                let direct = p.join("bin").join(java_bin);
                if direct.exists() {
                    candidates.push((direct, "mokh"));
                } else if let Ok(sub) = fs::read_dir(&p) {
                    for s in sub.flatten() {
                        let nested = s.path().join("bin").join(java_bin);
                        if nested.exists() {
                            candidates.push((nested, "mokh"));
                        }
                        let mac_nested = s.path().join("Contents/Home/bin").join(java_bin);
                        if mac_nested.exists() {
                            candidates.push((mac_nested, "mokh"));
                        }
                    }
                }
            }
        }
    }

    // 2. JAVA_HOME
    if let Ok(jh) = std::env::var("JAVA_HOME") {
        candidates.push((PathBuf::from(jh).join("bin").join(java_bin), "system"));
    }

    // 3. OS-specific standard locations
    #[cfg(target_os = "windows")]
    {
        let roots = [
            r"C:\Program Files\Java",
            r"C:\Program Files\Eclipse Adoptium",
            r"C:\Program Files\Microsoft",
            r"C:\Program Files\Zulu",
        ];
        for root in roots {
            if let Ok(entries) = fs::read_dir(root) {
                for entry in entries.flatten() {
                    candidates.push((entry.path().join("bin").join("java.exe"), "system"));
                }
            }
        }
    }

    #[cfg(target_os = "linux")]
    {
        let roots = ["/usr/lib/jvm", "/usr/java", "/opt/java"];
        for root in roots {
            if let Ok(entries) = fs::read_dir(root) {
                for entry in entries.flatten() {
                    candidates.push((entry.path().join("bin").join("java"), "system"));
                }
            }
        }
        candidates.push((PathBuf::from("/usr/bin/java"), "system"));
    }

    #[cfg(target_os = "macos")]
    {
        if let Ok(entries) = fs::read_dir("/Library/Java/JavaVirtualMachines") {
            for entry in entries.flatten() {
                candidates.push((
                    entry.path().join("Contents/Home/bin/java"),
                    "system",
                ));
            }
        }
    }

    let mut seen = std::collections::HashSet::new();
    let mut found = Vec::new();
    for (path, source) in candidates {
        let canon = fs::canonicalize(&path).unwrap_or(path);
        if !seen.insert(canon.clone()) {
            continue;
        }
        if let Some(info) = probe_java(&canon, source) {
            found.push(info);
        }
    }
    found.sort_by(|a, b| b.major_version.cmp(&a.major_version));
    found
}

/// Downloads an official Eclipse Adoptium Temurin JRE for the current OS & architecture.
pub async fn download_adoptium_java(
    data_dir: &Path,
    major_version: u32,
) -> Result<JavaInstallation, String> {
    let os_name = if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "mac"
    } else {
        "linux"
    };

    let arch = if cfg!(target_arch = "aarch64") {
        "aarch64"
    } else {
        "x64"
    };

    let url = format!(
        "https://api.adoptium.net/v3/binary/latest/{major_version}/ga/{os_name}/{arch}/jre/hotspot/normal/eclipse"
    );

    let client = reqwest::Client::builder()
        .user_agent("MokhLauncher/0.1.0")
        .build()
        .map_err(|e| e.to_string())?;

    let bytes = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Не удалось скачать Temurin Java {major_version}: {e}"))?
        .error_for_status()
        .map_err(|e| format!("Adoptium API вернул ошибку для Java {major_version}: {e}"))?
        .bytes()
        .await
        .map_err(|e| format!("Ошибка загрузки архива Java: {e}"))?;

    let target_dir = data_dir.join("runtime").join(format!("temurin-{major_version}"));
    if target_dir.exists() {
        fs::remove_dir_all(&target_dir).ok();
    }
    fs::create_dir_all(&target_dir).map_err(|e| e.to_string())?;

    #[cfg(target_os = "windows")]
    {
        let cursor = std::io::Cursor::new(bytes);
        let mut archive = ZipArchive::new(cursor)
            .map_err(|e| format!("Не удалось открыть zip-архив Java: {e}"))?;
        archive
            .extract(&target_dir)
            .map_err(|e| format!("Не удалось распаковать Java: {e}"))?;
    }

    #[cfg(not(target_os = "windows"))]
    {
        let archive_path = target_dir.join("jre.tar.gz");
        fs::write(&archive_path, &bytes).map_err(|e| e.to_string())?;
        let status = Command::new("tar")
            .args(["-xzf", archive_path.to_str().unwrap_or("jre.tar.gz"), "-C"])
            .arg(&target_dir)
            .status()
            .map_err(|e| format!("Не удалось запустить tar для распаковки Java: {e}"))?;
        fs::remove_file(&archive_path).ok();
        if !status.success() {
            return Err("Не удалось распаковать tar.gz архив Java.".to_string());
        }
    }

    let found = discover_java_installations(data_dir)
        .into_iter()
        .find(|j| j.source == "mokh" && j.major_version == major_version)
        .ok_or_else(|| "Java распакована, но исполняемый файл java не найден.".to_string())?;

    Ok(found)
}
