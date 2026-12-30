// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { useMemo, useRef, useState, type RefObject } from "react";
import type { SheetLayer } from "../desk";
import { download, fileName } from "../download";
import type { BoardShape } from "../geometry";
import type { StudioModel } from "../useStudio";
import { Choice } from "./Choice";
import { DrawnBoard } from "./DrawnBoard";
import cyrillic from "./fonts/onest-cyrillic-wght-normal.woff2?url";
import latinExt from "./fonts/onest-latin-ext-wght-normal.woff2?url";
import latin from "./fonts/onest-latin-wght-normal.woff2?url";
import { Button } from "./kit";

export type Paper = "bright" | "dark";
export type Arrange = "each" | "one";

/** A4 at 96 dpi. Which way it lies depends on what gives the bigger boards. */
const A4 = { long: 1123, short: 794 };
const FONT = "Onest, system-ui, sans-serif";

const INKS = {
  // Outlines, not black keys: nobody wants to pay for that much ink.
  bright: {
    page: "#ffffff",
    ink: "#101012",
    ash: "#5b5b63",
    key: "#ffffff",
    edge: "#101012",
    hole: "#f0f1f4",
    legend: "#101012",
    faint: "#7d7d86",
  },
  dark: {
    page: "#101012",
    ink: "#f6f8fa",
    ash: "#b0b0b9",
    key: "#2c2c2f",
    edge: "#2c2c2f",
    hole: "#1b1b1e",
    legend: "#f6f8fa",
    faint: "#8b8b94",
  },
} as const;

function Sheet({
  svg,
  shape,
  layers,
  title,
  paper,
  arrange,
}: {
  svg: RefObject<SVGSVGElement>;
  shape: BoardShape;
  layers: SheetLayer[];
  title: string;
  paper: Paper;
  arrange: Arrange;
}) {
  const ink = INKS[paper];
  const { bounds } = shape;
  const pad = 44;
  const top = 88;
  const shown = arrange === "one" ? layers.slice(0, 1) : layers;
  const head = arrange === "one" ? 0 : 34;

  // The arrangement that gives the biggest boards.
  const foot = arrange === "one" ? 60 : 0;
  const { columns, scale, page } = useMemo(() => {
    let best = { columns: 1, scale: 0, page: { width: 0, height: 0 } };
    for (const page of [
      { width: A4.long, height: A4.short },
      { width: A4.short, height: A4.long },
    ]) {
      for (let columns = 1; columns <= 3; columns += 1) {
        const rows = Math.ceil(shown.length / columns);
        const width = (page.width - 2 * pad - (columns - 1) * 32) / columns;
        const height =
          (page.height - top - pad - foot - (rows - 1) * 18) / rows - head;
        const scale = Math.min(width / bounds.width, height / bounds.height);
        if (scale > best.scale * 1.02) best = { columns, scale, page };
      }
    }
    return best;
  }, [bounds.height, bounds.width, foot, head, shown.length]);

  const width = (page.width - 2 * pad - (columns - 1) * 32) / columns;
  const height = bounds.height * scale + head;
  const rows = Math.ceil(shown.length / columns);
  const free = page.height - top - pad - foot - rows * height;
  const gap = rows > 1 ? Math.min(64, free / (rows - 1)) : 0;
  // What is left over goes above and below, so the page looks set, not cut off.
  const start = top + (free - gap * (rows - 1)) / 2;
  const corners = arrange === "one" ? layers.slice(1, 5) : undefined;

  return (
    <svg
      ref={svg}
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${page.width} ${page.height}`}
      width={page.width}
      height={page.height}
      role="img"
      aria-label={`All layers of ${title}`}
    >
      <rect width={page.width} height={page.height} fill={ink.page} />
      <g fontFamily={FONT}>
        <text
          x={pad}
          y="58"
          fontSize="25"
          fontWeight="600"
          letterSpacing="-.6"
          fill={ink.ink}
        >
          {title}
        </text>
        {shown.map((layer, index) => {
          const x = pad + (index % columns) * (width + 32);
          const y = start + Math.floor(index / columns) * (height + gap);
          const left = x + (width - bounds.width * scale) / 2;
          return (
            <g key={index}>
              {arrange === "each" && (
                <text
                  x={left}
                  y={y + 15}
                  fontSize="15"
                  fontWeight="600"
                  fill={ink.ink}
                >
                  {layer.name}
                  <tspan dx="9" fontWeight="500" fill={ink.ash}>
                    {layer.reach}
                  </tspan>
                </text>
              )}
              <g
                transform={`translate(${left - bounds.x * scale} ${y + head - bounds.y * scale}) scale(${scale})`}
              >
                <DrawnBoard
                  shape={shape}
                  keys={layer.keys}
                  ink={ink}
                  corners={corners}
                />
              </g>
            </g>
          );
        })}
        {corners && corners.length > 0 && (
          <g fontSize="13.5" fontWeight="500">
            {corners.map((layer, index) => (
              <text
                key={index}
                x={pad + index * 250}
                y={page.height - pad}
                fill={ink.ash}
              >
                {
                  ["Top left", "Top right", "Bottom left", "Bottom right"][
                    index
                  ]
                }{" "}
                <tspan fill={ink.ink} fontWeight="600">
                  {layer.name}
                </tspan>
                {layer.reach &&
                  `, ${layer.reach.charAt(0).toLocaleLowerCase()}${layer.reach.slice(1)}`}
              </text>
            ))}
          </g>
        )}
      </g>
    </svg>
  );
}

/** The picture has to look the same where Onest is not installed. */
async function fontCss(): Promise<string> {
  const faces = await Promise.all(
    [latin, latinExt, cyrillic].map(async (url) => {
      try {
        const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
        let binary = "";
        for (const byte of bytes) binary += String.fromCharCode(byte);
        return `@font-face{font-family:Onest;font-weight:100 900;src:url(data:font/woff2;base64,${btoa(binary)}) format("woff2")}`;
      } catch {
        return "";
      }
    }),
  );
  return faces.join("");
}

async function svgText(svg: SVGSVGElement): Promise<string> {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  const style = document.createElementNS("http://www.w3.org/2000/svg", "style");
  style.textContent = await fontCss();
  copy.prepend(style);
  return new XMLSerializer().serializeToString(copy);
}

// It belongs to the two components below and nobody else uses it.
// eslint-disable-next-line react-refresh/only-export-components
export function useSheet() {
  const svg = useRef<SVGSVGElement>(null);
  const [paper, setPaper] = useState<Paper>("bright");
  const [arrange, setArrange] = useState<Arrange>("each");
  return { svg, paper, setPaper, arrange, setArrange };
}

export type SheetState = ReturnType<typeof useSheet>;

export function SheetStage({
  studio,
  state,
}: {
  studio: StudioModel;
  state: SheetState;
}) {
  return (
    <div className="paper">
      <Sheet
        svg={state.svg}
        shape={studio.shape}
        layers={studio.sheetLayers}
        title={studio.connection.device?.name ?? "Keyboard"}
        paper={state.paper}
        arrange={state.arrange}
      />
    </div>
  );
}

interface FloatHost {
  documentPictureInPicture?: {
    requestWindow: (size: { width: number; height: number }) => Promise<Window>;
  };
}

export function SheetPanel({
  studio,
  state,
}: {
  studio: StudioModel;
  state: SheetState;
}) {
  const { connection, setPlace } = studio;
  const { arrange, paper, setArrange, setPaper, svg } = state;
  const file = fileName(connection.device?.name);
  const floats = "documentPictureInPicture" in window && window.top === window;

  const savePicture = async () => {
    if (!svg.current) return;
    const text = await svgText(svg.current);
    const image = new Image();
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    const { width, height } = svg.current.viewBox.baseVal;
    canvas.width = width * 2.5;
    canvas.height = height * 2.5;
    canvas
      .getContext("2d")
      ?.drawImage(image, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => blob && download(`${file}.png`, blob), "image/png");
  };

  /** A small window that stays above everything, for the first weeks. */
  const keepOnTop = async () => {
    const host = window as Window & FloatHost;
    if (!svg.current || !host.documentPictureInPicture) return;
    const text = await svgText(svg.current);
    const float = await host.documentPictureInPicture.requestWindow({
      width: 640,
      height: 452,
    });
    float.document.body.style.cssText = `margin:0;display:grid;height:100vh;background:${INKS[paper].page}`;
    float.document.body.innerHTML = text;
    float.document
      .querySelector("svg")
      ?.setAttribute("style", "width:100%;height:100%;display:block");
  };

  return (
    <>
      <header className="head">
        <div>
          <b>All layers on one page</b>
        </div>
        <Button kind="tinted" onClick={() => setPlace("edit")}>
          Done
        </Button>
      </header>
      <div className="scroll">
        <section>
          <h3>Arrange</h3>
          <Choice<Arrange>
            label="Arrange"
            options={[
              { id: "each", label: "By layer" },
              { id: "one", label: "All on one board" },
            ]}
            value={arrange}
            onChange={setArrange}
          />
        </section>
        <section>
          <h3>Paper</h3>
          <Choice<Paper>
            label="Paper"
            options={[
              { id: "bright", label: "White" },
              { id: "dark", label: "Dark" },
            ]}
            value={paper}
            onChange={setPaper}
          />
        </section>
        <section className="stack">
          <Button kind="fill" size="m" onClick={() => window.print()}>
            Print
          </Button>
          <Button kind="tinted" size="m" onClick={() => void savePicture()}>
            Save as a picture
          </Button>
          <Button
            kind="tinted"
            size="m"
            onClick={() =>
              svg.current &&
              void svgText(svg.current).then((text) =>
                download(`${file}.svg`, text, "image/svg+xml"),
              )
            }
          >
            Save as SVG
          </Button>
          {floats && (
            <Button kind="tinted" size="m" onClick={() => void keepOnTop()}>
              Keep it above other windows
            </Button>
          )}
        </section>
      </div>
    </>
  );
}
