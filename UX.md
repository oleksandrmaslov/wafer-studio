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

## Words

A name and a picture have to be enough. A second line stays only if it says one of these:

- **How it is right now.** "Hold Backspace", "3 lines differ".
- **What stands in the way.** "Needs the desktop app".
- **What happens because of it.** "This erases what is saved on the keyboard."
- **What went wrong, and what to do.**

Everything else goes. What helps some people once, like how Caps word ends, is a tip: it
comes when you point at the control or reach it with Tab. A heading is a name, not a
question and not a sentence about the page. The same fact stands in one place.

**A tip never says what already stands there, and never lies on another key.** A key on
the board says itself what it does: the large word is the tap, the small one under it is
the hold and nothing else, and a picture in the corner tells how it is pressed when that is
not like always. Only what has no room on it, on a small board or for the next firmware,
comes as a tip, and then under the keyboard.

`e2e/words.spec.ts` counts. A screen that starts to explain itself does not get through.

## Two ways onto the keyboard

ZMK has two, and Studio always says which one it is:

- **Save.** Keys, holds, and the names and order of layers. It is on the keyboard at
  once.
- **Firmware.** All of ZMK. Combos, macros, tap dances, timing, knobs and layers that
  open together are written into the `.keymap`. That file is built and flashed once.

The Firmware tab has what is in the firmware now, what waits for the next one, and a page
that says for which things Save is enough. Things that wait never look saved.

- **The file is complete.** It has the keys as they are now, and everything somebody
  wrote around them. When the keyboard cannot tell if there is more, Studio asks for
  the old `.keymap` before it writes a new one, because it would be gone otherwise.
- **After the flash the old keys still count.** ZMK keeps what was saved. Studio notices
  the new firmware and asks which keys should count, and keeps a version of before.
- **A keyboard can tell everything.** With the module in `protocol/` in its firmware,
  Studio reads the `.keymap` from the keyboard itself, and knows its combos, macros and
  timing without a file. Without it everything works as with ZMK Studio.

## From the board to GitHub and back

The firmware is where most people get stuck: a file has to go into a repository, a build
has to run, an archive has to be found. With a link to the config Studio does the way in
between, and the steps in the Firmware tab stay the same three.

- **Look first.** A public config opens without an account. Signing in comes when somebody
  wants to save, not before.
- **It is somebody's repository.** Studio changes the keys that changed and nothing else.
  What it does not understand it leaves as it is. If it has to write the layers anew it
  says so before the button is pressed.
- **It finds the right keymap** by the name of the keyboard and the number of its keys, and
  says why another one does not fit.
- **Two versions are a question,** never a guess: on GitHub, or in Studio.
- **The build is in the same place.** It says when it is running, where it stopped, and
  gives the firmware.

## The timing of a hold

A key that is tapped and held has "Fine tuning" next to its hold: how long a hold takes,
what makes it one, and whom it is for. That is this key, every Shift, or every modifier.

- In ZMK a timing belongs to a behavior, so another timing is another behavior and needs a
  firmware. That stands there **before** anything is changed, and the key gets a ring on
  the board until the firmware has it.
- The key stays what it is on the keyboard. Studio keeps only the timing and for whom it
  is, and writes the line for the file from both. So it follows another letter, a layer that
  moves and an undo.
- The numbers it begins with are the ones in the firmware, or in the opened `.keymap`. When
  neither tells them, they are ZMK's own, and Studio says so.
- **With the module in `protocol/` the numbers are the real ones. The change still needs a
  firmware**, because the module only reads. The day it can also set them, the sentence goes
  and the change is there at once, see
  [What comes next](./protocol/README.md#what-comes-next).

## Layers

A layer is a second keyboard under the first one, and nobody wants a layer. They want
numbers without the number row. So "Add a layer" begins there, with twelve pictures, the
most common first. What is offered and where its keys sit comes from 519 published
keymaps, see `LAYOUTS.md`.

**A complete set** is how people with experience do it, in one step: a layer for each
job, on a thumb key that keeps its tap, with the keys under the other hand. Studio looks
at what is there and offers only what is missing.

**One layer** has three choices:

1. **Add to.** Into a new layer, or onto one that is there. The board shows it
   before anything is taken.
2. **Hold to open.** One that is tapped and never held, or two layer keys
   together. The second needs no key at all, and no new firmware.
3. **Hand.** The free one, until somebody says otherwise.

Name, keys and the key that opens it are one step in undo. Somebody who wants another
key for it is asked to click it on the board right after.

- What stays on, like a second alphabet, goes right above the first layer. Everything
  that is held still works on top of it.
- Two layer keys are not offered when a full layer has no key. The firmware most likely
  opens that one with them.
- Moving the mouse is something ZMK lets no app put on a key. Studio adds the layer with
  its clicks, writes the rest into the `.keymap`, and says so.

**A layout of somebody else.** "Layouts by other people" is a list of names, the most
popular first. Before there is a keyboard it is a page, and a layout opens as a demo with
everything its firmware can do. Over the editor it is a sheet, and there every layout is
one for the keyboard that is connected.

- **You see where every key goes.** Their keyboard is there first, then its keys travel to
  the same places on yours: three rows, the column next to the little finger, the numbers,
  the thumbs.
- **What has no place gets one**, the way people do it by hand who move to a smaller
  keyboard. Each of these is a line that can be switched off:

  | It has no key here           | So it goes                                           |
  | ---------------------------- | ---------------------------------------------------- |
  | A letter                     | To the place of a sign, and that goes on             |
  | Space, Enter, Backspace …    | Under a thumb key that only opens a layer            |
  | The key of a layer           | Held on a thumb key that keeps its tap               |
  | A layer that two others open | On both of their keys together                       |
  | Shift, Ctrl, Alt, Super      | Held on the home row, strong fingers first           |
  | The numbers                  | To a free row of a layer                             |
  | Everything else              | To the nearest free key of a layer                   |
  | Four keys or more are left   | Onto a new layer, when the keyboard has room for one |
  | Cmd C, and yours is no Mac   | Becomes Ctrl C, and the other way round              |

- **What is left out is there as keys**, all the time and in two groups: no place on your
  keyboard, or not in your firmware. Pointing at one shows where it was, and says what it
  would need.
- **Only some layers** is fine. Without the first one yours stays, and one of your thumb
  keys opens them.
- It was seen on the own keys, so taking it is one press and one undo.
- Only layouts with a licence are in it, with their names and a link. Everything else can
  still be opened as a `.keymap` file. What a keyboard came with is not a layout of
  somebody, and a copy is in it once.

The rules are in `src/layouts/adapt.ts`. A test puts every layout onto every demo keyboard
and looks for keys that are gone without a word.

A firmware has room for new layers only if somebody planned for it, and most have none.
Then Studio offers a layer that is there, or makes room for four with the next firmware.

## Scenarios

| Somebody wants to                    | On the screen                                                           |
| ------------------------------------ | ----------------------------------------------------------------------- |
| Change one key                       | Click it, press the new key on the keyboard, or pick it. Three seconds. |
| Find where `{` is                    | `/`, type it. The board shows the key and which ones to hold.           |
| Have Shift on a letter               | Tap and hold. Both halves of the key stand next to each other.          |
| Fill a whole layer                   | Type it: the board goes from key to key while you type.                 |
| Get arrows without thinking          | Layers, Arrows. It comes with its name and the key that opens it.       |
| Get a firmware without copying files | Firmware, Your config on GitHub. One button, then the firmware.         |
| Know what Save can do, and what not  | Firmware, Save or new firmware?                                         |
| See what is in the firmware          | Firmware. Combos, macros and timing, if the keyboard tells them.        |
| Get a new firmware to count          | Connect it. Studio notices it and asks whose keys count.                |
| Use a second computer                | Connect, or the set Switch computers. Computers have names.             |
| Type `ß` or `й` and see it           | The language of the computer. Every legend follows.                     |
| Move from another keyboard           | Open its `.keymap` file. What does not fit is named.                    |
| Press two keys for Esc               | Firmware, Two keys together, click them on the board.                   |
| Write an address with one key        | Firmware, A row of keys in one go.                                      |
| Home row holds that do not misfire   | Hold, Fine tuning, and try it with your own fingers.                    |
| Know what changed before saving      | Changed keys have a film edge. Changes lists before and after.          |
| Try it without keeping it            | Try. The keyboard forgets it when it is unplugged.                      |
| Go back to last week                 | Changes, Versions. Pointing at a version shows it on the board.         |
| Check a freshly built board          | Test. Every key that arrives joins the film.                            |
| Learn the new layout                 | Short words, made of the keys that were changed.                        |
| Keep it next to the monitor          | Print, save as a picture, or keep it above other windows.               |
| Have a macro without writing one     | Say it to a chatbot. The code writes itself in, the key lights up.      |
| Read or change the `.keymap`         | Code. Every key in it is the key on the board.                          |
| Start from what works for others     | Layouts by other people. Look, then put one on the keyboard.            |
| Look around without a keyboard       | Fifteen real keyboards on the first screen.                             |

## Asking a chatbot

- **It is the person's own.** The app they chat in, an account they have, or a model
  on their computer. Studio has no account, no server and nothing chosen before.
- **Nobody pays twice.** With ChatGPT people sign in and use the plan they have. It
  works where OpenAI allows it: in the desktop app, and in a browser next to the add-on.
  Whose usage it is stays in sight below the line, and a limit says where to look.
- **It proposes, you take, you save.** Three steps, and only the first is not yours.
  No tool can take or save. The board inside a chat has the two buttons, and they
  work only for a person who presses them.
- **You see what would change, before and after.** The board opens the layer where most of
  it happens, also one that is not there yet, with the key that would open it. Every layer
  says how many of its keys are meant. The card in the chat lists each key as it is and as
  it would be. What the keyboard does already is no change and is not counted.
- **You always know how things stand.** One small island under the board has it: the
  chatbot works, it waits for you, it is taken, saved or taken back. It is the only place
  to decide, and it stays when you go and do something else. The words come from the
  keyboard itself, so they are right after a save, an undo or a change by hand.
- **It can write code, and you see it.** The Code view opens under the board, the new
  lines write themselves in, and the keys they are for light up above. Point at a key
  in the code and it lights up on the board, and the other way round.
- **Everything is checked before you see it.** Brackets, semicolons, names, how many
  values a behavior takes, numbers of keys and layers. What is wrong goes back to the
  chatbot with the line. The build still has the last word.
- **Taking is one step in undo,** with new layers and all, and the island offers it right
  away. Code has its own undo later on.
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

The official protocol does not report combos, conditional layers and tap dances. A layer
that only they open looks unreachable, so Studio says "No key opens it on its own" and
never advises to remove it. With the module in `protocol/`, or after its `.keymap` was
opened, Studio knows them.
