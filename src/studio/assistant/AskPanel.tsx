// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowUp, Check, Plug, Square, X } from "lucide-react";
import { layerName, viewBinding } from "../model/view";
import type { StudioModel } from "../useStudio";
import { Button } from "../view/kit";
import { Cap } from "../view/parts";
import { viewLater } from "../code/later";
import { Film } from "../light/Film";
import { readProposal, withNewLayers, type Proposal } from "./proposal";
import { ManageUsage } from "./ChatGpt";
import { Connect } from "./Connect";
import type { AccountId } from "./providers";
import type { Assistant } from "./useAssistant";
import type { Links } from "./useLinks";
import "./ask.css";

const MOST_CAPS = 10;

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
          <span>
            {isSetup
              ? "It proposes, you decide, you save"
              : provider
                ? [
                    provider.name,
                    choice?.names?.[choice.model] ?? choice?.model,
                  ]
                    .filter(Boolean)
                    .join(", ")
                : hasLink
                  ? "In your chat, next to Studio"
                  : "From your chat"}
          </span>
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
    "Explain my layers to me",
    "Put arrows where my right hand rests",
    "Home row Shift and Ctrl that do not get in the way",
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
  const { ask, doing, isBusy, proposal, provider, stop, talk } = assistant;
  const { pointing } = studio;
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLTextAreaElement>(null);
  const isListed = talk.some((said) => said.proposal?.id === proposal?.id);

  useLayoutEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [doing, talk.length, proposal?.id, pointing?.say]);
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
                Ask there. What it proposes comes up here and on the board.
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
              <Button kind="tinted" onClick={onBuilt}>
                See “{said.built}” in Firmware
              </Button>
            )}
          </div>
        ))}
        {pointing?.say && !isBusy && talk.at(-1)?.text !== pointing.say && (
          <div className="said" data-role="assistant">
            <p>{pointing.say}</p>
          </div>
        )}
        {proposal && !isListed && !isBusy && (
          <div className="said" data-role="assistant">
            {proposal.why && <p>{proposal.why}</p>}
            <Offer studio={studio} assistant={assistant} proposal={proposal} />
          </div>
        )}
        {isBusy && (
          <p className="doing" role="status">
            <i aria-hidden="true">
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

/** What would change, as keys, and the two things to do about it. */
function Offer({
  studio,
  assistant,
  proposal,
}: {
  studio: StudioModel;
  assistant: Assistant;
  proposal: Proposal;
}) {
  const { leave, show, take } = assistant;
  const [problem, setProblem] = useState<string>();
  const [isTaking, setTaking] = useState(false);
  const { context, keymap } = studio;
  if (!keymap) return null;
  const layers = withNewLayers(keymap, proposal.newLayers).layers;
  const isWaiting = proposal.state === "waiting";
  const { changes } = readProposal(studio, proposal.keys, proposal.newLayers);
  const later = (proposal.code?.own.later ?? []).filter(
    ({ key, layerId, text }) =>
      !isWaiting ||
      !studio.own.later.some(
        (entry) =>
          entry.key === key && entry.layerId === layerId && entry.text === text,
      ),
  );
  return (
    <div className="offer" data-state={proposal.state}>
      <b>{proposal.title}</b>
      {[...changes].map(([id, keys]) => (
        <div key={id} className="offer-layer">
          <span>
            {layers.findIndex((layer) => layer.id === id) >=
            keymap.layers.length
              ? `New layer: ${layers.find((layer) => layer.id === id)?.name}`
              : layerName(layers, id)}
          </span>
          <div>
            {[...keys].slice(0, MOST_CAPS).map(([key, binding]) => (
              <Cap
                key={key}
                view={viewBinding(binding, { ...context, layers })}
              />
            ))}
            {keys.size > MOST_CAPS && <span>+{keys.size - MOST_CAPS}</span>}
          </div>
        </div>
      ))}
      {later.length > 0 && (
        <div className="offer-layer">
          <span>After your next firmware build</span>
          <div>
            {later.slice(0, MOST_CAPS).map(({ key, layerId, text }) => (
              <Cap
                key={`${layerId}:${key}`}
                view={viewLater(text, proposal.code!.own, {
                  ...context,
                  layers,
                })}
              />
            ))}
            {later.length > MOST_CAPS && (
              <span>+{later.length - MOST_CAPS}</span>
            )}
          </div>
        </div>
      )}
      {proposal.code && !studio.isCodeOpen && (
        <Button kind="tinted" size="m" onClick={() => studio.setCodeOpen(true)}>
          Show the code
        </Button>
      )}
      {isWaiting ? (
        <div className="offer-do">
          <Button
            kind="fill"
            size="m"
            className="take"
            disabled={isTaking}
            onPointerEnter={() => !studio.preview && show(proposal)}
            onClick={() => {
              setTaking(true);
              void take().then((reason) => {
                setProblem(reason);
                setTaking(false);
              });
            }}
          >
            <Film />
            <span>Take it</span>
          </Button>
          <Button kind="tinted" size="m" disabled={isTaking} onClick={leave}>
            Leave it
          </Button>
        </div>
      ) : (
        <p className="offer-done">
          {proposal.state === "taken" ? (
            <>
              <Check size={16} aria-hidden="true" />{" "}
              {proposal.code?.needsBuild
                ? proposal.keys.length > 0
                  ? "Taken. Save the keys. The code works after your next firmware build."
                  : "In your file. It works after your next firmware build."
                : "On the board. Save it when you like it."}
            </>
          ) : (
            "Not taken"
          )}
        </p>
      )}
      {problem && <p data-problem="">{problem}</p>}
    </div>
  );
}
