import { mountAbuse } from "./abuse";
import { $, $$, trackVisible } from "./dom";
import { mountDust } from "./dust";
import { Flow } from "./flow";
import { mountLang } from "./i18n";
import { mountRefund } from "./refund";
import { mountStars } from "./stars";
import { typeOnScroll } from "./typing";

const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

// Before anything reads the copy: the typing terminals capture their text on mount.
mountLang();

/* ------------------------------------------------------------------------ */
/* Reveal on scroll                                                         */
/* ------------------------------------------------------------------------ */

const reveal = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add("in");
      reveal.unobserve(entry.target);
    }
  },
  { threshold: 0.15 },
);
$$(".rv").forEach((element) => reveal.observe(element));

/* ------------------------------------------------------------------------ */
/* Tabs                                                                     */
/* ------------------------------------------------------------------------ */

/** Show the pane at the same index as the clicked button. */
function bindTabs(root: Element, buttons: string, panes: string): void {
  const triggers = $$<HTMLButtonElement>(buttons, root);
  const targets = $$<HTMLElement>(panes, root);
  triggers.forEach((trigger, index) => {
    trigger.addEventListener("click", () => {
      triggers.forEach((other) => other.classList.remove("on"));
      targets.forEach((pane) => pane.classList.remove("on"));
      trigger.classList.add("on");
      targets[index]?.classList.add("on");
    });
  });
}

$$("[data-tabs]").forEach((root) => bindTabs(root, ".tabs button", ".tab"));
$$("[data-cardtabs]").forEach((root) => bindTabs(root, ".cardtabs button", ".cardpane"));

// Each .term-big terminal types its content once when it scrolls into view.
// The hidden "accepts" pane types the first time its tab shows it.
$$<HTMLElement>("pre.term-big").forEach((pane) => typeOnScroll(pane));

/* ------------------------------------------------------------------------ */
/* Hero simulation                                                          */
/* ------------------------------------------------------------------------ */

// The simulation the viewer can drive. Under reduced motion it starts still
// and only moves when asked.
const heroStage = $<HTMLElement>("#sim .stage");
const hero = heroStage ? Flow.create(heroStage, $<HTMLElement>("#sim .term"), reduced.matches ? "manual" : "auto") : null;
const heroVisible = heroStage ? trackVisible(heroStage) : null;
if (hero) {
  for (const button of $$<HTMLButtonElement>("#sim .ctrl button")) {
    button.addEventListener("click", () => {
      const action = button.dataset["a"];
      if (action === "req") {
        hero.manual();
        hero.send();
      } else if (action === "burst") {
        hero.burst();
      } else if (action === "stellar" || action === "pix") {
        hero.manual();
        hero.pay(action);
      } else if (action === "auto") {
        hero.auto();
      }
    });
  }
}

/* ------------------------------------------------------------------------ */
/* Story: the active step                                                   */
/* ------------------------------------------------------------------------ */

const storySection = $<HTMLElement>(".story3");
const steps = $$<HTMLElement>(".story .step");
const substep = $<HTMLElement>("[data-substep]");

if (steps.length > 0) {
  const follow = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting || !(entry.target instanceof HTMLElement)) continue;
        steps.forEach((step) => step.classList.remove("on"));
        entry.target.classList.add("on");
        if (substep) substep.textContent = `${steps.indexOf(entry.target) + 1}/${steps.length}`;
      }
    },
    { rootMargin: "-45% 0px -45% 0px" },
  );
  steps.forEach((step) => follow.observe(step));
}

/* ------------------------------------------------------------------------ */
/* Page index: every section, in the header and in the fixed index          */
/* ------------------------------------------------------------------------ */

const pageIndex = $<HTMLElement>("[data-pageindex]");
const indexLinks = [...(pageIndex ? $$<HTMLAnchorElement>("a", pageIndex) : []), ...$$<HTMLAnchorElement>("nav .links a")];
const sections = [...new Set(indexLinks.map((link) => link.hash))]
  .map((hash) => document.getElementById(hash.slice(1)))
  .filter((section): section is HTMLElement => section !== null);

/** The section that crosses the middle of the viewport, or the last one once the page bottoms out. */
function currentSection(): HTMLElement | undefined {
  const mid = innerHeight * 0.5;
  if (innerHeight + scrollY >= document.documentElement.scrollHeight - 2) return sections[sections.length - 1];
  return [...sections].reverse().find((section) => section.getBoundingClientRect().top <= mid) ?? sections[0];
}

function syncIndex(): void {
  const current = currentSection();
  const hash = current ? `#${current.id}` : "";
  indexLinks.forEach((link) => link.classList.toggle("on", link.hash === hash));
  if (substep && current?.id !== "como") substep.textContent = "";
  // The fixed index stays out of the way of the hero, which has its own CTA.
  const hero = sections[0];
  if (pageIndex && hero) pageIndex.classList.toggle("show", hero.getBoundingClientRect().bottom < innerHeight * 0.5);
}

for (const link of indexLinks) {
  link.addEventListener("click", (event) => {
    const target = document.getElementById(link.hash.slice(1));
    if (!target) return;
    event.preventDefault();
    target.scrollIntoView({ behavior: reduced.matches ? "auto" : "smooth", block: "start" });
    history.replaceState(null, "", link.hash);
  });
}
addEventListener("scroll", syncIndex, { passive: true });
addEventListener("resize", syncIndex);
syncIndex();

const starCanvas = $<HTMLCanvasElement>(".bg-particles");
if (starCanvas && storySection) mountStars(starCanvas, storySection, reduced);

const dustCanvas = $<HTMLCanvasElement>(".bg-dust");
if (dustCanvas) mountDust(dustCanvas);

/* ------------------------------------------------------------------------ */
/* Recursos                                                                 */
/* ------------------------------------------------------------------------ */

const abuse = $<HTMLElement>("[data-abuse]");
if (abuse) mountAbuse(abuse, reduced.matches);

const refund = $<HTMLElement>("[data-refund]");
if (refund) mountRefund(refund, reduced.matches);

// The hero is the only Flow on the page, so one loop drives it while it is
// on screen.
let last = performance.now();
function loop(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (hero && heroVisible?.visible) {
    hero.step(dt);
    hero.draw();
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

/* ------------------------------------------------------------------------ */
/* Closing banner                                                           */
/* ------------------------------------------------------------------------ */

const banner = $<HTMLElement>("[data-scramble]");
if (banner && !reduced.matches) {
  const text = banner.textContent ?? "";
  const glyphs = "#%@*+=-:.░▒▓";
  const seen = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      seen.disconnect();
      const started = performance.now();
      const frame = (now: number): void => {
        const progress = Math.min(1, (now - started) / 1400);
        let out = "";
        for (let i = 0; i < text.length; i += 1) {
          const char = text[i] ?? "";
          const settled = char === " " || char === "\n" || i / text.length < progress;
          out += settled ? char : (glyphs[Math.floor(Math.random() * glyphs.length)] ?? char);
        }
        banner.textContent = out;
        if (progress < 1) requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    },
    { threshold: 0.3 },
  );
  seen.observe(banner);
}
