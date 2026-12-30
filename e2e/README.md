# Tests of the whole app

They use Studio like a person does: open it, press keys, save, look what is there.

```sh
npx playwright install chromium   # once
npm run e2e                       # everything that needs no keyboard, about 4 minutes
npm run e2e -- layers             # one file
npm run e2e -- --ui               # step by step, with the page next to it
```

With a Chrome that is already there: `WAFER_CHROME=/usr/bin/google-chrome npm run e2e`.

| File               | What it goes through                                                                        |
| ------------------ | ------------------------------------------------------------------------------------------- |
| `start.spec.ts`    | Start screen, help, the other pages. Also in Firefox and Safari                             |
| `keys.spec.ts`     | Choosing, pressing, tap and hold and its timing, saving, versions, what stands on a key     |
| `layers.spec.ts`   | Every new layer on every demo keyboard, with a key that opens and leaves it                 |
| `gallery.spec.ts`  | Layouts of other people: looking, opening, onto a keyboard and off, and the scroll bar      |
| `firmware.spec.ts` | Combos, macros and the rest, and the files for the next firmware                            |
| `code.spec.ts`     | The code view, and writing in it                                                            |
| `ask.spec.ts`      | A chatbot from the page, with a stand-in for its server                                     |
| `outside.spec.ts`  | A chat app through the add-on, and GitHub from opening to the finished firmware (stand-ins) |
| `wafer.spec.ts`    | The effect: it draws, it moves, it survives a lost graphics chip                            |
| `words.spec.ts`    | The rule about words from [`UX.md`](../UX.md), on every screen                              |
| `a11y.spec.ts`     | Contrast, names and roles with axe, in light and dark                                       |
| `sizes.spec.ts`    | Nothing is cut off, from a phone to a wide screen                                           |
| `zmk/*.spec.ts`    | Studio with real ZMK, see below                                                             |

`parts.ts` has the steps that they share. A test also fails when the page throws an error.

## With real ZMK

ZMK runs as a program here, and the page talks to it as if it had a cable. This needs Linux
and what [`protocol/`](../protocol/README.md#try-it-without-a-keyboard) lists.

```sh
export WAFER_ZMK=~/zmk WAFER_ZMK_BUILDS=~/keyboards
protocol/simulator/setup.sh $WAFER_ZMK
cd protocol/simulator
./build.sh $WAFER_ZMK $WAFER_ZMK_BUILDS/plain plain
./build.sh $WAFER_ZMK $WAFER_ZMK_BUILDS/module corne module
cd ../..
npm run e2e:zmk
```

One of the tests takes the files that Studio gives out, builds a firmware from them and
presses the keys on it.

## On GitHub

[`ci.yml`](../.github/workflows/ci.yml) runs all of it for every pull request, and before
the site or a release goes out. When something fails, the report with pictures is at the
bottom of the run. `npx playwright show-report FOLDER` opens it.
