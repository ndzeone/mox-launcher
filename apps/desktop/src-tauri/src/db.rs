use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use chrono::Utc;
use rusqlite::{params, Connection};
use uuid::Uuid;

use crate::models::{CreateInstanceInput, DownloadTask, FavoriteServer, Instance, UpdateInstanceInput};

pub struct LocalDb {
    pub data_dir: PathBuf,
    conn: Mutex<Connection>,
}

impl LocalDb {
    pub fn open(data_dir: PathBuf) -> Result<Self, String> {
        fs::create_dir_all(&data_dir).map_err(|e| format!("Не удалось создать папку данных: {e}"))?;
        fs::create_dir_all(data_dir.join("instances")).ok();
        fs::create_dir_all(data_dir.join("assets")).ok();
        fs::create_dir_all(data_dir.join("libraries")).ok();
        fs::create_dir_all(data_dir.join("versions")).ok();
        fs::create_dir_all(data_dir.join("runtime")).ok();
        fs::create_dir_all(data_dir.join("backups")).ok();
        fs::create_dir_all(data_dir.join("logs")).ok();

        let db_path = data_dir.join("mokh-local.sqlite3");
        let conn = Connection::open(&db_path)
            .map_err(|e| format!("Не удалось открыть локальную SQLite БД: {e}"))?;

        conn.execute_batch("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;")
            .map_err(|e| format!("Ошибка настройки SQLite: {e}"))?;

        let db = Self {
            data_dir,
            conn: Mutex::new(conn),
        };
        db.migrate()?;
        Ok(db)
    }

    fn migrate(&self) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute_batch(
            r#"
            CREATE TABLE IF NOT EXISTS local_migrations (
                version TEXT PRIMARY KEY,
                applied_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS instances (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                game_version TEXT NOT NULL,
                loader TEXT NOT NULL,
                loader_version TEXT,
                dir_path TEXT NOT NULL,
                selected_account_id TEXT,
                java_path TEXT,
                ram_mb INTEGER NOT NULL DEFAULT 3072,
                window_width INTEGER NOT NULL DEFAULT 1280,
                window_height INTEGER NOT NULL DEFAULT 720,
                jvm_args TEXT NOT NULL DEFAULT '-XX:+UseG1GC -XX:+UnlockExperimentalVMOptions',
                install_state TEXT NOT NULL DEFAULT 'not_installed',
                last_played_at TEXT,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS favorite_servers (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                address TEXT NOT NULL,
                preferred_instance_id TEXT
            );

            CREATE TABLE IF NOT EXISTS download_tasks (
                id TEXT PRIMARY KEY,
                instance_id TEXT,
                title TEXT NOT NULL,
                stage TEXT NOT NULL,
                status TEXT NOT NULL,
                downloaded_bytes INTEGER NOT NULL DEFAULT 0,
                total_bytes INTEGER NOT NULL DEFAULT 0,
                speed_bps INTEGER NOT NULL DEFAULT 0,
                error TEXT,
                updated_at TEXT NOT NULL
            );
            "#,
        )
        .map_err(|e| format!("Ошибка миграции SQLite: {e}"))?;

        conn.execute(
            "INSERT OR IGNORE INTO local_migrations (version, applied_at) VALUES (?1, ?2)",
            params!["001_local_init", Utc::now().to_rfc3339()],
        )
        .ok();

        Ok(())
    }

    pub fn get_or_create_device_id(&self) -> Result<String, String> {
        if let Some(existing) = self.get_setting("device_id")? {
            return Ok(existing);
        }
        let new_id = Uuid::new_v4().to_string();
        self.set_setting("device_id", &new_id)?;
        Ok(new_id)
    }

    pub fn get_setting(&self, key: &str) -> Result<Option<String>, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let mut stmt = conn
            .prepare("SELECT value FROM settings WHERE key = ?1")
            .map_err(|e| e.to_string())?;
        let mut rows = stmt.query(params![key]).map_err(|e| e.to_string())?;
        if let Some(row) = rows.next().map_err(|e| e.to_string())? {
            Ok(Some(row.get(0).map_err(|e| e.to_string())?))
        } else {
            Ok(None)
        }
    }

    pub fn set_setting(&self, key: &str, value: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute(
            "INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn list_instances(&self) -> Result<Vec<Instance>, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, name, game_version, loader, loader_version, dir_path, selected_account_id,
                        java_path, ram_mb, window_width, window_height, jvm_args, install_state,
                        last_played_at, created_at
                 FROM instances
                 ORDER BY COALESCE(last_played_at, created_at) DESC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| {
                Ok(Instance {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    game_version: row.get(2)?,
                    loader: row.get(3)?,
                    loader_version: row.get(4)?,
                    dir_path: row.get(5)?,
                    selected_account_id: row.get(6)?,
                    java_path: row.get(7)?,
                    ram_mb: row.get(8)?,
                    window_width: row.get(9)?,
                    window_height: row.get(10)?,
                    jvm_args: row.get(11)?,
                    install_state: row.get(12)?,
                    last_played_at: row.get(13)?,
                    created_at: row.get(14)?,
                })
            })
            .map_err(|e| e.to_string())?;

        let mut list = Vec::new();
        for item in rows {
            list.push(item.map_err(|e| e.to_string())?);
        }
        Ok(list)
    }

    pub fn get_instance(&self, id: &str) -> Result<Option<Instance>, String> {
        Ok(self.list_instances()?.into_iter().find(|i| i.id == id))
    }

    pub fn create_instance(&self, input: CreateInstanceInput) -> Result<Instance, String> {
        let id = input.id.unwrap_or_else(|| Uuid::new_v4().to_string());
        let dir = self.data_dir.join("instances").join(&id);
        fs::create_dir_all(dir.join("mods")).map_err(|e| e.to_string())?;
        fs::create_dir_all(dir.join("saves")).map_err(|e| e.to_string())?;
        fs::create_dir_all(dir.join("resourcepacks")).map_err(|e| e.to_string())?;

        let now = Utc::now().to_rfc3339();
        let instance = Instance {
            id: id.clone(),
            name: input.name,
            game_version: input.game_version,
            loader: input.loader,
            loader_version: input.loader_version,
            dir_path: dir.to_string_lossy().to_string(),
            selected_account_id: input.selected_account_id,
            java_path: None,
            ram_mb: input.ram_mb.unwrap_or(3072),
            window_width: 1280,
            window_height: 720,
            jvm_args: "-XX:+UseG1GC -XX:+UnlockExperimentalVMOptions".to_string(),
            install_state: "not_installed".to_string(),
            last_played_at: None,
            created_at: now,
        };

        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute(
            "INSERT OR REPLACE INTO instances
             (id, name, game_version, loader, loader_version, dir_path, selected_account_id,
              java_path, ram_mb, window_width, window_height, jvm_args, install_state, last_played_at, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
            params![
                instance.id,
                instance.name,
                instance.game_version,
                instance.loader,
                instance.loader_version,
                instance.dir_path,
                instance.selected_account_id,
                instance.java_path,
                instance.ram_mb,
                instance.window_width,
                instance.window_height,
                instance.jvm_args,
                instance.install_state,
                instance.last_played_at,
                instance.created_at,
            ],
        )
        .map_err(|e| e.to_string())?;

        Ok(instance)
    }

    pub fn update_instance(&self, input: UpdateInstanceInput) -> Result<Instance, String> {
        let mut current = self
            .get_instance(&input.id)?
            .ok_or_else(|| "Сборка не найдена.".to_string())?;

        if let Some(name) = input.name {
            current.name = name;
        }
        if input.selected_account_id.is_some() {
            current.selected_account_id = input.selected_account_id;
        }
        if input.java_path.is_some() {
            current.java_path = input.java_path.filter(|s| !s.trim().is_empty());
        }
        if let Some(ram) = input.ram_mb {
            current.ram_mb = ram;
        }
        if let Some(w) = input.window_width {
            current.window_width = w;
        }
        if let Some(h) = input.window_height {
            current.window_height = h;
        }
        if let Some(args) = input.jvm_args {
            current.jvm_args = args;
        }

        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute(
            "UPDATE instances
             SET name = ?1, selected_account_id = ?2, java_path = ?3, ram_mb = ?4,
                 window_width = ?5, window_height = ?6, jvm_args = ?7
             WHERE id = ?8",
            params![
                current.name,
                current.selected_account_id,
                current.java_path,
                current.ram_mb,
                current.window_width,
                current.window_height,
                current.jvm_args,
                current.id
            ],
        )
        .map_err(|e| e.to_string())?;

        Ok(current)
    }

    pub fn set_instance_install_state(&self, id: &str, state: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute(
            "UPDATE instances SET install_state = ?1 WHERE id = ?2",
            params![state, id],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn touch_instance_played(&self, id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute(
            "UPDATE instances SET last_played_at = ?1 WHERE id = ?2",
            params![Utc::now().to_rfc3339(), id],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn delete_instance(&self, id: &str) -> Result<(), String> {
        if let Some(inst) = self.get_instance(id)? {
            let dir = Path::new(&inst.dir_path);
            if dir.exists() {
                fs::remove_dir_all(dir).ok();
            }
        }
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute("DELETE FROM instances WHERE id = ?1", params![id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn list_favorite_servers(&self) -> Result<Vec<FavoriteServer>, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let mut stmt = conn
            .prepare("SELECT id, name, address, preferred_instance_id FROM favorite_servers")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| {
                Ok(FavoriteServer {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    address: row.get(2)?,
                    preferred_instance_id: row.get(3)?,
                })
            })
            .map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| e.to_string())?);
        }
        Ok(out)
    }

    pub fn upsert_favorite_server(&self, srv: FavoriteServer) -> Result<FavoriteServer, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute(
            "INSERT INTO favorite_servers (id, name, address, preferred_instance_id)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(id) DO UPDATE SET name = excluded.name, address = excluded.address, preferred_instance_id = excluded.preferred_instance_id",
            params![srv.id, srv.name, srv.address, srv.preferred_instance_id],
        )
        .map_err(|e| e.to_string())?;
        Ok(srv)
    }

    pub fn delete_favorite_server(&self, id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute("DELETE FROM favorite_servers WHERE id = ?1", params![id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn upsert_download_task(&self, task: &DownloadTask) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute(
            "INSERT INTO download_tasks (id, instance_id, title, stage, status, downloaded_bytes, total_bytes, speed_bps, error, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
             ON CONFLICT(id) DO UPDATE SET
               stage = excluded.stage,
               status = excluded.status,
               downloaded_bytes = excluded.downloaded_bytes,
               total_bytes = excluded.total_bytes,
               speed_bps = excluded.speed_bps,
               error = excluded.error,
               updated_at = excluded.updated_at",
            params![
                task.id,
                task.instance_id,
                task.title,
                task.stage,
                task.status,
                task.downloaded_bytes as i64,
                task.total_bytes as i64,
                task.speed_bps as i64,
                task.error,
                task.updated_at,
            ],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn list_download_tasks(&self) -> Result<Vec<DownloadTask>, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, instance_id, title, stage, status, downloaded_bytes, total_bytes, speed_bps, error, updated_at
                 FROM download_tasks ORDER BY updated_at DESC LIMIT 50",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| {
                Ok(DownloadTask {
                    id: row.get(0)?,
                    instance_id: row.get(1)?,
                    title: row.get(2)?,
                    stage: row.get(3)?,
                    status: row.get(4)?,
                    downloaded_bytes: row.get::<_, i64>(5)? as u64,
                    total_bytes: row.get::<_, i64>(6)? as u64,
                    speed_bps: row.get::<_, i64>(7)? as u64,
                    error: row.get(8)?,
                    updated_at: row.get(9)?,
                })
            })
            .map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| e.to_string())?);
        }
        Ok(out)
    }
}
