// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

interface Tool {
  name: string;
  execute: (input: unknown) => Promise<unknown>;
}

/**
 * Runs in the page. It is there where Claude is in a page on claude.ai, and
 * answers with fixed proposals for the WAFER.
 */
export function answerLike() {
  const press = (layer: number, key: number, code: string) => ({
    layer,
    key,
    binding: `&kp ${code}`,
  });
  const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
  const sample = async (
    messages: { content: string }[],
    { tools }: { tools: Tool[] },
  ) => {
    const wish = messages.at(-1)!.content.split("\n").at(-1)!;
    const use = (name: string, input: unknown = {}) =>
      tools.find((tool) => tool.name === name)!.execute(input);
    await use("read_keyboard");
    await wait(50);
    if (wish === "arrows") {
      await use("propose_keys", {
        title: "Arrows and Shift",
        keys: [
          press(1, 15, "LEFT"),
          press(1, 16, "DOWN"),
          press(1, 17, "UP"),
          press(1, 18, "RIGHT"),
          press(1, 5, "HOME"),
          press(1, 9, "END"),
          { layer: 0, key: 4, binding: "&mt LSHFT T" },
        ],
      });
      return { text: "Hold Tab, and your right hand moves the cursor." };
    }
    if (wish === "figma") {
      await use("propose_keys", {
        title: "A layer for Figma",
        new_layers: ["Figma"],
        keys: [
          press(4, 12, "R"),
          press(4, 13, "V"),
          press(4, 14, "T"),
          press(4, 2, "P"),
          { layer: 0, key: 32, binding: "&lt 4 SPACE" },
        ],
      });
      return { text: "Hold Space for the tools." };
    }
    await use("propose_keys", {
      title: "The same",
      keys: [press(0, 0, "Q"), press(0, 1, "W")],
    });
    return { text: "That is there already." };
  };
  Object.assign(window, {
    claude: {
      use: async (name: string) => (name === "sample" ? sample : null),
    },
  });
}
