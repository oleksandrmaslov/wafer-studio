// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

//! "Continue with GitHub". GitHub signs people in with a short code that they
//! type there, and needs no secret of ours for that. Only, it does not answer web
//! pages. So this passes two questions on, to two addresses that are fixed, and
//! keeps nothing. The same as `assistants/server/github.mjs`.

use std::{collections::HashMap, time::Duration};

use serde_json::Value;
use tauri::command;

const SITE: &str = "https://github.com";
/// What GitHub needs for them. Everything else stays here.
const FIELDS: [&str; 4] = ["client_id", "device_code", "grant_type", "refresh_token"];

fn path_of(what: &str) -> Option<&'static str> {
    match what {
        "code" => Some("/login/device/code"),
        "token" => Some("/login/oauth/access_token"),
        _ => None,
    }
}

async fn ask(site: &str, what: &str, body: &HashMap<String, String>) -> Result<Value, String> {
    let path = path_of(what).ok_or("There is no such question.")?;
    // The same as a form, and GitHub takes it as well.
    let fields: HashMap<&str, &String> = FIELDS
        .iter()
        .filter_map(|field| body.get(*field).map(|value| (*field, value)))
        .collect();
    let failed = |_| "GitHub can't be reached right now.".to_string();
    reqwest::Client::new()
        .post(format!("{site}{path}"))
        .header("accept", "application/json")
        .timeout(Duration::from_secs(20))
        .json(&fields)
        .send()
        .await
        .map_err(failed)?
        .json()
        .await
        .map_err(failed)
}

#[command]
pub async fn github_ask(what: String, body: HashMap<String, String>) -> Result<Value, String> {
    ask(SITE, &what, &body).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_two_addresses() {
        assert_eq!(path_of("code"), Some("/login/device/code"));
        assert_eq!(path_of("token"), Some("/login/oauth/access_token"));
        assert_eq!(path_of("../settings"), None);
    }

    /// What arrives at GitHub, and what comes back to the page.
    #[tokio::test]
    async fn passes_on_only_what_is_needed() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let github = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let site = format!("http://{}", github.local_addr().unwrap());
        let heard = tokio::spawn(async move {
            let (mut line, _) = github.accept().await.unwrap();
            let mut all = String::new();
            let mut part = [0; 2048];
            while !all.contains('}') {
                let size = line.read(&mut part).await.unwrap();
                all.push_str(&String::from_utf8_lossy(&part[..size]));
            }
            let body = r#"{"user_code":"WDJB-MJHT"}"#;
            let head = "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\nconnection: close";
            let text = format!("{head}\r\ncontent-length: {}\r\n\r\n{body}", body.len());
            line.write_all(text.as_bytes()).await.unwrap();
            all
        });
        let body = HashMap::from([
            ("client_id".to_string(), "Iv1.a".to_string()),
            ("client_secret".to_string(), "no".to_string()),
        ]);
        let answer = ask(&site, "code", &body).await.unwrap();
        assert_eq!(answer["user_code"], "WDJB-MJHT");
        let heard = heard.await.unwrap();
        assert!(heard.starts_with("POST /login/device/code"));
        assert!(heard.contains(r#"{"client_id":"Iv1.a"}"#));
        assert!(!heard.contains("client_secret"));
    }
}
