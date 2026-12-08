use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerPingResult {
    pub online: bool,
    pub latency_ms: Option<u64>,
    pub players_online: Option<u32>,
    pub players_max: Option<u32>,
    pub version_name: Option<String>,
    pub motd: Option<String>,
    pub error: Option<String>,
}

/// Performs a standard Minecraft Server List Ping (SLP) TCP handshake + status request.
pub async fn ping_minecraft_server(address: &str) -> ServerPingResult {
    let trimmed = address.trim();
    let (host, port) = if let Some((h, p)) = trimmed.rsplit_once(':') {
        (h.to_string(), p.parse::<u16>().unwrap_or(25565))
    } else {
        (trimmed.to_string(), 25565)
    };

    if host.is_empty() {
        return ServerPingResult {
            online: false,
            latency_ms: None,
            players_online: None,
            players_max: None,
            version_name: None,
            motd: None,
            error: Some("Пустой адрес сервера.".to_string()),
        };
    }

    let timeout = Duration::from_secs(4);
    let started = Instant::now();

    let stream_res = tokio::time::timeout(timeout, TcpStream::connect((host.as_str(), port))).await;
    let mut stream = match stream_res {
        Ok(Ok(s)) => s,
        Ok(Err(e)) => {
            return offline_result(format!("Не удалось подключиться: {e}"));
        }
        Err(_) => {
            return offline_result("Таймаут подключения к серверу.".to_string());
        }
    };

    let ping_res = tokio::time::timeout(timeout, async {
        // Build Handshake packet (Packet ID 0x00)
        let mut handshake = Vec::new();
        write_varint(&mut handshake, 0x00); // packet id
        write_varint(&mut handshake, 767); // protocol version (1.21)
        write_varint(&mut handshake, host.len() as i32);
        handshake.extend_from_slice(host.as_bytes());
        handshake.extend_from_slice(&port.to_be_bytes());
        write_varint(&mut handshake, 1); // next state: Status

        let mut frame = Vec::new();
        write_varint(&mut frame, handshake.len() as i32);
        frame.extend_from_slice(&handshake);

        // Status Request packet (length=1, packet id=0x00)
        frame.push(0x01);
        frame.push(0x00);

        stream.write_all(&frame).await.map_err(|e| e.to_string())?;

        // Read response packet length & packet id
        let _packet_len = read_varint(&mut stream).await?;
        let packet_id = read_varint(&mut stream).await?;
        if packet_id != 0x00 {
            return Err("Неожиданный ответ сервера.".to_string());
        }
        let json_len = read_varint(&mut stream).await? as usize;
        if json_len > 262_144 {
            return Err("Слишком большой ответ сервера.".to_string());
        }
        let mut json_buf = vec![0u8; json_len];
        stream.read_exact(&mut json_buf).await.map_err(|e| e.to_string())?;
        let latency_ms = started.elapsed().as_millis() as u64;

        let parsed: serde_json::Value =
            serde_json::from_slice(&json_buf).map_err(|e| e.to_string())?;

        let players_online = parsed["players"]["online"].as_u64().map(|v| v as u32);
        let players_max = parsed["players"]["max"].as_u64().map(|v| v as u32);
        let version_name = parsed["version"]["name"].as_str().map(|s| s.to_string());
        let motd = parsed["description"]
            .as_str()
            .map(|s| s.to_string())
            .or_else(|| parsed["description"]["text"].as_str().map(|s| s.to_string()));

        Ok::<ServerPingResult, String>(ServerPingResult {
            online: true,
            latency_ms: Some(latency_ms),
            players_online,
            players_max,
            version_name,
            motd,
            error: None,
        })
    })
    .await;

    match ping_res {
        Ok(Ok(res)) => res,
        Ok(Err(e)) => offline_result(e),
        Err(_) => offline_result("Сервер не ответил вовремя.".to_string()),
    }
}

fn offline_result(err: String) -> ServerPingResult {
    ServerPingResult {
        online: false,
        latency_ms: None,
        players_online: None,
        players_max: None,
        version_name: None,
        motd: None,
        error: Some(err),
    }
}

fn write_varint(buf: &mut Vec<u8>, mut value: i32) {
    loop {
        let mut temp = (value & 0x7F) as u8;
        value = ((value as u32) >> 7) as i32;
        if value != 0 {
            temp |= 0x80;
        }
        buf.push(temp);
        if value == 0 {
            break;
        }
    }
}

async fn read_varint(stream: &mut TcpStream) -> Result<i32, String> {
    let mut num_read = 0;
    let mut result = 0i32;
    loop {
        let mut byte = [0u8; 1];
        stream.read_exact(&mut byte).await.map_err(|e| e.to_string())?;
        let val = (byte[0] & 0x7F) as i32;
        result |= val << (7 * num_read);
        num_read += 1;
        if num_read > 5 {
            return Err("Некорректный VarInt.".to_string());
        }
        if (byte[0] & 0x80) == 0 {
            break;
        }
    }
    Ok(result)
}
