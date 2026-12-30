// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { createRoot } from "react-dom/client";
import logo from "../../assets/wafer-logo.svg";
import { Split } from "../../src/studio/light/Split";
import "../../src/index.css";
import "../../src/studio/view/kit.css";
import "./card.css";

/*
 * The picture that comes with a link. The word is cut out of the wafer, and the
 * light goes through it. Slack and X show all of it, WhatsApp and Telegram often
 * only the square in the middle, so everything stands in there.
 */
const line = new URLSearchParams(location.search).get("line") ?? "";

createRoot(document.getElementById("root")!).render(
  <main className="v-lab card">
    <div className="card-word" style={{ maskImage: `url("${logo}")` }}>
      <Split left={null} right={null} />
    </div>
    <p>{line}</p>
  </main>,
);
