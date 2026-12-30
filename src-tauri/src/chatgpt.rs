// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

//! What the page can ask of `plan.rs`.

use std::sync::Arc;

use serde_json::Value;
use tauri::{command, AppHandle, Manager, State};
use tokio::sync::Notify;

use crate::plan::{Plan, Problem, Status};

const AUTH: &str = "https://auth.openai.com";
const API: &str = "https://api.openai.com/v1";

pub struct ChatGpt {
    plan: Plan,
    /// Ends the sign-in or the answer that is running.
    stop: Arc<Notify>,
}

pub fn setup(app: &AppHandle) -> tauri::Result<()> {
    let file = app.path().app_data_dir()?.join("chatgpt.json");
    app.manage(ChatGpt {
        plan: Plan::new(file, AUTH, API),
        stop: Arc::new(Notify::new()),
    });
    Ok(())
}

fn stopped() -> Problem {
    Problem {
        code: "declined".into(),
        message: "Nothing was connected.".into(),
    }
}

#[command]
pub fn chatgpt_status(state: State<'_, ChatGpt>) -> Status {
    state.plan.status()
}

/// Opens ChatGPT in the browser of the person and waits for them.
#[command]
pub async fn chatgpt_sign_in(state: State<'_, ChatGpt>) -> Result<Status, Problem> {
    let show = |address: &str| {
        open::that_detached(address).map_err(|_| Problem {
            code: "browser".into(),
            message: "Studio could not open your browser.".into(),
        })
    };
    tokio::select! {
        done = state.plan.sign_in(show) => done,
        _ = state.stop.notified() => Err(stopped()),
    }
}

#[command]
pub fn chatgpt_stop(state: State<'_, ChatGpt>) {
    state.stop.notify_waiters();
}

#[command]
pub async fn chatgpt_sign_out(state: State<'_, ChatGpt>) -> Result<bool, Problem> {
    state.plan.sign_out().await
}

fn lost(_: reqwest::Error) -> Problem {
    Problem {
        code: "away".into(),
        message: "The connection to OpenAI broke off.".into(),
    }
}

/// The status and the text, as OpenAI gave them.
#[command]
pub async fn chatgpt_models(state: State<'_, ChatGpt>) -> Result<(u16, String), Problem> {
    let answer = state.plan.models().await?;
    let status = answer.status().as_u16();
    Ok((status, answer.text().await.map_err(lost)?))
}

/// The same for a question. It is over when all of it is here.
#[command]
pub async fn chatgpt_respond(
    state: State<'_, ChatGpt>,
    body: Value,
) -> Result<(u16, String), Problem> {
    let work = async {
        let answer = state.plan.respond(&body).await?;
        let status = answer.status().as_u16();
        Ok((status, answer.text().await.map_err(lost)?))
    };
    tokio::select! {
        done = work => done,
        _ = state.stop.notified() => Err(stopped()),
    }
}
