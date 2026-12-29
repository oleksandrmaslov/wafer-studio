// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { Check, ChevronDown, Copy } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Button } from "../view/kit";

/** A part of a form: what it is about, and quietly what ZMK calls it. */
export function Part({
  title,
  zmk,
  children,
}: {
  title: string;
  zmk?: string;
  children: ReactNode;
}) {
  return (
    <section className="w-part" aria-label={title}>
      <h4>
        {title}
        {zmk && <small>{zmk}</small>}
      </h4>
      {children}
    </section>
  );
}

/** A time. Drag it for a feeling, type it for a number. */
export function Ms({
  label,
  zmk,
  value,
  min = 0,
  max,
  step = 5,
  onChange,
}: {
  label: string;
  zmk?: string;
  value: number;
  min?: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
}) {
  const id = useId();
  const [text, setText] = useState(String(value));
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (document.activeElement !== field.current) setText(String(value));
  }, [value]);
  const at = Math.max(0, Math.min(1, (value - min) / (max - min)));
  return (
    <div className="w-ms">
      <label htmlFor={id}>
        {label}
        {zmk && <small>{zmk}</small>}
      </label>
      <span className="w-number">
        <input
          ref={field}
          id={id}
          inputMode="numeric"
          value={text}
          size={4}
          maxLength={5}
          onChange={({ target }) => {
            const next = target.value.replace(/\D/g, "");
            setText(next);
            if (next !== "") onChange(Math.min(60000, Number(next)));
          }}
          onBlur={() => setText(String(value))}
        />
        ms
      </span>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ "--at": at } as CSSProperties}
        onChange={({ target }) => onChange(Number(target.value))}
      />
    </div>
  );
}

/** On or off, with what it means. Its own settings open under it. */
export function Switch({
  label,
  text,
  zmk,
  isOn,
  onChange,
  children,
}: {
  label: string;
  text?: string;
  zmk?: string;
  isOn: boolean;
  onChange: (isOn: boolean) => void;
  children?: ReactNode;
}) {
  return (
    <div className="w-switch">
      <button
        type="button"
        role="switch"
        aria-checked={isOn}
        onClick={() => onChange(!isOn)}
      >
        <span>
          {label}
          {text && <small>{text}</small>}
          {zmk && <small className="w-zmk">{zmk}</small>}
        </span>
        <i aria-hidden="true" />
      </button>
      {isOn && children}
    </div>
  );
}

/** One of a few, in one line. */
export function Few<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { id: T; label: string }[];
  value: T | undefined;
  onChange: (id: T) => void;
}) {
  return (
    <div className="w-few" role="radiogroup" aria-label={label}>
      {options.map(({ id, label: name }, index) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={id === value}
          tabIndex={
            id === value || (value === undefined && index === 0) ? 0 : -1
          }
          onClick={() => onChange(id)}
          onKeyDown={(event) => {
            const step = {
              ArrowRight: 1,
              ArrowDown: 1,
              ArrowLeft: -1,
              ArrowUp: -1,
            }[event.key];
            if (!step) return;
            event.preventDefault();
            const to = (index + step + options.length) % options.length;
            onChange(options[to].id);
            const group = event.currentTarget.parentElement;
            (group?.children[to] as HTMLElement | undefined)?.focus();
          }}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

/** Several of a few, or one of them when `isOne` is set. */
export function Chips<T extends string | number>({
  label,
  options,
  chosen,
  onToggle,
}: {
  label: string;
  options: readonly { id: T; label: string; disabled?: boolean }[];
  chosen: readonly T[];
  onToggle: (id: T) => void;
}) {
  return (
    <div className="w-chips" role="group" aria-label={label}>
      {options.map(({ id, label: name, disabled }) => (
        <button
          key={id}
          type="button"
          className="chip"
          aria-pressed={chosen.includes(id)}
          disabled={disabled}
          onClick={() => onToggle(id)}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

/** The things most people never need. They are there, but do not get in the way. */
export function More({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  const [isOpen, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="w-more" data-open={isOpen ? "" : undefined}>
      <div>
        <button
          type="button"
          aria-expanded={isOpen}
          aria-controls={id}
          onClick={() => setOpen(!isOpen)}
        >
          <ChevronDown size={18} aria-hidden="true" />
          {title}
        </button>
        {action}
      </div>
      {isOpen && (
        <div id={id} className="w-more-in">
          {children}
        </div>
      )}
    </div>
  );
}

/** Copies, and says so on the button itself. */
export function CopyButton({
  text,
  label,
  kind = "tinted",
  isBig,
  onCopied,
}: {
  text: string;
  label: string;
  kind?: "fill" | "tinted" | "ghost";
  isBig?: boolean;
  onCopied?: () => void;
}) {
  const [state, setState] = useState<"done" | "failed">();
  const timer = useRef<number>();
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const say = (next: "done" | "failed") => {
    setState(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState(undefined), 2400);
  };
  return (
    <Button
      kind={kind}
      size={isBig ? "m" : "s"}
      className="w-copy"
      onClick={() => {
        void copy(text).then((ok) => {
          say(ok ? "done" : "failed");
          if (ok) onCopied?.();
        });
      }}
    >
      {state === "done" ? (
        <Check size={isBig ? 20 : 16} aria-hidden="true" />
      ) : (
        <Copy size={isBig ? 20 : 16} aria-hidden="true" />
      )}
      <span aria-live="polite">
        {state === "done"
          ? "Copied"
          : state === "failed"
            ? "Select it and copy"
            : label}
      </span>
    </Button>
  );
}

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Not allowed in some frames. The old way still works there.
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}

/** Code to read. ZMK's words stay quiet, the person's own stand out. */
export function Code({ text }: { text: string }) {
  return (
    <pre className="w-code" tabIndex={0}>
      {text
        .split(/(\/\*[\s\S]*?\*\/|"[^"\n]*"|&\w+|\b\d+\b)/)
        .map((part, index) =>
          index % 2 === 0 ? (
            part
          ) : (
            <span
              key={index}
              data-is={
                part.startsWith("/*")
                  ? "comment"
                  : part.startsWith('"')
                    ? "text"
                    : part.startsWith("&")
                      ? "ref"
                      : "number"
              }
            >
              {part}
            </span>
          ),
        )}
    </pre>
  );
}
