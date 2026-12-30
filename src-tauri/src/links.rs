// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/// Links to elsewhere open in the browser of the person, not inside Studio.
#[tauri::command]
pub fn open_link(address: String) -> Result<(), String> {
    if !address.starts_with("https://") {
        return Err("Only links to the web open from here.".into());
    }
    open::that_detached(address).map_err(|error| error.to_string())
}
