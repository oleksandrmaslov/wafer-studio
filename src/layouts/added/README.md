# Layouts that people added

One file for each. **Add a layout** in the gallery of Studio writes it and opens the pull
request. Nobody has to write one by hand.

The keymap itself is not in here, only where it is on GitHub and what the list says about
it. `npm run layouts:check` compares that with the keymap, also in every pull request.

Once a week the crawler (`npm run layouts`) goes through GitHub. It takes these files over
into `found.json`, counts the stars, and keeps the keys of those that have a licence for
it. Who wants to be left out adds a line to `out.txt`.
