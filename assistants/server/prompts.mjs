// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/** Things to start with. A person picks one, in the menu of their chat. */
export const PROMPTS = [
  {
    name: "home_row_holds",
    title: "Shift, Ctrl and Alt under my fingers",
    description: "Holding a letter in the home row gives a modifier",
    write: () =>
      "Read my keyboard. Then put Shift, Ctrl, Alt and the system key on my home row: the letter when I tap, the modifier when I hold, the same finger on both sides, Shift under a strong finger. Keep all letters where they are. Propose it in one go and tell me in two sentences how to use it. If letters turn into modifiers while I type fast, offer me home row holds from the Build tab.",
  },
  {
    name: "layer_for_program",
    title: "A layer for one program",
    description: "The shortcuts of a program on one hand",
    arguments: [
      {
        name: "program",
        description: "Which program: Figma, Blender, a browser",
        required: true,
      },
    ],
    write: ({ program }) =>
      `Read my keyboard. I want a layer for ${program}. Ask me which three things I do most in it, unless I said so already. Then put the shortcuts that are worth it on the hand that is not on the mouse, the most frequent ones on the home row, and give me one key under a thumb to hold for it. Use the shortcuts of my system. Propose it, and list what is where in one short line per finger.`,
  },
  {
    name: "explain_keyboard",
    title: "Explain my keyboard",
    description: "What each layer is for, and how to reach it",
    write: () =>
      "Read my keyboard and explain it to me as if I got it today. One sentence per layer: what it is for and which key opens it. Show me the keys you talk about. Then name at most three things that are hard to reach or missing, and ask whether to propose something for one of them. Do not change anything yet.",
  },
  {
    name: "move_from_layout",
    title: "Move from another keyboard",
    description: "Keep the habits of the keyboard you come from",
    arguments: [
      {
        name: "from",
        description: "What you use now: a laptop with a German layout",
        required: true,
      },
    ],
    write: ({ from }) =>
      `Read my keyboard. I come from this: ${from}. Find out which keys of it are missing here or lie somewhere else. Ask me at most two questions about what I type most: code, prose, other languages. Then propose the smallest change that brings the missing ones back, and show me where they are now.`,
  },
  {
    name: "number_block",
    title: "A number block",
    description: "Numbers under one hand, like on a large keyboard",
    arguments: [
      { name: "hand", description: "left or right. Right if left out" },
    ],
    write: ({ hand = "right" }) =>
      `Read my keyboard. Give me a number block under the ${hand} hand: 789, 456 and 123 in three rows, 0 where the thumb is, and the signs for sums and the decimal point around it. Use a layer that is still empty, or add one, and open it with a key under the other thumb while I hold it. Do not touch the layers I use. Propose it.`,
  },
  {
    name: "write_it_in_code",
    title: "Something only code can do",
    description: "Macros, combos, tap dances and more, written for you",
    arguments: [
      {
        name: "wish",
        description: "What should happen: J and K together are Esc",
        required: true,
      },
    ],
    write: ({ wish }) =>
      `Read my keyboard, then its code. I want this: ${wish}. If the keyboard can do it right now without code, propose that instead and say so. Otherwise write the code: change as few lines as possible, keep my style and my comments, and put it on a key that is free or that I agree to. If Studio finds a problem, correct it and send it again. Then tell me in two sentences what I get and which part needs new firmware. When I have taken it: if you can reach my zmk-config on GitHub, offer to put the files there and wait for my yes. If not, tell me to download them in Studio.`,
  },
];

export function writePrompt(name, given = {}) {
  const prompt = PROMPTS.find((prompt) => prompt.name === name);
  if (!prompt) return { wrong: `Unknown prompt: ${name}` };
  const words = {};
  for (const { name, required } of prompt.arguments ?? []) {
    const word = given?.[name];
    if (typeof word === "string" && word.trim())
      words[name] = word.trim().slice(0, 300);
    else if (required) return { wrong: `This prompt needs "${name}"` };
  }
  return {
    description: prompt.description,
    messages: [
      { role: "user", content: { type: "text", text: prompt.write(words) } },
    ],
  };
}
