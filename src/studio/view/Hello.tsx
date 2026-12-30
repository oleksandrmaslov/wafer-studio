// Modified by Oleksandr Maslov for Wafer Studio, 2026.
// Based on ZMK Studio, licensed under Apache-2.0.
// SPDX-License-Identifier: Apache-2.0

import type { RpcTransport } from "@zmkfirmware/zmk-studio-ts-client/transport/index";
import { UserCancelledError } from "@zmkfirmware/zmk-studio-ts-client/transport/errors";
import {
  ArrowRight,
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
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { AvailableDevice } from "../../tauri/index";
import { Logo } from "./Mark";
import { Split } from "../light/Split";
import { isPreview, SITE } from "../where";
import { Button } from "./kit";
import { Wall } from "./Wall";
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
  onLayouts: () => void;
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
  onLayouts,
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
        <Logo />
        {!browsing &&
          !isPreview &&
          !transports.some((way) => way.pick_and_connect) && (
            <a
              className="button"
              data-kind="ghost"
              data-size="s"
              href={DOWNLOAD}
            >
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
            {words.small && (
              <p
                key={words.small}
                data-problem={words.isProblem ? "" : undefined}
              >
                {words.small}
              </p>
            )}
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
                            isDisabled: isBusy,
                            onUse: () => open(cable),
                          }
                        : {
                            text: "Needs Chrome, Edge, Firefox or the desktop app",
                            href: DOWNLOAD,
                          })}
                    />
                    <Way
                      isMain={!cable}
                      icon={<Bluetooth size={22} aria-hidden="true" />}
                      title="Connect by Bluetooth"
                      {...(radio
                        ? {
                            isDisabled: isBusy,
                            onUse: () => open(radio),
                          }
                        : { text: "Needs the desktop app", href: DOWNLOAD })}
                    />
                  </>
                ) : isPreview ? (
                  <Way
                    isMain
                    icon={<Usb size={22} aria-hidden="true" />}
                    title="Open Wafer Studio"
                    href={SITE}
                  />
                ) : (
                  <>
                    <Way
                      isMain
                      icon={<Download size={22} aria-hidden="true" />}
                      title="Get the desktop app"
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

      <button
        type="button"
        className="hello-layouts"
        disabled={isBusy}
        onClick={onLayouts}
      >
        How others set up their keyboards
        <ArrowRight aria-hidden="true" />
      </button>

      <div className="wall-head">
        <h2>Demo keyboards</h2>
      </div>
      <Wall
        opening={isConnecting ? demo : undefined}
        isDisabled={isBusy}
        onOpen={(id) => {
          setDemo(id);
          onDemo(id);
        }}
      />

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
}): { big: string; small?: string; isProblem?: boolean } {
  if ((now.isConnecting && !now.isDemo) || now.isOpening) {
    return { big: "Reading your keyboard…" };
  }
  if (now.isPicking) {
    return { big: "Pick your keyboard from the list." };
  }
  if (now.message) {
    return { big: "That did not work.", small: now.message, isProblem: true };
  }
  if (now.found === "looking") {
    return {
      big: "Looking for keyboards…",
      small: "Press any key on yours to wake it.",
    };
  }
  if (now.found === 0) {
    return {
      big: "No keyboard found.",
      small: "Press a key on it, keep it near and look again.",
    };
  }
  if (now.found) {
    return { big: now.found === 1 ? "Is it this one?" : "Which one is it?" };
  }
  return {
    big: "Edit any keyboard that runs ZMK Studio.",
    small: !now.canConnect
      ? isPreview
        ? "This preview can't reach your keyboard. The demo keyboards work."
        : "This browser can't reach a keyboard. Chrome, Edge, Firefox and the desktop app can."
      : now.wentAway
        ? "Nothing was opened."
        : undefined,
  };
}

function explain(cause: unknown): string {
  return cause instanceof Error && cause.message
    ? cause.message
    : "Check the keyboard and try again.";
}

export function Way({
  icon,
  title,
  text,
  href,
  isMain,
  isAway,
  isDisabled,
  onUse,
}: {
  icon: ReactNode;
  title: string;
  /** Only what stands in the way. */
  text?: string;
  href?: string;
  /** The one thing to do next. */
  isMain?: boolean;
  /** Leads to another site. Studio stays open. */
  isAway?: boolean;
  isDisabled?: boolean;
  onUse?: () => void;
}) {
  const body = (
    <>
      {icon}
      <span>
        <strong>{title}</strong>
        {text && <small>{text}</small>}
      </span>
    </>
  );
  const main = isMain ? "" : undefined;
  return href ? (
    <a
      className="hello-way"
      data-main={main}
      href={href}
      target={isPreview || isAway ? "_blank" : undefined}
      rel="noreferrer"
    >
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
      text="And open it in Chrome, Edge or Firefox"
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
    text: "In build.yaml, below your keyboard. On a split one only for the main half, usually the left.",
    line: "snippet: studio-rpc-usb-uart",
  },
  {
    title: "Switch Studio on",
    text: "In build.yaml, one line further.",
    line: "cmake-args: -DCONFIG_ZMK_STUDIO=y",
  },
  {
    title: "Give it an unlock key",
    text: "In your .keymap, on any key.",
    line: "&studio_unlock",
  },
] as const;

function Help() {
  return (
    <section id="hello-help" className="hello-help">
      <h2>Its firmware needs three lines</h2>
      <ol>
        {STEPS.map((step) => (
          <Step key={step.line} {...step} />
        ))}
      </ol>
      <p>
        Then build it, flash it and connect again.{" "}
        <a href={GUIDE} target="_blank" rel="noreferrer">
          ZMK’s guide
        </a>
      </p>
      <p>
        Some cables only charge. On Linux you may have to join the group dialout
        or uucp first.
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
