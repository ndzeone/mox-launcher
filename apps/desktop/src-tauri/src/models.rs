use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Instance {
    pub id: String,
    pub name: String,
    pub game_version: String,
    pub loader: String, // "vanilla" | "fabric" | "forge" | "neoforge"
    pub loader_version: Option<String>,
    pub dir_path: String,
    pub selected_account_id: Option<String>,
    pub java_path: Option<String>,
    pub ram_mb: u32,
    pub window_width: u32,
    pub window_height: u32,
    pub jvm_args: String,
    pub install_state: String, // "not_installed" | "downloading" | "ready" | "error"
    pub last_played_at: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateInstanceInput {
    pub id: Option<String>,
    pub name: String,
    pub game_version: String,
    pub loader: String,
    pub loader_version: Option<String>,
    pub selected_account_id: Option<String>,
    pub ram_mb: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInstanceInput {
    pub id: String,
    pub name: Option<String>,
    pub selected_account_id: Option<String>,
    pub java_path: Option<String>,
    pub ram_mb: Option<u32>,
    pub window_width: Option<u32>,
    pub window_height: Option<u32>,
    pub jvm_args: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FavoriteServer {
    pub id: String,
    pub name: String,
    pub address: String,
    pub preferred_instance_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadTask {
    pub id: String,
    pub instance_id: Option<String>,
    pub title: String,
    pub stage: String,
    pub status: String, // "queued" | "running" | "completed" | "failed" | "cancelled"
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub speed_bps: u64,
    pub error: Option<String>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemMemoryInfo {
    pub total_mb: u64,
    pub available_mb: u64,
    pub recommended_mb: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceInfo {
    pub device_id: String,
    pub device_name: String,
    pub platform: String,
    pub data_dir: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchAccountInput {
    pub id: String,
    pub provider: String, // "microsoft" | "offline"
    pub minecraft_username: String,
    pub minecraft_uuid: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchResult {
    pub exit_code: i32,
    pub log_path: String,
    pub crashed: bool,
    pub probable_cause: Option<String>,
    pub sanitized_report: Option<String>,
}
