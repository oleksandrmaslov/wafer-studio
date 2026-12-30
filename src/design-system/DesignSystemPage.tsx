// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useState, type ReactNode } from "react";
import { BOARDS, createBoardFixture } from "../boards";
import { boardShape } from "../studio/geometry";
import { Film } from "../studio/light/Film";
import { Split } from "../studio/light/Split";
import {
  EASE,
  installSprings,
  SPRING,
  trackOrigin,
  type SpringName,
} from "../studio/light/motion";
import type { KeyView } from "../studio/model/view";
import { Board } from "../studio/view/Board";
import { Choice } from "../studio/view/Choice";
import { Button, Kbd } from "../studio/view/kit";
import { Cap } from "../studio/view/parts";
import { Scrollbars } from "../studio/view/Scrollbars";
import { fitShape } from "../studio/view/shape";
import { Gesture, type GestureKind } from "../studio/workshop/gestures";
import "../studio/view/kit.css";
import "../studio/view/view.css";
import "./design-page.css";

/*
 * The design system as it is, made of the parts the app is made of. Nothing
 * here is drawn again, so it cannot say something else than the app does.
 */

const fixture = createBoardFixture("corne");
const layout =
  fixture.physicalLayouts.find(({ keys }) => keys.length === 42) ??
  fixture.physicalLayouts[0];
const shape = fitShape(boardShape(layout));
const LEGENDS = [
  ..."⇥QWERTYUIOP⌫",
  "Ctrl",
  ..."ASDFGHJKL;'",
  "Shift",
  ..."ZXCVBNM,./",
  "Esc",
  "Super",
  "Lower",
  "Space",
  "Enter",
  "Raise",
  "Alt",
];
const keys = LEGENDS.map((main) => ({
  view: {
    kind: "press",
    main,
    char: [...main].length === 1,
    title: main,
  } as KeyView,
}));

const STATES = [
  {
    id: "rest",
    label: "At rest",
    text: "Black, flat, the same in every light.",
  },
  { id: "selected", label: "Chosen", text: "The film lies under the word." },
  { id: "changed", label: "Changed", text: "A film edge, until it is saved." },
  {
    id: "live",
    label: "Live",
    text: "Melt: your real keyboard is doing this.",
  },
  { id: "lit", label: "Found", text: "Look: it is here, hold those." },
  { id: "heard", label: "Works", text: "Tested keys join the film for good." },
] as const;

const SURFACES = [
  ["--bg", "The room"],
  ["--surface", "A panel"],
  ["--fill-4", "A quiet field"],
  ["--fill-2", "Under the pointer"],
  ["--inverted", "The next thing to do"],
  ["--label", "Words"],
  ["--label-2", "More words"],
  ["--on-film", "Words on the film"],
  ["--light", "The light in the gap"],
  ["--melt", "Your keyboard, live"],
  ["--look", "Look at this"],
] as const;

const SPRINGS: Record<SpringName, string> = {
  key: "A key, a tick, anything small",
  die: "The pill, a message, anything that travels",
  sheet: "A panel, anything large",
};

const GESTURES: readonly [GestureKind, string][] = [
  ["tap", "Press"],
  ["tap-hold", "Tap and hold"],
  ["sticky", "Next key"],
  ["toggle", "On and off"],
  ["stay", "Go there"],
  ["combo", "Together"],
  ["tap-dance", "Taps"],
  ["macro", "In a row"],
];

function Part({
  title,
  text,
  children,
}: {
  title: string;
  text: string;
  children: ReactNode;
}) {
  return (
    <section className="ds-part">
      <header>
        <h2>{title}</h2>
        <p>{text}</p>
      </header>
      <div>{children}</div>
    </section>
  );
}

function Spring({ name }: { name: SpringName }) {
  const [isThere, setThere] = useState(false);
  const { duration, easing } = EASE[name];
  return (
    <button
      type="button"
      className="ds-spring"
      onClick={() => setThere((before) => !before)}
    >
      <span
        data-there={isThere ? "" : undefined}
        style={{ transition: `translate ${duration}ms ${easing}` }}
      >
        <Film free />
      </span>
      <b>{SPRINGS[name]}</b>
      <code>
        --spring-{name}, k {SPRING[name].k}, z {SPRING[name].z}, {duration} ms
      </code>
    </button>
  );
}

export function DesignSystemPage() {
  const [state, setState] = useState<(typeof STATES)[number]["id"]>("selected");
  const [chosen, setChosen] = useState<ReadonlySet<number>>(
    new Set([14, 15, 16, 17]),
  );
  const [light, setLight] = useState<"auto" | "light" | "dark">("auto");
  useEffect(() => {
    installSprings();
    return trackOrigin();
  }, []);
  useEffect(() => {
    if (light === "auto") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = light;
  }, [light]);

  return (
    <div className="v-lab ds">
      <Scrollbars />
      <header className="ds-top">
        <h1>Wafer Studio, design system</h1>
        <Choice
          label="Light"
          options={[
            { id: "auto", label: "System" },
            { id: "light", label: "Bright" },
            { id: "dark", label: "Dark" },
          ]}
          value={light}
          onChange={setLight}
        />
      </header>

      <Part
        title="Film"
        text="The only accent, and the same as in the launch film: a layer of oxide on silicon. There is one, as large as the window, and everything that wears it is a hole through which it shows. Words lie on its deep colours, where white can be read. It drifts and leans a little with the pointer. Only what changes is lit, nothing next to it answers."
      >
        <div className="ds-film">
          <Film free />
        </div>
        <div className="ds-words">
          <div>
            <Film />
            <span>Words lie on deep colours</span>
          </div>
          <div>
            <Film edge />
            <span>Not saved</span>
          </div>
        </div>
      </Part>

      <Part
        title="The split"
        text="The largest piece, on the first screen. The light runs down and stays in the gap, as in the launch film. What this is on one side, what to do on the other."
      >
        <Split left={<h3>One film.</h3>} right={<h3>Two sides.</h3>} />
      </Part>

      <Part
        title="Keys"
        text="What a key looks like is what is true about it. Click keys to give them the state."
      >
        <Choice
          label="State"
          options={STATES}
          value={state}
          onChange={setState}
        />
        <p className="ds-say">{STATES.find(({ id }) => id === state)?.text}</p>
        <div className="ds-board">
          <Board
            shape={shape}
            keys={keys}
            label="Keys"
            {...(state === "rest" ? {} : { [state]: chosen })}
            searching={state === "lit"}
            onPick={(position) =>
              setChosen((before) => {
                const next = new Set(before);
                if (!next.delete(position)) next.add(position);
                return next;
              })
            }
          />
        </div>
      </Part>

      <Part
        title="Gestures"
        text="How a key works, before you read a word. A dot is a tap, a bar is a hold, an outline is another key."
      >
        <ul className="ds-gestures">
          {GESTURES.map(([kind, label]) => (
            <li key={kind}>
              <Gesture kind={kind} />
              <span>{label}</span>
            </li>
          ))}
        </ul>
      </Part>

      <Part
        title="Movement"
        text="From the dongle and the launch film. Everything comes from somewhere, light brings the news, things have mass, and a key turns over like a die. Click one."
      >
        <div className="ds-springs">
          {(Object.keys(SPRING) as SpringName[]).map((name) => (
            <Spring key={name} name={name} />
          ))}
        </div>
      </Part>

      <Part
        title="Colour"
        text="Black, white and one grey in steps. Everything with a colour means something."
      >
        <ul className="ds-colours">
          {SURFACES.map(([token, label]) => (
            <li key={token}>
              <i style={{ background: `var(${token})` }} />
              <span>{label}</span>
              <code>{token}</code>
            </li>
          ))}
        </ul>
      </Part>

      <Part
        title="Words"
        text="Onest in two weights. It has Cyrillic, so a legend never falls back to another font."
      >
        <div className="ds-type">
          <p
            style={{
              fontSize: 36,
              letterSpacing: "-0.04em",
              lineHeight: "44px",
            }}
          >
            A name that is all there is, 36
          </p>
          <p style={{ fontSize: 24, lineHeight: "32px" }}>Practise, 24</p>
          <p style={{ fontSize: 16, lineHeight: "24px" }}>
            The name of what is open, 16
          </p>
          <p>Everything you can press, 14</p>
          <p style={{ fontSize: 13, color: "var(--label-2)" }}>
            What it does, in one sentence, 13
          </p>
          <code>&amp;kp for people who know ZMK, 12</code>
        </div>
      </Part>

      <Part
        title="Controls"
        text="One filled button at a time: the next thing to do. Corners are nested, 32 around a panel, 16 inside it, 12 inside that."
      >
        <div className="ds-row">
          <Button kind="fill" size="m">
            Print
          </Button>
          <Button kind="tinted" size="m">
            Open a file
          </Button>
          <Button>Try</Button>
          <Button kind="tinted" disabled>
            All saved
          </Button>
          <Kbd>Enter</Kbd>
          <Cap text="A" />
          <Cap text="Z" film={1} />
        </div>
      </Part>

      <Part
        title="What scrolls"
        text="One bar for all of it. It is there while the pointer is over something longer than its place, and wears the film while you hold it."
      >
        <ol className="ds-long" tabIndex={0} aria-label="Demo keyboards">
          {BOARDS.map(({ id, name }) => (
            <li key={id}>{name}</li>
          ))}
        </ol>
      </Part>
    </div>
  );
}
