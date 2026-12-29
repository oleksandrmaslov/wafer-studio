# Wafer Studio, how it works

`DESIGN.md` says how things look. This file says what happens, and why.

## It follows ZMK

In ZMK a key is one behavior and up to two values, and the firmware tells Studio
which behaviors it has and what they take. The panel asks in that order:

1. **What kind of thing?** Type, Layer, Mouse, Connect, Light, System, Yours.
2. **How does it work?** Press, Tap and hold, Next key, Stays down, While held, On
   and off, Go there.
3. **With what?** A key, a layer, a computer, a number.

Nothing is tied to one keyboard. What a firmware does not have is shown anyway, with
the line that switches it on. What somebody built for their own firmware appears
under Yours, with the right fields, because the firmware describes them.

Not everything can be changed over the Studio protocol. Combos, macros, tap dances,
timing and knobs need a new firmware. Studio builds them all the same (the Build
tab), writes the code, and picks them up again once they are on the keyboard.

## Scenarios

| Somebody wants to                  | On the screen                                                           |
| ---------------------------------- | ----------------------------------------------------------------------- |
| Change one key                     | Click it, press the new key on the keyboard, or pick it. Three seconds. |
| Find where `{` is                  | `/`, type it. The board shows the key and which ones to hold.           |
| Have Shift on a letter             | Tap and hold. Both halves of the key stand next to each other.          |
| Fill a whole layer                 | Type it: the board goes from key to key while you type.                 |
| Get arrows without thinking        | Layer, point at Arrows. The board shows it before you take it.          |
| Use a second computer              | Connect, or the set Switch computers. Computers have names.             |
| Type `ß` or `й` and see it         | The language of the computer. Every legend follows.                     |
| Move from another keyboard         | Open its `.keymap` file. What does not fit is named.                    |
| Press two keys for Esc             | Build, Two keys together, click them on the board.                      |
| Write an address with one key      | Build, A row of keys in one go.                                         |
| Home row holds that do not misfire | Build, then try the timing with your own fingers.                       |
| Know what changed before saving    | Changed keys have a film edge. Changes lists before and after.          |
| Try it without keeping it          | Try. The keyboard forgets it when it is unplugged.                      |
| Go back to last week               | Changes, Go back to. Pointing at a version shows it on the board.       |
| Check a freshly built board        | Test. Every key that arrives joins the film.                            |
| Learn the new layout               | Short words, made of the keys that were changed.                        |
| Keep it next to the monitor        | Print, save as a picture, or keep it above other windows.               |
| Have a macro without writing one   | Say it to a chatbot. The code writes itself in, the key lights up.      |
| Read or change the `.keymap`       | Code. Every key in it is the key on the board.                          |
| Look around without a keyboard     | Fifteen real keyboards on the first screen.                             |

## Asking a chatbot

- **It is the person's own.** The app they chat in, an account they have, or a model
  on their computer. Studio has no account, no server and nothing chosen before.
- **Nobody pays twice.** With ChatGPT people sign in and use the plan they have. It
  works where OpenAI allows it: in the desktop app, and in a browser next to the add-on.
  Whose usage it is stays in sight below the line, and a limit says where to look.
- **It proposes, you take, you save.** Three steps, and only the first is not yours.
  No tool can take or save. The board inside a chat has the two buttons, and they
  work only for a person who presses them.
- **It can write code, and you see it.** The Code view opens under the board, the new
  lines write themselves in, and the keys they are for light up above. Point at a key
  in the code and it lights up on the board, and the other way round.
- **Everything is checked before you see it.** Brackets, semicolons, names, how many
  values a behavior takes, numbers of keys and layers. What is wrong goes back to the
  chatbot with the line. The build still has the last word.
- **Taking keys is one step in undo,** however many there are. Code has its own undo.
- **It can build all that a person can build here,** and says when that needs a new
  firmware.
- **It works without an account anywhere:** copy the keyboard as text into any chat
  and paste the answer back, keys or a whole `.keymap`.
- The tools stand once in `src/studio/assistant/tools.json`, for the panel, for
  `assistants/` and for agents in the browser. The apps are in `apps.json`.

## The code

- **One truth for each part.** The layers in the file always come from the board.
  Everything around them (macros, combos, defines, the `.conf`) is kept as somebody
  wrote it, per keyboard, in the browser.
- **The board shows what is.** A key that waits for the next firmware keeps its
  legend and gets a small ring. Only a proposal shows what will be.
- **Opening a `.keymap` keeps all of it,** also what the keyboard cannot take yet.
- **After the build it closes by itself.** When the keyboard comes back with what was
  written, Studio offers to put it on the keys it was meant for.

## Rules that hold everywhere

- **The board always shows what is true.** Pointing at a set or a version previews it
  there, and nothing is written until it is taken.
- **A phone has room for everything that counts.** Save, Try and Undo never leave the
  bar. Try and Redo come when there is something to try or redo.
- **Nothing is final.** Everything can be undone, a version is kept with each save, and
  the original keymap can be brought back.
- **A click and a key press do the same.** Every group works with the arrow keys, Enter
  waits for a key, Esc goes one step back.
- **The keyboard has the last word.** When it refuses a value, the board goes back to
  what the keyboard really has, and Studio says why.
- **Small windows lose nothing.** Under 860 px the panel goes below the keyboard.

## What Studio cannot see

Combos, conditional layers and tap dances are not reported over the protocol. A layer
that only they open looks unreachable, so Studio says "No key opens it on its own" and
never advises to remove it.
