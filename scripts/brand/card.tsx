// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { createRoot } from "react-dom/client";
import logo from "../../assets/wafer-logo.svg?raw";
import "../../src/index.css";
import { Split } from "../../src/studio/light/Split";
import "../../src/studio/view/kit.css";
import "./card.css";

/*
 * The picture that comes with a link. Solid white letters as large as the card, and
 * the film next to them: where words lie it is dark, behind the cut it is bright. The
 * other way around, letters made of film, half of them would be gone in the black.
 */
const line = new URLSearchParams(location.search).get("line") ?? "";

createRoot(document.getElementById("root")!).render(
  <main className="v-lab card">
    <Split
      left={
        <div className="card-name">
          <span dangerouslySetInnerHTML={{ __html: logo }} />
          <b>Studio</b>
        </div>
      }
      right={
        <div className="card-line">
          <p>{line}</p>
        </div>
      }
    />
  </main>,
);
