// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type { StudioModel } from "../useStudio";
import { Button } from "./kit";
import { Cap } from "./parts";

const LETTERS = [..."abcdefghijklmnopqrstuvwxyz"];
const SIGNS = [..."1234567890-=[]{}()/\\'\";:!?@#$%&*+_<>|~"];

/**
 * Does it work, and can I type on it? Every key that arrived at the computer
 * joins the film on the board, so what is left is what you still have to press.
 */
export function TestPanel({ studio }: { studio: StudioModel }) {
  const { changedChars, setPlace, test } = studio;
  const { audible, heard, lesson, tape } = test;
  const isDone = audible > 0 && heard >= audible;
  return (
    <>
      <header className="head">
        <div>
          <b>
            {lesson
              ? "Type what you read"
              : isDone
                ? "Every key works"
                : heard === 0
                  ? "Press every key once"
                  : `${heard} of ${audible} keys work`}
          </b>
          <span>
            {lesson
              ? "The board shows where the next one is"
              : "Esc twice brings you back"}
          </span>
        </div>
        <Button kind="tinted" onClick={() => setPlace("edit")}>
          Done
        </Button>
      </header>
      <div className="scroll">
        {lesson ? (
          <section>
            <p className="lesson">
              <span data-done="">{lesson.text.slice(0, lesson.at)}</span>
              <mark data-miss={lesson.miss ? "" : undefined}>
                {lesson.text[lesson.at] === " " ? "␣" : lesson.text[lesson.at]}
              </mark>
              <span>{lesson.text.slice(lesson.at + 1)}</span>
            </p>
            <Button kind="tinted" size="m" className="all" onClick={test.stop}>
              Stop
            </Button>
          </section>
        ) : (
          <section>
            <div className="tape" aria-hidden="true">
              {tape.map(({ id, text }) => (
                <Cap key={id} text={text} />
              ))}
            </div>
            <p className="none">
              Keys that open a layer or switch the computer stay dark. No
              computer ever hears those.
            </p>
            {heard > 0 && (
              <Button
                kind="tinted"
                size="m"
                className="all"
                onClick={test.clear}
              >
                Start again
              </Button>
            )}
          </section>
        )}
        <section className="stack">
          <h3>Get used to it</h3>
          {changedChars.length > 0 && (
            <Button
              kind="fill"
              size="m"
              onClick={() => test.start(changedChars)}
            >
              Words with the keys I changed
            </Button>
          )}
          <Button
            kind={changedChars.length > 0 ? "tinted" : "fill"}
            size="m"
            onClick={() => test.start(LETTERS)}
          >
            Short words
          </Button>
          <Button kind="tinted" size="m" onClick={() => test.start(SIGNS)}>
            Numbers and signs
          </Button>
        </section>
      </div>
    </>
  );
}
