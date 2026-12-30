// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Check, Square, Undo2, X } from "lucide-react";
import type { StudioModel } from "../useStudio";
import { Film } from "../light/Film";
import { EASE, isStill } from "../light/motion";
import { Button } from "../view/kit";
import { Pill } from "../view/Pill";
import { standingOf, sumUp, type Proposal } from "./proposal";
import type { Assistant } from "./useAssistant";
import "./island.css";

/** How long it says that something was taken, or taken back. */
const STAYS = 7000;

interface Look {
  /** What it is about. With a new one it changes its shape. */
  id: string;
  content: ReactNode;
}

/**
 * One small piece under the keyboard that says where things stand with the
 * chatbot: it works, it waits for you, it is done. It stays in one place and
 * changes its shape, whatever is open next to it, so there is one spot to look at
 * and one spot to decide.
 */
export function Island({
  studio,
  assistant,
  onAsk,
}: {
  studio: StudioModel;
  assistant: Assistant;
  /** Opens the talk. */
  onAsk: () => void;
}) {
  const { doing, isBusy, proposal, stop } = assistant;
  const recent = useRecent(proposal);
  const isShown = studio.preview?.proposal === proposal?.id;

  let look: Look | undefined;
  if (proposal?.state === "waiting") {
    look = {
      id: `${proposal.id} ${isShown ? "shown" : "aside"}`,
      content: isShown ? (
        <Decide studio={studio} assistant={assistant} proposal={proposal} />
      ) : (
        <>
          <Words title={proposal.title} text={sumUp(proposal)} />
          <Button
            kind="tinted"
            onClick={() => {
              onAsk();
              assistant.show(proposal);
            }}
          >
            Show
          </Button>
          <Button
            square
            aria-label="Leave it"
            title="Leave it"
            onClick={assistant.leave}
          >
            <X size={18} aria-hidden="true" />
          </Button>
        </>
      ),
    };
  } else if (isBusy) {
    look = {
      id: "busy",
      content: (
        <>
          <i className="island-lamp" aria-hidden="true">
            <Film die />
          </i>
          <span className="island-now" key={doing}>
            {doing}
          </span>
          <Button square aria-label="Stop" title="Stop" onClick={stop}>
            <Square size={12} fill="currentColor" aria-hidden="true" />
          </Button>
        </>
      ),
    };
  } else if (proposal && recent) {
    look = after(studio, assistant, proposal);
  }
  return <Shape look={look} />;
}

/** Just after a decision: what it led to, and the way back. */
function after(
  studio: StudioModel,
  assistant: Assistant,
  proposal: Proposal,
): Look {
  const standing = standingOf(studio, proposal);
  const isOn = proposal.state === "taken" && standing !== "undone";
  const text = {
    waiting: "",
    unsaved: "Not saved yet",
    saved: "Saved",
    "in-code": "Needs a new firmware",
    undone: "Taken back",
    left: "Not taken",
    replaced: "",
  }[standing];
  return {
    id: `${proposal.id} ${standing}`,
    content: (
      <>
        {isOn && <Check size={18} aria-hidden="true" />}
        <Words title={proposal.title} text={text} />
        {isOn && standing !== "saved" && assistant.canTakeBack(proposal) && (
          <Button kind="tinted" onClick={() => assistant.takeBack(proposal)}>
            <Undo2 size={18} aria-hidden="true" />
            Undo
          </Button>
        )}
        {!isOn && (
          <Button kind="tinted" onClick={() => assistant.again(proposal)}>
            Show again
          </Button>
        )}
      </>
    ),
  };
}

function Words({ title, text }: { title: string; text: string }) {
  return (
    <span className="island-words">
      <b>{title}</b>
      {text && <small>{text}</small>}
    </span>
  );
}

/** What it is, how it was, and the two things to do about it. */
function Decide({
  studio,
  assistant,
  proposal,
}: {
  studio: StudioModel;
  assistant: Assistant;
  proposal: Proposal;
}) {
  const [problem, setProblem] = useState<string>();
  const [isTaking, setTaking] = useState(false);
  const isBefore = Boolean(studio.preview?.isBefore);
  const hasKeys = proposal.parts.length > 0;
  return (
    <>
      <Words title={proposal.title} text={problem ?? sumUp(proposal)} />
      {hasKeys && (
        <div
          className="island-compare has-pill"
          role="radiogroup"
          aria-label="Compare"
        >
          <Pill chosen="[aria-checked=true]" now={isBefore} />
          {[true, false].map((before) => (
            <button
              key={String(before)}
              type="button"
              role="radio"
              aria-checked={isBefore === before}
              onClick={() => assistant.compare(before)}
            >
              {before ? "Before" : "After"}
            </button>
          ))}
        </div>
      )}
      <span className="island-do">
        <Button size="m" disabled={isTaking} onClick={assistant.leave}>
          Leave it
        </Button>
        <Button
          kind="fill"
          size="m"
          className="take"
          disabled={isTaking}
          onClick={() => {
            setTaking(true);
            void assistant.take().then((reason) => {
              setProblem(reason);
              setTaking(false);
            });
          }}
        >
          <Film />
          <span>Take it</span>
        </Button>
      </span>
    </>
  );
}

/** True for a while after a proposal was decided in front of your eyes. */
function useRecent(proposal: Proposal | undefined): boolean {
  const [recent, setRecent] = useState<string>();
  const last = useRef(proposal);
  const id = proposal?.id;
  const state = proposal?.state;
  useEffect(() => {
    const before = last.current;
    last.current = proposal;
    if (!id || before?.id !== id || before.state === state) return;
    setRecent(state === "waiting" ? undefined : id);
    const timer = window.setTimeout(() => setRecent(undefined), STAYS);
    return () => window.clearTimeout(timer);
    // Only when it is decided, not with every other thing about it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, state]);
  return recent !== undefined && recent === id;
}

/**
 * The piece itself. It grows and shrinks from one content to the next like a
 * drop, and the new words come in while it does.
 */
function Shape({ look }: { look: Look | undefined }) {
  const piece = useRef<HTMLDivElement>(null);
  const last = useRef<{ id: string; w: number; h: number }>();
  const [leaving, setLeaving] = useState<Look>();
  const [before, setBefore] = useState(look);
  if (before !== look && before?.id !== look?.id) {
    setBefore(look);
    // It takes its words along when it goes.
    setLeaving(look || isStill() ? undefined : before);
  }

  useLayoutEffect(() => {
    const element = piece.current;
    const from = last.current;
    if (!element || !look) {
      last.current = undefined;
      return;
    }
    const w = element.offsetWidth;
    const h = element.offsetHeight;
    if (from?.id === look.id && from.w === w) return;
    last.current = { id: look.id, w, h };
    if (isStill()) return;
    if (!from) {
      element.animate([{ opacity: 0, translate: "0 24px" }, {}], EASE.die);
      return;
    }
    element.animate(
      [
        { width: `${from.w}px`, height: `${from.h}px` },
        { width: `${w}px`, height: `${h}px` },
      ],
      EASE.sheet,
    );
    if (from.id === look.id) return;
    element.firstElementChild?.animate(
      [
        { opacity: 0, filter: "blur(4px)" },
        { opacity: 1, filter: "blur(0)" },
      ],
      { duration: 220, easing: "ease-out" },
    );
  });

  const shown = look ?? leaving;
  if (!shown) return null;
  return (
    <div
      ref={piece}
      className="island"
      role="status"
      data-leaving={look ? undefined : ""}
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget && !look) {
          setLeaving(undefined);
        }
      }}
    >
      <div>{shown.content}</div>
    </div>
  );
}
