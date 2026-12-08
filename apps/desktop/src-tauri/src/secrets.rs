use keyring::Entry;

const SERVICE_NAME: &str = "dev.ndze.mokh";

pub fn set_secret(key: &str, value: &str) -> Result<(), String> {
    let entry = Entry::new(SERVICE_NAME, key)
        .map_err(|e| format!("Ошибка инициализации системного хранилища секретов: {e}"))?;
    entry
        .set_password(value)
        .map_err(|e| format!("Не удалось сохранить секрет в системном хранилище: {e}"))
}

pub fn get_secret(key: &str) -> Result<Option<String>, String> {
    let entry = Entry::new(SERVICE_NAME, key)
        .map_err(|e| format!("Ошибка инициализации системного хранилища секретов: {e}"))?;
    match entry.get_password() {
        Ok(v) => Ok(Some(v)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(format!("Не удалось прочитать секрет: {e}")),
    }
}

pub fn delete_secret(key: &str) -> Result<(), String> {
    let entry = Entry::new(SERVICE_NAME, key)
        .map_err(|e| format!("Ошибка инициализации системного хранилища секретов: {e}"))?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!("Не удалось удалить секрет: {e}")),
    }
}

pub fn ms_token_key(account_id: &str) -> String {
    format!("ms_account_tokens:{account_id}")
}
