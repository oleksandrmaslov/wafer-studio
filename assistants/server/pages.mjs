// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/*
 * The windows of Wafer Studio that listen, and the questions they have not
 * answered yet. How the messages travel is not decided here: Server-Sent Events
 * and POST on this computer, a WebSocket through the relay.
 *
 * To a page:   welcome { page }  turn { yours }  clients { names }
 *              call { call, name, input }  cancel { call }  neighbour { port }
 *              beat {}
 * From a page: { keyboard, since }  { got: call }  { call, result }
 */

/** For somebody who has never set this up. The model reads it and says it. */
export const NOBODY = `Wafer Studio is not connected to this chat. Ask the person to:
1. Open Wafer Studio: https://oleksandrmaslov.github.io/wafer-studio/ in Chrome, Edge or Firefox, or the desktop app.
2. Connect the keyboard there.
3. Open Ask, pick this app under "The app you chat in", and press "Let it in".
Then try again. Nothing has to be restarted.`;
const ASLEEP =
  "Wafer Studio is open but does not answer. Ask the person to bring its window to the front, then try again.";
const GONE =
  "Wafer Studio was closed or reloaded before it answered. When it is open again, read the keyboard and go on from there.";
const SLOW =
  "Wafer Studio took too long, so this was stopped. Ask the person to look at its window, then try again.";

/** A page says at once that it got a question. */
const ACK_MS = 6_000;
/** Less than the minute after which chats give up on a tool themselves. */
const ANSWER_MS = 45_000;
const MOST_PAGES = 8;
const MOST_TEXT = 200_000;

const isObject = (value) =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const sorry = (text) => ({ text, isError: true });

/**
 * `grace`: how long a question waits for a page, in milliseconds. Studio looks
 * for new assistants every few seconds, so the first question may come too soon.
 */
export function createPages({ grace = 0 } = {}) {
  const pages = new Set();
  const calls = new Map();
  let waiting = [];
  let names = [];
  let count = 0;

  const ready = () => [...pages].filter((page) => page.since !== undefined);
  /** The window that was opened last has the word. */
  const active = () =>
    ready().reduce((a, b) => (a && a.since > b.since ? a : b), undefined);

  function deal() {
    const first = active();
    for (const page of ready()) {
      const yours = page === first;
      if (page.yours === yours) continue;
      page.yours = yours;
      page.send({ type: "turn", yours });
    }
    if (first) {
      for (const go of waiting) go();
      waiting = [];
    }
  }

  /** `known` is what a page said before the relay went to sleep. */
  function join(send, known) {
    const page = { send, ...known };
    if (pages.size >= MOST_PAGES) leave(pages.values().next().value);
    pages.add(page);
    if (known?.names) names = known.names;
    return page;
  }

  function leave(page) {
    if (!pages.delete(page)) return;
    page.end?.();
    for (const call of calls.values()) {
      if (call.page === page) call.finish(sorry(GONE));
    }
    deal();
  }

  /** What a page says. Strangers get no reply, there is nothing to learn. */
  function heard(page, message) {
    if (!isObject(message) || !pages.has(page)) return;
    if (
      typeof message.keyboard === "string" &&
      Number.isFinite(message.since)
    ) {
      const isNew = page.since === undefined;
      page.keyboard = message.keyboard.slice(0, 80);
      page.since = message.since;
      if (isNew) page.send({ type: "clients", names });
      deal();
      return;
    }
    const call = calls.get(message.got ?? message.call);
    if (call?.page !== page) return;
    if (message.got !== undefined) call.isHeard = true;
    else call.finish(clean(message.result));
  }

  async function call(name, input, { signal } = {}) {
    if (!active() && grace) {
      await new Promise((resolve) => {
        waiting.push(resolve);
        setTimeout(resolve, grace);
        signal?.addEventListener("abort", resolve, { once: true });
      });
    }
    const page = active();
    if (!page) return sorry(NOBODY);
    const id = `${++count}`;
    const { promise, resolve } = later();
    const stop = (answer) => () => {
      page.send({ type: "cancel", call: id });
      call.finish(answer);
    };
    const call = {
      page,
      isHeard: false,
      finish(answer) {
        clearTimeout(asleep);
        clearTimeout(slow);
        signal?.removeEventListener("abort", cancel);
        calls.delete(id);
        resolve(answer);
      },
    };
    const asleep = setTimeout(
      () => call.isHeard || stop(sorry(ASLEEP))(),
      ACK_MS,
    );
    const slow = setTimeout(stop(sorry(SLOW)), ANSWER_MS);
    const cancel = stop(sorry("Stopped."));
    calls.set(id, call);
    signal?.addEventListener("abort", cancel, { once: true });
    page.send({ type: "call", call: id, name, input });
    if (signal?.aborted) cancel();

    const answer = await promise;
    const open = ready().length;
    if (open > 1 && !answer.isError) {
      const which = page.keyboard ? `, with ${page.keyboard}` : "";
      answer.text += `\n\nWafer Studio is open in ${open} windows. This is about the one that was opened last${which}.`;
    }
    return answer;
  }

  /** Who talks through this server, for the settings of Studio. */
  function meet(name) {
    if (!name || names.includes(name)) return false;
    names = [...names, name].slice(-6);
    tell({ type: "clients", names });
    return true;
  }

  function tell(message) {
    for (const page of ready()) page.send(message);
  }

  return {
    join,
    leave,
    heard,
    call,
    meet,
    tell,
    get names() {
      return names;
    },
    all: () => [...pages],
  };
}

/** A page is no stranger, but what it sends still ends up in a chat. */
function clean(result) {
  if (!isObject(result)) return sorry("Wafer Studio gave no answer.");
  return {
    text: String(result.text ?? "").slice(0, MOST_TEXT),
    ...(isObject(result.board) && { board: result.board }),
    ...(result.isError === true && { isError: true }),
  };
}

function later() {
  let resolve;
  const promise = new Promise((done) => (resolve = done));
  return { promise, resolve };
}
