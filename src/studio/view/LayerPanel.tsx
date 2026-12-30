// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import {
  ArrowRight,
  ChevronRight,
  CornerDownLeft,
  FileDown,
  FileUp,
  MessageCircle,
  Keyboard,
  Printer,
  Undo2,
} from "lucide-react";
import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { kb, LANGUAGES, legendForUsage, SYSTEMS } from "../model/computer";
import { withHold } from "../model/intent";
import type { Ready } from "../model/ready";
import {
  layerName,
  profileCount,
  viewBinding,
  type ViewContext,
} from "../model/view";
import type { Light } from "../settings";
import type { StudioModel } from "../useStudio";
import type { LayerRoom } from "../desk";
import { layerActions } from "./actions";
import { withArrows } from "./arrows";
import { usePeek } from "./usePeek";
import { Choice } from "./Choice";
import { Button, Kbd } from "./kit";
import { NewLayer, Purposes } from "./NewLayer";
import { Cap, Tools } from "./parts";
import { Pill } from "./Pill";
import { Advice, Versions } from "./Versions";
import { isUnreachable, sayChange, upperFirst, visibleResults } from "./words";

/** With no key chosen the panel is about the layer. */
function LayerTools({ studio }: { studio: StudioModel }) {
  return <Tools label="More for the layer" items={layerActions(studio)} />;
}

/** Four keys of a set, as the picture of what it is for. */
function samples(set: Ready, context: ViewContext): string[] {
  if (set.id === "home-row") {
    // The same on every layer, also where some of the letters are missing.
    return [0xe3, 0xe2, 0xe0, 0xe1].map(
      (id) => legendForUsage(kb(id), context.computer).text,
    );
  }
  const words = [...set.build(set.choices[0]?.id ?? "").values()]
    .map((binding) => viewBinding(binding, context))
    .map(({ main }) => main);
  const own = [...new Set(words.filter(Boolean))].slice(0, 4);
  // On a layer without letters there is nothing to move. These would.
  return own.length === 0 && set.id === "letters" ? ["F", "P", "G", "J"] : own;
}

type Peek = (id: string | undefined) => void;

/** With no key chosen the panel is about the layer and what can be put on it. */
export function LayerPanel({
  studio,
  room,
  onRoom,
  onPeek,
  children,
}: {
  studio: StudioModel;
  room: LayerRoom;
  onRoom: (room: LayerRoom) => void;
  onPeek: Peek;
  /** The room where things are built that need a new firmware. */
  children: ReactNode;
}) {
  const { changes } = studio;
  const rooms: { id: LayerRoom; label: string }[] = [
    { id: "layer", label: "Layers" },
    { id: "firmware", label: "Firmware" },
    {
      id: "changes",
      label: changes.length > 0 ? `Changes ${changes.length}` : "Changes",
    },
  ];
  return (
    <>
      <div
        className="rooms has-pill"
        role="tablist"
        aria-label="What to work on"
        onKeyDown={withArrows}
      >
        <Pill chosen="[aria-selected=true]" now={`${room} ${changes.length}`} />
        {rooms.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={room === id}
            tabIndex={room === id ? 0 : -1}
            onClick={() => onRoom(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {room === "changes" ? (
        <Changes studio={studio} />
      ) : room === "firmware" ? (
        children
      ) : studio.adding !== undefined ? (
        <NewLayer studio={studio} />
      ) : (
        <>
          <LayerHead studio={studio} />
          {studio.at === 0 ? (
            <FirstLayer studio={studio} onPeek={onPeek} />
          ) : (
            <div className="scroll">
              <section>
                <h3>Put on this layer</h3>
                <Sets
                  studio={studio}
                  only={(id) => !ON_LETTERS.has(id)}
                  onPeek={onPeek}
                />
              </section>
            </div>
          )}
          <LayerTools studio={studio} />
        </>
      )}
    </>
  );
}

/** These change how you type, so they belong to the layer with the letters. */
const ON_LETTERS = new Set(["home-row", "letters"]);

/**
 * The layer you type on. Here people find out what a layer is good for, because
 * that is where they are when they miss something.
 */
function FirstLayer({ studio, onPeek }: { studio: StudioModel; onPeek: Peek }) {
  return (
    <div className="scroll">
      <section>
        <h3>Add a layer</h3>
        <Purposes studio={studio} />
        <button
          type="button"
          className="others"
          onClick={() => studio.setGallery({})}
        >
          Layouts by other people
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      </section>
      <section>
        <h3>Change the letters</h3>
        <Sets
          studio={studio}
          only={(id) => ON_LETTERS.has(id)}
          onPeek={onPeek}
        />
      </section>
    </div>
  );
}

/** The layer, how you get to it, and what to do when you cannot. */
function LayerHead({ studio }: { studio: StudioModel }) {
  const { at, chooseLayer, layers, reachOf, setPlacing } = studio;
  const layer = layers[at];
  if (!layer) return null;
  const name = layerName(layers, layer.id);
  const isStuck = isUnreachable(studio);
  return (
    <header className="head" data-layer="">
      <div>
        <b>{name}</b>
        {at > 0 && (
          <span>{isStuck ? "No key opens it" : upperFirst(reachOf(at))}</span>
        )}
      </div>
      {isStuck && (
        <Button
          kind="tinted"
          onClick={() => {
            chooseLayer(0);
            setPlacing({
              label: name,
              once: true,
              make: (intent) =>
                withHold(intent, { kind: "layer", layerId: layer.id }),
            });
          }}
        >
          Choose a key
        </Button>
      )}
    </header>
  );
}

function Sets({
  studio,
  only,
  onPeek,
}: {
  studio: StudioModel;
  only: (id: string) => boolean;
  onPeek: Peek;
}) {
  const { chooseSet, context, leaveTools, readyId, sets: all } = studio;
  const peek = usePeek<string>(onPeek);
  const sets = useMemo(
    () => all.filter(({ id }) => only(id)),
    // It is the same question on one layer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all],
  );
  const pictures = useMemo(
    () => sets.map((set) => samples(set, context)),
    [context, sets],
  );
  return (
    <ol className="sets" onPointerLeave={peek.leave}>
      {sets.map((set, index) => {
        const isOpen = set.id === readyId;
        return (
          <li
            key={set.id}
            data-open={isOpen ? "" : undefined}
            data-blocked={
              set.blocked && !set.needsLayer && !isOpen ? "" : undefined
            }
          >
            <button
              type="button"
              className="set"
              aria-expanded={isOpen}
              onClick={() => (isOpen ? leaveTools() : chooseSet(set.id))}
              onPointerMove={peek.at(set.id, () => set.id)}
            >
              <span className="caps" aria-hidden="true">
                {pictures[index].map((text) => (
                  <Cap key={text} text={text} />
                ))}
              </span>
              <span>{set.title}</span>
            </button>
            {isOpen && <SetOptions studio={studio} set={set} />}
          </li>
        );
      })}
    </ol>
  );
}

function SetOptions({ studio, set }: { studio: StudioModel; set: Ready }) {
  const {
    at,
    chooseSet,
    editor,
    keymap,
    layers,
    readyChoice,
    setLayerIndex,
    takeSet,
  } = studio;
  const picked = readyChoice ?? set.choices[0]?.id ?? "";
  const count = set.blocked ? 0 : set.build(picked).size;
  const own = useRef<HTMLDivElement>(null);

  // The button that uses the set must not open below the edge.
  useLayoutEffect(() => {
    own.current?.scrollIntoView({ block: "nearest" });
  }, [set.id, set.blocked]);

  return (
    <div className="options" ref={own}>
      {set.choices.length > 0 && !set.blocked && (
        <section
          data-columns={
            set.choices.some(({ label }) => label.length > 15)
              ? "1"
              : set.choices.length === 2
                ? "2"
                : undefined
          }
        >
          <h4>{set.question}</h4>
          <Choice
            label={set.question ?? set.title}
            options={set.choices}
            value={picked}
            onChange={(id) => chooseSet(set.id, id)}
          />
        </section>
      )}
      {set.note && !set.blocked && <p>{set.note}</p>}
      {set.blocked && (
        <p className="notice">
          <i className="look" aria-hidden="true" />
          {set.blocked}
        </p>
      )}
      {set.blocked && set.needsLayer ? (
        <Button
          kind="fill"
          size="m"
          className="go"
          disabled={!keymap || keymap.availableLayers === 0}
          onClick={() =>
            void editor
              .addLayer()
              .then((index) => index !== undefined && setLayerIndex(index))
          }
        >
          Put it on a new layer
        </Button>
      ) : (
        !set.blocked && (
          <Button
            kind="fill"
            size="m"
            className="go"
            disabled={count === 0}
            onClick={() => takeSet(set, picked)}
          >
            {count === 0
              ? "Already on this layer"
              : `Put ${count} ${count === 1 ? "key" : "keys"} on ${layerName(layers, layers[at].id)}`}
          </Button>
        )
      )}
    </div>
  );
}

function Changes({ studio }: { studio: StudioModel }) {
  const { changes, context, editor, layers, pick, setLayerIndex } = studio;
  return (
    <div className="scroll changes">
      {changes.length > 0 && (
        <Button
          kind="tinted"
          size="m"
          className="all"
          onClick={() => void editor.discardAll()}
        >
          <Undo2 size={18} aria-hidden="true" />
          Put everything back
        </Button>
      )}
      {layers.map((layer, index) => {
        const own = changes.filter(({ layerId }) => layerId === layer.id);
        if (own.length === 0) return null;
        return (
          <section key={layer.id} data-list="">
            <h3>{layerName(layers, layer.id)}</h3>
            <ol>
              {own.map((change) => {
                const { before, position } = change;
                const after = viewBinding(change.after, context);
                return (
                  <li key={position}>
                    <button
                      type="button"
                      className="change"
                      title="Show this key"
                      onClick={() => {
                        setLayerIndex(index);
                        pick([position], position);
                      }}
                    >
                      <Cap view={viewBinding(before, context)} />
                      <ArrowRight size={18} aria-label="becomes" />
                      <Cap view={after} film={position} />
                      <span>{sayChange(before, change.after, context)}</span>
                    </button>
                    <Button
                      square
                      aria-label="Put it back"
                      title="Put it back"
                      onClick={() =>
                        before &&
                        editor.write(
                          "putting one key back",
                          new Map([[layer.id, new Map([[position, before]])]]),
                        )
                      }
                    >
                      <Undo2 size={18} aria-hidden="true" />
                    </Button>
                  </li>
                );
              })}
            </ol>
          </section>
        );
      })}
      <Advice studio={studio} />
      <Versions studio={studio} />
    </div>
  );
}

export function FindPanel({
  studio,
  onAsk,
}: {
  studio: StudioModel;
  /** For what is not a key but a wish. */
  onAsk: (wish: string) => void;
}) {
  const { active, goTo, query, runFound, setActive } = studio;
  const shown = visibleResults(studio);
  const places = shown.filter(({ found }) => found.kind === "place").length;
  const text = query.trim();
  return (
    <>
      <header className="head">
        <div>
          <b>{text || "Find"}</b>
          {text && (
            <span>
              {places === 0
                ? "On no key"
                : `On ${places} ${places === 1 ? "key" : "keys"}`}
            </span>
          )}
        </div>
      </header>
      <div
        id="found"
        className="scroll found"
        role="listbox"
        aria-label="Results"
      >
        {shown.map(({ found, index }) => (
          <button
            key={index}
            id={`found-${index}`}
            type="button"
            role="option"
            aria-selected={
              index === active ||
              (shown[0].index === index &&
                !shown.some((entry) => entry.index === active))
            }
            onPointerMove={() => index !== active && setActive(index)}
            onClick={() => runFound(found)}
          >
            {found.kind === "place" ? (
              <>
                <Cap text={found.place.title.split(",")[0]} />
                <span>{found.how}</span>
              </>
            ) : found.kind === "put" ? (
              <>
                <Cap text={found.char} />
                <span>Put it on a key</span>
              </>
            ) : (
              <>
                <span className="do">
                  <CornerDownLeft size={18} aria-hidden="true" />
                </span>
                <span>{found.command.label}</span>
                {found.command.keys && <Kbd>{found.command.keys}</Kbd>}
              </>
            )}
          </button>
        ))}
        {text && (
          <button
            type="button"
            onClick={() => {
              goTo("ask");
              onAsk(text);
            }}
          >
            <span className="do">
              <MessageCircle size={18} aria-hidden="true" />
            </span>
            <span>Ask for “{text}”</span>
          </button>
        )}
      </div>
    </>
  );
}

const LIGHTS: { id: Light; label: string }[] = [
  { id: "auto", label: "System" },
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
];

export function SettingsPanel({
  studio,
  children,
}: {
  studio: StudioModel;
  /** Other keyboards to look at. */
  children?: ReactNode;
}) {
  const {
    catalog,
    computer,
    connection,
    editor,
    light,
    profiles,
    downloadKeymap,
    openKeymap,
    renameProfile,
    setComputer,
    setLight,
    setPlace,
  } = studio;
  const input = useRef<HTMLInputElement>(null);
  const [isSure, setSure] = useState(false);
  const count = Math.min(profileCount(catalog), 8);
  return (
    <>
      <header className="head">
        <div>
          <b>{connection.device?.name ?? "Keyboard"}</b>
          {connection.device?.isDemo && <span>Demo</span>}
        </div>
        <Button kind="tinted" onClick={connection.disconnect}>
          {connection.device?.isDemo ? "Connect mine" : "Disconnect"}
        </Button>
      </header>
      <div className="scroll">
        <section>
          <h3>Computer</h3>
          <Choice
            label="System"
            options={SYSTEMS.map(({ id, name }) => ({ id, label: name }))}
            value={computer.system}
            onChange={(system) => setComputer({ system })}
          />
        </section>
        <section>
          <h3>Language</h3>
          <Choice
            label="Keyboard language"
            options={LANGUAGES.map(({ id, name }) => ({ id, label: name }))}
            value={computer.language}
            onChange={(language) => setComputer({ language })}
          />
        </section>
        <section className="pairs">
          <Button kind="tinted" size="m" onClick={() => setPlace("test")}>
            <Keyboard size={18} aria-hidden="true" />
            Test the keys
          </Button>
          <Button kind="tinted" size="m" onClick={() => setPlace("print")}>
            <Printer size={18} aria-hidden="true" />
            Print layers
          </Button>
          <Button kind="tinted" size="m" onClick={downloadKeymap}>
            <FileDown size={18} aria-hidden="true" />
            Download .keymap
          </Button>
          <Button kind="tinted" size="m" onClick={() => input.current?.click()}>
            <FileUp size={18} aria-hidden="true" />
            Open .keymap
          </Button>
          <input
            ref={input}
            type="file"
            accept=".keymap,.dtsi,.txt"
            hidden
            onChange={(event) => {
              const [file] = event.target.files ?? [];
              event.target.value = "";
              if (file) void openKeymap(file);
            }}
          />
        </section>
        {editor.layouts.length > 1 && (
          <section>
            <h3>Shape</h3>
            <Choice
              label="Shape"
              options={editor.layouts.map(({ name }, index) => ({
                id: String(index),
                label: name,
                disabled: editor.pending.length > 0,
              }))}
              value={String(editor.layoutIndex)}
              onChange={(index) => editor.chooseLayout(Number(index))}
            />
          </section>
        )}
        {count > 0 && (
          <section>
            <h3>Computer names</h3>
            <div className="grid">
              {Array.from({ length: count }, (_, index) => (
                <input
                  key={index}
                  className="tile"
                  data-span="3"
                  value={profiles[index] ?? ""}
                  maxLength={12}
                  placeholder={`Computer ${index + 1}`}
                  aria-label={`Name of computer ${index + 1}`}
                  onChange={(event) => renameProfile(index, event.target.value)}
                />
              ))}
            </div>
          </section>
        )}
        <section>
          <h3>Theme</h3>
          <Choice<Light>
            label="Theme"
            options={LIGHTS}
            value={light}
            onChange={setLight}
          />
        </section>
        {children}
        <section className="stack">
          {isSure ? (
            <>
              <p>
                This erases what is saved on the keyboard. A copy stays under
                Changes.
              </p>
              <Button
                kind="fill"
                size="m"
                onClick={() => {
                  setSure(false);
                  void editor.resetKeyboard();
                }}
              >
                Bring back the original keymap
              </Button>
              <Button kind="tinted" size="m" onClick={() => setSure(false)}>
                Keep mine
              </Button>
            </>
          ) : (
            <Button kind="tinted" size="m" onClick={() => setSure(true)}>
              Bring back the original keymap
            </Button>
          )}
        </section>
        <p className="credit">Controls after Lab UI by Labpics.</p>
      </div>
    </>
  );
}
