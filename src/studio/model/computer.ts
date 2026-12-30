// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import {
  findHidActionForUsage,
  getHidBaseUsage,
  getHidImplicitModifierMask,
  HID_CONSUMER_USAGE_PAGE,
  HID_KEYBOARD_USAGE_PAGE,
  withHidImplicitModifiers,
} from "../../behaviors/actionCatalog";
import {
  hid_usage_from_page_and_id,
  hid_usage_get_labels,
  hid_usage_page_and_id_from_usage,
} from "../../hid-usages";

/**
 * What a key prints is decided by the computer, not by the keyboard.
 *
 * A keyboard sends "the key right of L". A US computer turns that into `;` and
 * a German one into `ö`. Studio shows what will really appear on screen, so it
 * has to know both the language and the system of the computer in front of it.
 */
export type System = "mac" | "windows" | "linux";
export type Language = "us" | "uk" | "de" | "fr" | "es" | "se" | "ru";

export interface Computer {
  system: System;
  language: Language;
}

export const SYSTEMS: readonly { id: System; name: string }[] = [
  { id: "mac", name: "macOS" },
  { id: "windows", name: "Windows" },
  { id: "linux", name: "Linux" },
];

export const LANGUAGES: readonly { id: Language; name: string }[] = [
  { id: "us", name: "English, US" },
  { id: "uk", name: "English, UK" },
  { id: "de", name: "Deutsch" },
  { id: "fr", name: "Français" },
  { id: "es", name: "Español" },
  { id: "se", name: "Svenska" },
  { id: "ru", name: "Русский" },
];

/** Usage id on the keyboard page to [plain, with Shift, with AltGr]. */
type Levels = readonly [string, string?, string?];
type Table = Readonly<Record<number, Levels>>;

const LETTER = "abcdefghijklmnopqrstuvwxyz";
const letters = (order: string): Table =>
  Object.fromEntries(
    Array.from(order, (letter, index) => [
      0x04 + index,
      [letter, letter.toLocaleUpperCase()] as const,
    ]),
  );
const digits = (plain: string, shifted: string): Table =>
  Object.fromEntries(
    Array.from(plain, (digit, index) => [
      0x1e + index,
      [digit, Array.from(shifted)[index]] as const,
    ]),
  );

const US: Table = {
  ...letters(LETTER),
  ...digits("1234567890", "!@#$%^&*()"),
  0x2d: ["-", "_"],
  0x2e: ["=", "+"],
  0x2f: ["[", "{"],
  0x30: ["]", "}"],
  0x31: ["\\", "|"],
  0x32: ["\\", "|"],
  0x33: [";", ":"],
  0x34: ["'", '"'],
  0x35: ["`", "~"],
  0x36: [",", "<"],
  0x37: [".", ">"],
  0x38: ["/", "?"],
  0x64: ["\\", "|"],
};

const UK: Table = {
  ...US,
  0x1f: ["2", '"'],
  0x20: ["3", "£"],
  0x31: ["#", "~"],
  0x32: ["#", "~"],
  0x34: ["'", "@"],
  0x35: ["`", "¬"],
  0x64: ["\\", "|"],
};

const DE: Table = {
  // y and z change places.
  ...letters("abcdefghijklmnopqrstuvwxzy"),
  ...digits("1234567890", '!"§$%&/()='),
  0x08: ["e", "E", "€"],
  0x10: ["m", "M", "µ"],
  0x14: ["q", "Q", "@"],
  0x1f: ["2", '"', "²"],
  0x20: ["3", "§", "³"],
  0x24: ["7", "/", "{"],
  0x25: ["8", "(", "["],
  0x26: ["9", ")", "]"],
  0x27: ["0", "=", "}"],
  0x2d: ["ß", "?", "\\"],
  0x2e: ["´", "`"],
  0x2f: ["ü", "Ü"],
  0x30: ["+", "*", "~"],
  0x31: ["#", "'"],
  0x32: ["#", "'"],
  0x33: ["ö", "Ö"],
  0x34: ["ä", "Ä"],
  0x35: ["^", "°"],
  0x36: [",", ";"],
  0x37: [".", ":"],
  0x38: ["-", "_"],
  0x64: ["<", ">", "|"],
};

/** On a Mac the third level sits elsewhere: Option + 5 to 9, L, N and 7. */
const DE_MAC: Table = {
  ...DE,
  0x0f: ["l", "L", "@"],
  0x11: ["n", "N", "~"],
  0x14: ["q", "Q", "«"],
  0x1f: ["2", '"', "“"],
  0x20: ["3", "§", "¶"],
  0x22: ["5", "%", "["],
  0x23: ["6", "&", "]"],
  0x24: ["7", "/", "|"],
  0x25: ["8", "(", "{"],
  0x26: ["9", ")", "}"],
  0x27: ["0", "=", "≠"],
  0x2d: ["ß", "?", "¿"],
  0x30: ["+", "*", "±"],
  0x64: ["<", ">", "≤"],
};

const FR: Table = {
  // a↔q, z↔w, and m moves to the right of l.
  ...letters(LETTER),
  0x04: ["q", "Q"],
  0x10: [",", "?"],
  0x14: ["a", "A"],
  0x1a: ["z", "Z"],
  0x1d: ["w", "W"],
  0x08: ["e", "E", "€"],
  0x1e: ["&", "1"],
  0x1f: ["é", "2", "~"],
  0x20: ['"', "3", "#"],
  0x21: ["'", "4", "{"],
  0x22: ["(", "5", "["],
  0x23: ["-", "6", "|"],
  0x24: ["è", "7", "`"],
  0x25: ["_", "8", "\\"],
  0x26: ["ç", "9", "^"],
  0x27: ["à", "0", "@"],
  0x2d: [")", "°", "]"],
  0x2e: ["=", "+", "}"],
  0x2f: ["^", "¨"],
  0x30: ["$", "£", "¤"],
  0x31: ["*", "µ"],
  0x32: ["*", "µ"],
  0x33: ["m", "M"],
  0x34: ["ù", "%"],
  0x35: ["²"],
  0x36: [";", "."],
  0x37: [":", "/"],
  0x38: ["!", "§"],
  0x64: ["<", ">"],
};

const ES: Table = {
  ...letters(LETTER),
  ...digits("1234567890", '!"·$%&/()='),
  0x08: ["e", "E", "€"],
  0x1e: ["1", "!", "|"],
  0x1f: ["2", '"', "@"],
  0x20: ["3", "·", "#"],
  0x21: ["4", "$", "~"],
  0x23: ["6", "&", "¬"],
  0x2d: ["'", "?"],
  0x2e: ["¡", "¿"],
  0x2f: ["`", "^", "["],
  0x30: ["+", "*", "]"],
  0x31: ["ç", "Ç", "}"],
  0x32: ["ç", "Ç", "}"],
  0x33: ["ñ", "Ñ"],
  0x34: ["´", "¨", "{"],
  0x35: ["º", "ª", "\\"],
  0x36: [",", ";"],
  0x37: [".", ":"],
  0x38: ["-", "_"],
  0x64: ["<", ">"],
};

const SE: Table = {
  ...letters(LETTER),
  ...digits("1234567890", '!"#¤%&/()='),
  0x08: ["e", "E", "€"],
  0x1f: ["2", '"', "@"],
  0x20: ["3", "#", "£"],
  0x21: ["4", "¤", "$"],
  0x24: ["7", "/", "{"],
  0x25: ["8", "(", "["],
  0x26: ["9", ")", "]"],
  0x27: ["0", "=", "}"],
  0x2d: ["+", "?", "\\"],
  0x2e: ["´", "`"],
  0x2f: ["å", "Å"],
  0x30: ["¨", "^", "~"],
  0x31: ["'", "*"],
  0x32: ["'", "*"],
  0x33: ["ö", "Ö"],
  0x34: ["ä", "Ä"],
  0x35: ["§", "½"],
  0x36: [",", ";"],
  0x37: [".", ":"],
  0x38: ["-", "_"],
  0x64: ["<", ">", "|"],
};

const RU: Table = {
  ...letters("фисвуапршолдьтщзйкыегмцчня"),
  ...digits("1234567890", '!"№;%:?*()'),
  0x2d: ["-", "_"],
  0x2e: ["=", "+"],
  0x2f: ["х", "Х"],
  0x30: ["ъ", "Ъ"],
  0x31: ["\\", "/"],
  0x32: ["\\", "/"],
  0x33: ["ж", "Ж"],
  0x34: ["э", "Э"],
  0x35: ["ё", "Ё"],
  0x36: ["б", "Б"],
  0x37: ["ю", "Ю"],
  0x38: [".", ","],
  0x64: ["\\", "/"],
};

const TABLES: Readonly<Record<Language, Table>> = {
  us: US,
  uk: UK,
  de: DE,
  fr: FR,
  es: ES,
  se: SE,
  ru: RU,
};

function tableFor({ language, system }: Computer): Table {
  if (language === "de" && system === "mac") return DE_MAC;
  return TABLES[language];
}

/** Third-level characters are only certain where the table is for that system. */
function hasThirdLevel({ language, system }: Computer): boolean {
  if (language === "us" || language === "ru" || language === "uk") return false;
  return system !== "mac" || language === "de";
}

const SHIFT = 0x22;
const ALTGR = 0x40;
const OPTION = 0x44;

/** The character a usage puts on this computer's screen, if it puts one. */
export function charForUsage(
  usage: number,
  computer: Computer,
): string | undefined {
  const [page, id] = hid_usage_page_and_id_from_usage(getHidBaseUsage(usage));
  if (page !== HID_KEYBOARD_USAGE_PAGE) return undefined;
  const levels = tableFor(computer)[id];
  if (!levels) return undefined;
  const mask = getHidImplicitModifierMask(usage);
  if (mask === 0) return levels[0];
  if ((mask & ~SHIFT) === 0) return levels[1];
  const third = computer.system === "mac" ? OPTION : ALTGR;
  if (hasThirdLevel(computer) && (mask & ~third) === 0) return levels[2];
  return undefined;
}

export interface CharLevel {
  char: string;
  /** What has to be held on top of the key itself. */
  with?: "shift" | "altgr";
}

/** Everything one key can print, for the finder. */
export function charsForUsage(usage: number, computer: Computer): CharLevel[] {
  const own = charForUsage(usage, computer);
  if (getHidImplicitModifierMask(usage) !== 0) {
    return own ? [{ char: own }] : [];
  }
  const [page, id] = hid_usage_page_and_id_from_usage(usage);
  if (page !== HID_KEYBOARD_USAGE_PAGE) return [];
  const levels = tableFor(computer)[id];
  if (!levels) return [];
  const out: CharLevel[] = [{ char: levels[0] }];
  if (levels[1]) out.push({ char: levels[1], with: "shift" });
  if (levels[2] && hasThirdLevel(computer)) {
    out.push({ char: levels[2], with: "altgr" });
  }
  return out;
}

/** The usage that prints a character on this computer, modifiers included. */
export function usageForChar(
  char: string,
  computer: Computer,
): number | undefined {
  const table = tableFor(computer);
  const third = hasThirdLevel(computer) ? 3 : 2;
  for (let level = 0; level < third; level += 1) {
    for (const [id, levels] of Object.entries(table)) {
      if (levels[level] !== char) continue;
      // 0x32 and 0x64 are ISO doubles of keys an ANSI board has elsewhere.
      if (Number(id) === 0x32) continue;
      if (Number(id) === 0x64 && computer.language === "us") continue;
      const base = hid_usage_from_page_and_id(
        HID_KEYBOARD_USAGE_PAGE,
        Number(id),
      );
      const mask = level === 0 ? 0 : level === 1 ? 0x02 : ALTGR;
      return withHidImplicitModifiers(base, mask);
    }
  }
  return undefined;
}

export const kb = (id: number) =>
  hid_usage_from_page_and_id(HID_KEYBOARD_USAGE_PAGE, id);
export const media = (id: number) =>
  hid_usage_from_page_and_id(HID_CONSUMER_USAGE_PAGE, id);

/** Keys with a name instead of a character: [on the key, in a sentence]. */
const NAMED: Readonly<Record<number, readonly [string, string]>> = {
  0x28: ["Enter", "Enter"],
  0x29: ["Esc", "Esc"],
  0x2a: ["⌫", "Backspace"],
  0x2b: ["Tab", "Tab"],
  0x2c: ["Space", "Space"],
  0x39: ["Caps", "Caps Lock"],
  0x46: ["Print", "Print Screen"],
  0x47: ["Scroll", "Scroll Lock"],
  0x48: ["Pause", "Pause"],
  0x49: ["Ins", "Insert"],
  0x4a: ["Home", "Home"],
  0x4b: ["Pg ↑", "Page Up"],
  0x4c: ["Del", "Delete"],
  0x4d: ["End", "End"],
  0x4e: ["Pg ↓", "Page Down"],
  0x4f: ["→", "Right arrow"],
  0x50: ["←", "Left arrow"],
  0x51: ["↓", "Down arrow"],
  0x52: ["↑", "Up arrow"],
  0x53: ["Num", "Num Lock"],
  0x54: ["/", "Number pad /"],
  0x55: ["*", "Number pad *"],
  0x56: ["-", "Number pad -"],
  0x57: ["+", "Number pad +"],
  0x58: ["Enter", "Number pad Enter"],
  0x63: [".", "Number pad ."],
  0x65: ["Menu", "Menu"],
  0x66: ["Power", "Power"],
  0x67: ["=", "Number pad ="],
  // The keys behind F24. Most computers know only a few of them.
  0x74: ["Execute", "Execute"],
  0x75: ["Help", "Help"],
  0x76: ["Menu", "Menu, the other one"],
  0x77: ["Select", "Select"],
  0x78: ["Stop", "Stop"],
  0x79: ["Again", "Again"],
  0x7f: ["Mute", "Mute"],
  0x80: ["Vol +", "Louder"],
  0x81: ["Vol −", "Quieter"],
  0x82: ["Caps", "Locking Caps Lock"],
  0x83: ["Num", "Locking Num Lock"],
  0x84: ["Scroll", "Locking Scroll Lock"],
  0x85: [",", "Number pad ,"],
  0x86: ["=", "Number pad = of an AS/400"],
  // Media keys as some keyboards sent them before there was a page for media.
  0xe8: ["Play", "Play or pause"],
  0xe9: ["Stop", "Stop"],
  0xea: ["Prev", "Previous track"],
  0xeb: ["Next", "Next track"],
  0xec: ["Eject", "Eject"],
  0xed: ["Vol +", "Louder"],
  0xee: ["Vol −", "Quieter"],
  0xef: ["Mute", "Mute"],
  0xf0: ["Web", "Open the browser"],
  0xf1: ["Back", "Back"],
  0xf2: ["Forward", "Forward"],
  0xf3: ["Stop", "Stop loading"],
  0xf4: ["Find", "Find"],
  0xf5: ["Scroll ↑", "Scroll up"],
  0xf6: ["Scroll ↓", "Scroll down"],
  0xf7: ["Edit", "Edit"],
  0xf8: ["Sleep", "Sleep"],
  0xf9: ["Lock", "Lock the screen"],
  0xfa: ["Reload", "Reload"],
  0xfb: ["Calc", "Calculator"],
};

/** The computer itself, on a page of its own. */
const SYSTEM_PAGE = 0x01;
const POWER: Readonly<Record<number, readonly [string, string]>> = {
  0x81: ["Power", "Turn the computer off"],
  0x82: ["Sleep", "Put the computer to sleep"],
  0x83: ["Wake", "Wake the computer"],
};

const MEDIA: Readonly<Record<number, readonly [string, string]>> = {
  0x6f: ["Bright +", "Brighter screen"],
  0x70: ["Bright −", "Darker screen"],
  0xb5: ["Next", "Next track"],
  0xb6: ["Prev", "Previous track"],
  0xb7: ["Stop", "Stop"],
  0xcd: ["Play", "Play or pause"],
  0xe2: ["Mute", "Mute"],
  0xe9: ["Vol +", "Louder"],
  0xea: ["Vol −", "Quieter"],
};

const MODIFIERS: Readonly<
  Record<System, readonly (readonly [string, string])[]>
> = {
  mac: [
    ["⌃", "Control"],
    ["⇧", "Shift"],
    ["⌥", "Option"],
    ["⌘", "Command"],
  ],
  windows: [
    ["Ctrl", "Ctrl"],
    ["Shift", "Shift"],
    ["Alt", "Alt"],
    ["Win", "Windows"],
  ],
  linux: [
    ["Ctrl", "Ctrl"],
    ["Shift", "Shift"],
    ["Alt", "Alt"],
    ["Super", "Super"],
  ],
};

export function isModifierUsage(usage: number): boolean {
  const [page, id] = hid_usage_page_and_id_from_usage(getHidBaseUsage(usage));
  return page === HID_KEYBOARD_USAGE_PAGE && id >= 0xe0 && id <= 0xe7;
}

function modifier(id: number, computer: Computer): readonly [string, string] {
  const [sign, name] = MODIFIERS[computer.system][(id - 0xe0) % 4];
  const right = id >= 0xe4;
  if (id === 0xe6 && computer.system !== "mac" && computer.language !== "us") {
    return ["AltGr", "AltGr"];
  }
  return [sign, right ? `Right ${name}` : name];
}

export interface UsageLegend {
  /** What fits on a key. */
  text: string;
  /** What fits in a sentence. */
  name: string;
  /** One character is set large, a word small. */
  char: boolean;
}

export function legendForUsage(usage: number, computer: Computer): UsageLegend {
  const printed = charForUsage(usage, computer);
  if (
    printed !== undefined &&
    getHidImplicitModifierMask(usage) !== 0 &&
    printed.toLocaleLowerCase() !== printed.toLocaleUpperCase()
  ) {
    // A capital on its own key would look exactly like the small letter.
    return {
      text: `⇧${printed}`,
      name: `Capital ${printed}`,
      char: false,
    };
  }
  if (printed !== undefined) {
    const upper =
      getHidImplicitModifierMask(usage) === 0 && printed !== "ß"
        ? printed.toLocaleUpperCase()
        : printed;
    const text = [...upper].length === 1 ? upper : printed;
    return { text, name: text, char: true };
  }

  const mask = getHidImplicitModifierMask(usage);
  const base = getHidBaseUsage(usage);
  const [page, id] = hid_usage_page_and_id_from_usage(base);

  if (mask !== 0) {
    const held = [0, 1, 2, 3]
      .filter((bit) => mask & (0x11 << bit))
      .map((bit) => MODIFIERS[computer.system][bit]);
    const key = legendForUsage(base, computer);
    const glue = computer.system === "mac" ? "" : " ";
    return {
      text: [...held.map(([sign]) => sign), key.text].join(glue),
      name: [...held.map(([, name]) => name), key.name].join(" + "),
      char: false,
    };
  }

  if (page === HID_KEYBOARD_USAGE_PAGE) {
    if (id >= 0xe0 && id <= 0xe7) {
      const [text, name] = modifier(id, computer);
      return { text, name, char: [...text].length === 1 };
    }
    if (id >= 0x3a && id <= 0x45) return word(`F${id - 0x39}`);
    if (id >= 0x68 && id <= 0x73) return word(`F${id - 0x68 + 13}`);
    if (id >= 0x59 && id <= 0x62) {
      const digit = String((id - 0x58) % 10);
      return { text: digit, name: `Number pad ${digit}`, char: true };
    }
    // Extra keys of Japanese, Korean and Brazilian keyboards.
    if (id >= 0x87 && id <= 0x8f) {
      return {
        ...word(`Int ${id - 0x86}`),
        name: `International ${id - 0x86}`,
      };
    }
    if (id >= 0x90 && id <= 0x98) {
      return { ...word(`Lang ${id - 0x8f}`), name: `Language ${id - 0x8f}` };
    }
    const named = NAMED[id];
    if (named) {
      return {
        text: named[0],
        name: named[1],
        char: [...named[0]].length === 1,
      };
    }
  }
  if (page === SYSTEM_PAGE && POWER[id]) {
    return { text: POWER[id][0], name: POWER[id][1], char: false };
  }
  if (page === HID_CONSUMER_USAGE_PAGE && MEDIA[id]) {
    return { text: MEDIA[id][0], name: MEDIA[id][1], char: false };
  }

  const action = findHidActionForUsage(base);
  if (action) return { text: action.label, name: action.name, char: false };
  const labels = hid_usage_get_labels(page, id);
  const text =
    labels.short?.replace(/^Key(board|pad) /, "") ||
    `Key ${page.toString(16)}:${id.toString(16)}`;
  return { text, name: labels.long || labels.med || text, char: false };
}

const word = (text: string): UsageLegend => ({ text, name: text, char: false });

export function detectSystem(): System {
  const platform =
    typeof navigator === "undefined"
      ? ""
      : `${navigator.platform} ${navigator.userAgent}`;
  if (/mac|iphone|ipad/i.test(platform)) return "mac";
  if (/linux|x11|cros/i.test(platform) && !/android/i.test(platform)) {
    return "linux";
  }
  return "windows";
}

interface KeyboardLayoutMapHost {
  keyboard?: { getLayoutMap?: () => Promise<Map<string, string>> };
}

/**
 * Asks the browser what the keys print. Chrome and Edge know; elsewhere the
 * browser language is the best guess, and the person can always change it.
 */
export async function detectLanguage(): Promise<Language> {
  const byBrowser = (): Language => {
    const tag = (navigator.language || "en-US").toLocaleLowerCase();
    if (tag.startsWith("de")) return "de";
    if (tag.startsWith("fr")) return "fr";
    if (tag.startsWith("es")) return "es";
    if (tag.startsWith("sv")) return "se";
    if (tag.startsWith("ru")) return "ru";
    if (tag === "en-gb") return "uk";
    return "us";
  };
  try {
    const map = await (
      navigator as Navigator & KeyboardLayoutMapHost
    ).keyboard?.getLayoutMap?.();
    if (!map || map.size === 0) return byBrowser();
    const at = (code: string) => map.get(code)?.toLocaleLowerCase();
    if (at("KeyQ") === "a") return "fr";
    if (at("KeyY") === "z") return "de";
    if (at("Semicolon") === "ñ") return "es";
    if (at("BracketLeft") === "å") return "se";
    if (at("KeyQ") === "й") return "ru";
    if (at("Backslash") === "#") return "uk";
    if (at("KeyQ") === "q") return "us";
  } catch {
    // Not allowed in this frame. The browser language still helps.
  }
  return byBrowser();
}
