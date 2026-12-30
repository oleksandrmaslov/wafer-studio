// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowUp, ChevronRight, Plug, Square, X } from "lucide-react";
import type { StudioModel } from "../useStudio";
import { Film } from "../light/Film";
import { Button } from "../view/kit";
import { ManageUsage } from "./ChatGpt";
import { Connect } from "./Connect";
import { Offer } from "./Offer";
import type { AccountId } from "./providers";
import type { Assistant } from "./useAssistant";
import type { Links } from "./useLinks";
import "./ask.css";

interface Props {
  studio: StudioModel;
  assistant: Assistant;
  links: Links;
  /** Goes to what has been built. */
  onBuilt: () => void;
}

/**
 * Say what you want in your own words. What comes back is a proposal on the
 * board, never a change.
 */
export function AskPanel({ studio, assistant, links, onBuilt }: Props) {
  const { choice, clear, provider, talk } = assistant;
  const [isChoosing, setChoosing] = useState(!provider);
  const [first, setFirst] = useState<AccountId>();
  // What a chat elsewhere sends comes to the front.
  const news =
    `${assistant.proposal?.id ?? ""} ${studio.pointing?.say ?? ""}`.trim();
  const [seen, setSeen] = useState(news);
  if (seen !== news) {
    setSeen(news);
    if (news) setChoosing(false);
  }
  const hasLink = links.isLocalOn || Boolean(links.webAddress);
  // An answer pasted from any chat needs neither a key nor a link.
  const hasTalk = Boolean(provider || hasLink || news);
  const isSetup = isChoosing || !hasTalk;
  return (
    <>
      <header className="head">
        <div>
          <b>{isSetup ? "Connect your chatbot" : "Ask"}</b>
          {!isSetup && provider && (
            <span>
              {[provider.name, choice?.names?.[choice.model] ?? choice?.model]
                .filter(Boolean)
                .join(", ")}
            </span>
          )}
        </div>
        {!isSetup && talk.length > 0 && (
          <Button onClick={clear}>Start again</Button>
        )}
        {hasTalk && (
          <Button
            square
            aria-label={isSetup ? "Back" : "Your chatbot"}
            title={isSetup ? "Back" : "Your chatbot"}
            aria-expanded={isSetup}
            onClick={() => {
              setFirst(undefined);
              setChoosing(!isSetup);
            }}
          >
            {isSetup ? (
              <X size={18} aria-hidden="true" />
            ) : (
              <Plug size={18} aria-hidden="true" />
            )}
          </Button>
        )}
      </header>
      {isSetup ? (
        <Connect
          assistant={assistant}
          links={links}
          first={first}
          onDone={() => setChoosing(false)}
        />
      ) : (
        <Talk
          studio={studio}
          assistant={assistant}
          onBuilt={onBuilt}
          onSignIn={() => {
            setFirst("chatgpt");
            setChoosing(true);
          }}
        />
      )}
    </>
  );
}

// ---- Talking -----------------------------------------------------------------------

function wishes(studio: StudioModel): string[] {
  const hasRoom = (studio.keymap?.availableLayers ?? 0) > 0;
  return [
    "Explain my layers",
    "Put arrows where my right hand rests",
    "Shift and Ctrl on the home row",
    hasRoom || studio.layers.length > 1
      ? "Make a layer for Figma"
      : "Make copying and pasting easier",
  ];
}

function Talk({
  studio,
  assistant,
  onBuilt,
  onSignIn,
}: Pick<Props, "studio" | "assistant" | "onBuilt"> & {
  onSignIn: () => void;
}) {
  const { ask, doing, isBusy, proposal, provider, saying, stop, talk } =
    assistant;
  const { pointing } = studio;
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLTextAreaElement>(null);
  const isListed = talk.some((said) => said.proposal?.id === proposal?.id);

  useLayoutEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [doing, saying, talk.length, proposal?.id, pointing?.say]);
  useEffect(() => line.current?.focus({ preventScroll: true }), []);
  useLayoutEffect(() => {
    const field = line.current;
    if (!field) return;
    field.style.height = "0";
    field.style.height = `${Math.min(field.scrollHeight, 120)}px`;
  }, [text]);

  const send = (wish: string) => {
    setText("");
    void ask(wish);
  };

  return (
    <>
      <div className="scroll talk" aria-live="polite">
        {talk.length === 0 && !proposal && !pointing?.say && (
          <div className="talk-start">
            {provider ? (
              wishes(studio).map((wish) => (
                <button key={wish} type="button" onClick={() => send(wish)}>
                  {wish}
                </button>
              ))
            ) : (
              <p className="none">
                Ask in your chat. Its proposals appear here.
              </p>
            )}
          </div>
        )}
        {talk.map((said) => (
          <div
            key={said.id}
            className="said"
            data-role={said.role}
            data-problem={said.isProblem ? "" : undefined}
          >
            {said.text && <p>{said.text}</p>}
            {said.next === "usage" && <ManageUsage />}
            {said.next === "sign-in" && (
              <Button kind="tinted" onClick={onSignIn}>
                See how
              </Button>
            )}
            {said.proposal && (
              <Offer
                studio={studio}
                assistant={assistant}
                proposal={said.proposal}
              />
            )}
            {said.built && (
              <button type="button" className="offer built" onClick={onBuilt}>
                <span>
                  <b>{said.built}</b>
                  <small>Added to Firmware</small>
                </span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            )}
          </div>
        ))}
        {pointing?.say && !isBusy && talk.at(-1)?.text !== pointing.say && (
          <div className="said" data-role="assistant">
            <p>{pointing.say}</p>
          </div>
        )}
        {proposal && !isListed && (
          <div className="said" data-role="assistant">
            {(saying || proposal.why) && <p>{saying || proposal.why}</p>}
            <Offer studio={studio} assistant={assistant} proposal={proposal} />
          </div>
        )}
        {isBusy && saying && (isListed || !proposal) && (
          <div className="said" data-role="assistant">
            <p>{saying}</p>
          </div>
        )}
        {isBusy && (
          <p className="doing" aria-hidden="true">
            <i>
              <Film die />
            </i>
            {doing}
          </p>
        )}
        <div ref={end} />
      </div>
      {provider && (
        <form
          className="ask-line"
          onSubmit={(event) => {
            event.preventDefault();
            if (isBusy) stop();
            else send(text);
          }}
        >
          <textarea
            ref={line}
            rows={1}
            value={text}
            placeholder="What should your keyboard do?"
            aria-label="What should your keyboard do?"
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (
                event.key === "Enter" &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                if (!isBusy) send(text);
              }
              if (event.key !== "Escape") event.stopPropagation();
            }}
          />
          <button
            type="submit"
            aria-label={isBusy ? "Stop" : "Send"}
            disabled={!isBusy && !text.trim()}
          >
            {isBusy ? (
              <Square size={14} fill="currentColor" aria-hidden="true" />
            ) : (
              <ArrowUp size={18} aria-hidden="true" />
            )}
          </button>
        </form>
      )}
      {provider && assistant.choice?.id === "chatgpt" && (
        <p className="ask-plan">
          Using ChatGPT plan
          <ManageUsage />
        </p>
      )}
    </>
  );
}
