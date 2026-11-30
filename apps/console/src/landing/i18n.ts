/**
 * PT/EN switch for the static landing. The Portuguese copy lives in
 * landing.html; elements marked `data-i18n="<key>"` swap their markup for the
 * English entry in `EN`. The choice is shared with the docs page and the
 * console through the same `awall_lang` storage key.
 */
import { EN, EN_ATTRS, EN_META } from "./copy-en";

export type Lang = "pt" | "en";

const STORAGE_KEY = "awall_lang";
const LEGACY_STORAGE_KEY = "awall_landing_lang";

function initialLang(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY);
    if (saved === "pt" || saved === "en") return saved;
  } catch {
    // Ignore storage access failures in restricted browsing contexts.
  }
  return navigator.language.toLowerCase().startsWith("en") ? "en" : "pt";
}

let current: Lang = initialLang();
const listeners: Array<(lang: Lang) => void> = [];

export function lang(): Lang {
  return current;
}

/** Pick the copy for the current language; for strings built in scripts. */
export function t(pt: string, en: string): string {
  return current === "en" ? en : pt;
}

export function onLangChange(listener: (lang: Lang) => void): void {
  listeners.push(listener);
}

type Snapshot = { title: string; description: string; html: Map<Element, string>; attrs: Map<Element, Map<string, string>> };

function snapshot(): Snapshot {
  const html = new Map<Element, string>();
  for (const element of document.querySelectorAll("[data-i18n]")) html.set(element, element.innerHTML);
  const attrs = new Map<Element, Map<string, string>>();
  for (const element of document.querySelectorAll("[data-i18n-attr]")) {
    const saved = new Map<string, string>();
    for (const name of Object.keys(EN_ATTRS[element.getAttribute("data-i18n-attr") ?? ""] ?? {})) {
      saved.set(name, element.getAttribute(name) ?? "");
    }
    attrs.set(element, saved);
  }
  const description = document.querySelector('meta[name="description"]')?.getAttribute("content") ?? "";
  return { title: document.title, description, html, attrs };
}

let pt: Snapshot | null = null;

function apply(): void {
  pt ??= snapshot();
  const en = current === "en";
  document.documentElement.lang = en ? "en" : "pt-BR";
  document.title = en ? EN_META.title : pt.title;
  document.querySelector('meta[name="description"]')?.setAttribute("content", en ? EN_META.description : pt.description);
  for (const [element, original] of pt.html) {
    const key = element.getAttribute("data-i18n") ?? "";
    const next = en ? (EN[key] ?? original) : original;
    if (element.innerHTML !== next) element.innerHTML = next;
  }
  for (const [element, saved] of pt.attrs) {
    const english = EN_ATTRS[element.getAttribute("data-i18n-attr") ?? ""] ?? {};
    for (const [name, original] of saved) element.setAttribute(name, en ? (english[name] ?? original) : original);
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-lang]")) {
    button.setAttribute("aria-pressed", String(button.dataset["lang"] === current));
  }
}

export function setLang(next: Lang): void {
  current = next;
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // Ignore storage access failures in restricted browsing contexts.
  }
  apply();
  listeners.forEach((listener) => listener(next));
}

/** Translate the page to the saved language and wire the PT/EN buttons. */
export function mountLang(): void {
  apply();
  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-lang]")) {
    button.addEventListener("click", () => {
      const chosen = button.dataset["lang"];
      if ((chosen === "pt" || chosen === "en") && chosen !== current) setLang(chosen);
    });
  }
}
