// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

//! "Continue with ChatGPT": people use the plan they already have, in Studio.
//!
//! OpenAI offers this to open source apps that run on the computer of the person
//! (https://developers.openai.com/siwc/token-sharing-open-source). This signs in,
//! keeps what it gets in a file that only the person can read, renews it, and
//! passes requests on. The page inside the window never sees a token.
//!
//! `assistants/server/plan.mjs` does the same for Studio in a browser. A change
//! here belongs there as well.

use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use jsonwebtoken::{decode, decode_header, jwk::JwkSet, Algorithm, DecodingKey, Validation};
use rand::RngCore;
use reqwest::{Client, Response, Url};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::Mutex;

/// The name of the app until the person has their own registration.
const NEW: &str = "dynamic_agent_client";
const PLAN: &str = "chatgpt.tokens.use.direct";
const SCOPE: &str = "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";
const NAME: &str = "Wafer Studio";
/// Renewed this long before it ends.
const EARLY: u64 = 5 * 60;
const SIGN_IN: Duration = Duration::from_secs(10 * 60);
/// Everything else is refused there, or none of the page's business.
const FIELDS: [&str; 5] = ["model", "instructions", "input", "tools", "include"];

/// What went wrong, for people, and what the page can do about it.
#[derive(Debug, Serialize)]
pub struct Problem {
    pub code: String,
    pub message: String,
}

fn problem(code: &str, message: impl Into<String>) -> Problem {
    Problem {
        code: code.into(),
        message: message.into(),
    }
}

fn again() -> Problem {
    problem("again", "ChatGPT is not signed in any more. Sign in again.")
}

fn away() -> Problem {
    problem(
        "away",
        "OpenAI cannot be reached. Check your connection and try again.",
    )
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
struct Record {
    client: Option<String>,
    host: Option<String>,
    email: Option<String>,
    subject: Option<String>,
    access: Option<String>,
    refresh: Option<String>,
    id: Option<String>,
    #[serde(default)]
    until: u64,
    #[serde(default)]
    scopes: Vec<String>,
}

impl Record {
    fn is_fresh(&self) -> bool {
        self.until > now() + EARLY
    }

    /// The registration stays, so that the next sign-in is the same app.
    fn signed_out(self) -> Self {
        Record {
            client: self.client,
            host: self.host,
            email: self.email,
            subject: self.subject,
            ..Default::default()
        }
    }

    fn take(&mut self, answer: Tokens) {
        self.access = Some(answer.access_token);
        self.refresh = answer.refresh_token.or(self.refresh.take());
        self.id = answer.id_token.or(self.id.take());
        self.until = now() + answer.expires_in.unwrap_or(3600);
        if let Some(scope) = answer.scope {
            self.scopes = scope.split(' ').map(Into::into).collect();
        } else if self.scopes.is_empty() {
            self.scopes = SCOPE.split(' ').map(Into::into).collect();
        }
    }
}

#[derive(Deserialize)]
struct Tokens {
    access_token: String,
    refresh_token: Option<String>,
    id_token: Option<String>,
    expires_in: Option<u64>,
    scope: Option<String>,
}

#[derive(Deserialize)]
struct Claims {
    sub: String,
    nonce: Option<String>,
    email: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub is_signed_in: bool,
    pub email: Option<String>,
    pub has_plan: bool,
}

pub struct Plan {
    file: PathBuf,
    auth: String,
    api: String,
    http: Client,
    /// A token can be renewed only once.
    record: Mutex<()>,
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|since| since.as_secs())
        .unwrap_or_default()
}

fn secret(bytes: usize) -> String {
    let mut buffer = vec![0u8; bytes];
    rand::rngs::OsRng.fill_bytes(&mut buffer);
    URL_SAFE_NO_PAD.encode(buffer)
}

impl Plan {
    pub fn new(file: PathBuf, auth: &str, api: &str) -> Self {
        Plan {
            file,
            auth: auth.into(),
            api: api.into(),
            http: Client::new(),
            record: Mutex::new(()),
        }
    }

    // ---- The file -----------------------------------------------------------------

    fn read(&self) -> Record {
        fs::read(&self.file)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default()
    }

    /// Whole or not at all, and only for the person.
    fn write(&self, record: &Record) -> Result<(), Problem> {
        let save = || -> std::io::Result<()> {
            if let Some(folder) = self.file.parent() {
                fs::create_dir_all(folder)?;
            }
            let draft = self.file.with_extension("new");
            let _ = fs::remove_file(&draft);
            let mut options = fs::OpenOptions::new();
            options.write(true).create_new(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                options.mode(0o600);
            }
            options
                .open(&draft)?
                .write_all(&serde_json::to_vec_pretty(record)?)?;
            fs::rename(&draft, &self.file)
        };
        save().map_err(|error| problem("file", format!("Studio could not keep it: {error}")))
    }

    // ---- Tokens -------------------------------------------------------------------

    async fn ask(&self, fields: &[(&str, &str)]) -> Result<Tokens, Problem> {
        let answer = self
            .http
            .post(format!("{}/api/accounts/oauth/token", self.auth))
            .timeout(Duration::from_secs(30))
            .form(fields)
            .send()
            .await
            .map_err(|_| away())?;
        let status = answer.status();
        if status.is_server_error() {
            return Err(away());
        }
        if !status.is_success() {
            let body: Value = answer.json().await.unwrap_or_default();
            let code = body["error"]["code"]
                .as_str()
                .or(body["error"].as_str())
                .unwrap_or("refused");
            return Err(problem(code, format!("OpenAI refused it: {code}.")));
        }
        answer.json().await.map_err(|_| away())
    }

    /// Whose it is. Fails when the token is not from OpenAI, or not for us.
    async fn identify(&self, token: &str, client: &str, nonce: &str) -> Result<Claims, Problem> {
        let forged = || problem("forged", "The answer was not from ChatGPT.");
        let keys: JwkSet = self
            .http
            .get(format!("{}/.well-known/jwks.json", self.auth))
            .timeout(Duration::from_secs(15))
            .send()
            .await
            .map_err(|_| away())?
            .json()
            .await
            .map_err(|_| away())?;
        let kid = decode_header(token)
            .map_err(|_| forged())?
            .kid
            .ok_or_else(forged)?;
        let key = keys.find(&kid).ok_or_else(forged)?;
        let mut rules = Validation::new(Algorithm::RS256);
        rules.set_issuer(&[&self.auth]);
        rules.set_audience(&[client]);
        rules.set_required_spec_claims(&["exp", "iss", "aud", "sub"]);
        let claims = decode::<Claims>(
            token,
            &DecodingKey::from_jwk(key).map_err(|_| forged())?,
            &rules,
        )
        .map_err(|_| forged())?
        .claims;
        if claims.nonce.as_deref() != Some(nonce) {
            return Err(forged());
        }
        Ok(claims)
    }

    /// A token that still works, renewed when it has to be. `stale` is one that
    /// was refused although its time is not over.
    async fn token(&self, stale: Option<&str>) -> Result<String, Problem> {
        let _alone = self.record.lock().await;
        let mut record = self.read();
        let access = record.access.clone().ok_or_else(again)?;
        if record.is_fresh() && stale != Some(access.as_str()) {
            return Ok(access);
        }
        let refresh = record.refresh.clone().ok_or_else(again)?;
        let client = record.client.clone().ok_or_else(again)?;
        let answer = self
            .ask(&[
                ("grant_type", "refresh_token"),
                ("client_id", &client),
                ("refresh_token", &refresh),
                ("resource", &self.api),
            ])
            .await;
        match answer {
            Ok(answer) => {
                record.take(answer);
                self.write(&record)?;
                record.access.ok_or_else(again)
            }
            Err(error) if error.code == "away" || error.code == "invalid_client" => Err(error),
            Err(_) => {
                self.write(&record.signed_out())?;
                Err(again())
            }
        }
    }

    // ---- For the page -------------------------------------------------------------

    pub fn status(&self) -> Status {
        let record = self.read();
        let is_signed_in = record.access.is_some();
        Status {
            is_signed_in,
            has_plan: is_signed_in && record.scopes.iter().any(|scope| scope == PLAN),
            email: record.email.filter(|_| is_signed_in),
        }
    }

    /// Sends the person to ChatGPT and waits for them to come back to this
    /// computer.
    pub async fn sign_in(
        &self,
        show: impl FnOnce(&str) -> Result<(), Problem>,
    ) -> Result<Status, Problem> {
        let mut record = self.read();
        if record.host.is_none() {
            record.host = Some(format!("urn:uuid:{}", uuid::Uuid::new_v4()));
            self.write(&record)?;
        }
        let (state, nonce, verifier) = (secret(32), secret(32), secret(48));
        let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));

        let no_door = |_| problem("door", "Studio could not wait for the answer.");
        let door = TcpListener::bind("127.0.0.1:0").await.map_err(no_door)?;
        let port = door.local_addr().map_err(no_door)?.port();
        let back = format!("http://127.0.0.1:{port}/auth/callback");

        let mut address =
            Url::parse(&format!("{}/api/accounts/authorize", self.auth)).map_err(|_| away())?;
        {
            let mut query = address.query_pairs_mut();
            query
                .append_pair("client_id", record.client.as_deref().unwrap_or(NEW))
                .append_pair("ext_agent_host_id", record.host.as_deref().unwrap_or(""))
                .append_pair("response_type", "code")
                .append_pair("redirect_uri", &back)
                .append_pair("scope", SCOPE)
                .append_pair("resource", &self.api)
                .append_pair("state", &state)
                .append_pair("nonce", &nonce)
                .append_pair("code_challenge", &challenge)
                .append_pair("code_challenge_method", "S256");
            if record.client.is_none() {
                query.append_pair("agent_name_hint", NAME);
            }
            if let Some(id) = &record.id {
                query.append_pair("id_token_hint", id);
            }
        }
        show(address.as_str())?;

        let declined = || problem("declined", "Nothing was connected.");
        let answer = tokio::time::timeout(SIGN_IN, coming_back(&door, &state))
            .await
            .map_err(|_| declined())??;
        drop(door);
        if answer.contains_key("error") {
            return Err(declined());
        }
        let half = || problem("half", "ChatGPT did not finish the sign-in.");
        let client = answer
            .get("client_id")
            .cloned()
            .or(record.client.clone())
            .filter(|client| client != NEW)
            .ok_or_else(half)?;
        if record.client.as_ref().is_some_and(|known| *known != client) {
            return Err(problem("forged", "The answer was for another app."));
        }
        let got = self
            .ask(&[
                ("grant_type", "authorization_code"),
                ("client_id", &client),
                ("code", answer.get("code").map_or("", String::as_str)),
                ("code_verifier", &verifier),
                ("redirect_uri", &back),
                ("resource", &self.api),
            ])
            .await?;
        let who = self
            .identify(got.id_token.as_deref().ok_or_else(half)?, &client, &nonce)
            .await?;

        let _alone = self.record.lock().await;
        let mut next = Record {
            host: record.host,
            client: Some(client),
            email: who.email,
            subject: Some(who.sub),
            ..Default::default()
        };
        next.take(got);
        self.write(&next)?;
        Ok(self.status())
    }

    /// True when OpenAI has confirmed it. The person is signed out here anyway.
    pub async fn sign_out(&self) -> Result<bool, Problem> {
        let _alone = self.record.lock().await;
        let record = self.read();
        let mut is_sure = record.refresh.is_none();
        if let (Some(refresh), Some(client)) = (&record.refresh, &record.client) {
            is_sure = self.revoke(refresh, client).await.is_some();
        }
        self.write(&record.signed_out())?;
        Ok(is_sure)
    }

    async fn revoke(&self, refresh: &str, client: &str) -> Option<()> {
        let places: Value = self
            .http
            .get(format!("{}/.well-known/openid-configuration", self.auth))
            .timeout(Duration::from_secs(15))
            .send()
            .await
            .ok()?
            .json()
            .await
            .ok()?;
        self.http
            .post(places["revocation_endpoint"].as_str()?)
            .timeout(Duration::from_secs(15))
            .form(&[
                ("token", refresh),
                ("token_type_hint", "refresh_token"),
                ("client_id", client),
            ])
            .send()
            .await
            .ok()?
            .error_for_status()
            .ok()?;
        Some(())
    }

    async fn call(&self, path: &str, body: Option<Value>) -> Result<Response, Problem> {
        if !self.status().has_plan && self.status().is_signed_in {
            return Err(problem(
                "plan",
                "ChatGPT is signed in, but your plan is not allowed for Studio. Sign in again and allow it.",
            ));
        }
        let send = |access: String| {
            let address = format!("{}{path}", self.api);
            let request = match &body {
                Some(body) => self.http.post(address).json(body),
                None => self.http.get(address),
            };
            request.bearer_auth(access).send()
        };
        let access = self.token(None).await?;
        let answer = send(access.clone()).await.map_err(|_| away())?;
        // It can end early, for example when the person has disconnected the app.
        if answer.status().as_u16() == 401 {
            let access = self.token(Some(&access)).await?;
            return send(access).await.map_err(|_| away());
        }
        Ok(answer)
    }

    /// The answers of OpenAI as they are. Only the token is added here.
    pub async fn models(&self) -> Result<Response, Problem> {
        self.call("/models", None).await
    }

    pub async fn respond(&self, body: &Value) -> Result<Response, Problem> {
        let mut allowed = json!({ "store": false, "stream": true });
        for name in FIELDS {
            if let Some(value) = body.get(name) {
                allowed[name] = value.clone();
            }
        }
        self.call("/responses", Some(allowed)).await
    }
}

/// Waits for the browser at our own address, and lets everybody else wait.
async fn coming_back(door: &TcpListener, state: &str) -> Result<HashMap<String, String>, Problem> {
    loop {
        let Ok((mut stream, _)) = door.accept().await else {
            return Err(problem("door", "Studio could not wait for the answer."));
        };
        let mut buffer = vec![0u8; 16 * 1024];
        let mut size = 0;
        let read = async {
            while size < buffer.len() {
                let count = stream.read(&mut buffer[size..]).await.unwrap_or(0);
                size += count;
                if count == 0 || buffer[..size].windows(4).any(|end| end == b"\r\n\r\n") {
                    break;
                }
            }
        };
        let _ = tokio::time::timeout(Duration::from_secs(5), read).await;
        let text = String::from_utf8_lossy(&buffer[..size]);
        let mut first = text.lines().next().unwrap_or("").split(' ');
        let (method, path) = (first.next().unwrap_or(""), first.next().unwrap_or(""));
        let answer = Url::parse("http://127.0.0.1")
            .and_then(|base| base.join(path))
            .ok()
            .filter(|url| method == "GET" && url.path() == "/auth/callback")
            .map(|url| url.query_pairs().into_owned().collect::<HashMap<_, _>>())
            .filter(|query| query.get("state").is_some_and(|said| said == state));
        let (status, page) = match answer {
            Some(_) => ("200 OK", DONE),
            None => ("404 Not Found", ""),
        };
        let reply = format!(
            "HTTP/1.1 {status}\r\ncontent-type: text/html; charset=utf-8\r\ncontent-length: {}\r\ncache-control: no-store\r\nreferrer-policy: no-referrer\r\nconnection: close\r\n\r\n{page}",
            page.len()
        );
        let _ = stream.write_all(reply.as_bytes()).await;
        let _ = stream.shutdown().await;
        if let Some(answer) = answer {
            return Ok(answer);
        }
    }
}

const DONE: &str = r#"<!doctype html><meta charset="utf-8"><title>Back to Wafer Studio</title>
<meta name="color-scheme" content="light dark"><body style="font:16px system-ui;margin:40px">
<p>You can close this window and go back to Studio.</p>
<script>history.replaceState(null,"","/");setTimeout(()=>window.close(),300)</script>"#;
