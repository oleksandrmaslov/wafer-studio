# The drawings

Three files, and everything with the WAFER sign in this repository is made from them:

| File             | What it is                          | Where it goes                                      |
| ---------------- | ----------------------------------- | -------------------------------------------------- |
| `wafer-logo.svg` | The word                            | Start, download and error page, share cards        |
| `wafer-w.svg`    | The W alone                         | The bar of the editor, next to the keyboard's name |
| `wafer-icon.svg` | The W on black, out of the top edge | Every icon: browser, phone, macOS, Windows, Linux  |

The first two are used by the app as they are. For the icons and the share cards:

```sh
npm run brand
```

It needs the Chrome of the tests (`npx playwright install chromium`), or another one in
`WAFER_CHROME`. The results are committed.

## Changing them

Export from the design tool as SVG over these files, then run the command. What the
exports have to keep:

- One colour. The app gives the logo and the W the colour of the words around them.
- Shapes, no strokes, and no transforms in the logo and the W. The `viewBox` ends where
  the letters end.
- The icon is square, with the black in it and without round corners. They are cut later,
  for each system in its own way.
