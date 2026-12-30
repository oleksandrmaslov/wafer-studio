# Wafer Studio, design system

The page `design.html` shows all of this live, made of the parts the app is made
of. This file holds the rules.

## The idea

The keyboard is the interface. It stands alone in the middle, without a case
around it, because Studio is for every keyboard that runs ZMK and a drawn case
would be wrong for all but one. Everything else stays black, white and grey, so
that the one thing with colour always means something.

## The wafer, the accent

The accent is the wafer from the launch film "The Cut". It is built from the bottom up,
the way a real one is:

| Layer    | What it does                                                                                                                                                           |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Oxide    | A thin layer in white light. Every bit of thickness has its own colour, and they always come in the same order. It folds like marble: close together here, wide there. |
| Dies     | The pieces it will be cut into. Each lies a little differently, so the colour jumps from one to the next.                                                              |
| Circuits | The same plan on every die: memory in even tiles, logic between it, bright pads.                                                                                       |
| Streets  | Dark lines between the dies, and a line of metal around each.                                                                                                          |
| Bare     | Where a lot is written the oxide is gone. Black silicon, single blocks glint.                                                                                          |

The rows of colour in `src/studio/light/oxide.ts` were read from the film along a line
across the fringes, the rest was built after stills of it.

**There is one wafer, as large as the window.** Everything that wears it is a hole
through which it shows, so two buttons next to each other show two pieces of one
picture. **A key is a die of its own:** the plan lies on it and turns with it. A rim is
too thin for a plan and shows only the oxide.

**It is calm where people work.** It drifts and leans a little with the pointer. Only what
changes is lit, and nothing next to it answers. The large piece on the first screen is the
one to play with: there it leans three times as far, and a touch sends a ring through it.

**Words lie on its deep colours.** There are two rows for the same places. The
bright one is thick oxide: blue, sky, cream, peach, pink, violet. The deep one is
the first, thinnest band: black, teal, amber, magenta, violet, blue. None of its
colours is brighter than what white needs to be read, and what is built there only ever
makes it darker. White keeps at least 4.5 to 1, `e2e/wafer.spec.ts` measures it. It lies under everything
that is written, and the bright one comes out where there is room.

**A die is flat and has a thin side.** The side that faces up catches the light,
the other one is dark. No glow, no shadow, no glass.

| What you see     | What it means                                                   |
| ---------------- | --------------------------------------------------------------- |
| Film under words | Chosen, or proposed. Also the button that saves or takes.       |
| A film edge      | Changed, not saved yet. In code: a new line.                    |
| A number         | How many keys of a layer a chatbot wants to change.             |
| A small ring     | It waits for the next firmware.                                 |
| Melt `#ff4b14`   | Your real keyboard is doing this, or Studio is listening to it. |
| Look `#ffc700`   | Look at this. Always with words.                                |

- Nothing wears the film as decoration. The one large piece is the first screen.
  The light splits it, what this is stands on one side and what to do on the other.
- There is no second accent. A new meaning needs a very good reason.
- **A key keeps its pattern.** Every key has a level that eases to where it should be. When
  somebody turns around halfway it turns around too, and nothing starts anew. While it
  turns over it gets brighter and comes back to the pattern it had.
- Code: `keys.ts` draws all keys of a keyboard in one picture under them, on the board and
  on the first screen. `<Film />` is for single pieces, a button or a tab, and finds the
  words by itself. `<Split />` is the first screen. The board inside a chat
  (`assistants/server/board.html`) has the same wafer without the graphics chip, so a
  change goes to both.
- **It has to be cheap.** One canvas for many keys, no styles read while things move, a
  coarser picture for a machine that cannot keep up. It stops while nobody sees it, half a
  minute after the last touch, and for people who asked for reduced motion.

## The sign

The logo is the word _wafer_, in letters whose stems are pulled tall. The W is two bowls in
one line, the two halves of a keyboard, and its last stem is the highest. Where there is no
room for the word the W stands alone, and on an icon it leaves through the top edge.

- One colour, solid. The film is next to it or behind it, never in it: its dark places would
  take pieces out of the letters.
- The name of a product is plain text next to it, "Studio" in Onest. In the same letters
  nobody could tell where the logo ends.
- The drawings are in `assets/`, and `npm run brand` makes everything else from them.

## Movement

From the dongle and the launch film. Five rules carry over:

1. **Everything comes from somewhere.** A layer opens out of the key that opens
   it. A change starts where you caused it and reaches the far keys later.
2. **Light brings the news.** It arrives first, then the key changes.
3. **Things have mass.** Springs, no curves.
4. **A key is one thing.** When a layout moves to another keyboard its keys travel, each to
   its new place. One that becomes a part of another goes into it.
5. **A key is a die.** When it changes it turns over, and on the way it shows the
   film on its back. A layer change is a wave of dies that starts at the key which
   opens the layer. One key may shine when it turns, a whole layer does it quietly.

Saving is the cut: light runs down the gap between the halves, and from there the
edges go. A keyboard in one piece has no gap, so there only the edges go.

| Spring           | Stiffness, damping | For                                        |
| ---------------- | ------------------ | ------------------------------------------ |
| `--spring-key`   | 1100, 0.60         | A key, a tick, anything small              |
| `--spring-die`   | 420, 0.62          | The pill, a message, anything that travels |
| `--spring-sheet` | 260, 0.86          | A panel, anything large                    |

Nothing moves while somebody types a layer in. With reduced motion everything
happens at once, and nothing is lost.

## Gestures

Each way a key can work has a small picture: a dot is a tap, a bar is a hold, an
outline is another key. They stand where the word stands, never instead of it, and
play when you point at them. Code: `src/studio/workshop/gestures.tsx`.

In the corner of a key they stand alone, and there are only four: held, for the next key, on
and off, go there. They mean how the key is pressed. A key that is simply pressed has none,
and one with a tap and a hold has none either, its second word says it. The line under the
word belongs to the hold. A ring in the other corner waits for the next firmware.

## Surfaces, sizes, words

Surfaces, fills, corners and shadows follow [Lab UI](https://github.com/Labpics-Team/labui)
by Labpics. The values live in `src/design-system/tokens.css`, the controls in
`src/studio/view/kit.css`.

- Light and dark come from one list of values through `light-dark()`.
- Corners are nested: 32 around a panel, 16 inside it, 12 inside that.
- One filled button at a time: the next thing to do.
- Keys are black in both themes. On a board they are 88 px at most.
- The font is Onest, in 400 and 500. It has Cyrillic, so no legend falls back to
  another font. Sizes: 24, 16, 14, 13, 12.
- Where a name is all there is to say it is a title: 36 in a list, and as wide as the line
  on the film. So the gallery of layouts needs no pictures and no cards.
- Something large over the editor is a sheet: 32 around it, 24 from the edges of the
  window, the editor dark behind it. It opens out of what was pressed and goes back into
  it, or into the board when something is taken there.
- One scroll bar for everything, `src/studio/view/Scrollbars.tsx`. Six pixels, twelve
  under the pointer, and it is there only while the pointer is over something longer than
  its place. Held, it wears the film. Touch screens keep their own.
- The quietest text still has 4.5:1.

## Writing

- Say what a thing does, in the words of somebody who has never read the ZMK docs.
  The ZMK name stands next to it, small, for those who have.
- An empty place says what will be here, and what makes it come.
- When the firmware says no, say why and which line changes it.
