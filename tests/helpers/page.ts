/**
 * Draws the panel's real pages without a browser, so a test can click, type and read like a person.
 *
 * It is a small document of our own: enough for React, nothing about looks or sizes. A test names the page
 * file with page(), says what the panel answers with answers(), and draws it with draw(). Tests that use it live in
 * tests/web/pages.
 */
import fs from "node:fs";
import { register } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

process.env.NODE_ENV = "production";
const g = globalThis as any;
let doc: any;

const list = (node: any) => ((node ??= g).on ??= []) as { type: string; fn: any; capture: boolean; once: boolean }[];
const target = {
  addEventListener(this: any, type: string, fn: any, opts?: any) {
    if (!fn) return;
    const capture = typeof opts === "boolean" ? opts : Boolean(opts?.capture);
    if (list(this).some((l) => l.type === type && l.fn === fn && l.capture === capture)) return;
    list(this).push({ type, fn, capture, once: Boolean(opts?.once) });
    opts?.signal?.addEventListener("abort", () => target.removeEventListener.call(this, type, fn, capture));
  },
  removeEventListener(this: any, type: string, fn: any, opts?: any) {
    const capture = typeof opts === "boolean" ? opts : Boolean(opts?.capture);
    const all = list(this);
    const at = all.findIndex((l) => l.type === type && l.fn === fn && l.capture === capture);
    if (at >= 0) all.splice(at, 1);
  },
};
export class Ev {
  type: string; target: any = null; currentTarget: any = null; bubbles = true; cancelable = true; defaultPrevented = false;
  timeStamp = performance.now(); isTrusted = true; eventPhase = 0; stopped = false; stoppedNow = false; [key: string]: any;
  constructor(type: string, init: object = {}) { this.type = type; Object.assign(this, init); }
  preventDefault() { this.defaultPrevented = true; }
  stopPropagation() { this.stopped = true; }
  stopImmediatePropagation() { this.stopped = this.stoppedNow = true; }
  getModifierState() { return false; }
  composedPath() { return []; }
}
export function dispatch(node: any, event: Ev) {
  event.target = node;
  const up: any[] = [];
  for (let n = node; n; n = n === doc ? g : n === g ? null : n.parentNode) up.push(n);
  const run = (n: any, capture: boolean) => {
    event.currentTarget = n;
    for (const l of [...list(n)]) {
      // What happens to the window itself, Chrome tells its listeners in the order in which they came.
      if (l.type !== event.type || !list(n).includes(l) || (node === g ? !capture : l.capture !== capture)) continue;
      if (l.once) target.removeEventListener.call(n, l.type, l.fn, l.capture);
      try { (typeof l.fn === "function" ? l.fn : l.fn.handleEvent.bind(l.fn)).call(n, event); } catch (e) { errors.push(e); }
      if (event.stoppedNow) return;
    }
  };
  for (const n of [...up].reverse()) { if (event.stopped) break; run(n, true); }
  if (!event.stopped) for (const n of event.bubbles ? up : [node]) { run(n, false); if (event.stopped) break; }
  return !event.defaultPrevented;
}
/** What was thrown inside a listener or while drawing. */
export const errors: unknown[] = [];

class Node_ {
  static ELEMENT_NODE = 1; static TEXT_NODE = 3; static COMMENT_NODE = 8; static DOCUMENT_NODE = 9;
  nodeType = 0; nodeName = ""; parentNode: any = null; childNodes: any[] = []; ownerDocument: any = doc; [key: string]: any;
  get parentElement() { return this.parentNode?.nodeType === 1 ? this.parentNode : null; }
  get firstChild() { return this.childNodes[0] ?? null; }
  get lastChild() { return this.childNodes[this.childNodes.length - 1] ?? null; }
  get nextSibling() { const s = this.parentNode?.childNodes; return s ? s[s.indexOf(this) + 1] ?? null : null; }
  get previousSibling() { const s = this.parentNode?.childNodes; return s ? s[s.indexOf(this) - 1] ?? null : null; }
  get isConnected() { return doc.contains(this); }
  contains(other: any) { for (let n = other; n; n = n.parentNode) if (n === this) return true; return false; }
  getRootNode() { let n: any = this; while (n.parentNode) n = n.parentNode; return n; }
  appendChild(c: any) { return this.insertBefore(c, null); }
  append(...all: any[]) { all.forEach((c) => this.appendChild(typeof c === "string" ? doc.createTextNode(c) : c)); }
  insertBefore(c: any, ref: any) {
    c.parentNode?.removeChild(c);
    const at = ref ? this.childNodes.indexOf(ref) : this.childNodes.length;
    if (at < 0) throw new Error("NotFoundError: insertBefore");
    this.childNodes.splice(at, 0, c); c.parentNode = this; return c;
  }
  removeChild(c: any) {
    const at = this.childNodes.indexOf(c);
    if (at < 0) throw new Error("NotFoundError: removeChild");
    this.childNodes.splice(at, 1);
    if (doc.focused && c.contains(doc.focused)) doc.focused = null;
    c.parentNode = null; return c;
  }
  remove() { this.parentNode?.removeChild(this); }
  get textContent(): string { return this.nodeType === 3 ? this.nodeValue : this.childNodes.filter((c) => c.nodeType !== 8).map((c) => c.textContent).join(""); }
  set textContent(v: any) { for (const c of [...this.childNodes]) this.removeChild(c); if (v !== "" && v != null) this.appendChild(doc.createTextNode(String(v))); }
  dispatchEvent(e: Ev) { return dispatch(this, e); }
}
Object.assign(Node_.prototype, target);
class Text_ extends Node_ { constructor(v: string) { super(); this.nodeType = 3; this.nodeName = "#text"; this.nodeValue = v; } get data() { return this.nodeValue; } set data(v) { this.nodeValue = v; } }
class Comment_ extends Node_ { constructor(v: string) { super(); this.nodeType = 8; this.nodeName = "#comment"; this.nodeValue = v; } }

const HTML = "http://www.w3.org/1999/xhtml";
class HTMLElement_ extends Node_ {
  attrs = new Map<string, string>();
  scrollTop = 0; scrollLeft = 0; scrollWidth = 0; scrollHeight = 0; clientWidth = 0; clientHeight = 0; offsetWidth = 0; offsetHeight = 0; offsetLeft = 0; offsetTop = 0;
  inert = false;
  style: any = { setProperty(k: string, v: string) { this[k] = v; }, removeProperty(k: string) { delete this[k]; }, getPropertyValue(k: string) { return this[k] ?? ""; } };
  constructor(tag: string, ns = HTML) { super(); this.nodeType = 1; this.namespaceURI = ns; this.localName = tag; this.tagName = this.nodeName = ns === HTML ? tag.toUpperCase() : tag; }
  setAttribute(k: string, v: any) { this.attrs.set(k.toLowerCase(), String(v)); if (k.toLowerCase() === "inert") this.inert = true; }
  setAttributeNS(_: string, k: string, v: any) { this.setAttribute(k, v); }
  getAttribute(k: string) { return this.attrs.get(k.toLowerCase()) ?? null; }
  hasAttribute(k: string) { return this.attrs.has(k.toLowerCase()); }
  removeAttribute(k: string) { this.attrs.delete(k.toLowerCase()); if (k.toLowerCase() === "inert") this.inert = false; }
  get id() { return this.getAttribute("id") ?? ""; } set id(v) { this.setAttribute("id", v); }
  get className() { return this.getAttribute("class") ?? ""; } set className(v) { this.setAttribute("class", v); }
  get classList() { const all = () => this.className.split(/\s+/).filter(Boolean); return { contains: (c: string) => all().includes(c), add: (c: string) => { if (!all().includes(c)) this.className = [...all(), c].join(" "); }, remove: (c: string) => { this.className = all().filter((x) => x !== c).join(" "); }, toggle: (c: string, on = !all().includes(c)) => { if (on) this.classList.add(c); else this.classList.remove(c); } }; }
  get disabled() { return this.hasAttribute("disabled"); } set disabled(v) { if (v) this.setAttribute("disabled", ""); else this.removeAttribute("disabled"); }
  get children() { return this.childNodes.filter((c) => c.nodeType === 1); }
  get innerHTML() { return this.textContent; } set innerHTML(v: string) { this.textContent = v; }
  get innerText() { return this.textContent; }
  get offsetParent() { return this.parentNode; }
  getBoundingClientRect() { return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
  getClientRects() { return [this.getBoundingClientRect()]; }
  scrollIntoView() {} scrollTo() {} scrollBy() {} setPointerCapture() {} releasePointerCapture() {} setSelectionRange() {} select() {} animate() { return { cancel() {}, finished: Promise.resolve() }; }
  matches(css: string) { return matches(this, css); }
  closest(css: string) { for (let n: any = this; n?.nodeType === 1; n = n.parentNode) if (matches(n, css)) return n; return null; }
  querySelectorAll(css: string) { return all(this).filter((n) => matches(n, css)); }
  querySelector(css: string) { return this.querySelectorAll(css)[0] ?? null; }
  focus() {
    const can = this.hasAttribute("tabindex") || ["INPUT", "BUTTON", "SELECT", "TEXTAREA"].includes(this.tagName) || (this.tagName === "A" && this.hasAttribute("href"));
    if (!can || this.disabled || !doc.contains(this) || asleep(this)) return;
    const was = doc.focused; if (was === this) return;
    if (was) { doc.focused = null; dispatch(was, new Ev("blur", { bubbles: false, relatedTarget: this })); dispatch(was, new Ev("focusout", { relatedTarget: this })); }
    doc.focused = this; dispatch(this, new Ev("focus", { bubbles: false, relatedTarget: was })); dispatch(this, new Ev("focusin", { relatedTarget: was }));
  }
  blur() { if (doc.focused !== this) return; doc.focused = null; dispatch(this, new Ev("blur", { bubbles: false })); dispatch(this, new Ev("focusout")); }
  click() { press(this); }
}
class HTMLInputElement_ extends HTMLElement_ {
  own: string | null = null; on_ = false; selectionStart = 0; selectionEnd = 0; files: any = [];
  get type() { return (this.getAttribute("type") ?? "text").toLowerCase(); } set type(v) { this.setAttribute("type", v); }
  get name() { return this.getAttribute("name") ?? ""; } set name(v) { this.setAttribute("name", v); }
  get value() { return this.own ?? this.getAttribute("value") ?? ""; } set value(v: any) { this.own = v == null ? "" : String(v); }
  get defaultValue() { return this.getAttribute("value") ?? ""; } set defaultValue(v: any) { this.setAttribute("value", v); }
  get checked() { return this.on_; } set checked(v: any) { this.on_ = Boolean(v); }
  get defaultChecked() { return this.hasAttribute("checked"); } set defaultChecked(v: any) { if (v) this.setAttribute("checked", ""); else this.removeAttribute("checked"); }
}
class HTMLTextAreaElement_ extends HTMLElement_ {
  own: string | null = null; selectionStart = 0; selectionEnd = 0;
  get value() { return this.own ?? this.defaultValue; } set value(v: any) { this.own = v == null ? "" : String(v); }
  get defaultValue() { return this.dflt ?? ""; } set defaultValue(v: any) { this.dflt = String(v); }
}
class HTMLOptionElement_ extends HTMLElement_ { selected = false; defaultSelected = false; get value() { return this.getAttribute("value") ?? this.textContent; } set value(v: any) { this.setAttribute("value", v); } }
class HTMLSelectElement_ extends HTMLElement_ {
  multiple = false;
  get options() { return all(this).filter((n) => n.tagName === "OPTION"); }
  get value() { const o = this.options; return (o.find((x: any) => x.selected) ?? o[0])?.value ?? ""; }
  set value(v: any) { this.options.forEach((o: any) => { o.selected = o.value === String(v); }); }
}
class HTMLButtonElement_ extends HTMLElement_ { get type() { return this.getAttribute("type") ?? "submit"; } set type(v) { this.setAttribute("type", v); } }
class HTMLAnchorElement_ extends HTMLElement_ {
  get target() { return this.getAttribute("target") ?? ""; } get download() { return this.getAttribute("download") ?? ""; }
  get address() { return new URL(this.getAttribute("href") ?? "", place.href); }
  get href() { return this.address.href; } get origin() { return this.address.origin; } get pathname() { return this.address.pathname; } get search() { return this.address.search; } get hash() { return this.address.hash; }
}
class HTMLIFrameElement_ extends HTMLElement_ {}
class HTMLCanvasElement_ extends HTMLElement_ { getContext() { return null; } }
const CLASS: Record<string, any> = { a: HTMLAnchorElement_, input: HTMLInputElement_, textarea: HTMLTextAreaElement_, option: HTMLOptionElement_, select: HTMLSelectElement_, button: HTMLButtonElement_, iframe: HTMLIFrameElement_, canvas: HTMLCanvasElement_ };

const all = (node: any): any[] => node.childNodes.flatMap((c: any) => (c.nodeType === 1 ? [c, ...all(c)] : []));
const asleep = (node: any) => { for (let n = node; n; n = n.parentNode) if (n.inert) return true; return false; };

/* Selectors: tag, #id, .class, [attribute], :not(), :is(), :disabled, :focus-visible, descendants, commas. */
const split = (css: string, by: RegExp) => { const out = [""]; let depth = 0, quote = ""; for (const c of css) { if (quote) { if (c === quote) quote = ""; } else if (c === '"' || c === "'") quote = c; else if ("([".includes(c)) depth++; else if (")]".includes(c)) depth--; if (!depth && !quote && by.test(c)) out.push(""); else out[out.length - 1] += c; } return out.map((s) => s.trim()).filter(Boolean); };
function simple(node: any, css: string): boolean {
  const parts = css.match(/::?[\w-]+(\((?:[^()]|\([^()]*\))*\))?|\[[^\]]*\]|[#.][\w-]+|^[\w*-]+/g) ?? [];
  return parts.every((p) => {
    if (p[0] === "#") return node.id === p.slice(1);
    if (p[0] === ".") return node.classList.contains(p.slice(1));
    if (p[0] === "[") { const [, k, op, v] = /^\[([\w-]+)\s*(?:([~^$*|]?=)\s*["']?(.*?)["']?)?\]$/.exec(p)!; const has = k === "disabled" ? (node.disabled ? "" : null) : node.getAttribute(k); return op === undefined ? has !== null : has !== null && (op === "=" ? has === v : op === "^=" ? has.startsWith(v) : op === "$=" ? has.endsWith(v) : has.includes(v)); }
    if (p[0] === ":") { const [, name, , inner] = /^::?([\w-]+)(\((.*)\))?$/s.exec(p)!; return name === "not" ? !matches(node, inner) : name === "is" || name === "where" ? matches(node, inner) : name === "disabled" ? node.disabled : name === "enabled" ? !node.disabled : name === "focus" || name === "focus-visible" ? doc.focused === node : name === "checked" ? node.checked : false; }
    return p === "*" || node.localName === p.toLowerCase();
  });
}
function matches(node: any, css: string): boolean {
  return split(css, /,/).some((one) => {
    const steps = split(one, /\s/).filter((s) => s !== ">");
    if (!simple(node, steps.pop()!)) return false;
    let n = node.parentNode;
    while (steps.length) { while (n?.nodeType === 1 && !simple(n, steps[steps.length - 1])) n = n.parentNode; if (n?.nodeType !== 1) return false; steps.pop(); n = n.parentNode; }
    return true;
  });
}

class Document_ extends Node_ {
  focused: any = null; visibilityState = "visible"; hidden = false; oninput = null; readyState = "complete"; cookie = ""; title = ""; compatMode = "CSS1Compat";
  constructor() { super(); this.nodeType = 9; this.nodeName = "#document"; this.ownerDocument = null; }
  get defaultView() { return g; }
  get activeElement() { return this.focused ?? this.body; }
  createElement(tag: string) { return new (CLASS[tag] ?? HTMLElement_)(tag); }
  createElementNS(ns: string, tag: string) { return ns === HTML ? this.createElement(tag) : new HTMLElement_(tag, ns); }
  createTextNode(v: string) { return new Text_(v); }
  createComment(v: string) { return new Comment_(v); }
  getElementById(id: string) { return all(this).find((n) => n.id === id) ?? null; }
  querySelectorAll(css: string) { return all(this).filter((n) => matches(n, css)); }
  querySelector(css: string) { return this.querySelectorAll(css)[0] ?? null; }
  hasFocus() { return true; }
  getSelection() { return null; }
  execCommand() { return false; }
}
doc = new Document_();
doc.documentElement = doc.appendChild(new HTMLElement_("html"));
doc.head = doc.documentElement.appendChild(new HTMLElement_("head"));
doc.body = doc.documentElement.appendChild(new HTMLElement_("body"));
export const root = doc.body.appendChild(new HTMLElement_("div")); root.id = "root";

const store = new Map<string, string>();
const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } };
export const reloads = { count: 0 };
let here = new URL("http://panel.test/");
const entries: { state: any; url: string }[] = [{ state: null, url: here.href }];
let at = 0;
const place: any = { reload() { reloads.count++; }, assign(u: string) { visits.push(u); }, replace(u: string) { visits.push(u); }, toString() { return here.href; } };
for (const part of ["href", "origin", "protocol", "host", "hostname", "port", "pathname", "search", "hash"] as const) Object.defineProperty(place, part, { get: () => here[part], set: (v: string) => void visits.push(v), enumerable: true });
/** Where a page sent the whole window. */
export const visits: string[] = [];
const past: any = {
  get state() { return entries[at].state; }, get length() { return entries.length; },
  pushState(state: any, _: string, url?: string) { entries.splice(at + 1); if (url) here = new URL(url, here); entries.push({ state, url: here.href }); at++; },
  replaceState(state: any, _: string, url?: string) { if (url) here = new URL(url, here); entries[at] = { state, url: here.href }; },
  go(n: number) { setTimeout(() => { if (!entries[at + n]) return; at += n; here = new URL(entries[at].url); dispatch(g, new Ev("popstate", { state: entries[at].state, bubbles: false })); }, 1); },
  back() { past.go(-1); }, forward() { past.go(1); },
};
/** Opens the panel at an address, as typing it into the browser does. */
export const openAt = (url: string) => { here = new URL(url, here); entries.length = 0; entries.push({ state: null, url: here.href }); at = 0; };
class Watcher { constructor(_: any) {} observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } }
const put = (name: string, value: any) => Object.defineProperty(g, name, { value, writable: true, configurable: true, enumerable: true });
for (const [name, value] of Object.entries({
  window: g, self: g, top: g, parent: g, document: doc, ...target, localStorage: storage, sessionStorage: storage,
  location: place, history: past,
  Node: Node_, Element: HTMLElement_, HTMLElement: HTMLElement_, SVGElement: HTMLElement_, HTMLInputElement: HTMLInputElement_, HTMLTextAreaElement: HTMLTextAreaElement_, HTMLSelectElement: HTMLSelectElement_, HTMLButtonElement: HTMLButtonElement_, HTMLIFrameElement: HTMLIFrameElement_,
  matchMedia: (media: string) => ({ matches: /pointer: fine/.test(media), media, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
  requestAnimationFrame: (fn: any) => setTimeout(() => fn(performance.now()), 4), cancelAnimationFrame: (id: any) => clearTimeout(id),
  ResizeObserver: Watcher, MutationObserver: Watcher, IntersectionObserver: Watcher, getComputedStyle: () => ({ getPropertyValue: () => "" }), getSelection: () => null, scrollTo() {}, open() {}, innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
})) put(name, value);

/* ── What a person does ── */
export const wait = (ms = 0) => new Promise<void>((done) => setTimeout(done, ms));
export async function until(what: string, test: () => unknown, ms = 4000): Promise<any> {
  const end = Date.now() + ms;
  for (;;) { const got = test(); if (got) return got; if (Date.now() > end) throw new Error(`never happened: ${what}\n--- on the page ---\n${text()}`); await wait(5); }
}
/** Clicks as a mouse does. Says no where a mouse could not. */
export function press(node: any, more: object = {}) {
  if (!node) throw new Error("nothing to press");
  if (!doc.contains(node)) throw new Error("it is no longer on the page");
  if (asleep(node)) throw new Error("it lies under a dialog");
  for (let n = node; n?.nodeType === 1; n = n.parentNode) if (/\bpointer-events-none\b/.test(n.className)) throw new Error("it cannot be clicked now");
  const button = node.closest("button, input, select, textarea");
  if (button?.disabled) throw new Error("it is switched off");
  dispatch(node, new Ev("mousedown", { button: 0, ...more }));
  (node.closest("button, input, select, textarea, a, [tabindex]") ?? { focus() {} }).focus();
  dispatch(node, new Ev("mouseup", { button: 0, ...more }));
  const box = node.tagName === "INPUT" && ["checkbox", "radio"].includes(node.type) ? node : null;
  if (box) Object.getOwnPropertyDescriptor(HTMLInputElement_.prototype, "checked")!.set!.call(box, box.type === "radio" ? true : !box.checked);
  const goes = dispatch(node, new Ev("click", { button: 0, detail: 1, ...more }));
  if (box) { dispatch(box, new Ev("input")); dispatch(box, new Ev("change")); }
  if (goes && button?.tagName === "BUTTON" && button.type === "submit") { const form = button.closest("form") ?? (button.getAttribute("form") && doc.getElementById(button.getAttribute("form"))); if (form) dispatch(form, new Ev("submit", { submitter: button })); }
  if (goes && !button && node.closest("label")) { const l = node.closest("label"); const c = l.getAttribute("for") ? doc.getElementById(l.getAttribute("for")) : l.querySelector("input, select, textarea"); if (c && c !== node) press(c); }
}
export function type(node: any, value: string) {
  if (!node || asleep(node) || node.disabled) throw new Error("cannot type there");
  node.focus();
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), "value")!.set!.call(node, value);
  dispatch(node, new Ev("input"));
}
export function choose(node: any, value: string) { node.focus(); node.value = value; dispatch(node, new Ev("input")); dispatch(node, new Ev("change")); }
export const key = (k: string, more: object = {}) => dispatch(doc.activeElement, new Ev("keydown", { key: k, ...more }));
export const nodes = (css = "*") => doc.querySelectorAll(css) as any[];
export const nameOf = (n: any) => (n.getAttribute("aria-label") ?? n.textContent ?? "").replace(/\s+/g, " ").trim();
export const button = (name: string | RegExp) => nodes("button, a, [role=button]").find((n) => (typeof name === "string" ? nameOf(n) === name : name.test(nameOf(n))));
export const text = () => doc.body.childNodes.map(shown).join("\n").replace(/\n\s*\n+/g, "\n").trim();
const BLOCK = /^(DIV|P|H\d|LI|UL|TR|TABLE|SECTION|HEADER|NAV|FORM|LABEL|BUTTON|TEXTAREA|INPUT)$/;
const shown = (n: any): string => n.nodeType === 3 ? n.nodeValue : n.nodeType !== 1 ? "" : n.tagName === "INPUT" || n.tagName === "TEXTAREA" ? `\n[${n.type === "checkbox" ? (n.checked ? "x" : " ") : n.value}]` : (BLOCK.test(n.tagName) ? "\n" : "") + n.childNodes.map(shown).join("") + (BLOCK.test(n.tagName) ? "\n" : "");

/* ── The panel's pages, with pictures left out: only the build can bring those in ── */
const PROJECT = path.resolve(import.meta.dirname, "../..");
const pictures = path.join(PROJECT, "src/web/art/Pictures.tsx");
const without = [...fs.readFileSync(pictures, "utf8").matchAll(/^export (?:function|const) (\w+)/gm)].map(([, name]) => `export const ${name} = () => null;`).join("\n");
register(`data:text/javascript,${encodeURIComponent(`
  export const load = (url, context, next) =>
    url.split("?")[0] === ${JSON.stringify(pathToFileURL(pictures).href)} ? { format: "module", shortCircuit: true, source: ${JSON.stringify(without)} } : next(url, context);
`)}`);
export const page = (file: string): Promise<any> => import(pathToFileURL(path.join(PROJECT, "src/web", file)).href);

export interface Asked { method: string; url: string; data: any; config: any }
export const asked: Asked[] = [];
let going = 0;
/** Waits until nothing has been asked for a moment, but not for ever. */
export async function quiet(ms = 40, most = 2500) { const end = Date.now() + most; let calm = Date.now(); while (Date.now() < end) { if (going) calm = Date.now(); if (Date.now() - calm > ms) return true; await wait(5); } return false; }
/** Answers what the pages ask for. Give back { status, data } or just the data; throw nothing to say the panel is away. */
export async function answers(how: (call: Asked) => any) {
  const axios = (await import("axios")).default;
  axios.defaults.adapter = async (config: any) => {
    let data = config.data; try { if (typeof data === "string") data = JSON.parse(data); } catch {}
    const call = { method: (config.method ?? "get").toUpperCase(), url: config.url, data, config };
    asked.push(call);
    going++;
    let said: any; try { said = await how(call); } finally { going--; }
    if (said === undefined) throw new axios.AxiosError("Network Error", "ERR_NETWORK", config);
    const full = said && typeof said === "object" && "status" in said && "data" in said ? said : { status: 200, data: said };
    const response = { ...full, statusText: "", headers: {}, config, request: {} };
    if (full.status >= 200 && full.status < 300) return response;
    throw new axios.AxiosError(`Request failed with status code ${full.status}`, full.status < 500 ? "ERR_BAD_REQUEST" : "ERR_BAD_RESPONSE", config, {}, response as any);
  };
  return axios;
}
/** Draws something, and gives back how to draw something else and how to leave. */
export async function draw(what: any) {
  errors.length = 0;
  const { createRoot } = await import("react-dom/client");
  const made = createRoot(root, { onUncaughtError: (e: unknown) => errors.push(e), onCaughtError: (e: unknown) => errors.push(e) } as any);
  made.render(what);
  await wait(10);
  if (errors.length) { const e: any = errors[0]; throw new Error("while drawing: " + (e?.stack ?? e)); }
  return { again: async (next: any) => { made.render(next); await wait(10); }, leave: async () => { made.unmount(); await wait(10); } };
}
