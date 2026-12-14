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

function launch(t, records = {}, language = "fr", beforeParse) {
  const dom = new JSDOM(html, {
    url: scope,
    runScripts: "outside-only",
    pretendToBeVisual: true,
    beforeParse,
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

test("the headphone buttons share the saved mute setting and expose their state", (t) => {
  const { get, document, window } = launch(t, {}, "fr", window => {
    window.AudioContext = class {};
    window.localStorage.setItem("atlas.sound", "off");
  });
  const home = get("home").querySelector("button[data-sound]");
  const game = get("game").querySelector("button[data-sound]");
  assert.equal(home.hidden, false);
  assert.equal(home.getAttribute("aria-label"), "Son");
  assert.equal(home.getAttribute("aria-pressed"), "false");
  home.click();
  assert.equal(game.getAttribute("aria-pressed"), "true");
  assert.equal(window.localStorage.getItem("atlas.sound"), "on");
  document.querySelector('[data-lang="en"]').click();
  assert.equal(game.getAttribute("aria-label"), "Sound");
  get("start").click();
  game.click();
  assert.equal(home.getAttribute("aria-pressed"), "false");
  assert.equal(window.localStorage.getItem("atlas.sound"), "off");
});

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
  const { get, document } = launch(t, { "FRA:capital": legacyMiss });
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
  get("answerform").querySelector("button").click();
  assert.match(get("feedback").textContent, /Correct!/);
  assert.equal(document.activeElement, get("next"));
  get("next").click();
  assert.equal(document.activeElement, get("resultTitle"));
  assert.match(get("total").textContent, /100%/);
  get("resultMenu").click();
  assert.ok(get("weak").hidden);
});
test("multiple choice review keeps the original number of answers", (t) => {
  const { get, document } = launch(
    t,
    { "FRA:capital": { ...legacyMiss, pending: [5] } },
    "en",
  );
  get("weak").click();
  const options = [...get("choices").children];
  assert.equal(options.length, 5);
  assert.equal(document.activeElement, options[0]);
  options.find((button) => button.textContent !== "Paris").click();
  assert.equal(document.activeElement, get("next"));
  assert.ok(get("choices").hidden);
  assert.match(get("feedback").textContent, /Paris/);
  get("next").click();
  get("retry").click();
  assert.equal(get("choices").children.length, 5);
});
test("country taps change the selection and only confirmation scores it", (t) => {
  const { get, window, document } = launch(t, { "FRA:click": legacyMiss }, "en");
  get("weak").click();
  const map = get("map");
  map.setPointerCapture = () => {};
  const france = map.querySelector('path[data-id="FRA"]');
  const italy = map.querySelector('path[data-id="ITA"]');
  const confirm = get("confirmPlace");
  const pointer = (node, type, x, pointerId = 1) =>
    node.dispatchEvent(Object.assign(
      new window.MouseEvent(type, { bubbles: true, clientX: x, clientY: 100 }),
      { pointerId },
    ));
  assert.equal(confirm.hidden, false);
  assert.equal(confirm.disabled, true);
  pointer(france, "pointerdown", 100);
  pointer(map, "pointermove", 145);
  pointer(map, "pointerup", 145);
  pointer(map, "pointerdown", 100);
  pointer(map, "pointerup", 100);
  assert.ok(get("feedback").hidden);
  assert.equal(confirm.disabled, true);
  assert.equal(document.activeElement, map);
  pointer(italy, "pointerdown", 100);
  pointer(map, "pointerup", 100);
  assert.ok(italy.classList.contains("target"));
  assert.equal(confirm.disabled, false);
  pointer(france, "pointerdown", 110);
  map.dispatchEvent(new window.WheelEvent("wheel", {
    bubbles: true, cancelable: true, clientX: 110, clientY: 100, deltaY: -120, ctrlKey: true,
  }));
  pointer(map, "pointerup", 110);
  assert.ok(italy.classList.contains("target"), "a wheel zoom must preserve the selection");
  pointer(france, "pointerdown", 110);
  get("zin").click();
  pointer(map, "pointerup", 110);
  assert.ok(italy.classList.contains("target"), "a zoom button must preserve the selection");
  const widthBeforePinch = Number(map.getAttribute("viewBox").split(" ")[2]);
  pointer(france, "pointerdown", 110);
  pointer(france, "pointerdown", 135, 2);
  pointer(map, "pointermove", 145, 2);
  pointer(map, "pointerup", 145, 2);
  pointer(map, "pointerup", 110);
  assert.ok(Number(map.getAttribute("viewBox").split(" ")[2]) < widthBeforePinch);
  assert.ok(italy.classList.contains("target"));
  pointer(map, "pointerdown", 100);
  pointer(map, "pointerdown", 150, 2);
  pointer(map, "lostpointercapture", 150, 2);
  const beforeDrag = map.getAttribute("viewBox").split(" ").map(Number);
  pointer(map, "pointermove", 120);
  pointer(map, "pointerup", 120);
  const afterDrag = map.getAttribute("viewBox").split(" ").map(Number);
  assert.ok(afterDrag[0] < beforeDrag[0]);
  assert.equal(afterDrag[2], beforeDrag[2], "dragging with one finger must preserve the scale");
  assert.ok(italy.classList.contains("target"));
  pointer(france, "pointerdown", 100);
  pointer(map, "pointerup", 100);
  assert.ok(france.classList.contains("target"));
  assert.equal(italy.classList.contains("target"), false);
  get("zin").click();
  assert.ok(get("feedback").hidden);
  assert.match(get("score").textContent, /0 \/ 0/);
  confirm.click();
  assert.equal(document.activeElement, get("next"));
  assert.match(get("feedback").textContent, /Correct!/);
  assert.match(get("score").textContent, /1 \/ 1/);
});

test("scrolling pans the map while a trackpad pinch zooms at the pointer", (t) => {
  const { get, window } = launch(t, { "FRA:click": legacyMiss });
  get("weak").click();
  const map = get("map");
  const frame = () => map.getAttribute("viewBox").split(" ").map(Number);
  const wheel = (options) => map.dispatchEvent(new window.WheelEvent("wheel", {
    bubbles: true, cancelable: true, clientX: 90, clientY: 65, ...options,
  }));
  const [x, y, w, h] = frame();
  wheel({ deltaX: 36 });
  wheel({ deltaY: 26 });
  const [left, top, width, height] = frame();
  assert.equal(width, w);
  assert.equal(height, h);
  assert.equal(left, x + w / 10);
  assert.equal(top, y + h / 10);
  wheel({ deltaY: -12, ctrlKey: true });
  const [zx, zy, zw, zh] = frame();
  assert.ok(zw < width);
  assert.ok(Math.abs((zx + zw / 4) - (left + width / 4)) < 1e-8);
  assert.ok(Math.abs((zy + zh / 4) - (top + height / 4)) < 1e-8);
  assert.equal(get("confirmPlace").disabled, true);
});

test("confirming a wrong country frames both markers across the date line, including after recentering", (t) => {
  const { get, window } = launch(t, { "FJI:click": legacyMiss }, "en");
  get("weak").click();
  const map = get("map");
  map.setPointerCapture = () => {};
  const [x, y, width, height] = map.getAttribute("viewBox").split(" ").map(Number);
  const samoa = map.querySelector('circle[data-id="WSM"]');
  const lon = Number(samoa.getAttribute("cx"));
  const mapY = Number(samoa.getAttribute("cy"));
  for (const type of ["pointerdown", "pointerup"]) {
    samoa.dispatchEvent(Object.assign(new window.Event(type, { bubbles: true }), {
      pointerId: 1,
      clientX: ((lon - x) / width) * 360,
      clientY: ((mapY - y) / height) * 260,
    }));
  }
  assert.ok(get("feedback").hidden);
  get("confirmPlace").click();
  assert.ok(samoa.classList.contains("wrong"));
  assert.ok(map.querySelector('[data-id="FJI"].correct'));
  assert.match(get("targetKey").textContent, /Fiji/);
  assert.match(get("guessKey").textContent, /Samoa/);
  const frame = map.getAttribute("viewBox");
  const [left, top, w, h] = frame.split(" ").map(Number);
  assert.ok(w < 30);
  const segment = [...map.querySelectorAll("line")].find(line => {
    return [1, 2].every(i => {
      const px = Number(line.getAttribute("x" + i));
      const py = Number(line.getAttribute("y" + i));
      return px > left && px < left + w && py > top && py < top + h;
    });
  });
  assert.ok(segment);
  assert.ok(Math.abs(Number(segment.getAttribute("x2")) - (lon + 360)) < 0.001);
  get("zin").click();
  get("reset").click();
  assert.equal(map.getAttribute("viewBox"), frame);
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
  assert.equal(document.activeElement, get("next"));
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
  assert.equal(document.activeElement, get("next"));
  get("leave").click();
  get("resume").click();
  assert.equal(document.activeElement, get("next"));
  document.activeElement.click();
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
test("the 200 km placement radius applies to capitals and other cities", (t) => {
  for (const [id, longitude, latitude] of [
    ["FRA-capital", 2.33, 48.87],
    ["AUS-sydney", 151.2094, -33.865],
  ]) {
    for (const distance of [199, 201]) {
      const { get, window } = launch(t, { [id + ":city"]: legacyMiss });
      get("weak").click();
      assert.match(get("cityHint").textContent, /200 km/);
      const map = get("map");
      map.setPointerCapture = () => {};
      const [x, y, width, height] = map.getAttribute("viewBox").split(" ").map(Number);
      const guessLatitude = latitude + (distance / 6371) * (180 / Math.PI);
      for (const type of ["pointerdown", "pointerup"]) {
        map.dispatchEvent(Object.assign(new window.Event(type), {
          pointerId: 1,
          clientX: ((longitude - x) / width) * 360,
          clientY: ((-guessLatitude - y) / height) * 260,
        }));
      }
      assert.equal(Number(map.querySelector("ellipse").getAttribute("ry")), 200 / 111.2);
      get("confirmPlace").click();
      assert.equal(get("feedback").dataset.outcome, distance < 200 ? "correct" : "incorrect");
      assert.match(get("answerDetail").textContent, /200 km ou moins/);
      assert.ok(map.querySelector(".reveal-target"));
      assert.equal(!!map.querySelector(".reveal-guess.missed"), distance > 200);
    }
  }
});
test("population feedback distinguishes an accepted estimate, a miss and a skip", (t) => {
  for (const [estimate, outcome, verdict] of [
    ["65", "correct", "Bonne réponse !"],
    ["2", "incorrect", "Mauvaise réponse"],
    [null, "skipped", "Question passée."],
  ]) {
    const { get, document } = launch(t, { "FRA:population": legacyMiss });
    get("weak").click();
    if (estimate === null) get("skip").click();
    else {
      get("populationUnit").value = "1000000";
      get("answer").value = estimate;
      get("answerform").requestSubmit();
    }
    assert.equal(get("feedback").dataset.outcome, outcome);
    assert.equal(document.activeElement, get("next"));
    get("leave").click();
    get("resume").click();
    assert.equal(get("verdict").textContent, verdict);
    assert.match(get("expectedAnswer").textContent, /habitants en 2023/);
    if (estimate === null) assert.equal(get("answerDetail").textContent, "");
    else assert.match(get("answerDetail").textContent, /Ton estimation.*20 %/);
  }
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
