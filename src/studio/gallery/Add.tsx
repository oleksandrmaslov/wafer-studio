// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { useState, type FormEvent } from "react";
import { byOf, nameOf, type Layout } from "../../layouts";
import { Button } from "../view/kit";
import { Back } from "./Back";
import { Block, Picture } from "./Block";
import { Facts } from "./Facts";
import { plural } from "./plural";
import { Fit } from "./Fit";
import { FILM } from "./inks";
import { requestFor, useAdd } from "./useAdd";

/**
 * A new layout for the gallery. Studio reads it here, so whoever adds it sees what the
 * others will see. The end is a pull request on GitHub, under the name of the person.
 */
export function Add({
  all,
  onBack,
  onShow,
}: {
  all: readonly Layout[];
  onBack: () => void;
  onShow: (layout: Layout) => void;
}) {
  const add = useAdd(all);
  const [text, setText] = useState("");
  const { chosen, isBusy, layout, looked, opened, there, title, trouble } = add;
  const owner = looked ? byOf(looked) : "";
  const candidates = looked?.candidates ?? [];
  return (
    <>
      <div className="g-side g-plan">
        <Back onUse={onBack} />
        <div className="g-scroll">
          <h2>Add a layout</h2>
          <form
            className="g-form"
            onSubmit={(event: FormEvent) => {
              event.preventDefault();
              void add.look(text);
            }}
          >
            <label htmlFor="g-repo">Repository on GitHub</label>
            <div>
              <div className="input">
                <input
                  id="g-repo"
                  value={text}
                  placeholder="name/zmk-config"
                  autoCapitalize="none"
                  autoComplete="off"
                  autoFocus
                  spellCheck={false}
                  aria-invalid={trouble ? true : undefined}
                  aria-describedby={trouble ? "g-trouble" : undefined}
                  onChange={({ target }) => setText(target.value)}
                />
              </div>
              <Button
                type="submit"
                size="m"
                kind={layout ? "tinted" : "fill"}
                disabled={isBusy || !text.trim()}
              >
                Read
              </Button>
            </div>
            {trouble && (
              <p id="g-trouble" role="alert">
                {trouble}
              </p>
            )}
          </form>
          {isBusy && (
            <p className="g-reading" role="status">
              {looked && looked.of > 1
                ? `Reading ${candidates.length + 1} of ${looked.of} keymaps…`
                : "Reading…"}
            </p>
          )}
          {!isBusy && candidates.length > 0 && (
            <section>
              <h3 id="g-keymaps">Keymap</h3>
              <div
                className="parts"
                role="radiogroup"
                aria-labelledby="g-keymaps"
              >
                {candidates.map(({ file, layout: one, name, why }) => (
                  <button
                    key={file}
                    type="button"
                    role="radio"
                    aria-checked={file === chosen}
                    disabled={!one}
                    onClick={() => add.setChosen(file)}
                  >
                    <i aria-hidden="true" />
                    <span>
                      <b>{name}</b>
                      <small>
                        {one
                          ? `${plural(one.keys, "key")}, ${plural(one.layers.length, "layer")}`
                          : why}
                      </small>
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}
          {layout && !isBusy && !there && (
            <section className="g-form">
              <label htmlFor="g-name">Name in the gallery</label>
              <div className="input">
                <input
                  id="g-name"
                  value={title}
                  placeholder={owner}
                  maxLength={24}
                  autoComplete="off"
                  onChange={({ target }) => add.setTitle(target.value)}
                />
              </div>
            </section>
          )}
        </div>
        {layout && !isBusy && (
          <footer>
            {there ? (
              <>
                <Button kind="fill" size="m" onClick={() => onShow(there)}>
                  Show it in the gallery
                </Button>
                <p>This keymap is there already.</p>
              </>
            ) : (
              <>
                <a
                  className="button"
                  data-kind="fill"
                  data-size="m"
                  href={requestFor(layout)}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open the pull request
                </a>
                <p>
                  On GitHub: Commit changes, Propose changes, Create pull
                  request.
                </p>
              </>
            )}
          </footer>
        )}
      </div>
      <Block
        top={
          layout ? (
            <Fit>{nameOf(layout)}</Fit>
          ) : (
            <h1>{owner || "Show how you set up yours"}</h1>
          )
        }
        middle={opened && <Picture opened={opened} index={0} ink={FILM} />}
        bottom={layout && <Facts layout={layout} />}
      />
    </>
  );
}
