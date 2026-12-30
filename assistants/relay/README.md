# The relay

A chat on the web cannot reach a page in your browser, and the page cannot reach the
chat. Both can reach this: a small [Cloudflare](https://developers.cloudflare.com/workers/)
Worker that passes messages between them.

## Put it online

You need a Cloudflare account. The free plan is enough.

```sh
cd assistants/relay
npx wrangler login
npx wrangler deploy
```

The last command prints the address, like `https://wafer-relay.YOUR-NAME.workers.dev`.
Tell Studio about it when you build it:

```sh
VITE_WAFER_RELAY=https://wafer-relay.YOUR-NAME.workers.dev npm run build
```

Now **Ask** in Studio also lists the chats on the web, and each has **Make an address**.
What to do with it is in the [README one folder up](../README.md#on-the-web).

- The desktop app also has to be allowed to talk to it: add the address, with `wss://`
  in front, to `connect-src` in `src-tauri/tauri.conf.json`.
- If your Studio does not run at `oleksandrmaslov.github.io`, write its address into
  `ORIGINS` in `wrangler.toml`.
- `npx wrangler delete` takes it offline again.

## What it knows

- Each person has an address with a secret of 192 random bits, made in their browser.
  Whoever has the address can read the keymap and propose changes. Taking and saving
  stays with the person.
- It stores nothing and writes nothing down, and Cloudflare's logs for it are off. But
  the messages pass through Cloudflare, which could read them.
- A message has at most 1 MB. In a minute one address gets 240 requests from chats, 30
  new connections of pages and 600 messages of a page.
- The free plan has a daily limit for the whole account. When it is used up, the relay
  stops until the next day (UTC). Somebody who wants to can use it up on purpose.

While nobody asks, it sleeps and the page stays connected.

## Test it

```sh
cd assistants/relay && npx wrangler dev --port 8787
# in the main folder, in another window
WAFER_RELAY=http://127.0.0.1:8787 node --test assistants/test/relay.test.mjs
```

It has not been put online yet. All of this was tested with `wrangler dev`.
