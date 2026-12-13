import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mkdtemp, readFile, rm, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import vm from "node:vm";
import { build } from "vite";
import { JSDOM } from "jsdom";

const scope = "https://example.test/atlas/";
let directory, html, script;
before(async () => {
  directory = await mkdtemp(join(tmpdir(), "atlas-app-"));
  await build({
    logLevel: "silent",
    build: { outDir: directory, modulePreload: false },
  });
  html = await readFile(join(directory, "index.html"), "utf8");
  const source = new JSDOM(html).window.document
    .querySelector('script[type="module"]')
    .getAttribute("src");
  script = await readFile(join(directory, source), "utf8");
});
after(async () => {
  if (directory) await rm(directory, { recursive: true, force: true });
});

function launch(t, records = {}, language = "fr") {
  const dom = new JSDOM(html, {
    url: scope,
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  t.after(() => dom.window.close());
  const { window } = dom;
  const document = window.document;
  const get = (id) => document.getElementById(id);
  window.localStorage.setItem("atlas.language", language);
  window.localStorage.setItem("atlas.progress.v1", JSON.stringify(records));
  window.scrollTo = window.HTMLElement.prototype.scrollIntoView = () => {};
  window.fetch = async () => {
    throw new Error("Offline");
  };
  get("map").getBoundingClientRect = () => ({
    left: 0,
    top: 0,
    right: 360,
    bottom: 260,
    width: 360,
    height: 260,
  });
  Object.defineProperty(get("map"), "clientWidth", { value: 360 });
  window.eval(script);
  return { window, document, get };
}
const legacyMiss = { n: 1, ok: 0, wrong: 1, lastOK: false };

test("home statistics combine saved and new attempts, including reviews and skips", (t) => {
  const { get, document, window } = launch(
    t,
    {
      "FRA:capital": legacyMiss,
      "AUS:name": { n: 3, ok: 3, wrong: 0, lastOK: true },
    },
    "en",
  );
  assert.equal(get("statPlayed").textContent, "4");
  assert.equal(get("statAccuracy").textContent, "75%");
  assert.equal(get("modeStatsRows").rows.length, 2);
  get("weak").click();
  get("skip").click();
  get("leave").click();
  assert.equal(get("statPlayed").textContent, "5");
  assert.equal(get("statAccuracy").textContent, "60%");
  get("weak").click();
  get("answer").value = "Paris";
  get("answerform").requestSubmit();
  get("next").click();
  get("resultMenu").click();
  assert.equal(get("weak").hidden, true);
  assert.equal(get("statCorrect").textContent, "4");
  assert.equal(get("statPlayed").textContent, "6");
  assert.equal(get("statAccuracy").textContent, "67%");
  document.querySelector('[data-lang="fr"]').click();
  assert.equal(get("statisticsTitle").textContent.trim(), "Statistiques");
  assert.equal(get("modeStatsRows").rows[1].cells[1].textContent, "1 / 3");
  const saved = JSON.parse(window.localStorage.getItem("atlas.progress.v1"));
  assert.equal(launch(t, saved).get("statPlayed").textContent, "6");
});
test("a new player has no accuracy percentage until a question is scored", (t) => {
  const { get } = launch(t);
  assert.equal(get("statPlayed").textContent, "0");
  assert.equal(get("statAccuracy").textContent, "—");
  assert.ok(get("modeStats").hidden);
});

test("clearing statistics preserves reviews across reloads and restarts the counters", (t) => {
  const { get, window } = launch(t, {
    "FRA:capital": legacyMiss,
    "ITA:name": { n: 4, ok: 1, wrong: 3, pending: [5, 10] },
    "AUS:name": { n: 2, ok: 2, wrong: 0, pending: [] },
  });
  const before = window.localStorage.getItem("atlas.progress.v1");
  window.confirm = () => false;
  get("clearStatistics").click();
  assert.equal(window.localStorage.getItem("atlas.progress.v1"), before);
  assert.equal(get("statPlayed").textContent, "7");
  window.confirm = () => true;
  get("clearStatistics").click();
  assert.equal(get("statPlayed").textContent, "0");
  assert.equal(get("statCorrect").textContent, "0");
  assert.equal(get("statAccuracy").textContent, "—");
  assert.equal(get("modeStatsRows").rows.length, 0);
  assert.ok(get("clearStatistics").disabled);
  const saved = JSON.parse(window.localStorage.getItem("atlas.progress.v1"));
  assert.deepEqual(saved["FRA:capital"].pending, [0]);
  assert.deepEqual(saved["ITA:name"].pending, [5, 10]);
  assert.equal(saved["AUS:name"], undefined);
  const app = launch(t, saved);
  assert.equal(app.get("weakList").children.length, 3);
  app.get("weak").click();
  app.get("skip").click();
  app.get("leave").click();
  assert.equal(app.get("statPlayed").textContent, "1");
  assert.equal(app.get("modeStatsRows").rows.length, 1);
  assert.equal(app.get("clearStatistics").disabled, false);
});

test("the 60-second challenge pauses at the menu and scores only submitted answers", (t) => {
  const { get, document, window } = launch(t);
  let now = 0,
    tick;
  Object.defineProperty(window.performance, "now", { value: () => now });
  window.setInterval = (callback) => {
    tick = callback;
    return 1;
  };
  window.clearInterval = () => {
    tick = null;
  };
  document.querySelector('[name="mode"][value="capital"]').click();
  get("count").value = "timed";
  get("start").click();
  assert.match(get("progress").textContent, /60 s/);
  get("skip").click();
  get("next").click();
  now = 25_100;
  tick();
  assert.match(get("progress").textContent, /35 s/);
  get("leave").click();
  assert.equal(tick, null);
  now += 90_000;
  get("resume").click();
  assert.match(get("progress").textContent, /35 s/);
  now += 34_900;
  tick();
  assert.equal(get("results").hidden, false);
  assert.match(get("total").textContent, /^0 \/ 1/);
  assert.equal(get("resultTitle").textContent, "Temps écoulé !");
  assert.equal(tick, null);
  get("resultMenu").click();
  assert.ok(get("resume").hidden);
  assert.equal(get("statPlayed").textContent, "1");
});

test("an answer submitted at the time limit is not recorded", (t) => {
  const { get, window } = launch(t, {}, "en");
  let now = 0;
  Object.defineProperty(window.performance, "now", { value: () => now });
  get("count").value = "timed";
  get("start").click();
  now = 60_000;
  get("skip").click();
  assert.equal(get("total").textContent, "No questions answered.");
  assert.ok(get("retry").disabled);
  get("resultMenu").click();
  assert.equal(get("statPlayed").textContent, "0");
});

test("the language picker sits in the header and translates the selected mode and region", (t) => {
  const { document, get, window } = launch(t);
  assert.ok(get("languageMenu").closest("header.postcard"));
  assert.equal(document.documentElement.lang, "fr");
  assert.ok(get("game").hidden);
  document.querySelector('[name="mode"][value="city"]').click();
  assert.match(get("modeDescription").textContent, /ville/);
  document.querySelector('[data-lang="en"]').click();
  assert.match(get("modeDescription").textContent, /Place the city/);
  assert.equal(window.localStorage.getItem("atlas.language"), "en");
  document.querySelector('[name="mode"][value="capital"]').click();
  get("region").value = "Oceania";
  get("start").click();
  assert.ok(get("home").hidden);
  assert.equal(document.activeElement, get("answer"));
  assert.match(get("question").textContent, /capital|Nauru/);
});
test("changing language and home settings retains a paused written question and its feedback", (t) => {
  const { get, document, window } = launch(t, { "FRA:capital": legacyMiss });
  get("weak").click();
  assert.match(get("question").textContent, /France/);
  assert.equal(get("capitalMarkers").getAttribute("display"), "inline");
  get("leave").click();
  get("format").value = "10";
  document.querySelector('[data-lang="en"]').click();
  get("resume").click();
  assert.match(get("question").textContent, /capital/);
  assert.ok(get("choices").hidden);
  get("answer").value = "Paris";
  get("answerform").dispatchEvent(
    new window.Event("submit", { cancelable: true }),
  );
  assert.match(get("feedback").textContent, /Correct!/);
  get("next").click();
  assert.match(get("total").textContent, /100%/);
  get("resultMenu").click();
  assert.ok(get("weak").hidden);
});
test("multiple choice review keeps the original number of answers", (t) => {
  const { get } = launch(
    t,
    { "FRA:capital": { ...legacyMiss, pending: [5] } },
    "en",
  );
  get("weak").click();
  const options = [...get("choices").children];
  assert.equal(options.length, 5);
  options.find((button) => button.textContent !== "Paris").click();
  assert.ok(get("choices").hidden);
  assert.match(get("feedback").textContent, /Paris/);
  get("next").click();
  get("retry").click();
  assert.equal(get("choices").children.length, 5);
});
test("a country tap scores immediately while dragging and tapping water leave the round open", (t) => {
  const { get, window } = launch(t, { "FRA:click": legacyMiss }, "en");
  get("weak").click();
  const map = get("map");
  map.setPointerCapture = () => {};
  const france = map.querySelector('path[data-id="FRA"]');
  const pointer = (node, type, x) =>
    node.dispatchEvent(
      new window.MouseEvent(type, { bubbles: true, clientX: x, clientY: 100 }),
    );
  assert.ok(get("confirmPlace").hidden);
  pointer(france, "pointerdown", 100);
  pointer(map, "pointermove", 145);
  pointer(map, "pointerup", 145);
  pointer(map, "pointerdown", 100);
  pointer(map, "pointerup", 100);
  assert.ok(get("feedback").hidden);
  pointer(france, "pointerdown", 100);
  pointer(map, "pointerup", 100);
  assert.match(get("feedback").textContent, /Correct!/);
  assert.match(get("score").textContent, /1 \/ 1/);
});

test("Enter shows the correction and the first click on Next advances exactly one question", (t) => {
  const { document, get, window } = launch(t, {
    "FRA:capital": legacyMiss,
    "ITA:capital": legacyMiss,
  });
  const enter = (type, options = {}) => {
    const event = new window.KeyboardEvent(type, {
      key: "Enter",
      bubbles: true,
      cancelable: true,
      ...options,
    });
    document.activeElement.dispatchEvent(event);
    return event;
  };
  get("weak").click();
  const answer = get("answer");
  answer.value = "Paris";
  enter("keydown", { isComposing: true });
  assert.equal(document.activeElement, answer);
  assert.ok(get("feedback").hidden);
  assert.ok(enter("keydown").defaultPrevented);
  assert.equal(document.activeElement, get("feedback"));
  assert.ok(enter("keydown", { repeat: true }).defaultPrevented);
  enter("keyup");
  assert.match(get("progress").textContent, /1 \/ 2/);
  const next = get("next");
  assert.equal(next.hidden, false);
  for (const type of [
    "pointerdown",
    "mousedown",
    "pointerup",
    "mouseup",
    "click",
  ]) {
    const event = new window.MouseEvent(type, {
      bubbles: true,
      cancelable: true,
    });
    next.dispatchEvent(event);
    assert.equal(event.defaultPrevented, false);
  }
  assert.equal(document.activeElement, answer);
  assert.match(get("progress").textContent, /2 \/ 2/);
  get("leave").click();
  assert.equal(get("resume").parentElement, get("start").parentElement);
  assert.equal(get("resume").hidden, false);
  get("resume").click();
  answer.value = "Rome";
  enter("keydown");
  enter("keyup");
  assert.equal(document.activeElement, get("feedback"));
  enter("keydown");
  assert.equal(get("results").hidden, false);
});

test("a city marker can be adjusted with the keyboard before scoring", (t) => {
  const { get, window } = launch(t, { "AUS-sydney:city": legacyMiss }, "en");
  get("weak").click();
  assert.match(get("question").textContent, /Sydney/);
  assert.equal(get("confirmPlace").disabled, true);
  get("map").dispatchEvent(
    new window.KeyboardEvent("keydown", { key: "ArrowRight" }),
  );
  assert.equal(get("confirmPlace").disabled, false);
  assert.ok(get("feedback").hidden);
  get("confirmPlace").click();
  assert.match(get("feedback").textContent, /km/);
  get("next").click();
  assert.match(get("breakdown").textContent, /1\/1 cities placed/);
});
test("the production worker precaches all assets and serves offline requests at a project subpath", async () => {
  const listeners = {};
  const stored = new Set();
  const cache = {
    addAll: async (requests) =>
      requests.forEach((request) => stored.add(request.url)),
    match: async (request) =>
      stored.has(request.url ?? request) ? (request.url ?? request) : undefined,
  };
  const source = await readFile(join(directory, "sw.js"), "utf8");
  vm.runInNewContext(source, {
    URL,
    Request,
    self: {
      registration: { scope },
      skipWaiting: async () => {},
      clients: { claim: async () => {} },
      addEventListener: (type, fn) => (listeners[type] = fn),
    },
    caches: { open: async () => cache, keys: async () => [] },
    fetch: () => {
      throw new Error("Offline");
    },
  });
  let pending;
  listeners.install({ waitUntil: (value) => (pending = value) });
  await pending;
  for (const entry of await readdir(directory, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile() || ["sw.js", ".nojekyll"].includes(entry.name))
      continue;
    const url = new URL(
      join(entry.parentPath, entry.name).slice(directory.length + 1),
      scope,
    ).href;
    assert.ok(stored.has(url), url);
    listeners.fetch({
      request: { method: "GET", mode: "cors", url },
      respondWith: (value) => (pending = value),
    });
    assert.equal(await pending, url);
  }
  listeners.fetch({
    request: { method: "GET", mode: "navigate", url: scope },
    respondWith: (value) => (pending = value),
  });
  assert.equal(await pending, scope + "index.html");
});
