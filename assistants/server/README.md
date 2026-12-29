# wafer-studio-mcp

Lets a chatbot work with the keyboard that is open in
[Wafer Studio](https://oleksandrmaslov.github.io/wafer-studio/), the keymap editor for
keyboards that run ZMK. The chatbot reads the keymap and proposes a change. It shows
on the board, you take it, and you save it.

It is a local MCP server without dependencies. It listens on 127.0.0.1 only, sends
nothing anywhere and stores nothing. It needs Node 20 or newer.

How to add it to your chat:
[assistants/README.md](https://github.com/oleksandrmaslov/wafer-studio/tree/main/assistants#readme)
