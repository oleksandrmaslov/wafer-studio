// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { Keyboard } from "lucide-react";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { film } from "../light/engine";
import { installSprings, trackOrigin } from "../light/motion";
import { LicenseNoticeModal } from "../../misc/LicenseNoticeModal";
import { layerName, viewIntent } from "../model/view";
import { useStudio } from "../useStudio";
import { Board } from "./Board";
import { Boards } from "./Boards";
import { Hello, type TransportFactory } from "./Hello";
import { Menu, Tips } from "./kit";
import { keyActions, layerActions } from "./actions";
import { KeyPanel } from "./KeyPanel";
import { FindPanel, LayerPanel, SettingsPanel } from "./LayerPanel";
import { Layers } from "./Layers";
import { Cap } from "./parts";
import { Locked } from "./Locked";
import { fitShape } from "./shape";
import { SheetPanel, SheetStage, useSheet } from "./Sheet";
import { Scrollbars } from "./Scrollbars";
import { Snackbar } from "./Snackbar";
import { TestPanel } from "./TestPanel";
import { Top } from "./Top";
import { AskPanel } from "../assistant/AskPanel";
import { Island } from "../assistant/Island";
import { useAssistant } from "../assistant/useAssistant";
import { useLinks } from "../assistant/useLinks";
import { Gallery } from "../gallery/Gallery";
import { useGallery } from "../gallery/useGallery";
import { CodeView } from "../code/CodeView";
import { Workshop } from "../workshop/Workshop";
import "./kit.css";
import "./view.css";

/** The logos of all sponsors are only needed by who opens it. */
const AboutModal = lazy(() =>
  import("../../AboutModal").then((module) => ({ default: module.AboutModal })),
);

interface KeyRequest {
  positions: number[];
  onChange: (positions: number[]) => void;
  label: string;
}

/**
 * Studio: the keyboard on its own, its layers above it, and one panel that
 * knows all about what is chosen. Works with every keyboard that runs ZMK
 * Studio, whatever its shape and whatever its firmware can do.
 */
export default function View({
  transports,
}: {
  transports: TransportFactory[];
}) {
  const studio = useStudio();
  const {
    bench,
    boardKeys,
    boardLayer,
    boardProps,
    carried,
    connection,
    context,
    goTo,
    isOffline,
    isPrinting,
    isReady,
    layers,
    listening,
    onPick,
    openDemo,
    order,
    pick,
    placing,
    primary,
    reading,
    room,
    setRoom,
    setSaid,
    setTarget,
    swap,
    testing,
  } = studio;
  const sheet = useSheet();
  const assistant = useAssistant(studio);
  const links = useLinks(studio, assistant.run);
  const { use } = useGallery(studio, assistant);
  const [menu, setMenu] = useState<{
    on: "key" | "layer";
    x: number;
    y: number;
  }>();
  /** A combo is chosen on the keyboard itself. */
  const [picking, setPicking] = useState<KeyRequest>();

  useEffect(() => {
    installSprings();
    const stop = trackOrigin();
    return stop;
  }, []);
  useEffect(() => film.open(boardLayer), [boardLayer]);

  // Hold stays open while you go from key to key, and closes with the last one.
  useEffect(() => {
    if (primary === undefined) setTarget("tap");
  }, [primary, setTarget]);

  const shape = useMemo(() => fitShape(studio.shape), [studio.shape]);
  const isKey = bench === "key" && primary !== undefined;
  const openRoom =
    bench === "changes" ? "changes" : room === "changes" ? "layer" : room;

  /** A layer comes out of the key that opens it. */
  const source = useCallback(() => {
    const step = reading.paths[boardLayer]?.at(-1);
    const box =
      step &&
      document
        .querySelector(`.board [data-key="${step.position}"]`)
        ?.getBoundingClientRect();
    return box
      ? { x: box.left + box.width / 2, y: box.top + box.height / 2 }
      : undefined;
  }, [boardLayer, reading.paths]);
  const [lastLayer, setLastLayer] = useState(boardLayer);
  const isTurning = lastLayer !== boardLayer;
  useEffect(() => setLastLayer(boardLayer), [boardLayer]);

  if (studio.gallery && !connection.isConnecting) {
    const name = connection.device?.name ?? "your keyboard";
    return (
      <div className="v-lab">
        <Gallery
          keyboard={
            isReady ? { name, count: studio.shape.keys.length } : undefined
          }
          start={studio.gallery.by}
          onOpened={(by) => studio.setGallery({ by })}
          onClose={() => studio.setGallery(undefined)}
          onUse={use}
        />
        <Scrollbars />
        <Tips />
      </div>
    );
  }
  if (isOffline) {
    return (
      <div className="v-lab">
        <Hello
          transports={transports}
          isConnecting={connection.isConnecting}
          error={connection.error}
          onTransport={(transport) => connection.connect(transport)}
          onDemo={openDemo}
          onLayouts={() => studio.setGallery({})}
        />
        <Scrollbars />
        <Tips />
      </div>
    );
  }

  return (
    <div className="v-lab">
      <Top studio={studio} onAsk={(wish) => void assistant.ask(wish)} />
      <main
        data-preview={studio.preview ? "" : undefined}
        onContextMenu={(event) => {
          const key = (event.target as Element).closest<HTMLElement>(
            "[data-key]",
          );
          if (!key || !isReady || placing || listening || picking || testing) {
            return;
          }
          event.preventDefault();
          const position = Number(key.dataset.key);
          if (!studio.selected.has(position)) pick([position], position);
          setMenu({ on: "key", x: event.clientX, y: event.clientY });
        }}
      >
        {isReady && !isPrinting && (
          <Layers
            studio={studio}
            onMenu={(x, y) => setMenu({ on: "layer", x, y })}
          />
        )}
        {isPrinting ? (
          <SheetStage studio={studio} state={sheet} />
        ) : (
          <Board
            shape={shape}
            keys={boardKeys}
            label={
              layers[boardLayer]
                ? `Layer ${layerName(layers, layers[boardLayer].id)}`
                : "Keyboard"
            }
            {...boardProps}
            isPreview={Boolean(studio.preview)}
            isBefore={studio.preview?.isBefore}
            source={isTurning ? source : undefined}
            {...(picking && {
              selected: new Set(picking.positions),
              changed: undefined,
              searching: false,
            })}
            placing={Boolean(placing)}
            still={listening === "all"}
            tabStop={primary ?? order[0]}
            onPick={
              !isReady || testing
                ? undefined
                : picking
                  ? (position) =>
                      picking.onChange(
                        picking.positions.includes(position)
                          ? picking.positions.filter((key) => key !== position)
                          : [...picking.positions, position],
                      )
                  : onPick
            }
            onArea={
              picking
                ? (positions) => picking.onChange(positions)
                : (positions) => !testing && pick(positions, positions[0])
            }
            onSwap={
              placing || listening || picking || testing ? undefined : swap
            }
            onEmpty={() => {
              if (!placing && !listening && !picking && bench === "key") {
                goTo("ready");
              }
            }}
          />
        )}
        {isReady && !isPrinting && !testing && studio.isCodeOpen && (
          <CodeView studio={studio} assistant={assistant} />
        )}
        <div className="snack-place">
          <Snackbar studio={studio} picking={picking?.label} />
          {isReady && !isPrinting && !testing && (
            <Island
              studio={studio}
              assistant={assistant}
              onAsk={() => goTo("ask")}
            />
          )}
        </div>
      </main>
      <aside className="dock" aria-label="Panel">
        {connection.locked ? (
          <Locked studio={studio} />
        ) : !isReady ? null : testing ? (
          <TestPanel studio={studio} />
        ) : isPrinting ? (
          <SheetPanel studio={studio} state={sheet} />
        ) : isKey ? (
          <KeyPanel studio={studio} onPickKeys={setPicking} />
        ) : bench === "find" ? (
          <FindPanel
            studio={studio}
            onAsk={(wish) => void assistant.ask(wish)}
          />
        ) : bench === "ask" ? (
          <AskPanel
            studio={studio}
            assistant={assistant}
            links={links}
            onBuilt={() => {
              goTo("ready");
              setRoom("firmware");
            }}
          />
        ) : bench === "keyboard" ? (
          <SettingsPanel studio={studio}>
            {studio.boardId && (
              <section>
                <h3>Demo keyboards</h3>
                <Boards current={studio.boardId} onChoose={openDemo} />
              </section>
            )}
          </SettingsPanel>
        ) : (
          <LayerPanel
            studio={studio}
            room={openRoom}
            onRoom={(next) => {
              setSaid(undefined);
              goTo(next === "changes" ? "changes" : "ready");
              setRoom(next);
            }}
            onPeek={studio.setPeekId}
          >
            <Workshop
              key={assistant.builtCount}
              studio={studio}
              onPickKeys={setPicking}
            />
          </LayerPanel>
        )}
      </aside>
      {menu && (
        <Menu
          key={`${menu.x} ${menu.y}`}
          label={menu.on === "key" ? "This key" : "This layer"}
          actions={
            menu.on === "key"
              ? [
                  {
                    id: "listen",
                    label: "Press a key",
                    icon: <Keyboard size={18} aria-hidden="true" />,
                    keys: "Enter",
                    onUse: () => studio.setListening("one"),
                  },
                  ...keyActions(studio),
                ]
              : layerActions(studio)
          }
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(undefined)}
        />
      )}
      <Scrollbars />
      <Tips />
      {studio.about && (
        <Suspense fallback={null}>
          <AboutModal open onClose={() => studio.setAbout(false)} />
        </Suspense>
      )}
      <LicenseNoticeModal
        open={studio.notices}
        onClose={() => studio.setNotices(false)}
      />
      {carried && (
        <div className="carried" style={{ left: carried.x, top: carried.y }}>
          <Cap view={viewIntent(carried.intent, context)} film={0} />
        </div>
      )}
    </div>
  );
}
