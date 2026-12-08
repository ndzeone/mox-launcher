use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use url::Url;

use crate::secrets;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MicrosoftAuthResult {
    pub minecraft_username: String,
    pub minecraft_uuid: String,
    pub owns_java_edition: bool,
    pub external_subject: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoredMsTokens {
    pub ms_refresh_token: Option<String>,
    pub mc_access_token: String,
    pub mc_expires_at: i64,
}

#[derive(Debug, Deserialize)]
struct MsTokenResponse {
    access_token: String,
    refresh_token: Option<String>,
}

#[derive(Debug, Deserialize)]
struct XblResponse {
    #[serde(rename = "Token")]
    token: String,
    #[serde(rename = "DisplayClaims")]
    display_claims: XblDisplayClaims,
}

#[derive(Debug, Deserialize)]
struct XblDisplayClaims {
    xui: Vec<XblXui>,
}

#[derive(Debug, Deserialize)]
struct XblXui {
    uhs: String,
}

#[derive(Debug, Deserialize)]
struct McLoginResponse {
    access_token: String,
    expires_in: i64,
}

#[derive(Debug, Deserialize)]
struct McEntitlementsResponse {
    items: Vec<serde_json::Value>,
}

#[derive(Debug, Deserialize)]
struct McProfileResponse {
    id: String,
    name: String,
}

/// Official Microsoft OAuth 2.0 Authorization Code + PKCE flow via system browser
/// followed by Xbox Live -> XSTS -> Minecraft Services token -> Ownership check.
pub async fn login_microsoft_browser(
    account_storage_key: &str,
    client_id_override: Option<String>,
) -> Result<MicrosoftAuthResult, String> {
    let client_id = client_id_override
        .filter(|s| !s.trim().is_empty())
        .or_else(|| std::env::var("MOKH_MS_CLIENT_ID").ok())
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| {
            "Не задан MOKH_MS_CLIENT_ID. Укажите Client ID приложения Microsoft Entra в настройках или .env (см. README)."
                .to_string()
        })?;

    let port: u16 = std::env::var("MOKH_MS_REDIRECT_PORT")
        .ok()
        .and_then(|p| p.parse().ok())
        .unwrap_or(48291);

    let redirect_uri = format!("http://127.0.0.1:{port}/callback");

    // PKCE verifier & S256 challenge
    let mut verifier_bytes = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut verifier_bytes);
    let code_verifier = URL_SAFE_NO_PAD.encode(verifier_bytes);
    let challenge_hash = Sha256::digest(code_verifier.as_bytes());
    let code_challenge = URL_SAFE_NO_PAD.encode(challenge_hash);

    let mut state_bytes = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut state_bytes);
    let expected_state = hex::encode(state_bytes);

    let listener = TcpListener::bind(("127.0.0.1", port))
        .await
        .map_err(|e| format!("Не удалось открыть локальный порт {port} для Microsoft OAuth: {e}"))?;

    let mut auth_url = Url::parse("https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize")
        .map_err(|e| e.to_string())?;
    auth_url
        .query_pairs_mut()
        .append_pair("client_id", &client_id)
        .append_pair("response_type", "code")
        .append_pair("redirect_uri", &redirect_uri)
        .append_pair("scope", "XboxLive.signin offline_access")
        .append_pair("state", &expected_state)
        .append_pair("code_challenge", &code_challenge)
        .append_pair("code_challenge_method", "S256")
        .append_pair("prompt", "select_account");

    // Open system browser
    open_url_in_browser(auth_url.as_str())?;

    // Wait up to 3 minutes for browser callback
    let code = tokio::time::timeout(
        std::time::Duration::from_secs(180),
        wait_for_oauth_callback(listener, &expected_state),
    )
    .await
    .map_err(|_| "Время ожидания входа через Microsoft истекло (3 минуты).".to_string())??;

    // 1. Exchange authorization code for Microsoft tokens
    let client = reqwest::Client::new();
    let ms_tokens: MsTokenResponse = client
        .post("https://login.microsoftonline.com/consumers/oauth2/v2.0/token")
        .form(&[
            ("client_id", client_id.as_str()),
            ("grant_type", "authorization_code"),
            ("code", code.as_str()),
            ("redirect_uri", redirect_uri.as_str()),
            ("code_verifier", code_verifier.as_str()),
        ])
        .send()
        .await
        .map_err(|e| format!("Ошибка обмена кода Microsoft OAuth: {e}"))?
        .error_for_status()
        .map_err(|e| format!("Microsoft OAuth отклонил запрос токена: {e}"))?
        .json()
        .await
        .map_err(|e| e.to_string())?;

    // 2. Authenticate with Xbox Live (XBL)
    let xbl: XblResponse = client
        .post("https://user.auth.xboxlive.com/user/authenticate")
        .json(&serde_json::json!({
            "Properties": {
                "AuthMethod": "RPS",
                "SiteName": "user.auth.xboxlive.com",
                "RpsTicket": format!("d={}", ms_tokens.access_token)
            },
            "RelyingParty": "http://auth.xboxlive.com",
            "TokenType": "JWT"
        }))
        .send()
        .await
        .map_err(|e| format!("Ошибка Xbox Live: {e}"))?
        .error_for_status()
        .map_err(|e| format!("Xbox Live отклонил вход: {e}"))?
        .json()
        .await
        .map_err(|e| e.to_string())?;

    let uhs = xbl
        .display_claims
        .xui
        .first()
        .map(|x| x.uhs.clone())
        .ok_or_else(|| "Xbox Live не вернул userhash.".to_string())?;

    // 3. Obtain XSTS token for Minecraft Services
    let xsts: XblResponse = client
        .post("https://xsts.auth.xboxlive.com/xsts/authorize")
        .json(&serde_json::json!({
            "Properties": {
                "SandboxId": "RETAIL",
                "UserTokens": [xbl.token]
            },
            "RelyingParty": "rp://api.minecraftservices.com/",
            "TokenType": "JWT"
        }))
        .send()
        .await
        .map_err(|e| format!("Ошибка XSTS: {e}"))?
        .error_for_status()
        .map_err(|_| "Аккаунт Xbox не прошёл проверку XSTS (возможно, не создан профиль Xbox или ограничение возраста).".to_string())?
        .json()
        .await
        .map_err(|e| e.to_string())?;

    // 4. Exchange XSTS for Minecraft access token
    let mc_login: McLoginResponse = client
        .post("https://api.minecraftservices.com/authentication/login_with_xbox")
        .json(&serde_json::json!({
            "identityToken": format!("XBL3.0 x={};{}", uhs, xsts.token)
        }))
        .send()
        .await
        .map_err(|e| format!("Ошибка входа в Minecraft Services: {e}"))?
        .error_for_status()
        .map_err(|e| format!("Minecraft Services отклонил токен: {e}"))?
        .json()
        .await
        .map_err(|e| e.to_string())?;

    // 5. Verify Minecraft Java Edition ownership
    let entitlements: McEntitlementsResponse = client
        .get("https://api.minecraftservices.com/entitlements/mcstore")
        .bearer_auth(&mc_login.access_token)
        .send()
        .await
        .map_err(|e| format!("Ошибка проверки владения Minecraft: {e}"))?
        .error_for_status()
        .map_err(|e| format!("Не удалось проверить владение игрой: {e}"))?
        .json()
        .await
        .map_err(|e| e.to_string())?;

    let owns_java = !entitlements.items.is_empty();
    if !owns_java {
        return Err(
            "На этом аккаунте Microsoft не найдена лицензия Minecraft Java Edition.".to_string(),
        );
    }

    // 6. Fetch Minecraft profile (UUID & username)
    let profile: McProfileResponse = client
        .get("https://api.minecraftservices.com/minecraft/profile")
        .bearer_auth(&mc_login.access_token)
        .send()
        .await
        .map_err(|e| format!("Не удалось получить профиль Minecraft: {e}"))?
        .error_for_status()
        .map_err(|_| "Профиль Minecraft Java не найден на этом аккаунте.".to_string())?
        .json()
        .await
        .map_err(|e| e.to_string())?;

    let formatted_uuid = format_uuid(&profile.id);

    // 7. Store tokens strictly inside OS keyring on this device
    let stored = StoredMsTokens {
        ms_refresh_token: ms_tokens.refresh_token,
        mc_access_token: mc_login.access_token,
        mc_expires_at: chrono::Utc::now().timestamp() + mc_login.expires_in,
    };
    let serialized = serde_json::to_string(&stored).map_err(|e| e.to_string())?;
    secrets::set_secret(&secrets::ms_token_key(account_storage_key), &serialized)?;

    Ok(MicrosoftAuthResult {
        minecraft_username: profile.name,
        minecraft_uuid: formatted_uuid,
        owns_java_edition: owns_java,
        external_subject: uhs,
    })
}

pub fn has_local_ms_token(account_id: &str) -> bool {
    secrets::get_secret(&secrets::ms_token_key(account_id))
        .ok()
        .flatten()
        .is_some()
}

pub fn get_local_ms_access_token(account_id: &str) -> Result<String, String> {
    let raw = secrets::get_secret(&secrets::ms_token_key(account_id))?
        .ok_or_else(|| {
            "Для этого Microsoft-аккаунта требуется подтверждение на текущем устройстве."
                .to_string()
        })?;
    let parsed: StoredMsTokens = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
    Ok(parsed.mc_access_token)
}

async fn wait_for_oauth_callback(
    listener: TcpListener,
    expected_state: &str,
) -> Result<String, String> {
    let (mut stream, _) = listener
        .accept()
        .await
        .map_err(|e| format!("Ошибка приёма callback: {e}"))?;

    let mut buf = [0u8; 4096];
    let n = stream.read(&mut buf).await.map_err(|e| e.to_string())?;
    let req_str = String::from_utf8_lossy(&buf[..n]);
    let first_line = req_str.lines().next().unwrap_or("");
    let path = first_line.split_whitespace().nth(1).unwrap_or("/");

    let parsed = Url::parse(&format!("http://127.0.0.1{path}")).map_err(|e| e.to_string())?;
    let mut code = None;
    let mut state = None;
    let mut error = None;

    for (k, v) in parsed.query_pairs() {
        match k.as_ref() {
            "code" => code = Some(v.to_string()),
            "state" => state = Some(v.to_string()),
            "error" => error = Some(v.to_string()),
            _ => {}
        }
    }

    let html = if error.is_none() && code.is_some() && state.as_deref() == Some(expected_state) {
        "<!doctype html><html lang='ru'><meta charset='utf-8'><body style='background:#101210;color:#EDF2EE;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh'><div><h2 style='color:#86DF9C'>Вход выполнен</h2><p>Можно закрыть эту вкладку и вернуться в Мох.</p></div></body></html>"
    } else {
        "<!doctype html><html lang='ru'><meta charset='utf-8'><body style='background:#101210;color:#EDF2EE;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh'><div><h2>Ошибка входа</h2><p>Закройте вкладку и попробуйте снова в лаунчере Мох.</p></div></body></html>"
    };

    let response = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        html.len(),
        html
    );
    let _ = stream.write_all(response.as_bytes()).await;

    if let Some(err) = error {
        return Err(format!("Вход через Microsoft отменён или завершился ошибкой: {err}"));
    }
    if state.as_deref() != Some(expected_state) {
        return Err("Несовпадение параметра state при входе через Microsoft.".to_string());
    }
    code.ok_or_else(|| "Microsoft не вернул код авторизации.".to_string())
}

fn format_uuid(raw: &str) -> String {
    let clean = raw.replace('-', "");
    if clean.len() == 32 {
        format!(
            "{}-{}-{}-{}-{}",
            &clean[0..8],
            &clean[8..12],
            &clean[12..16],
            &clean[16..20],
            &clean[20..32]
        )
    } else {
        raw.to_string()
    }
}

fn open_url_in_browser(url: &str) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("cmd")
            .args(["/C", "start", "", url])
            .spawn()
            .map_err(|e| format!("Не удалось открыть браузер: {e}"))?;
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(url)
            .spawn()
            .map_err(|e| format!("Не удалось открыть браузер: {e}"))?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(url)
            .spawn()
            .map_err(|e| format!("Не удалось открыть браузер: {e}"))?;
    }
    Ok(())
}
