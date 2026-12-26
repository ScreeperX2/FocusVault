use std::io::{BufRead, BufReader, Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream, ToSocketAddrs};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, RwLock};
use std::time::Duration;

use chrono::{Local, Utc};
use focusvault_shared::ipc::{CustomLockdownRule, WhitelistEntry};
use focusvault_shared::usage::{MonitorEvent, MonitorEventKind};
use focusvault_shared::{
    is_custom_website_blocked, is_domain_whitelisted, UsageDatabase, PROXY_HOST, PROXY_PORT,
};

const MAX_ACTIVE_CONNS: usize = 256;

pub struct ProxySharedState {
    pub study_active: AtomicBool,
    pub proxy_ready: AtomicBool,
    pub end_label: RwLock<String>,
    pub whitelist: RwLock<Vec<WhitelistEntry>>,
    pub custom_lockdowns: RwLock<Vec<CustomLockdownRule>>,
    pub usage_db: Arc<RwLock<UsageDatabase>>,
}

static ACTIVE_CONNS: AtomicUsize = AtomicUsize::new(0);

pub fn spawn_forward_proxy(shared: Arc<ProxySharedState>, shutdown: Arc<AtomicBool>) {
    std::thread::Builder::new()
        .name("fv-proxy".to_string())
        .spawn(move || {
            let addr = format!("{}:{}", PROXY_HOST, PROXY_PORT);
            let listener = match TcpListener::bind(&addr) {
                Ok(l) => {
                    shared.proxy_ready.store(true, Ordering::Release);
                    l
                }
                Err(_) => {
                    shared.proxy_ready.store(false, Ordering::Release);
                    return;
                }
            };
            let _ = listener.set_nonblocking(true);

            while !shutdown.load(Ordering::Relaxed) {
                match listener.accept() {
                    Ok((stream, _)) => {
                        // On Windows, accepted sockets inherit listener's non-blocking flag!
                        let _ = stream.set_nonblocking(false);
                        if ACTIVE_CONNS.load(Ordering::Relaxed) >= MAX_ACTIVE_CONNS {
                            drop(stream);
                            continue;
                        }
                        let st = Arc::clone(&shared);
                        ACTIVE_CONNS.fetch_add(1, Ordering::Relaxed);
                        std::thread::spawn(move || {
                            let _guard = ConnGuard;
                            let _ = handle_client(stream, &st);
                        });
                    }
                    Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                        std::thread::sleep(Duration::from_millis(25));
                    }
                    Err(_) => {
                        std::thread::sleep(Duration::from_millis(50));
                    }
                }
            }
        })
        .ok();
}

struct ConnGuard;
impl Drop for ConnGuard {
    fn drop(&mut self) {
        ACTIVE_CONNS.fetch_sub(1, Ordering::Relaxed);
    }
}

fn handle_client(mut client: TcpStream, shared: &ProxySharedState) -> std::io::Result<()> {
    let _ = client.set_read_timeout(Some(Duration::from_secs(30)));
    let _ = client.set_write_timeout(Some(Duration::from_secs(30)));

    let mut reader = BufReader::new(client.try_clone()?);
    let mut request_line = String::new();
    if reader.read_line(&mut request_line)? == 0 {
        return Ok(());
    }

    let mut headers = Vec::new();
    let mut host_header: Option<String> = None;
    loop {
        let mut line = String::new();
        let n = reader.read_line(&mut line)?;
        if n == 0 || line == "\r\n" || line == "\n" {
            break;
        }
        if let Some((k, v)) = line.split_once(':') {
            if k.trim().eq_ignore_ascii_case("host") {
                host_header = Some(v.trim().to_string());
            }
        }
        headers.push(line);
        if headers.len() > 64 {
            break;
        }
    }

    let parts: Vec<&str> = request_line.split_whitespace().collect();
    if parts.len() < 2 {
        return Ok(());
    }
    let method = parts[0];
    let target = parts[1];

    let is_connect = method.eq_ignore_ascii_case("CONNECT");
    let (host, port) = if is_connect {
        parse_host_port(target, 443)
    } else {
        extract_http_target(target, host_header.as_deref())
    };

    if host.is_empty() {
        let _ = client.write_all(b"HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
        return Ok(());
    }

    let is_loopback = host.eq_ignore_ascii_case("localhost")
        || host == "127.0.0.1"
        || host == "::1"
        || host == "[::1]";

    let now_epoch = Utc::now().timestamp();
    let custom_blocked = shared
        .custom_lockdowns
        .read()
        .map(|rules| is_custom_website_blocked(&host, &rules, now_epoch))
        .unwrap_or(false);
    if !is_loopback && custom_blocked {
        record_site_event(shared, &host, false);
        if is_connect {
            let _ = client.write_all(
                b"HTTP/1.1 403 Forbidden\r\nConnection: close\r\nX-FocusVault: Doomsday-Lock-Active\r\n\r\n",
            );
        } else {
            let body = format!(
                "<!doctype html><html><head><meta charset='utf-8'><title>FocusVault — Sealed</title>\
                <style>body{{margin:0;height:100vh;display:grid;place-items:center;background:#0b0a08;color:#f5f5f4;font-family:Segoe UI,sans-serif;}}\
                .card{{max-width:460px;padding:28px;border-radius:16px;background:rgba(20,17,14,.92);border:1px solid rgba(245,158,11,.35);text-align:center;box-shadow:0 0 36px -8px rgba(245,158,11,.35);}}\
                h1{{margin:0 0 10px;font-size:20px;color:#fbbf24;}}p{{margin:8px 0;color:#d6d3d1;font-size:14px;}}\
                code{{background:rgba(245,158,11,.12);padding:2px 6px;border-radius:6px;color:#fde68a;}}</style></head>\
                <body><div class='card'><h1>FocusVault Doomsday Lockdown</h1>\
                <p><code>{}</code> is sealed by a timed FocusVault lockdown and cannot be opened until its countdown reaches zero.</p>\
                </div></body></html>",
                escape_html(&host)
            );
            let resp = format!(
                "HTTP/1.1 403 Forbidden\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                body.len(),
                body
            );
            let _ = client.write_all(resp.as_bytes());
        }
        return Ok(());
    }

    let study_active = shared.study_active.load(Ordering::Relaxed);
    if study_active && !is_loopback {
        let allowed = {
            let wl = shared.whitelist.read().unwrap();
            is_domain_whitelisted(&host, &wl)
        };
        if !allowed {
            record_site_event(shared, &host, false);
            if is_connect {
                let _ = client.write_all(
                    b"HTTP/1.1 403 Forbidden\r\nConnection: close\r\nX-FocusVault: Strict-Whitelist-Blocked\r\n\r\n",
                );
            } else {
                let end_lbl = shared.end_label.read().unwrap().clone();
                let body = format!(
                    "<!doctype html><html><head><meta charset='utf-8'><title>FocusVault — Blocked</title>\
                    <style>body{{margin:0;height:100vh;display:grid;place-items:center;background:#0b0a08;color:#f5f5f4;font-family:Segoe UI,sans-serif;}}\
                    .card{{max-width:460px;padding:28px;border-radius:16px;background:rgba(20,17,14,.92);border:1px solid rgba(245,158,11,.35);text-align:center;box-shadow:0 0 36px -8px rgba(245,158,11,.35);}}\
                    h1{{margin:0 0 10px;font-size:20px;color:#fbbf24;}}p{{margin:8px 0;color:#d6d3d1;font-size:14px;}}\
                    code{{background:rgba(245,158,11,.12);padding:2px 6px;border-radius:6px;color:#fde68a;}}</style></head>\
                    <body><div class='card'><h1>FocusVault Study Lock</h1>\
                    <p><code>{}</code> is blocked during your active focus session.</p>\
                    <p>Only your whitelisted study domains are permitted until <strong>{}</strong>.</p>\
                    </div></body></html>",
                    escape_html(&host),
                    escape_html(&end_lbl)
                );
                let resp = format!(
                    "HTTP/1.1 403 Forbidden\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    body.len(),
                    body
                );
                let _ = client.write_all(resp.as_bytes());
            }
            return Ok(());
        } else {
            record_site_event(shared, &host, true);
        }
    }

    // Connect upstream (IPv4 prioritized to avoid broken-IPv6 stalls)
    let upstream = match connect_with_timeout(&host, port, Duration::from_secs(5)) {
        Ok(s) => s,
        Err(_) => {
            let _ = client.write_all(b"HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n");
            return Ok(());
        }
    };
    // Clear short handshake timeouts before long-lived TLS / HTTP/2 / video stream relay
    let _ = client.set_read_timeout(None);
    let _ = client.set_write_timeout(Some(Duration::from_secs(120)));
    let _ = upstream.set_read_timeout(None);
    let _ = upstream.set_write_timeout(Some(Duration::from_secs(120)));

    if is_connect {
        client.write_all(b"HTTP/1.1 200 Connection Established\r\n\r\n")?;
        client.flush()?;
        // Relay buffered leftover bytes (if any) + streams
        let buffered = reader.buffer().to_vec();
        relay_bidirectional(client, upstream, &buffered)?;
    } else {
        // Reconstruct relative request for origin server
        let rewritten_line = rewrite_http_request_line(method, target, parts.get(2).copied().unwrap_or("HTTP/1.1"));
        let mut upstream_writer = upstream.try_clone()?;
        upstream_writer.write_all(rewritten_line.as_bytes())?;
        for h in headers {
            if h.to_ascii_lowercase().starts_with("proxy-connection:") {
                continue;
            }
            upstream_writer.write_all(h.as_bytes())?;
        }
        upstream_writer.write_all(b"\r\n")?;
        let buffered = reader.buffer().to_vec();
        if !buffered.is_empty() {
            upstream_writer.write_all(&buffered)?;
        }
        upstream_writer.flush()?;
        relay_bidirectional(client, upstream, &[])?;
    }

    Ok(())
}

fn relay_bidirectional(
    client: TcpStream,
    upstream: TcpStream,
    initial_client_bytes: &[u8],
) -> std::io::Result<()> {
    let mut up_w = upstream.try_clone()?;
    if !initial_client_bytes.is_empty() {
        up_w.write_all(initial_client_bytes)?;
    }

    let mut cl_r = client.try_clone()?;
    let mut up_r = upstream;
    let mut cl_w = client;

    let t = std::thread::spawn(move || {
        let mut buf = [0u8; 16 * 1024];
        loop {
            match cl_r.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    if up_w.write_all(&buf[..n]).is_err() {
                        break;
                    }
                }
            }
        }
        let _ = up_w.shutdown(std::net::Shutdown::Write);
    });

    let mut buf = [0u8; 16 * 1024];
    loop {
        match up_r.read(&mut buf) {
            Ok(0) | Err(_) => break,
            Ok(n) => {
                if cl_w.write_all(&buf[..n]).is_err() {
                    break;
                }
            }
        }
    }
    let _ = cl_w.shutdown(std::net::Shutdown::Write);
    let _ = t.join();
    Ok(())
}

fn connect_with_timeout(host: &str, port: u16, timeout: Duration) -> std::io::Result<TcpStream> {
    let mut addrs: Vec<SocketAddr> = (host, port).to_socket_addrs()?.collect();
    // Try IPv4 endpoints first so dual-stack Windows hosts without IPv6 routing don't stall
    addrs.sort_by_key(|a| if a.is_ipv4() { 0 } else { 1 });
    let mut last_err = std::io::Error::new(std::io::ErrorKind::NotFound, "No resolved address");
    for addr in addrs {
        match TcpStream::connect_timeout(&addr, timeout) {
            Ok(s) => return Ok(s),
            Err(e) => last_err = e,
        }
    }
    Err(last_err)
}

fn parse_host_port(authority: &str, default_port: u16) -> (String, u16) {
    let trimmed = authority.trim();
    if let Some((h, p)) = trimmed.rsplit_once(':') {
        if !h.contains(']') || trimmed.starts_with('[') {
            if let Ok(port) = p.parse::<u16>() {
                return (h.trim_matches(['[', ']']).to_string(), port);
            }
        }
    }
    (trimmed.trim_matches(['[', ']']).to_string(), default_port)
}

fn extract_http_target(target: &str, host_header: Option<&str>) -> (String, u16) {
    if let Some(rest) = target
        .strip_prefix("http://")
        .or_else(|| target.strip_prefix("https://"))
    {
        let authority = rest.split('/').next().unwrap_or("");
        return parse_host_port(authority, 80);
    }
    if let Some(h) = host_header {
        return parse_host_port(h, 80);
    }
    (String::new(), 80)
}

fn rewrite_http_request_line(method: &str, target: &str, version: &str) -> String {
    let path = if let Some(rest) = target
        .strip_prefix("http://")
        .or_else(|| target.strip_prefix("https://"))
    {
        match rest.find('/') {
            Some(idx) => &rest[idx..],
            None => "/",
        }
    } else {
        target
    };
    format!("{} {} {}\r\n", method, path, version)
}

fn record_site_event(shared: &ProxySharedState, host: &str, allowed: bool) {
    let Ok(mut db) = shared.usage_db.try_write() else {
        return;
    };
    let now = Local::now();
    let today = now.format("%Y-%m-%d").to_string();
    let Some(day) = db.days.iter_mut().find(|d| d.date == today) else {
        return;
    };
    if allowed {
        day.allowed_site_requests = day.allowed_site_requests.saturating_add(1);
        // Avoid duplicating identical allowed site logs within recent 5 entries
        let already_recent = day
            .recent_events
            .iter()
            .take(5)
            .any(|e| matches!(e.kind, MonitorEventKind::AllowedSite) && e.target.eq_ignore_ascii_case(host));
        if !already_recent {
            day.push_event(MonitorEvent {
                timestamp: now.format("%H:%M:%S").to_string(),
                target: host.to_string(),
                kind: MonitorEventKind::AllowedSite,
                rule_status: "Whitelisted stream permitted".to_string(),
                state_badge: "ALLOWED".to_string(),
            });
        }
    } else {
        day.blocked_site_events = day.blocked_site_events.saturating_add(1);
        let already_recent = day
            .recent_events
            .iter()
            .take(4)
            .any(|e| matches!(e.kind, MonitorEventKind::DroppedSite) && e.target.eq_ignore_ascii_case(host));
        if !already_recent {
            day.push_event(MonitorEvent {
                timestamp: now.format("%H:%M:%S").to_string(),
                target: host.to_string(),
                kind: MonitorEventKind::DroppedSite,
                rule_status: "Blocked across all browsers".to_string(),
                state_badge: "DROPPED".to_string(),
            });
        }
    }
}

fn escape_html(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}
