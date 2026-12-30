// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/*
 * Studio's controls. Their sizes, colours and states follow Lab UI by Labpics
 * (code MIT, Figma file CC BY 4.0). See kit.css for the numbers.
 */

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
} from "react";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  /** Fill is the one thing to do next, tinted is another way, ghost is around. */
  kind?: "fill" | "tinted" | "ghost";
  size?: "s" | "m";
  /** A sign without words. Needs an aria-label. */
  square?: boolean;
};

export function Button({
  kind = "ghost",
  size = "s",
  square,
  className,
  ...rest
}: ButtonProps) {
  return (
    <button
      type="button"
      className={className ? `button ${className}` : "button"}
      data-kind={kind}
      data-size={size}
      data-square={square ? "" : undefined}
      {...rest}
    />
  );
}

/** A key you can press right now, on the keyboard you type on. */
export function Kbd({ children }: { children: ReactNode }) {
  return <kbd>{children}</kbd>;
}

export interface Action {
  id: string;
  label: string;
  icon: ReactNode;
  /** In a menu there is room for the whole of it. */
  long?: string;
  /** The longer explanation. */
  title?: string;
  keys?: string;
  isOn?: boolean;
  isDanger?: boolean;
  disabled?: boolean;
  onUse: () => void;
}

/** The same actions as under the panel, at the pointer. */
export function Menu({
  label,
  actions,
  x,
  y,
  onClose,
}: {
  label: string;
  actions: Action[];
  x: number;
  y: number;
  onClose: () => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useLayoutEffect(() => {
    const element = menu.current;
    if (!element) return;
    const before = document.activeElement;
    element.showPopover();
    const { offsetWidth, offsetHeight } = element;
    const left = Math.min(x, window.innerWidth - offsetWidth - 8);
    const fits = y + offsetHeight + 8 < window.innerHeight;
    element.style.left = `${left}px`;
    element.style.top = `${fits ? y : Math.max(8, y - offsetHeight)}px`;
    element.style.transformOrigin = `${x - left}px ${fits ? "0" : "100%"}`;
    element.querySelector<HTMLElement>("button:not(:disabled)")?.focus();
    const onToggle = (event: Event) => {
      if ((event as ToggleEvent).newState === "closed") close.current();
    };
    element.addEventListener("toggle", onToggle);
    return () => {
      element.removeEventListener("toggle", onToggle);
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, [x, y]);

  const onKeyDown = (event: KeyboardEvent) => {
    event.stopPropagation();
    if (event.key === "Tab") {
      event.preventDefault();
      close.current();
      return;
    }
    const items = [
      ...(menu.current?.querySelectorAll<HTMLElement>(
        "button:not(:disabled)",
      ) ?? []),
    ];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const to = {
      ArrowDown: (at + 1) % items.length,
      ArrowUp: (at - 1 + items.length) % items.length,
      Home: 0,
      End: items.length - 1,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    items[to]?.focus();
  };

  return (
    <div
      ref={menu}
      className="menu"
      // React 18 does not know the attribute yet, but passes it on.
      {...{ popover: "auto" }}
      role="menu"
      aria-label={label}
      onKeyDown={onKeyDown}
      onContextMenu={(event) => event.preventDefault()}
    >
      {actions.map(
        ({ id, label: name, long, icon, keys, isDanger, disabled, onUse }) => (
          <button
            key={id}
            type="button"
            role="menuitem"
            data-danger={isDanger ? "" : undefined}
            disabled={disabled}
            onPointerEnter={(event) => event.currentTarget.focus()}
            onClick={() => {
              onClose();
              onUse();
            }}
          >
            {icon}
            <span>{long ?? name}</span>
            {keys && <Kbd>{keys}</Kbd>}
          </button>
        ),
      )}
    </div>
  );
}

const WAIT = 500;

/** What already stands there is not said again. */
const isWritten = (element: HTMLElement, text: string) => {
  const plain = (words: string) =>
    ` ${words.replace(/\s+/g, " ").trim().toLocaleLowerCase()} `;
  return plain(element.innerText).includes(plain(text));
};

/**
 * Turns every title inside the app into a readable tip. The first one waits,
 * the next ones come at once while you look around. A tip for a key stands under
 * the keyboard, so that it never lies on another key.
 */
export function Tips() {
  const [tip, setTip] = useState<{ text: string; box: DOMRect }>();
  const bubble = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let owner: HTMLElement | undefined;
    let timer: number | undefined;
    let closedAt = 0;
    let isShown = false;

    const leave = () => {
      window.clearTimeout(timer);
      if (owner) {
        // React may have written a new title in the meantime.
        if (!owner.title && owner.dataset.tip) owner.title = owner.dataset.tip;
        delete owner.dataset.tip;
      }
      owner = undefined;
      if (isShown) closedAt = performance.now();
      isShown = false;
      setTip(undefined);
    };
    const over = (event: PointerEvent) => {
      if (event.pointerType !== "touch") look(event.target as Element);
    };
    // With the keyboard they come as well, or half of the people never see them.
    const focus = (event: FocusEvent) => {
      const target = event.target as Element;
      if (target.matches?.(":focus-visible")) look(target);
    };
    const look = (target: Element) => {
      const next =
        target.closest?.<HTMLElement>(".v-lab [title], .v-lab [data-tip]") ??
        undefined;
      if (next === owner) return;
      leave();
      if (!next) return;
      owner = next;
      const text = next.title;
      next.dataset.tip = text;
      next.title = "";
      if (!text || next.matches(".cap") || isWritten(next, text)) return;
      const show = () => {
        isShown = true;
        const lies = next.closest(".board") ?? next;
        setTip({ text, box: lies.getBoundingClientRect() });
      };
      if (performance.now() - closedAt < 200) show();
      else timer = window.setTimeout(show, WAIT);
    };
    document.addEventListener("pointerover", over);
    document.addEventListener("focusin", focus);
    document.addEventListener("focusout", leave);
    document.addEventListener("pointerdown", leave, true);
    document.addEventListener("keydown", leave, true);
    document.addEventListener("scroll", leave, true);
    return () => {
      leave();
      document.removeEventListener("pointerover", over);
      document.removeEventListener("focusin", focus);
      document.removeEventListener("focusout", leave);
      document.removeEventListener("pointerdown", leave, true);
      document.removeEventListener("keydown", leave, true);
      document.removeEventListener("scroll", leave, true);
    };
  }, []);

  useLayoutEffect(() => {
    const element = bubble.current;
    if (!element || !tip) return;
    const { box } = tip;
    const { offsetWidth, offsetHeight } = element;
    const left = box.left + box.width / 2 - offsetWidth / 2;
    const isBelow = box.bottom + 8 + offsetHeight < window.innerHeight - 8;
    element.style.left = `${Math.max(8, Math.min(left, window.innerWidth - offsetWidth - 8))}px`;
    element.style.top = `${isBelow ? box.bottom + 8 : box.top - 8 - offsetHeight}px`;
  }, [tip]);

  if (!tip) return null;
  return (
    <div ref={bubble} className="tip" aria-hidden="true">
      {tip.text}
    </div>
  );
}
