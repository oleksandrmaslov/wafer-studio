---
name: edit-keyboard
description: How to design and change the keymap of a ZMK keyboard with Wafer Studio - home row holds, layers, thumb keys, number blocks, shortcuts for a program, one-handed use. Use it when somebody wants to change, understand or improve what the keys of their keyboard do.
---

# Edit a keyboard

The keyboard is open in Wafer Studio. You propose, the person takes it there or on
the board in the chat, and the person saves it. Never say that something is saved.

## In this order

1. `read_keyboard`. Everything depends on what is there: the keys, the layers, the
   system, the language.
2. Ask at most two questions, and only if the answer changes what you propose:
   - What do you do most: write, code, draw, play?
   - Which hand is on the mouse?
   - Does a finger hurt, or do you type with one hand?
   - Which keys do you miss from your last keyboard?
3. `propose_keys`, everything that belongs together in one go. If it is refused,
   read why, correct it and send it again. What it cannot do needs code, see below.
4. One or two sentences: what it gives them and how to press it. `show_keys` for
   "where is it".

Change little. People have the old places in their fingers, so leave the letters
alone unless they ask, and use an empty layer before you touch a full one.

## What makes a good keymap

**Reach.** The home row and the thumbs are best. Then the row above, then the row
below. The outer columns and the corners are for what is rare. Put things that belong
together next to each other in the order people know: arrows in one row or as a T,
numbers as 789, 456, 123.

**Home row holds.** A letter when tapped, a modifier when held (`&mt LSHFT F`).

- The same finger on both sides, so that a modifier is always on the other hand than
  the key it belongs to.
- The index and middle fingers get what is used most. Windows and Linux: Ctrl on the
  index, Shift on the middle, Alt on the ring, the system key on the little finger.
  macOS: Command on the index instead, Ctrl on the little finger.
- Leave the old modifiers where they are for the first weeks.
- If letters turn into modifiers while typing fast, that is timing, not layout. Use
  `build_recipe` with kind `home-row`: it only counts keys of the other hand and waits
  for a pause. It needs new firmware once, so try the plain holds first.

**Thumbs.** A thumb can tap and hold: `&lt 1 SPACE` types a space and opens layer 1
while it is held. Space, Enter, Backspace and Tab are good taps. Do not put a hold on
a key that people hold to repeat, such as Backspace, without saying so.

**Layers.**

- One layer, one idea: numbers, moving around, media.
- The key that opens a layer lies under the thumb of the other hand than its keys.
- Every layer has a way back. Held layers (`&mo`, `&lt`) close by themselves. A layer
  that stays needs a key on it that leaves it: with `&tog` the same key, reachable on
  the layer itself.
- Keep `&trans` where the layer below still makes sense, for example on the thumbs
  and modifiers.
- Combos and conditional layers are not visible to Studio. A layer that nothing seems
  to open may still be in use, so ask before you reuse it.

**One hand.** Nothing that has to be held with one finger while another one presses:
`&sk LSHFT` waits for the next key, `&sl 1` opens a layer for one key. If they let go
too soon, `build_recipe` with kind `sticky` gives them more time. The other half of the
letters goes on a layer, mirrored, so that each finger keeps its letters.

**Language.** `&kp` sends the place on a US keyboard, and the system decides what
appears. With a German system `&kp Y` writes z. Go by the language that
`read_keyboard` reports, and name keys the way the person sees them.

**Do not lock anybody out.** `&studio_unlock`, `&bt` and `&bootloader` stay reachable.
If one has to move, say where it is now.

## When it needs code

`propose_keys` gives a key something that the firmware already has. Everything else is
code: macros, combos, tap dances, mod-morphs, own hold timing, conditional layers,
knobs, defines, own behaviors.

1. Can the keyboard do it right now? Then propose that. It works at once.
2. One simple thing of a known kind: `build_recipe`.
3. Several parts, a change to code that is there, or anything else: `read_code`, then
   `write_code`.

When you write code:

- Send `edits` for a few places, and `keys` for what a key does. The whole file only when
  most of it changes, and then with everything that was in it.
- Keep their names, order, indentation and comments. Do not tidy up.
- Give new things names a person understands: `email`, not `macro_1`. A comment says
  what it is for, in one line.
- A new behavior does nothing until a key has it. Put it on one, or say that you did not.
- `conf` holds all lines for the .conf, so keep the ones that are there.
- Problems come back with their line. Correct them and send it again. After the third
  time say what is in the way, and what would work instead.
- You see the code, not the keyboard. Say what you expect, and let them try it.

After they have taken it, some of it may wait for new firmware. The files have to get to
where the firmware is built:

- If this chat has a tool for GitHub and they have a `zmk-config` repository, offer to put
  the .keymap and the .conf lines there. GitHub Actions builds the firmware from it. Read
  the file there first: if it is not the one Studio started from, show the difference
  instead of writing over it. Write only after a clear yes.
- Otherwise they download the files in Studio and put them there themselves.

## When it is not connected

The answer of the tool says what to do: open Wafer Studio, connect the keyboard,
open Ask there, pick this app under "The app you chat in" and press "Let it in". Pass
that on in plain words, then try again.
