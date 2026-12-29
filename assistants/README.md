# Wafer Studio in your chat

Ask the chatbot you already use for a change to your keyboard. It reads the keymap that
is open in Wafer Studio and proposes something, also as code. You see it on the board,
and only you can take it and save it.

```text
the chat  <->  a small server on your computer  <->  the page of Wafer Studio  <->  the keyboard
```

The server listens on 127.0.0.1 only, sends nothing anywhere and stores nothing, unless
you sign in with ChatGPT (below). What it reads from your keyboard goes to the chat that
asked, as everything else you write there.

## On this computer

1. Open [Wafer Studio](https://oleksandrmaslov.github.io/wafer-studio/) in Chrome or
   Edge, connect the keyboard, open **Ask** and pick your app under **The app you chat
   in**. It has the download, the steps, and the command with your folder in it.
2. Do what it says there. The table below has the same steps.
3. Press **Let it in**. The browser asks once whether the page may reach apps on this
   device. Allow it.

There are two files, and both come with the Studio you have open, so they fit it:

- `wafer-studio.mcpb` for Claude Desktop. Nothing else is needed.
- `wafer-studio-plugin.zip` for all other apps. Unpack it into a folder of its own that
  can stay where it is. It needs [Node](https://nodejs.org) 20 or newer. Below, **the
  command** means this, with your folder in it:

  ```sh
  node /path/to/wafer-studio-plugin/server/index.mjs
  ```

  On Windows, write the path with / as well. If it has a space, put it in quotes.

The [Releases page](https://github.com/oleksandrmaslov/wafer-studio/releases) is the
second place to get them, for versions after 0.5.0. In a copy of this repository,
`node assistants/build.mjs` puts both into `assistants/dist/`. For a newer version,
download again and replace the folder. Neither is on npm.

| App                                         | What to do                                                                                         | Guide                                                                           |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Claude Desktop                              | Settings > Extensions, drag `wafer-studio.mcpb` onto the page, Install. No command needed          | [Claude](https://claude.com/docs/connectors/custom/add-unlisted)                |
| ChatGPT desktop                             | Settings > MCP servers > Add server, STDIO, the command, Save, Restart                             | [OpenAI](https://learn.chatgpt.com/docs/extend/mcp)                             |
| Claude Code                                 | `claude mcp add --scope user wafer-studio -- ` and the command                                     | [Claude](https://code.claude.com/docs/en/mcp-quickstart)                        |
| Codex CLI                                   | `codex mcp add wafer-studio -- ` and the command                                                   | [OpenAI](https://learn.chatgpt.com/docs/extend/mcp)                             |
| Antigravity                                 | `agy mcp add wafer-studio -- ` and the command, for the app and the CLI                            | [Google](https://antigravity.google/docs/cli/mcp)                               |
| Gemini CLI, for paid API keys and companies | `gemini mcp add --scope user wafer-studio ` and the command                                        | [Gemini CLI](https://geminicli.com/docs/tools/mcp-server)                       |
| goose                                       | Extensions > Add custom extension, Standard IO, the command, Add                                   | [goose](https://goose-docs.ai/docs/getting-started/using-extensions)            |
| Jan                                         | Settings > MCP Servers > + Add MCP Server, STDIO. The first word is the command, the rest are Args | [Jan](https://docs.jan.ai/desktop/integrations/mcp-servers)                     |
| VS Code with Copilot                        | Command Palette > MCP: Open User Configuration, `servers`                                          | [VS Code](https://code.visualstudio.com/docs/copilot/customization/mcp-servers) |
| Grok Build, the former Cursor               | `~/.cursor/mcp.json`, `mcpServers`                                                                 | [Grok Build](https://docs.grok.com/build/agents-window/mcp)                     |
| LM Studio                                   | Program > Install > Edit mcp.json, `mcpServers`                                                    | [LM Studio](https://lmstudio.ai/docs/app/mcp)                                   |
| Devin Desktop, the former Windsurf          | `~/.config/devin/mcp_config.json`, `mcpServers`                                                    | [Devin](https://docs.devin.ai/desktop/cascade/mcp)                              |
| Zed                                         | zed: open settings file, `context_servers`                                                         | [Zed](https://zed.dev/docs/ai/mcp)                                              |

The last five want it as JSON. The word at the end of their line replaces `mcpServers`:

```json
{
  "mcpServers": {
    "wafer-studio": {
      "command": "node",
      "args": ["/path/to/wafer-studio-plugin/server/index.mjs"]
    }
  }
}
```

VS Code and Grok Build also get `"type": "stdio"` in front of `"command"`.

## Continue with ChatGPT

In Studio, under **Your account, right here**, you can also sign in with ChatGPT and ask
in the panel with the plan you already have. OpenAI allows that to open source programs
on your own computer, not to websites
([guide](https://developers.openai.com/siwc/token-sharing-open-source)). So there are two
places for it:

- **The desktop app of Studio.** Nothing else is needed.
- **Studio in the browser, with this add-on.** If one of the apps above has started it,
  that is enough. Without one, start it yourself in the unpacked folder and leave the
  terminal open:

  ```sh
  node server/index.mjs --studio
  ```

What OpenAI gives out stays in `chatgpt.json`, a file that only you can read, in
`~/.config/wafer-studio`, `~/Library/Application Support/wafer-studio` or
`%APPDATA%\wafer-studio`. The page never sees it, and another browser on the same computer
has to sign in itself. Questions go to OpenAI with `store: false`. **Disconnect** in Studio
deletes the sign-in here and takes it back at OpenAI. ChatGPT also lists the app under
Settings > Security and login, and a limit for it under Settings > Usage.

There is no such button for Claude. Anthropic does
[not permit](https://code.claude.com/docs/en/legal-and-compliance) other programs to offer
the login of Claude or to use the plan of a person. Claude Desktop and Claude Code with
this add-on do use it, and in the panel there is the API key.

## With the skill

The unpacked folder is also a plugin. With it the assistant gets a skill about good
keymaps and about writing code for ZMK. Use this instead of the steps above, not together
with them.

```sh
# Claude Code
claude plugin marketplace add /path/to/wafer-studio-plugin
claude plugin install wafer-studio@wafer

# Codex
codex plugin marketplace add /path/to/wafer-studio-plugin
codex plugin add wafer-studio@wafer
```

ChatGPT desktop reads the same list as Codex: restart the app, open the Plugins
Directory, choose **Wafer** and install it there. Guides:
[Claude Code](https://code.claude.com/docs/en/plugins/install),
[OpenAI](https://developers.openai.com/plugins/build/plugins).

## On the web

A chat on the web cannot reach your computer. There are two ways.

**With the relay.** It has to run somewhere, and [relay/README.md](./relay/README.md)
says how. When Studio knows it, pick your chat under **The app you chat in** and press
**Make an address**. Whoever has this address can read your keymap and propose changes,
so treat it like a password. **Make it void** ends it.

| Chat                  | What to do                                                                                                                           | Guide                                                                                                    |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| ChatGPT               | [chatgpt.com/plugins](https://chatgpt.com/plugins) > plus > Add custom MCP server, No authentication, Create as a plugin, install it | [OpenAI](https://developers.openai.com/api/docs/guides/custom-mcp-server)                                |
| Claude                | [Customize > Connectors](https://claude.ai/customize/connectors) > Add custom connector, No sign-in if it asks                       | [Claude](https://claude.com/docs/connectors/custom/add-unlisted)                                         |
| Mistral Vibe, Le Chat | Connectors > + Add Connector > Custom MCP Connector                                                                                  | [Mistral](https://docs.mistral.ai/vibe/work/connectors/mcp-connectors)                                   |
| Perplexity            | Plugins > Add custom > Add MCP connector > Remote, Authentication: None                                                              | [Perplexity](https://www.perplexity.ai/help-center/en/articles/13915507-adding-custom-remote-connectors) |
| Grok                  | [grok.com/connectors](https://grok.com/connectors) > New Connector > Custom                                                          | [Grok](https://docs.grok.com/grok/connectors)                                                            |
| Open WebUI            | Admin Settings > Integrations > + , MCP (Streamable HTTP), Auth: None                                                                | [Open WebUI](https://docs.openwebui.com/features/extensibility/mcp)                                      |

In some of them only an administrator can add it.

**With OpenAI's tunnel, for ChatGPT only.** Secure MCP Tunnel starts the server itself.
It needs a tunnel and a key from the OpenAI Platform:

```sh
tunnel-client init --sample sample_mcp_stdio_local --profile wafer \
  --tunnel-id YOUR_TUNNEL_ID \
  --mcp-command "node /path/to/wafer-studio-plugin/server/index.mjs"
tunnel-client run --profile wafer
```

[OpenAI's guide](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels)

For another tunnel, `node server/index.mjs --http` serves
`http://127.0.0.1:47320/mcp`. It has no password: who knows the address of the tunnel
can ask questions and propose.

## In the browser

Studio offers the same tools through
[WebMCP](https://developer.chrome.com/docs/ai/webmcp) while a keyboard is open. The
browser has to support it. In Chrome that is an origin trial, or the flag
`chrome://flags/#enable-webmcp-testing`. Other browsers and assistants are in the
[list of the WebMCP project](https://github.com/webmachinelearning/webmcp/blob/main/implementation-status.md).

## Try it

- Explain my keyboard to me.
- Put Shift, Ctrl and Alt under my home row.
- I use Figma all day. Give me a layer for it.
- J and K together should be Esc. Write it in code.

What a key can do without new firmware works as soon as you take it. Macros, combos and
the like are code: you see the new lines in the chat and in Studio, and they work after
the next firmware build. If your chat can reach your `zmk-config` on GitHub, it can offer
to put the file there.

## When it does not work

- **It says that Studio is not connected.** Is Studio open, is the keyboard connected,
  and did you press **Let it in**? Then ask again. Nothing has to be restarted.
- **Studio says the browser does not let it.** Click the icon next to the address and
  allow access to apps on this device.
- **Two windows of Studio are open.** The one that was opened last answers.
- **Too many chats.** Five can be connected at the same time. Close one.

## What was tested, and what was not

Tested, in December 2026:

- The server with the official MCP clients 1.32 and 2.6, over stdio and HTTP, in the
  revisions 2025-11-25 and 2026-07-28. 2025-06-18 with our own tests. The answers of
  2026-07-28 also against the schema of the specification.
- The board and the code in Chrome 159: light, dark, 820 and 360 pixels wide, and in the
  reference host of MCP Apps. Code that comes in while it is written only in a frame of
  our own, because that host does not do it.
- The page side in Chrome 159, with the permission given and refused, and WebMCP in the
  shape Chrome has today.
- The commands for Codex 0.180, Claude Code 2.1.358 and Gemini CLI in the real programs:
  each one stores the right thing. The first two also install the plugin from the
  unpacked folder. The bundle with the official validator, the relay in Cloudflare's
  local runtime.

Not tested, because it needs accounts or other computers:

- Continue with ChatGPT with a real account. `test/openai.mjs` stands in for OpenAI and
  refuses what their guide says it refuses.
- A conversation in any of these chats, and how the board looks in them.
- The steps for all other apps. They come from the guides in the tables.
- Installing the bundle in Claude Desktop.
- The relay on Cloudflare itself, and OpenAI's tunnel.
- The desktop app of Wafer Studio on macOS and Windows. On Linux it was built, opened and
  signed in with the stand-in.
- The newer shape of WebMCP (`window.toolManager`). No browser has it yet, so only
  our own tests have seen it.

## For developers

```text
server/    the MCP server: core (protocol), pages (windows of Studio), local (the door
           on this computer), plan (Continue with ChatGPT), http (MCP over HTTP),
           board.html (the board in the chat)
relay/     the same core as a Cloudflare Worker
plugin/    manifests and the skill
test/      node --test "assistants/test/*.test.mjs"
```

The tools are in `src/studio/assistant/tools.json`, once for everything. The page's side
is `src/studio/assistant/link.ts` and `webmcp.ts`. `plan.mjs` has a twin for the desktop
app, `src-tauri/src/plan.rs`: a change in one belongs in the other as well.
