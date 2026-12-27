import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mkdtemp, readFile, rm, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import vm from "node:vm";
import { build } from "vite";
import { JSDOM } from "jsdom";
import data from "../src/data.json" with { type: "json" };
import flagNotes from "../src/flag-notes.json" with { type: "json" };

const names = new Map(data.countries.map((c) => [c.id, c.name]));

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

function checkSuccess(get, id, facts) {
  const card = get("expectedAnswer");
  assert.equal(get("feedback").dataset.outcome, "correct");
  assert.equal(get("answerPair").classList.contains("compare"), false);
  assert.equal(card.querySelector("img").getAttribute("src"), "./flags/" + id + ".svg");
  assert.match(card.textContent, facts);
}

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

test("the home screen lists answer formats from easiest to hardest", (t) => {
  const { get } = launch(t);
  const format = get("format");
  assert.deepEqual(Array.from(format.options, (option) => option.textContent), [
    "5 propositions", "10 propositions", "Saisie libre",
  ]);
  assert.equal(format.value, "5");
});

test("the last chosen answer format survives map modes and a fresh launch", (t) => {
  const { get, document, window } = launch(t);
  for (const value of ["10", "0", "5"]) {
    get("format").value = value;
    get("format").dispatchEvent(new window.Event("change"));
    document.querySelector('[name="mode"][value="city"]').click();
    assert.ok(get("formatLabel").hidden);
    document.querySelector('[name="mode"][value="flag"]').click();
    assert.equal(get("format").value, value);
    const saved = window.localStorage.getItem("atlas.format");
    assert.equal(saved, value);
    const app = launch(t, {}, "en", w => w.localStorage.setItem("atlas.format", saved));
    assert.equal(app.get("format").value, value);
    app.document.querySelector('[name="mode"][value="flag"]').click();
    app.get("start").click();
    assert.equal(app.get("choices").children.length, Number(value));
    assert.equal(app.get("answerform").hidden, value !== "0");
  }
});

test("an invalid saved format falls back to five choices", (t) => {
  const { get } = launch(t, {}, "fr", w => w.localStorage.setItem("atlas.format", "42"));
  assert.equal(get("format").value, "5");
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
  assert.equal(get("choices").children.length, 5);
  assert.equal(document.activeElement, get("choices").firstElementChild);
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
  checkSuccess(get, "FRA", /France.*Capital: Paris/);
  assert.equal(document.activeElement, get("next"));
  get("next").click();
  assert.equal(document.activeElement, get("resultTitle"));
  assert.match(get("total").textContent, /100%/);
  get("resultMenu").click();
  assert.ok(get("weak").hidden);
});
test("a correct answer keeps special capital status and updates with the language", (t) => {
  const { get, document } = launch(t, { "NRU:capital": legacyMiss });
  get("weak").click();
  get("answer").value = "Yaren";
  get("answerform").requestSubmit();
  checkSuccess(get, "NRU", /Nauru.*pas de capitale officielle.*Yaren/);
  assert.equal(get("answerNote").textContent, "");
  get("leave").click();
  document.querySelector('[data-lang="en"]').click();
  get("resume").click();
  checkSuccess(get, "NRU", /Nauru.*no official capital.*Yaren/);
  assert.equal(get("feedback").querySelectorAll("#expectedAnswer img").length, 1);
});

test("wrong capital answers pair each city with its country on the map and in review", (t) => {
  const { get, document } = launch(t, { "FRA:capital": legacyMiss });
  get("weak").click();
  get("answer").value = "Roma";
  get("answerform").requestSubmit();
  assert.match(get("answerDetail").textContent, /Tu as répondu.*Rome.*Italie/);
  assert.match(get("expectedAnswer").textContent, /Bonne réponse.*Paris.*France/);
  assert.equal(get("capitalMarkers").getAttribute("display"), "none");
  assert.match(get("targetKey").textContent, /Paris/);
  assert.match(get("guessKey").textContent, /Rome/);
  assert.ok(get("map").querySelector('[data-id="ITA"].wrong'));
  assert.ok(get("map").querySelector('[data-id="FRA"].correct'));
  get("leave").click();
  document.querySelector('[data-lang="en"]').click();
  get("resume").click();
  assert.match(get("answerDetail").textContent, /You answered.*Rome.*Italy/);
  get("next").click();
  assert.match(get("review").textContent, /Rome \(Italy\) → Paris/);
});

test("a known non-capital can be compared within the same country", (t) => {
  const { get } = launch(t, { "AUS:capital": legacyMiss });
  get("weak").click();
  get("answer").value = "Sydney";
  get("answerform").requestSubmit();
  assert.match(get("answerDetail").textContent, /Sydney.*Australie/);
  assert.match(get("expectedAnswer").textContent, /Canberra.*Australie/);
  assert.ok(get("map").querySelector(".reveal-guess.missed"));
  assert.equal(get("map").querySelector(".wrong"), null);
});

test("unknown answers remain literal and keep the capital explanation", (t) => {
  const { get } = launch(t, { "BOL:capital": legacyMiss });
  get("weak").click();
  get("answer").value = "<b>Inconnu</b>";
  get("answerform").requestSubmit();
  assert.match(get("answerDetail").textContent, /<b>Inconnu<\/b>/);
  assert.equal(get("answerDetail").querySelector("img, b"), null);
  assert.ok(get("revealKey").hidden);
  assert.match(get("answerNote").textContent, /La Paz/);
});

test("wrong country names reveal both countries and their capitals", (t) => {
  const { get } = launch(t, { "FRA:name": legacyMiss });
  get("weak").click();
  get("answer").value = "l’Italie";
  get("answerform").requestSubmit();
  assert.match(get("answerDetail").textContent, /Italie.*Rome/);
  assert.match(get("expectedAnswer").textContent, /France.*Paris/);
  assert.ok(get("map").querySelector('[data-id="ITA"].wrong'));
  assert.match(get("guessKey").textContent, /Italie/);
  assert.equal(get("countryNames").querySelector(".guess").textContent, "Italie");
  assert.equal(get("countryNames").querySelectorAll('[data-country="ITA"]').length, 1);
});

test("country labels are hidden until scoring and follow the language and zoom", (t) => {
  const { get, document } = launch(t, { "FRA:name": legacyMiss });
  get("weak").click();
  const layer = get("countryNames");
  assert.equal(layer.textContent, "");
  assert.doesNotMatch(get("mapHelp").textContent, /Allemagne/);
  get("answer").value = "France";
  get("answerform").requestSubmit();
  checkSuccess(get, "FRA", /France.*Capitale : Paris/);
  assert.equal(layer.querySelector(".answer").textContent, "France");
  assert.match(layer.textContent, /Allemagne/);
  assert.match(layer.textContent, /Monaco/);
  assert.doesNotMatch(layer.textContent, /Royaume-Uni/);
  assert.match(get("mapHelp").textContent, /Pays limitrophes.*Belgique/);
  const initial = layer.getAttribute("transform");
  get("zin").click();
  assert.notEqual(layer.getAttribute("transform"), initial);
  get("reset").click();
  assert.equal(layer.getAttribute("transform"), initial);
  get("leave").click();
  document.querySelector('[data-lang="en"]').click();
  get("resume").click();
  assert.match(layer.textContent, /Germany/);
  assert.doesNotMatch(layer.textContent, /Allemagne/);
  assert.match(get("mapHelp").textContent, /Land neighbours.*Belgium/);
});

test("a distant guess can be refocused on the answer and its neighbours", (t) => {
  const { get } = launch(t, { "FRA:name": legacyMiss });
  get("weak").click();
  get("answer").value = "Japon";
  get("answerform").requestSubmit();
  assert.equal(get("focusCountry").hidden, false);
  assert.equal(get("countryNames").querySelector(".guess").textContent, "Japon");
  get("focusCountry").click();
  assert.match(get("countryNames").textContent, /Espagne/);
  get("reset").click();
  assert.equal(get("countryNames").querySelector(".guess").textContent, "Japon");
});

test("skips label islands without inventing neighbours or leaking the next answer", (t) => {
  const { get } = launch(t, { "JPN:name": legacyMiss, "AUS:name": legacyMiss });
  get("weak").click();
  get("skip").click();
  assert.equal(get("countryNames").querySelectorAll(".map-label").length, 1);
  assert.match(get("mapHelp").textContent, /Aucun pays limitrophe/);
  get("next").click();
  assert.equal(get("countryNames").textContent, "");
  assert.doesNotMatch(get("mapHelp").textContent, /limitrophe/);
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
  checkSuccess(get, "FRA", /France.*Capital: Paris/);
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
      clientX: ((lon - x) / width) * 360 + 2,
      clientY: ((mapY - y) / height) * 260,
    }));
  }
  assert.ok(get("feedback").hidden);
  get("confirmPlace").click();
  assert.ok(samoa.classList.contains("wrong"));
  assert.ok(map.querySelector('[data-id="FJI"].correct'));
  assert.match(get("targetKey").textContent, /Fiji/);
  assert.match(get("guessKey").textContent, /Samoa/);
  assert.match(get("answerDetail").textContent, /You selected.*Samoa.*Apia/);
  assert.match(get("expectedAnswer").textContent, /Fiji.*Suva/);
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
test("an incorrect city marker names the country under it after confirmation", (t) => {
  const { get, window } = launch(t, { "AUS-sydney:city": legacyMiss });
  get("weak").click();
  window.DOMPoint = class {};
  const map = get("map");
  map.querySelector('path[data-id="ITA"]').isPointInFill = () => true;
  map.dispatchEvent(new window.KeyboardEvent("keydown", { key: "ArrowRight" }));
  assert.ok(get("revealKey").hidden);
  get("confirmPlace").click();
  assert.match(get("guessKey").textContent, /Italie/);
  assert.match(get("answerDetail").textContent, /Italie.*km/);
  assert.match(get("expectedAnswer").textContent, /Sydney.*Australie/);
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
      if (distance < 200) {
        if (id === "AUS-sydney") checkSuccess(get, "AUS", /Sydney.*Australie.*Capitale : Canberra/);
        else checkSuccess(get, "FRA", /France.*Capitale : Paris/);
      }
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
    if (outcome === "correct") checkSuccess(get, "FRA", /France.*Capitale : Paris/);
    if (estimate === null) assert.equal(get("answerDetail").textContent, "");
    else assert.match(get("answerDetail").textContent, /Ton estimation.*20 %/);
    assert.equal(get("answerDetail").textContent.includes("Fourchette acceptée"), outcome === "incorrect");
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

test("every quiz country has a local flag and a visible outline in the built game", async () => {
  const { countries } = data;
  const svg = await readFile(join(directory, "silhouettes.svg"), "utf8");
  const dom = new JSDOM(svg, { contentType: "image/svg+xml" });
  const doc = dom.window.document;
  assert.equal(doc.querySelectorAll("defs > g").length, countries.length);
  const artwork = new Set();
  const parser = new dom.window.DOMParser();
  for (const { id } of countries) {
    const source = await readFile(join(directory, "flags", id + ".svg"), "utf8");
    artwork.add(source);
    const flag = parser.parseFromString(source, "image/svg+xml");
    assert.equal(flag.documentElement.localName, "svg", id);
    const box = flag.documentElement.getAttribute("viewBox").split(/[,\s]+/).map(Number);
    assert.ok(box.length === 4 && box[2] > 0 && box[3] > 0, id);
    assert.ok(flag.querySelector("path,rect"), id);
    assert.equal(flag.querySelector("script,image,foreignObject"), null, id);
    for (const use of flag.querySelectorAll("use")) {
      const ref = use.getAttribute("href") || use.getAttribute("xlink:href");
      assert.ok(ref.startsWith("#") && flag.getElementById(ref.slice(1)), id);
    }
    const shape = doc.getElementById(id);
    const path = shape.querySelector("path:not([fill='none'])").getAttribute("d");
    assert.match(path, /^M[\d,M hZv-]+Z$/, id);
    const coast = shape.querySelector('[data-edge="coast"]');
    const land = shape.querySelector('[data-edge="land"]');
    assert.ok(coast || land, id);
    if (coast) {
      assert.match(coast.getAttribute("d"), /^M[\d,M hZv-]+$/, id);
      assert.ok(!coast.hasAttribute("stroke-dasharray"), id);
    }
    if (land) {
      assert.match(land.getAttribute("d"), /^M[\d,M hZv-]+$/, id);
      assert.ok(land.hasAttribute("stroke-dasharray"), id);
    }
    if (["FRA", "MEX", "ZAF", "CAN"].includes(id)) {
      assert.ok(coast && land, id);
      assert.notEqual(coast.getAttribute("stroke"), land.getAttribute("stroke"), id);
    }
    if (["CHE", "AND", "VAT", "LSO"].includes(id)) assert.ok(!coast, id);
    if (["JPN", "AUS", "FJI", "ISL"].includes(id)) assert.ok(!land, id);
    const points = path.match(/\d+,\d+/g).map((p) => p.split(",").map(Number));
    const span = (i) => {
      const values = points.map((p) => p[i]);
      return Math.max(...values) - Math.min(...values);
    };
    assert.ok(Math.max(span(0), span(1)) > 320, id);
  }
  assert.equal(artwork.size, countries.length);
  dom.window.close();
});

test("flag zoom preserves proportions, stops at 8x and resets between questions", (t) => {
  const { get, document, window } = launch(t);
  document.querySelector('[name="mode"][value="flag"]').click();
  get("start").click();
  const viewport = get("flagViewport");
  const flag = get("flag");
  Object.defineProperties(viewport, {
    clientWidth: { value: 300 },
    clientHeight: { value: 200 },
    scrollWidth: { get: () => Math.max(300, parseFloat(flag.style.width) || 0) },
    scrollHeight: { get: () => Math.max(200, parseFloat(flag.style.width) || 0) },
  });
  Object.defineProperties(flag, {
    naturalWidth: { value: 512 },
    naturalHeight: { value: 512 },
  });
  flag.dispatchEvent(new window.Event("load"));
  assert.ok(get("flagOut").disabled);
  get("flagIn").click();
  assert.equal(flag.style.width, "344px");
  assert.equal(flag.style.height, "auto");
  assert.equal(viewport.scrollLeft, 22);
  assert.equal(viewport.scrollTop, 72);
  get("flagIn").click();
  get("flagIn").click();
  assert.equal(flag.style.width, "1376px");
  assert.ok(get("flagIn").disabled);
  get("flagOut").click();
  assert.equal(flag.style.width, "688px");
  get("skip").click();
  get("next").click();
  assert.equal(flag.style.width, "");
  assert.ok(get("flagOut").disabled);
  assert.equal(viewport.scrollLeft, 0);
  assert.equal(viewport.scrollTop, 0);
});

test("Mexico uses the detailed local flag and reveals the close-up only after answering", async (t) => {
  const { get, document } = launch(t, { "MEX:flag": legacyMiss });
  get("weak").click();
  assert.equal(get("flag").src, scope + "flags/MEX.svg");
  const svg = await readFile(join(directory, "flags/MEX.svg"), "utf8");
  assert.match(svg, /viewBox="0 0 980 560"/);
  assert.ok(get("emblemDetail").hidden);
  get("skip").click();
  assert.ok(!get("emblemDetail").hidden);
  assert.match(get("flagMeaning").textContent, /serpent/);
  assert.equal(get("emblem").src, get("flag").src);
  const summary = get("emblemDetail").querySelector("summary");
  assert.match(summary.textContent, /armoiries/);
  summary.click();
  assert.ok(get("emblemDetail").open);
  get("leave").click();
  document.querySelector('[data-lang="en"]').click();
  get("resume").click();
  assert.match(summary.textContent, /coat of arms/);
  assert.ok(get("emblemDetail").open);
  get("next").click();
  get("again").click();
  assert.ok(get("emblemDetail").hidden);
  assert.ok(!get("emblemDetail").open);
});

test("flag review uses country aliases, survives a pause and never earns a record", (t) => {
  const { get, document, window } = launch(t, { "FRA:flag": legacyMiss });
  get("weak").click();
  assert.match(get("question").textContent, /drapeau/);
  assert.ok(get("flagNote").hidden);
  assert.equal(get("flagMeaning").textContent, "");
  assert.ok(get("mapbox").hidden && get("legend").hidden);
  assert.ok(!get("picture").hidden && !get("flag").hidden);
  assert.equal(get("flag").src, scope + "flags/FRA.svg");
  assert.equal(document.activeElement, get("answer"));
  get("leave").click();
  document.querySelector('[data-lang="en"]').click();
  get("resume").click();
  assert.match(get("question").textContent, /flag/);
  get("answer").value = "la Frnace";
  get("answerform").requestSubmit();
  assert.equal(get("verdict").textContent, "Correct!");
  assert.ok(!get("flagNote").hidden);
  checkSuccess(get, "FRA", /France.*Capital: Paris/);
  assert.equal(get("flagMeaning").textContent, flagNotes.FRA.en);
  assert.ok(get("emblemDetail").hidden);
  get("leave").click();
  document.querySelector('[data-lang="fr"]').click();
  get("resume").click();
  assert.match(get("flagNote").textContent, /Les symboles du drapeau/);
  assert.equal(get("flagMeaning").textContent, flagNotes.FRA.fr);
  checkSuccess(get, "FRA", /France.*Capitale : Paris/);
  get("next").click();
  assert.ok(get("resultBest").hidden);
  assert.equal(window.localStorage.getItem("atlas.bests.v1"), null);
  get("resultMenu").click();
  assert.ok(get("weak").hidden);
  assert.match(get("modeStatsRows").textContent, /drapeau/);
});

test("all flags have distinct explanations in French and English", () => {
  for (const language of ["fr", "en"]) {
    const notes = data.countries.map(({ id }) => flagNotes[id][language]);
    assert.ok(notes.every((note) => typeof note === "string" && note.trim()));
    assert.equal(new Set(notes).size, data.countries.length);
  }
});

test("wrong flag guesses keep the correction alongside the explanation", (t) => {
  const { get } = launch(t, { "JPN:flag": { ...legacyMiss, pending: [5] } });
  get("weak").click();
  const wrong = [...get("choices").children].find((button) => button.value !== "Japon");
  wrong.click();
  assert.match(get("expectedAnswer").textContent, /Japon/);
  assert.ok(get("answerDetail").textContent.includes(wrong.value));
  const selected = data.countries.find((c) => c.name === wrong.value);
  assert.equal(get("answerDetail").querySelector("img").getAttribute("src"), "./flags/" + selected.id + ".svg");
  assert.equal(get("expectedAnswer").querySelector("img").getAttribute("src"), "./flags/JPN.svg");
  assert.ok(!get("flagNote").hidden);
  assert.match(get("flagMeaning").textContent, /soleil/);
});

test("wrong silhouette answers compare both outlines", (t) => {
  const { get } = launch(t, { "AND:silhouette": legacyMiss });
  get("weak").click();
  get("answer").value = "Italie";
  get("answerform").requestSubmit();
  assert.ok(!get("outlineKey").hidden);
  assert.equal(get("answerDetail").querySelector("use").getAttribute("href"), "./silhouettes.svg#ITA");
  assert.equal(get("expectedAnswer").querySelector("use").getAttribute("href"), "./silhouettes.svg#AND");
});

test("a dot-only country has a silhouette question and country choices in either language", (t) => {
  const { get, document } = launch(t, {
    "AND:silhouette": { ...legacyMiss, pending: [10] },
  });
  get("weak").click();
  assert.ok(get("mapbox").hidden);
  assert.ok(!get("silhouette").hasAttribute("hidden"));
  assert.equal(get("outline").getAttribute("href"), "./silhouettes.svg#AND");
  assert.ok(!get("outlineKey").hidden);
  assert.match(get("outlineKey").textContent, /Littoral\s+Frontière terrestre/);
  assert.equal(get("choices").children.length, 10);
  const correct = [...get("choices").children].find((b) => b.value === "Andorre");
  assert.equal(correct.textContent, "Andorre");
  get("leave").click();
  document.querySelector('[data-lang="en"]').click();
  get("resume").click();
  assert.equal(correct.textContent, "Andorra");
  assert.match(get("outlineKey").textContent, /Coastline\s+Land border/);
  correct.click();
  assert.equal(get("verdict").textContent, "Correct!");
  checkSuccess(get, "AND", /Andorra.*Capital: Andorra la Vella/);
  get("next").click();
  get("resultMenu").click();
  assert.ok(get("weak").hidden);
});

test("mixed games rotate through all seven modes and restore the map after artwork", (t) => {
  const { get } = launch(t, {}, "en");
  get("start").click();
  const modes = new Set();
  for (let i = 0; i < 10; i++) {
    const kind = get("kind").textContent;
    modes.add(kind);
    const picture = /flag|silhouette/.test(kind);
    assert.equal(get("picture").hidden, !picture);
    assert.equal(get("mapbox").hidden, picture);
    assert.equal(get("legend").hidden, picture);
    assert.equal(get("outlineKey").hidden, kind !== "Identify a silhouette");
    assert.ok(get("flagNote").hidden);
    get("skip").click();
    assert.equal(get("flagNote").hidden, kind !== "Identify a flag");
    assert.equal(Boolean(get("flagMeaning").textContent), kind === "Identify a flag");
    get("next").click();
  }
  assert.equal(modes.size, 7);
});

test("survival continues across a full region, costs a life on errors and skips, and saves only the best run", (t) => {
  const { get, document, window } = launch(t);
  const choose = (id, value) => {
    get(id).value = value;
    get(id).dispatchEvent(new window.Event("change"));
  };
  document.querySelector('[name="mode"][value="silhouette"]').click();
  choose("format", "0");
  choose("region", "South America");
  choose("count", "survival");
  assert.ok(!get("survivalHelp").hidden);
  get("start").click();
  assert.equal(get("progress").textContent, "♥♥♥");
  assert.ok(get("track").hidden);
  const seen = new Set();
  let last;
  for (let i = 0; i < 13; i++) {
    const id = get("outline").getAttribute("href").split("#")[1];
    if (i === 12) assert.equal(seen.size, 12);
    assert.notEqual(id, last);
    last = id;
    seen.add(id);
    get("answer").value = names.get(id);
    get("answerform").requestSubmit();
    assert.equal(get("progress").textContent, "♥♥♥");
    get("next").click();
  }
  get("answer").value = "Atlantide";
  get("answerform").requestSubmit();
  get("skip").click();
  assert.equal(get("progress").textContent, "♥♥♡");
  get("leave").click();
  choose("count", "10");
  get("resume").click();
  get("next").click();
  get("skip").click();
  assert.equal(get("progress").textContent, "♥♡♡");
  get("next").click();
  get("skip").click();
  assert.equal(get("next").textContent, "Voir les résultats");
  get("next").click();
  assert.equal(get("resultTitle").textContent, "Plus de vies !");
  assert.match(get("total").textContent, /^13 \/ 16/);
  assert.match(get("resultBest").textContent, /Nouveau record personnel : 13/);
  get("retry").click();
  assert.ok(!get("track").hidden);
  assert.match(get("progress").textContent, /Question 1/);
  get("leave").click();
  assert.ok(get("selectedBest").hidden);
  choose("count", "survival");
  assert.match(get("selectedBest").textContent, /13/);
  assert.match(get("bestList").textContent, /Amérique du Sud.*Survie/);
  get("start").click();
  for (let i = 0; i < 3; i++) {
    get("skip").click();
    get("next").click();
  }
  assert.equal(get("resultBest").textContent, "Record personnel : 13");
  const saved = window.localStorage.getItem("atlas.bests.v1");
  assert.deepEqual(JSON.parse(saved), { "silhouette:South America:0:survival": 13 });
  const app = launch(t, {}, "en", w => w.localStorage.setItem("atlas.bests.v1", saved));
  assert.match(app.get("bestList").textContent, /Survival.*13/);
  app.window.confirm = () => true;
  app.get("clearStatistics").click();
  assert.ok(app.get("personalBests").hidden);
  assert.equal(app.window.localStorage.getItem("atlas.bests.v1"), null);
});

test("fixed and timed flag records stay separate by format and use the actual regional length", (t) => {
  const { get, document, window } = launch(t);
  document.querySelector('[name="mode"][value="flag"]').click();
  get("region").value = "South America";
  get("count").value = "50";
  get("format").value = "5";
  get("start").click();
  const answerFlag = () => {
    const [, id] = get("flag").src.match(/\/flags\/([A-Z]{3})\.svg$/);
    const name = names.get(id);
    assert.ok(name);
    if (get("choices").hidden) {
      get("answer").value = name;
      get("answerform").requestSubmit();
    } else {
      [...get("choices").children].find((button) => button.value === name).click();
    }
  };
  for (let i = 0; i < 12; i++) {
    answerFlag();
    get("next").click();
  }
  assert.match(get("resultBest").textContent, /12 \/ 12/);
  get("resultMenu").click();
  get("format").value = "0";
  get("format").dispatchEvent(new window.Event("change"));
  assert.ok(get("selectedBest").hidden);
  let now = 0, tick;
  Object.defineProperty(window.performance, "now", { value: () => now });
  window.setInterval = (fn) => { tick = fn; return 1; };
  get("count").value = "timed";
  get("start").click();
  answerFlag();
  now = 60_000;
  tick();
  assert.match(get("resultBest").textContent, /Nouveau record personnel : 1 !/);
  assert.deepEqual(JSON.parse(window.localStorage.getItem("atlas.bests.v1")), {
    "flag:South America:5:12": 12,
    "flag:South America:0:timed": 1,
  });
});
