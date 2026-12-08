use std::fs;
use std::path::PathBuf;
use std::process::Stdio;

use tokio::process::Command;

use crate::auth::microsoft;
use crate::db::LocalDb;
use crate::minecraft::installer::{
    library_allowed, maven_coords_to_path, FabricProfileJson, VersionJson,
};
use crate::minecraft::java::{discover_java_installations, required_java_major};
use crate::models::{Instance, LaunchAccountInput, LaunchResult};

pub async fn launch_instance(
    db: &LocalDb,
    instance: &Instance,
    account: &LaunchAccountInput,
    server_address: Option<String>,
) -> Result<LaunchResult, String> {
    let version_dir = db.data_dir.join("versions").join(&instance.game_version);
    let version_json_path = version_dir.join(format!("{}.json", instance.game_version));
    if !version_json_path.exists() {
        return Err("Файлы игры не установлены. Нажмите «Установить» перед запуском.".to_string());
    }

    let version_json: VersionJson = serde_json::from_str(
        &fs::read_to_string(&version_json_path).map_err(|e| e.to_string())?,
    )
    .map_err(|e| format!("Ошибка чтения version.json: {e}"))?;

    // Resolve required Java
    let required_java = version_json
        .java_version
        .as_ref()
        .map(|j| j.major_version)
        .unwrap_or_else(|| required_java_major(&instance.game_version));

    let java_bin = if let Some(custom) = &instance.java_path {
        PathBuf::from(custom)
    } else {
        let installed = discover_java_installations(&db.data_dir);
        installed
            .iter()
            .find(|j| j.major_version == required_java)
            .or_else(|| installed.iter().find(|j| j.major_version >= required_java))
            .map(|j| PathBuf::from(&j.path))
            .ok_or_else(|| {
                format!(
                    "Не найдена подходящая Java {required_java}. Установите её в Настройках → Java или укажите путь вручную."
                )
            })?
    };

    // Resolve access token (Microsoft from OS keyring, or offline dummy token)
    let (access_token, user_type) = if account.provider == "microsoft" {
        let token = microsoft::get_local_ms_access_token(&account.id)?;
        (token, "msa")
    } else {
        ("0".to_string(), "legacy")
    };

    // Build classpath
    let mut cp_entries: Vec<String> = Vec::new();
    let mut main_class = version_json.main_class.clone();

    if instance.loader == "fabric" {
        if let Some(loader_ver) = &instance.loader_version {
            let fabric_profile_path = db
                .data_dir
                .join("versions")
                .join(format!("fabric-{}-{}.json", instance.game_version, loader_ver));
            if fabric_profile_path.exists() {
                if let Ok(raw) = fs::read_to_string(&fabric_profile_path) {
                    if let Ok(fp) = serde_json::from_str::<FabricProfileJson>(&raw) {
                        main_class = fp.main_class;
                        for flib in fp.libraries {
                            if let Some(rel) = maven_coords_to_path(&flib.name) {
                                let p = db.data_dir.join("libraries").join(rel);
                                if p.exists() {
                                    cp_entries.push(p.to_string_lossy().to_string());
                                }
                            }
                        }
                    }
                }
            }
        }
    }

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
            if !rel.is_empty() {
                let p = db.data_dir.join("libraries").join(rel);
                if p.exists() {
                    cp_entries.push(p.to_string_lossy().to_string());
                }
            }
        }
    }

    let client_jar = version_dir.join(format!("{}.jar", instance.game_version));
    cp_entries.push(client_jar.to_string_lossy().to_string());

    let cp_sep = if cfg!(windows) { ";" } else { ":" };
    let classpath = cp_entries.join(cp_sep);
    let natives_dir = version_dir.join("natives");

    let mut cmd = Command::new(&java_bin);
    cmd.current_dir(&instance.dir_path);

    // JVM memory & custom args
    cmd.arg(format!("-Xmx{}M", instance.ram_mb));
    cmd.arg(format!("-Xms{}M", (instance.ram_mb / 2).clamp(512, 2048)));
    cmd.arg(format!("-Djava.library.path={}", natives_dir.display()));
    cmd.arg("-Dminecraft.launcher.brand=Mokh");
    cmd.arg("-Dminecraft.launcher.version=0.1.0");

    for arg in instance.jvm_args.split_whitespace() {
        cmd.arg(arg);
    }

    cmd.arg("-cp").arg(&classpath);
    cmd.arg(&main_class);

    // Minecraft game arguments
    cmd.args([
        "--username",
        &account.minecraft_username,
        "--version",
        &instance.game_version,
        "--gameDir",
        &instance.dir_path,
        "--assetsDir",
        &db.data_dir.join("assets").to_string_lossy(),
        "--assetIndex",
        &version_json.asset_index.id,
        "--uuid",
        &account.minecraft_uuid.replace('-', ""),
        "--accessToken",
        &access_token,
        "--userType",
        user_type,
        "--width",
        &instance.window_width.to_string(),
        "--height",
        &instance.window_height.to_string(),
    ]);

    // Optional direct server connection
    if let Some(addr) = server_address.filter(|s| !s.trim().is_empty()) {
        if supports_quick_play(&instance.game_version) {
            cmd.args(["--quickPlayMultiplayer", addr.trim()]);
        } else {
            let mut parts = addr.trim().split(':');
            let host = parts.next().unwrap_or("");
            let port = parts.next().unwrap_or("25565");
            if !host.is_empty() {
                cmd.args(["--server", host, "--port", port]);
            }
        }
    }

    db.touch_instance_played(&instance.id).ok();

    let log_path = db
        .data_dir
        .join("logs")
        .join(format!("{}-latest.log", instance.id));

    cmd.stdout(Stdio::piped()).stderr(Stdio::piped());

    let output = cmd
        .output()
        .await
        .map_err(|e| format!("Не удалось запустить процесс Minecraft: {e}"))?;

    let combined_log = format!(
        "=== Мох / Minecraft Log ===\nInstance: {} ({})\nLoader: {}\nJava: {}\n\n--- STDOUT ---\n{}\n--- STDERR ---\n{}\n",
        instance.name,
        instance.game_version,
        instance.loader,
        java_bin.display(),
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );

    fs::write(&log_path, &combined_log).ok();

    let exit_code = output.status.code().unwrap_or(-1);
    let crashed = exit_code != 0;

    let (probable_cause, sanitized_report) = if crashed {
        let cause = detect_probable_crash_cause(&combined_log, exit_code);
        let sanitized = sanitize_crash_report(&combined_log, &access_token, exit_code, &cause);
        (Some(cause), Some(sanitized))
    } else {
        (None, None)
    };

    Ok(LaunchResult {
        exit_code,
        log_path: log_path.to_string_lossy().to_string(),
        crashed,
        probable_cause,
        sanitized_report,
    })
}

fn supports_quick_play(game_version: &str) -> bool {
    let parts: Vec<u32> = game_version
        .split('.')
        .filter_map(|p| p.parse().ok())
        .collect();
    if parts.len() >= 2 && parts[0] == 1 {
        return parts[1] >= 20;
    }
    true
}

pub fn detect_probable_crash_cause(log: &str, exit_code: i32) -> String {
    if log.contains("OutOfMemoryError") {
        return "Недостаточно оперативной памяти (OutOfMemoryError). Увеличьте лимит ОЗУ в настройках сборки.".to_string();
    }
    if log.contains("UnsupportedClassVersionError") {
        return "Несовместимая версия Java (UnsupportedClassVersionError). Выберите рекомендуемую версию Java в настройках.".to_string();
    }
    if log.contains("Incompatible mod set") || log.contains("Missing required mod") || log.contains("ModResolutionException") {
        return "Конфликт или нехватка обязательных зависимостей модов. Проверьте установленные моды и их версии.".to_string();
    }
    if log.contains("GLFW error") || log.contains("Pixel format not accelerated") || log.contains("WGL:") {
        return "Ошибка графического драйвера / OpenGL (GLFW). Обновите драйвер видеокарты.".to_string();
    }
    if log.contains("ZipException") || log.contains("InvalidClassException") {
        return "Повреждён файл игры или мода. Запустите «Проверить и восстановить» в карточке сборки.".to_string();
    }
    format!("Игра завершилась с кодом {exit_code}. Откройте журнал или скопируйте очищенный отчёт для диагностики.")
}

/// Strips access tokens, JWTs, email addresses, and personal home directory paths
/// before the user copies the crash report to share with a friend or on GitHub.
pub fn sanitize_crash_report(
    raw_log: &str,
    access_token: &str,
    exit_code: i32,
    probable_cause: &str,
) -> String {
    let mut text = raw_log.to_string();

    if access_token.len() > 4 {
        text = text.replace(access_token, "[REDACTED_TOKEN]");
    }

    // Replace personal home directory paths
    if let Some(home) = dirs::home_dir() {
        let home_str = home.to_string_lossy().to_string();
        if !home_str.is_empty() {
            text = text.replace(&home_str, "~");
            text = text.replace(&home_str.replace('\\', "/"), "~");
        }
    }

    // Mask emails and Bearer/JWT-like tokens line by line
    let cleaned_lines: Vec<String> = text
        .lines()
        .map(|line| {
            let mut l = line.to_string();
            if l.contains("--accessToken") {
                l = "[REDACTED_LAUNCH_ARGS]".to_string();
            }
            // Mask simple email tokens
            let words: Vec<String> = l
                .split_whitespace()
                .map(|w| {
                    if w.contains('@') && w.contains('.') && w.len() > 5 {
                        "[REDACTED_EMAIL]".to_string()
                    } else if w.starts_with("eyJ") && w.len() > 30 {
                        "[REDACTED_JWT]".to_string()
                    } else {
                        w.to_string()
                    }
                })
                .collect();
            words.join(" ")
        })
        .collect();

    let tail_start = cleaned_lines.len().saturating_sub(120);
    let tail = cleaned_lines[tail_start..].join("\n");

    format!(
        "=== Мох — Очищенный отчёт о сбое ===\nКод выхода: {exit_code}\nВероятная причина: {probable_cause}\n\n--- Последние строки журнала ---\n{tail}"
    )
}
