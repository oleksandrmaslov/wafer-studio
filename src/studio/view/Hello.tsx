// Modified by Oleksandr Maslov for Wafer Studio, 2026.
// Based on ZMK Studio, licensed under Apache-2.0.
// SPDX-License-Identifier: Apache-2.0

import type { RpcTransport } from "@zmkfirmware/zmk-studio-ts-client/transport/index";
import { UserCancelledError } from "@zmkfirmware/zmk-studio-ts-client/transport/errors";
import {
  Bluetooth,
  Check,
  Copy,
  Download,
  Keyboard,
  Link,
  Usb,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
} from "react";
import { BOARDS, drawBoard, type BoardInfo } from "../../boards";
import { BoardPicture } from "../../boards/BoardPicture";
import type { AvailableDevice } from "../../tauri/index";
import { Mark } from "./Top";
import { Film } from "../light/Film";
import { Split } from "../light/Split";
import { isStill } from "../light/motion";
import { Button } from "./kit";
import "./hello.css";

export type TransportFactory = {
  label: string;
  isWireless?: boolean;
  connect?: () => Promise<RpcTransport>;
  pick_and_connect?: {
    list: () => Promise<Array<AvailableDevice>>;
    connect: (device: AvailableDevice) => Promise<RpcTransport>;
  };
};

export interface HelloProps {
  transports: TransportFactory[];
  isConnecting: boolean;
  error?: string;
  onTransport: (transport: RpcTransport) => void;
  onDemo: (boardId: string) => void;
}

const DOWNLOAD = `${import.meta.env.BASE_URL}download.html`;
const GUIDE = "https://zmk.dev/docs/features/studio";

/**
 * Before there is a keyboard. What this is, the ways in, and a wall of
 * keyboards for everybody who has none at hand.
 */
export function Hello({
  transports,
  isConnecting,
  error,
  onTransport,
  onDemo,
}: HelloProps) {
  /** The browser's own list is open. */
  const [asking, setAsking] = useState<string>();
  const [browsing, setBrowsing] = useState<TransportFactory>();
  const [devices, setDevices] = useState<AvailableDevice[]>();
  const [problem, setProblem] = useState<string>();
  /** The browser's list was closed without a choice. */
  const [wentAway, setWentAway] = useState(false);
  const [isHelpOpen, setHelpOpen] = useState(false);
  const [demo, setDemo] = useState<string>();

  const cable = transports.find(({ label }) => label === "USB");
  const radio = transports.find(({ label }) => label === "BLE");
  const isBusy = asking !== undefined || isConnecting;
  const message = problem ?? error;

  const attempt = async (
    label: string,
    connect: () => Promise<RpcTransport> | undefined,
  ) => {
    setProblem(undefined);
    setWentAway(false);
    setAsking(label);
    try {
      const transport = await connect();
      if (transport) onTransport(transport);
    } catch (cause) {
      if (cause instanceof UserCancelledError) setWentAway(true);
      else setProblem(explain(cause));
    } finally {
      setAsking(undefined);
    }
  };

  const look = useCallback(async (transport: TransportFactory) => {
    setProblem(undefined);
    setBrowsing(transport);
    setDevices(undefined);
    try {
      setDevices((await transport.pick_and_connect?.list()) ?? []);
    } catch (cause) {
      setDevices([]);
      setProblem(explain(cause));
    }
  }, []);

  const open = (transport: TransportFactory) => {
    if (transport.pick_and_connect) void look(transport);
    else void attempt(transport.label, () => transport.connect?.());
  };

  const words = say({
    isDemo: demo !== undefined,
    isConnecting,
    isPicking: asking !== undefined && !browsing,
    isOpening: asking !== undefined && browsing !== undefined,
    message,
    found: browsing && (devices?.length ?? "looking"),
    wentAway,
    canConnect: Boolean(cable ?? radio),
  });

  return (
    <section className="hello" aria-label="Start" aria-busy={isBusy}>
      <header className="hello-top">
        <Mark height={20} />
        <span>Wafer Studio</span>
        {!browsing && !transports.some((way) => way.pick_and_connect) && (
          <a className="button" data-kind="ghost" data-size="s" href={DOWNLOAD}>
            Desktop app
          </a>
        )}
      </header>

      <Split
        isBusy={isBusy}
        left={
          <div
            className="hello-say"
            role={words.isProblem ? "alert" : "status"}
          >
            <h1 key={words.big}>{words.big}</h1>
            <p
              key={words.small}
              data-problem={words.isProblem ? "" : undefined}
            >
              {words.small}
            </p>
          </div>
        }
        right={
          <div className="hello-ways">
            {browsing ? (
              <>
                {devices?.map((device) => (
                  <Way
                    key={device.id}
                    icon={<Keyboard size={22} aria-hidden="true" />}
                    title={device.label}
                    text={browsing.label === "BLE" ? "Bluetooth" : "Cable"}
                    isDisabled={isBusy}
                    onUse={() =>
                      void attempt(device.id, () =>
                        browsing.pick_and_connect?.connect(device),
                      )
                    }
                  />
                ))}
                <div className="hello-more">
                  <Button
                    kind="tinted"
                    disabled={!devices || isBusy}
                    onClick={() => void look(browsing)}
                  >
                    Look again
                  </Button>
                  <Button
                    disabled={isBusy}
                    onClick={() => {
                      setBrowsing(undefined);
                      setProblem(undefined);
                    }}
                  >
                    Back
                  </Button>
                  <HelpButton
                    isOpen={isHelpOpen}
                    onUse={() => setHelpOpen(!isHelpOpen)}
                  />
                </div>
              </>
            ) : (
              <>
                {cable ?? radio ? (
                  <>
                    <Way
                      isMain={Boolean(cable)}
                      icon={<Usb size={22} aria-hidden="true" />}
                      title="Connect by cable"
                      {...(cable
                        ? {
                            text: "You pick it from a list",
                            isDisabled: isBusy,
                            onUse: () => open(cable),
                          }
                        : {
                            text: "Needs Chrome, Edge or the desktop app",
                            href: DOWNLOAD,
                          })}
                    />
                    <Way
                      isMain={!cable}
                      icon={<Bluetooth size={22} aria-hidden="true" />}
                      title="Connect by Bluetooth"
                      {...(radio
                        ? {
                            text: "For a keyboard this computer knows",
                            isDisabled: isBusy,
                            onUse: () => open(radio),
                          }
                        : { text: "Needs the desktop app", href: DOWNLOAD })}
                    />
                  </>
                ) : (
                  <>
                    <Way
                      isMain
                      icon={<Download size={22} aria-hidden="true" />}
                      title="Get the desktop app"
                      text="For Windows, macOS and Linux"
                      href={DOWNLOAD}
                    />
                    <CopyAddress />
                  </>
                )}
                <div className="hello-more">
                  <HelpButton
                    isOpen={isHelpOpen}
                    isLoud={wentAway || Boolean(message)}
                    onUse={() => setHelpOpen(!isHelpOpen)}
                  />
                </div>
              </>
            )}
          </div>
        }
      />
      {isHelpOpen && <Help />}

      <div className="wall-head">
        <h2>No keyboard at hand? Open one of these.</h2>
        <p>Look around and change things. Nothing can break.</p>
      </div>
      <ul className="wall">
        {BOARDS.map((board) => (
          <li key={board.id}>
            <WallBoard
              board={board}
              isOpening={demo === board.id && isConnecting}
              isDisabled={isBusy}
              onUse={() => {
                setDemo(board.id);
                onDemo(board.id);
              }}
            />
          </li>
        ))}
      </ul>

      <footer className="hello-end">
        <p>
          An independent editor based on ZMK Studio, not an official ZMK
          project. Demo layouts and keymaps by The ZMK Contributors, MIT.
        </p>
        <a href={GUIDE} target="_blank" rel="noreferrer">
          ZMK Studio
        </a>
        <a
          href="https://github.com/oleksandrmaslov/wafer-studio"
          target="_blank"
          rel="noreferrer"
        >
          Source code
        </a>
      </footer>
    </section>
  );
}

/** What is going on, large, and what to do about it, small. */
function say(now: {
  isDemo: boolean;
  isConnecting: boolean;
  isPicking: boolean;
  isOpening: boolean;
  message?: string;
  found?: number | "looking";
  wentAway: boolean;
  canConnect: boolean;
}): { big: string; small: string; isProblem?: boolean } {
  if ((now.isConnecting && !now.isDemo) || now.isOpening) {
    return {
      big: "Reading your keyboard…",
      small: "This takes a moment.",
    };
  }
  if (now.isPicking) {
    return {
      big: "Pick your keyboard from the list.",
      small: "The browser shows it at the top of the window.",
    };
  }
  if (now.message) {
    return { big: "That did not work.", small: now.message, isProblem: true };
  }
  if (now.found === "looking") {
    return {
      big: "Looking for keyboards…",
      small: "Press any key on yours, so that it wakes up.",
    };
  }
  if (now.found === 0) {
    return {
      big: "No keyboard found.",
      small: "Wake it with a key press, keep it near and look again.",
    };
  }
  if (now.found) {
    return {
      big: now.found === 1 ? "Is it this one?" : "Which one is it?",
      small: "Studio opens it and reads its keys.",
    };
  }
  return {
    big: "Edit any keyboard that runs ZMK Studio.",
    small: !now.canConnect
      ? "This browser can't reach a keyboard. Chrome, Edge and the desktop app can."
      : now.wentAway
        ? "Nothing was opened. If your keyboard was not in the list, see what it needs."
        : "Change what the keys do and save it on the keyboard. Your keymap leaves this computer only if you ask a chatbot.",
  };
}

function explain(cause: unknown): string {
  return cause instanceof Error && cause.message
    ? cause.message
    : "Check the keyboard and try again.";
}

function Way({
  icon,
  title,
  text,
  href,
  isMain,
  isDisabled,
  onUse,
}: {
  icon: ReactNode;
  title: string;
  text: string;
  href?: string;
  /** The one thing to do next. */
  isMain?: boolean;
  isDisabled?: boolean;
  onUse?: () => void;
}) {
  const body = (
    <>
      {icon}
      <span>
        <strong>{title}</strong>
        <small>{text}</small>
      </span>
    </>
  );
  const main = isMain ? "" : undefined;
  return href ? (
    <a className="hello-way" data-main={main} href={href}>
      {body}
    </a>
  ) : (
    <button
      type="button"
      className="hello-way"
      data-main={main}
      disabled={isDisabled}
      onClick={onUse}
    >
      {body}
    </button>
  );
}

/** For a browser that cannot do it: take the address to one that can. */
function CopyAddress() {
  const { isCopied, copy } = useCopy();
  return (
    <Way
      icon={
        isCopied ? (
          <Check size={22} aria-hidden="true" />
        ) : (
          <Link size={22} aria-hidden="true" />
        )
      }
      title={isCopied ? "Address copied" : "Copy this address"}
      text="And open it in Chrome or Edge"
      onUse={() => copy(window.location.href)}
    />
  );
}

function useCopy() {
  const [isCopied, setCopied] = useState(false);
  const timer = useRef<number>();
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = (text: string) => {
    void navigator.clipboard?.writeText(text).then(
      () => {
        setCopied(true);
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setCopied(false), 1800);
      },
      // Not allowed here. The line can be selected by hand.
      () => undefined,
    );
  };
  return { isCopied, copy };
}

function HelpButton({
  isOpen,
  isLoud,
  onUse,
}: {
  isOpen: boolean;
  isLoud?: boolean;
  onUse: () => void;
}) {
  return (
    <Button
      kind={isLoud || isOpen ? "tinted" : "ghost"}
      aria-expanded={isOpen}
      aria-controls="hello-help"
      onClick={onUse}
    >
      My keyboard does not show up
    </Button>
  );
}

/** From docs/docs/features/studio.md of ZMK. */
const STEPS = [
  {
    title: "Let it talk over the cable",
    text: "In build.yaml, below your keyboard. If it is a split one, only below the main half, most often the left.",
    line: "snippet: studio-rpc-usb-uart",
  },
  {
    title: "Switch Studio on",
    text: "In the same place, one line further. In a .conf file it is CONFIG_ZMK_STUDIO=y.",
    line: "cmake-args: -DCONFIG_ZMK_STUDIO=y",
  },
  {
    title: "Give it an unlock key",
    text: "In your .keymap, on any key you can spare. You press it to let Studio in, so no website can do it without you.",
    line: "&studio_unlock",
  },
] as const;

function Help() {
  return (
    <section id="hello-help" className="hello-help">
      <h2>Its firmware needs three lines.</h2>
      <ol>
        {STEPS.map((step) => (
          <Step key={step.line} {...step} />
        ))}
      </ol>
      <p>
        Then build it, put it on the keyboard and connect again.{" "}
        <a href={GUIDE} target="_blank" rel="noreferrer">
          The whole guide
        </a>
      </p>
      <p>
        Has it all and still does not show up? Some cables only charge. On Linux
        you may have to join the group dialout or uucp first.
      </p>
    </section>
  );
}

function Step({
  title,
  text,
  line,
}: {
  title: string;
  text: string;
  line: string;
}) {
  const { isCopied, copy } = useCopy();
  return (
    <li>
      <h3>{title}</h3>
      <p>{text}</p>
      <div className="hello-line">
        <code>{line}</code>
        <Button
          square
          aria-label={`Copy ${line}`}
          title={isCopied ? "Copied" : "Copy"}
          onClick={() => copy(line)}
        >
          {isCopied ? (
            <Check size={18} aria-hidden="true" />
          ) : (
            <Copy size={18} aria-hidden="true" />
          )}
        </Button>
        <span className="hidden" role="status">
          {isCopied ? "Copied" : ""}
        </span>
      </div>
    </li>
  );
}

/**
 * One keyboard on the wall. All of them have the same scale, so a large one is
 * large. Point at it and the film runs into its keys from where you came in.
 */
function WallBoard({
  board,
  isOpening,
  isDisabled,
  onUse,
}: {
  board: BoardInfo;
  isOpening: boolean;
  isDisabled: boolean;
  onUse: () => void;
}) {
  const [light, setLight] = useState<"off" | "on" | "fading">("off");
  const [from, setFrom] = useState({ x: "50%", y: "50%" });
  const { keys, name, note } = board;
  const { box, mask } = useMemo(() => {
    const drawing = drawBoard(keys);
    const { x, y, width, height } = drawing.box;
    const picture = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${width} ${height}"><path d="${drawing.keys.map(({ path }) => path).join("")}"/></svg>`;
    return {
      box: drawing.box,
      mask: `url("data:image/svg+xml,${encodeURIComponent(picture)}")`,
    };
  }, [keys]);

  const enter = (event: PointerEvent<HTMLElement>) => {
    const picture = event.currentTarget
      .querySelector(".wall-picture")
      ?.getBoundingClientRect();
    if (picture) {
      setFrom({
        x: `${event.clientX - picture.left}px`,
        y: `${event.clientY - picture.top}px`,
      });
    }
    setLight("on");
  };
  const leave = () => setLight(isStill() ? "off" : "fading");
  const isLit = isOpening || light === "on";

  return (
    <button
      type="button"
      className="wall-board"
      disabled={isDisabled}
      onClick={onUse}
      onPointerEnter={enter}
      onPointerLeave={leave}
      onFocus={() => setLight("on")}
      onBlur={leave}
      style={
        {
          "--w": box.width / 100,
          "--h": box.height / 100,
          "--from-x": from.x,
          "--from-y": from.y,
        } as CSSProperties
      }
    >
      <span className="wall-picture">
        <BoardPicture keys={keys} />
        <span
          className="wall-light"
          data-lit={isLit ? "" : undefined}
          style={{ maskImage: mask, WebkitMaskImage: mask }}
          onTransitionEnd={() =>
            setLight((now) => (now === "fading" ? "off" : now))
          }
        >
          {(isLit || light === "fading") && <Film free />}
        </span>
      </span>
      <strong>{name}</strong>
      <small>
        {keys.length} keys. {note}
      </small>
    </button>
  );
}
