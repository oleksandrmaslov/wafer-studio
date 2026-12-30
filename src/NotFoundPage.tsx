// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useState } from "react";
import { Download, Keyboard } from "lucide-react";
import { Scrollbars } from "./studio/view/Scrollbars";
import { Split } from "./studio/light/Split";
import { Way } from "./studio/view/Hello";
import { Logo } from "./studio/view/Mark";
import "./studio/view/kit.css";
import "./studio/view/view.css";
import "./studio/view/hello.css";

/** Every wrong address. The three keys work, with the pointer and on a keyboard. */
export function NotFound() {
  const [down, setDown] = useState<string>();
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if ("40".includes(event.key)) setDown(event.key);
    };
    const release = () => setDown(undefined);
    window.addEventListener("keydown", press);
    window.addEventListener("keyup", release);
    window.addEventListener("pointerup", release);
    // A key that is held while the window loses focus never comes up.
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", press);
      window.removeEventListener("keyup", release);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("blur", release);
    };
  }, []);

  return (
    <div className="v-lab">
      <Scrollbars />
      <section className="hello" aria-label="Page not found">
        <header className="hello-top">
          <Logo />
        </header>
        <Split
          left={
            <div className="hello-say">
              <div className="hello-404" aria-hidden="true">
                {["4", "0", "4"].map((key, index) => (
                  <span
                    key={index}
                    data-down={down === key ? "" : undefined}
                    onPointerDown={() => setDown(key)}
                  >
                    {key}
                  </span>
                ))}
              </div>
              <h1>This page does not exist</h1>
            </div>
          }
          right={
            <div className="hello-ways">
              <Way
                isMain
                icon={<Keyboard size={22} aria-hidden="true" />}
                title="Open Wafer Studio"
                href={import.meta.env.BASE_URL}
              />
              <Way
                icon={<Download size={22} aria-hidden="true" />}
                title="Download for the desktop"
                href={`${import.meta.env.BASE_URL}download.html`}
              />
            </div>
          }
        />
      </section>
    </div>
  );
}
