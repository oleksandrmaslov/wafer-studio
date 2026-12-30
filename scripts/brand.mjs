// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/*
 * Makes every icon and share card from the three drawings in assets/.
 *
 *   npm run brand
 *
 * The results are committed, so this only runs when a drawing changes. It needs a
 * Chrome: the one of the tests, or the one in WAFER_CHROME.
 */
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { createServer } from "vite";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const at = (...path) => join(ROOT, ...path);
const icon = readFileSync(at("assets/wafer-icon.svg"), "utf8")
  .replace(/<\?xml[^>]*>/, "")
  .replace(/<title>[^<]*<\/title>/, "");
const box = Number(/viewBox="0 0 (\d+)/.exec(icon)[1]);

/** The curve of the corners has no place where it begins, as on the case. */
const squircle = (size, power = 5) =>
  `M${Array.from({ length: 360 }, (_, step) => {
    const angle = (step / 180) * Math.PI;
    const part = (value) =>
      (size / 2) * (1 + Math.sign(value) * Math.abs(value) ** (2 / power));
    return `${part(Math.cos(angle)).toFixed(2)} ${part(Math.sin(angle)).toFixed(2)}`;
  }).join("L")}Z`;

const inside = icon.replace(/^[\s\S]*?<svg[^>]*>|<\/svg>\s*$/g, "");
/** The icon as a tile. `inset` is the air around it, as a part of the whole. */
const tile = ({ inset = 0 } = {}) => {
  const air = box * inset;
  const scale = 1 - inset * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${box} ${box}"><clipPath id="t"><path d="${squircle(box)}"/></clipPath><g transform="translate(${air} ${air}) scale(${scale})"><g clip-path="url(#t)">${inside}</g></g></svg>`;
};
/** To the edges, for phones that cut out their own shape. */
const full = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${box} ${box}">${inside}</svg>`;
/**
 * The same with the W smaller, so that a circle does not cut its bowl. It still
 * leaves through the top.
 */
const safe = full.replace(
  /(<path[^>]*?) transform="([^"]*)"/,
  `$1 transform="translate(${box * 0.09} 0) scale(.82) $2"`,
);

const browser = await chromium.launch({
  executablePath: process.env.WAFER_CHROME,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});

async function draw(svg, size) {
  const page = await browser.newPage({
    viewport: { width: size, height: size },
  });
  await page.setContent(
    `<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`,
  );
  const png = await page.screenshot({ omitBackground: true });
  await page.close();
  return png;
}

/** A Windows icon is a list of pictures. */
function ico(pictures) {
  const head = Buffer.alloc(6 + pictures.length * 16);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pictures.length, 4);
  let from = head.length;
  pictures.forEach(({ png, size }, index) => {
    const entry = 6 + index * 16;
    head.writeUInt8(size % 256, entry);
    head.writeUInt8(size % 256, entry + 1);
    head.writeUInt16LE(1, entry + 4);
    head.writeUInt16LE(32, entry + 6);
    head.writeUInt32LE(png.length, entry + 8);
    head.writeUInt32LE(from, entry + 12);
    from += png.length;
  });
  return Buffer.concat([head, ...pictures.map(({ png }) => png)]);
}

const save = (path, data) => {
  writeFileSync(at(path), data);
  console.log(path);
};

// ---- The web ------------------------------------------------------------------------

save("public/icon.svg", `${tile()}\n`);
save("public/wafer-mark.png", await draw(tile(), 512));
save("public/icon-192.png", await draw(tile(), 192));
save("public/icon-512.png", await draw(tile(), 512));
save("public/icon-maskable-512.png", await draw(safe, 512));
save("public/apple-touch-icon.png", await draw(full, 180));
const small = [];
for (const size of [16, 32, 48]) {
  small.push({ size, png: await draw(tile(), size) });
}
save("public/favicon.ico", ico(small));

// ---- The desktop app ------------------------------------------------------------------

const folder = mkdtempSync(join(tmpdir(), "brand-"));
const make = async (name, svg, ...rest) => {
  const source = join(folder, `${name}.png`);
  writeFileSync(source, await draw(svg, 1024));
  execFileSync(
    "npx",
    ["tauri", "icon", source, "--ios-color", "#000", ...rest],
    {
      cwd: ROOT,
      stdio: "ignore",
    },
  );
};
await make("tile", tile());
// A Mac puts air around every icon in the dock. Without it this one is too big.
await make("mac", tile({ inset: 100 / 1024 }), "-o", join(folder, "mac"));
copyFileSync(join(folder, "mac/icon.icns"), at("src-tauri/icons/icon.icns"));
rmSync(folder, { recursive: true });
console.log("src-tauri/icons");

// ---- What comes with a link ------------------------------------------------------------

const server = await createServer({
  root: ROOT,
  logLevel: "error",
  server: { port: 5399 },
});
await server.listen();
for (const [file, line] of [
  ["og-card.jpg", "Edit any keyboard that runs ZMK Studio"],
  ["og-card-download.jpg", "For macOS, Windows and Linux"],
]) {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 630 },
  });
  // The wafer is another one each time. This one is ours.
  await page.addInitScript(() => (Math.random = () => 0.6));
  await page.goto(
    `http://localhost:5399/scripts/brand/card.html?line=${encodeURIComponent(line)}`,
  );
  await page.waitForSelector("canvas[data-drawn]", { state: "attached" });
  await page.waitForTimeout(1500);
  // Some chats show no picture above 600 KB.
  save(`public/${file}`, await page.screenshot({ type: "jpeg", quality: 90 }));
  await page.close();
}
await server.close();
await browser.close();
