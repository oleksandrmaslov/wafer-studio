// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronDown,
  Code,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import { BoardPicture } from "../../boards/BoardPicture";
import { viewLater } from "../code/later";
import { layerName, viewBinding, type KeyView } from "../model/view";
import type { StudioModel } from "../useStudio";
import { Button } from "../view/kit";
import { Cap } from "../view/parts";
import { usePeek } from "../view/usePeek";
import { sayChange } from "../view/words";
import {
  keyCount,
  standingOf,
  sumUp,
  withNewLayers,
  type Proposal,
  type ProposalPart,
  type Standing,
} from "./proposal";
import type { Assistant } from "./useAssistant";

/** Of one layer. The board shows all of them anyway. */
const MOST = 14;

const SAYS: Record<Standing, string> = {
  waiting: "Waits for you",
  unsaved: "Not saved yet",
  saved: "Saved",
  "in-code": "Needs a new firmware",
  undone: "Taken back",
  left: "Not taken",
  replaced: "Replaced",
};
const SIGNS: Partial<Record<Standing, LucideIcon>> = {
  saved: Check,
  "in-code": Code,
  undone: Undo2,
};

/**
 * What a chatbot wants to change, key by key: before and after, and where. It
 * says how things stand, now and later: the state comes from the keyboard, so it
 * follows when you save, undo or change something yourself.
 */
export function Offer({
  studio,
  assistant,
  proposal,
}: {
  studio: StudioModel;
  assistant: Assistant;
  proposal: Proposal;
}) {
  const standing = standingOf(studio, proposal);
  const isCurrent = assistant.proposal?.id === proposal.id;
  const [isOpen, setOpen] = useState<boolean>();
  if (!studio.keymap) return null;
  // The last one is open, what is over folds up.
  const isUnfolded = isOpen ?? isCurrent;
  const Sign = SIGNS[standing];
  const isOver = ["left", "undone", "replaced"].includes(standing);
  return (
    <div className="offer" data-standing={standing}>
      <button
        type="button"
        className="offer-head"
        aria-expanded={isUnfolded}
        onClick={() => setOpen(!isUnfolded)}
      >
        <span>
          <b>{proposal.title}</b>
          <small>{sumUp(proposal)}</small>
        </span>
        <span className="offer-standing" role="status">
          {Sign ? (
            <Sign size={14} aria-hidden="true" />
          ) : (
            <i aria-hidden="true" />
          )}
          {SAYS[standing]}
        </span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {isUnfolded && (
        <div className="offer-body">
          {byWeight(proposal.parts).map((part) => (
            <Part
              key={part.layerId}
              studio={studio}
              assistant={assistant}
              proposal={proposal}
              part={part}
            />
          ))}
          {proposal.code && !studio.isCodeOpen && (
            <Button
              kind="tinted"
              size="m"
              onClick={() => studio.setCodeOpen(true)}
            >
              Show the code
            </Button>
          )}
          {isOver && (
            <Button
              kind="tinted"
              size="m"
              onClick={() => assistant.again(proposal)}
            >
              Show again
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function Part({
  studio,
  assistant,
  proposal,
  part,
}: {
  studio: StudioModel;
  assistant: Assistant;
  proposal: Proposal;
  part: ProposalPart;
}) {
  const [isAll, setAll] = useState(false);
  const peek = usePeek<number>((key) =>
    assistant.lookAt(proposal, part.index, key),
  );
  const { context, editor, keymap } = studio;
  if (!keymap || !editor.layout) return null;
  const shown = {
    ...context,
    layers: withNewLayers(keymap, proposal.newLayers).layers,
  };
  const pairs: {
    key: number;
    before?: KeyView;
    after: KeyView;
    says: string;
  }[] = [
    ...part.keys.map(({ after, before, key }) => ({
      key,
      before: before && viewBinding(before, shown),
      after: viewBinding(after, shown),
      says: sayChange(before, after, shown),
    })),
    ...part.later.map(({ before, key, text }) => {
      const after = viewLater(text, proposal.code?.own ?? studio.own, shown);
      return {
        key,
        before: before && viewBinding(before, shown),
        after,
        says: after.title,
      };
    }),
  ].sort(
    (left, right) =>
      studio.order.indexOf(left.key) - studio.order.indexOf(right.key),
  );
  const name = shown.layers.some(({ id }) => id === part.layerId)
    ? layerName(shown.layers, part.layerId)
    : part.name;
  const isHere =
    studio.preview?.proposal === proposal.id &&
    studio.boardLayer === part.index;
  const listed =
    isAll || pairs.length <= MOST + 1 ? pairs : pairs.slice(0, MOST);
  return (
    <section>
      <button
        type="button"
        className="offer-layer"
        aria-current={isHere || undefined}
        title={`Show ${name} on the board`}
        onClick={() => assistant.lookAt(proposal, part.index, undefined)}
      >
        <BoardPicture
          keys={editor.layout.keys}
          marks={new Set(pairs.map(({ key }) => key))}
        />
        <span>
          {name}
          <small>{part.isNew ? "New layer" : count(keyCount([part]))}</small>
        </span>
      </button>
      <div
        className="offer-keys"
        onPointerLeave={isHere ? peek.leave : undefined}
      >
        {listed.map(({ after, before, key, says }) => (
          <button
            key={key}
            type="button"
            title={says}
            aria-label={says}
            onPointerMove={isHere ? peek.at(String(key), () => key) : undefined}
            onClick={() => assistant.lookAt(proposal, part.index, key)}
          >
            {before && !part.isNew && (
              <>
                <Cap view={before} />
                <ArrowRight size={14} aria-hidden="true" />
              </>
            )}
            <Cap view={after} />
          </button>
        ))}
        {listed.length < pairs.length && (
          <Button onClick={() => setAll(true)}>
            {pairs.length - listed.length} more
          </Button>
        )}
      </div>
    </section>
  );
}

/** Where most of it happens comes first, as on the board. */
const byWeight = (parts: readonly ProposalPart[]) =>
  [...parts].sort((left, right) => keyCount([right]) - keyCount([left]));

const count = (keys: number) => `${keys} ${keys === 1 ? "key" : "keys"}`;
