import { language, t, number, initLanguages, descriptions } from "./i18n.js";
import DATA from "./data.json";
import { neighbours, labelAnchor, placeLabel } from "./map-labels.js";
import flagNotes from "./flag-notes.json";
import { initSound, playSound } from "./sound.js";
import {
  normalize,
  terms,
  countryAnswer,
  identifyAnswer,
  validAnswer,
  capitalPrompt,
  clarification,
  shuffled,
  balancedCities,
  populationMargin,
  populationOptions,
  pendingFormats,
  updateRecord,
} from "./rules.js";

const $ = (id) => document.getElementById(id),
  C = DATA.countries,
  byId = new Map(C.map((c) => [c.id, c])),
  ns = "http://www.w3.org/2000/svg";
const modes = ["name", "click", "capital", "city", "population", "flag", "silhouette"];
const labels = {
  mix: "Mixed",
  flag: "Identify a flag",
  silhouette: "Identify a silhouette",
  name: "Identify a country",
  click: "Locate a country",
  capital: "Find the capital",
  city: "Locate a city",
  population: "Estimate the population",
};
const cityRadiusKm = 200;
const countriesEn = new Intl.DisplayNames(["en"], { type: "region" });
for (const c of C) c.nameEn = countriesEn.of(c.iso2);
const cityNamesEn = {
  "Hô Chi Minh-Ville": "Ho Chi Minh City",
  "Saint-Pétersbourg": "Saint Petersburg",
  Barcelone: "Barcelona",
  Hambourg: "Hamburg",
  Alexandrie: "Alexandria",
  Montréal: "Montreal",
};
const cities = C.map((c) => ({
  id: c.id + "-capital",
  name: c.capital,
  nameEn: c.capitalEn,
  country: c,
  coords: c.capitalCoords,
}));
const otherCities = [
  ["IND", "Mumbai", 72.8333, 18.9667],
  ["CHN", "Shanghai", 121.4667, 31.1667],
  ["BRA", "São Paulo", -46.6339, -23.5504],
  ["USA", "New York", -73.9249, 40.6943],
  ["NGA", "Lagos", 3.4, 6.45],
  ["TUR", "Istanbul", 28.9603, 41.01],
  ["JPN", "Osaka", 135.4601, 34.75],
  ["PAK", "Karachi", 67.01, 24.86],
  ["VNM", "Hô Chi Minh-Ville", 106.6333, 10.8167],
  ["USA", "Los Angeles", -118.4068, 34.1139],
  ["BRA", "Rio de Janeiro", -43.1964, -22.9083],
  ["PAK", "Lahore", 74.3436, 31.5497],
  ["USA", "Chicago", -87.6862, 41.8373],
  ["CHN", "Hong Kong", 114.185, 22.305],
  ["TZA", "Dar es Salaam", 39.2833, -6.8],
  ["USA", "Miami", -80.2102, 25.7839],
  ["CAN", "Toronto", -79.3733, 43.7417],
  ["RUS", "Saint-Pétersbourg", 30.3167, 59.95],
  ["AUS", "Sydney", 151.2094, -33.865],
  ["MEX", "Guadalajara", -103.3475, 20.6767],
  ["BRA", "Belo Horizonte", -43.9419, -19.9281],
  ["ESP", "Barcelone", 2.1769, 41.3825],
  ["DEU", "Hambourg", 10, 53.55],
  ["DEU", "Munich", 11.5755, 48.1372],
  ["GBR", "Manchester", -2.2453, 53.4794],
  ["FRA", "Marseille", 5.37, 43.2964],
  ["ITA", "Milan", 9.19, 45.4669],
  ["ZAF", "Johannesburg", 28.0416, -26.2044],
  ["MAR", "Casablanca", -7.62, 33.5992],
  ["EGY", "Alexandrie", 29.9167, 31.2],
  ["AUS", "Melbourne", 144.9631, -37.8136],
  ["NZL", "Auckland", 174.7833, -36.85],
  ["CAN", "Montréal", -73.5617, 45.5089],
  ["COL", "Medellín", -75.5748, 6.2447],
  ["ECU", "Guayaquil", -79.8833, -2.1833],
  ["BRA", "Recife", -34.8808, -8.0539],
];
for (const [id, name, lon, lat] of otherCities) {
  cities.push({
    id: id + "-" + normalize(name),
    name,
    nameEn: cityNamesEn[name] || name,
    country: byId.get(id),
    coords: [lon, lat],
  });
}
const cityById = new Map(cities.map((city) => [city.id, city]));
const displayName = (c) => (language === "en" ? c.nameEn : c.name);
const displayCapital = (c) => (language === "en" ? c.capitalEn : c.capital);
const countryNames = new Map(C.map((c) => [c.name, c.nameEn]));
const capitalNames = new Map(C.map((c) => [c.capital, c.capitalEn]));
function optionText(value, mode) {
  if (mode === "population") return number(readEstimate(value, 1));
  const names = mode === "capital" ? capitalNames : countryNames;
  return language === "en" ? (names.get(value) ?? value) : value;
}
const mapQuestion = (mode) => mode === "click" || mode === "city";
const regions = {
  World: [-180, -84, 360, 144],
  Europe: [-27, -72, 76, 39],
  Africa: [-28, -39, 89, 80],
  Asia: [24, -80, 157, 92],
  "North America": [-171, -83, 126, 77],
  "South America": [-93, -15, 64, 76],
  Oceania: [103, -13, 135, 66],
};
const STORE = "atlas.progress.v1";
const BESTS = "atlas.bests.v1";
let records = {},
  bests = {},
  storageOK = true;
function loadRecords() {
  try {
    records = JSON.parse(localStorage.getItem(STORE) || "{}") || {};
    bests = JSON.parse(localStorage.getItem(BESTS) || "{}") || {};
  } catch {
    storageOK = false;
  }
}
loadRecords();
let questions = [],
  history = [],
  idx = 0,
  locked = false,
  view,
  base,
  sessionRegion = "World",
  roundKey = null,
  lives = null,
  newBest = false,
  score = 0,
  mapReveal = null;
const svg = $("map"),
  shapes = $("shapes"),
  allDots = [];
const nodes = new Map();
function el(tag, attrs) {
  const n = document.createElementNS(ns, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
}
const layers = [-360, 0, 360].map((offset) => {
  const layer = el("g", { transform: `translate(${offset} 0)` });
  const background = el("g", {});
  const land = el("g", {});
  layer.append(background, land);
  shapes.append(layer);
  return { layer, background, land };
});

function addCountryPath(country, path, land) {
  const node = el("path", { d: path, class: "land", "data-id": country.id });
  land.append(node);
  nodes.get(country.id).push(node);
}

for (const country of C) nodes.set(country.id, []);
for (const { layer, background, land } of layers) {
  for (const path of DATA.background)
    background.append(el("path", { d: path, class: "land back" }));
  for (const country of C) {
    if (country.path) addCountryPath(country, country.path, land);
    if (country.dot) {
      const [cx, cy] = country.dot;
      const dot = el("circle", {
        cx,
        cy,
        r: 1,
        class: "dot",
        "data-id": country.id,
      });
      layer.append(dot);
      nodes.get(country.id).push(dot);
      allDots.push(dot);
    }
  }
}

// Natural Earth uses geographic coordinates. The SVG's vertical axis points south.
function detailPath(geometry) {
  const polygons =
    geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  return polygons
    .flatMap((polygon) =>
      polygon.map(
        (ring) =>
          ring
            .map(
              ([x, y], i) =>
                (i ? "L" : "M") + x.toFixed(3) + "," + (-y).toFixed(3),
            )
            .join("") + "Z",
      ),
    )
    .join("");
}

async function loadDetailedMap() {
  const url =
    "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_50m_admin_0_countries.geojson";
  let cache;
  try {
    cache = await caches.open("atlas-map-50m-v5.1.2");
  } catch {}
  const saved = await cache?.match(url);
  const response = saved || (await fetch(url, { credentials: "omit" }));
  if (!response.ok) return;
  const data = await response.clone().json();
  const background = [];
  const countryPaths = new Map();
  for (const { properties, geometry } of data.features) {
    const id = properties.ADM0_A3 === "KOS" ? "XKX" : properties.ADM0_A3;
    const country =
      byId.get(id) ||
      byId.get(properties.ISO_A3_EH) ||
      byId.get(properties.ISO_A3);
    const path = detailPath(geometry);
    if (!country) {
      background.push(path);
      continue;
    }
    // Several Natural Earth features can share one quiz country, including Australia.
    if (!countryPaths.has(country)) countryPaths.set(country, []);
    countryPaths.get(country).push(path);
  }
  for (const [country, parts] of countryPaths) {
    const path = parts.join("");
    const marks = nodes.get(country.id);
    const paths = marks.filter((node) => node.tagName === "path");
    if (paths.length) {
      for (const node of paths) node.setAttribute("d", path);
    } else {
      const activeClasses = ["target", "correct", "wrong"].filter((name) =>
        marks[0]?.classList.contains(name),
      );
      for (const { land } of layers) addCountryPath(country, path, land);
      for (const name of activeClasses) paint(country.id, name);
    }
  }
  for (const layer of layers) {
    layer.background.replaceChildren(
      ...background.map((path) => el("path", { d: path, class: "land back" })),
    );
  }
  $("mapSource").textContent = "1:50 000 000";
  if (!saved && cache) await cache.put(url, response);
}

function aspect() {
  const r = svg.getBoundingClientRect();
  return r.width / Math.max(1, r.height) || 2;
}
function fit(b) {
  let [x, y, w, h] = b,
    a = aspect();
  if (w / h < a) {
    let nw = h * a;
    x -= (nw - w) / 2;
    w = nw;
  } else {
    let nh = w / a;
    y -= (nh - h) / 2;
    h = nh;
  }
  return [x, y, w, h];
}
const capitalMarkers = [-360, 0, 360].map((offset) => {
  const marker = el("path", {
    d: "M0,-6 L6,0 L0,6 L-6,0 Z",
    class: "capital-marker",
  });
  $("capitalMarkers").append(marker);
  return { offset, marker };
});

function draw() {
  svg.setAttribute("viewBox", view.join(" "));
  const unitsPerPixel = view[2] / Math.max(svg.clientWidth, 1);
  allDots.forEach((dot) =>
    dot.setAttribute("r", Math.max(0.025, unitsPerPixel * 4.5)),
  );
  drawPin(unitsPerPixel);
  drawMapReveal(unitsPerPixel);
  drawCountryNames(unitsPerPixel);
  const question = questions[idx];
  if (question?.mode === "capital") {
    const [lon, lat] = question.c.capitalCoords;
    for (const { offset, marker } of capitalMarkers) {
      marker.setAttribute(
        "transform",
        `translate(${lon + offset} ${-lat}) scale(${unitsPerPixel})`,
      );
    }
  }
}
const revealOverlay = el("g", {
  "pointer-events": "none",
  "aria-hidden": "true",
});
svg.append(revealOverlay);

const countryNamesLayer = el("g", { id: "countryNames", "pointer-events": "none", "aria-hidden": "true" });
svg.append(countryNamesLayer);

function drawCountryNames(scale) {
  const layer = countryNamesLayer;
  layer.replaceChildren();
  if (!locked || questions[idx]?.mode !== "name" || !svg.clientWidth) return;
  const { c, guess } = history.at(-1);
  const countries = new Set([c, guess]);
  // When the two answers are far apart, avoid stacking a whole region on one point.
  if (view[2] <= countryView(questions[idx])[2] * 2.5)
    for (const id of neighbours(c)) countries.add(byId.get(id));
  const bounds = { width: view[2] / scale, height: view[3] / scale };
  layer.setAttribute("transform", `translate(${view[0]} ${view[1]}) scale(${scale})`);
  const lines = el("g", { class: "label-lines" });
  layer.append(lines);
  // Reserve the map controls and the two correction markers.
  const occupied = [{ cx: bounds.width - 26, cy: 65, width: 52, height: 130 }];
  if (mapReveal) {
    for (const [x, y] of [mapReveal.target, mapReveal.guess]) {
      occupied.push({ cx: (x - view[0]) / scale, cy: (y - view[1]) / scale, width: 20, height: 20 });
    }
  }
  const items = [];
  for (const country of countries) {
    if (!country) continue;
    const path = nodes.get(country.id).find((node) => node.tagName === "path");
    const anchor = labelAnchor(country, c, view, scale, path);
    if (!anchor) continue;
    const role = country === c ? "answer" : country === guess ? "guess" : "neighbour";
    const group = el("g", { class: "map-label " + role, "data-country": country.id });
    const name = displayName(country);
    const parts = splitName(name);
    parts.forEach((part, i) => {
      const text = el("text", { "text-anchor": "middle", y: (i - (parts.length - 1) / 2) * 15, dy: "0.35em" });
      text.textContent = part;
      group.append(text);
    });
    layer.append(group);
    const height = (role === "neighbour" ? 18 : 22) + (parts.length - 1) * 15;
    items.push({ group, anchor, height, country });
  }
  // Measure together, before writing the final positions.
  for (const item of items) {
    const lengths = Array.from(item.group.children, (text) =>
      text.getComputedTextLength?.() || text.textContent.length * 7);
    item.width = Math.ceil(Math.max(...lengths)) + 10;
  }
  const pins = items.map(({ anchor: [cx, cy], country }) =>
    ({ cx, cy, width: 7, height: 7, country }));
  for (const { group, anchor, width, height, country } of items) {
    const obstacles = pins.filter((pin) => pin.country !== country || country.dot);
    const box = placeLabel(anchor, width, height, bounds, occupied.concat(obstacles))
      || placeLabel(anchor, width, height, bounds, occupied);
    if (!box) {
      group.remove();
      continue;
    }
    occupied.push(box);
    const { cx, cy } = box;
    group.setAttribute("transform", `translate(${cx} ${cy})`);
    group.prepend(el("rect", { x: -width / 2, y: -height / 2, width, height, rx: 5 }));
    const [x, y] = anchor;
    if (Math.abs(cx - x) > width / 2 || Math.abs(cy - y) > height / 2) {
      lines.append(el("line", { x1: x, y1: y, x2: cx, y2: cy }), el("circle", { cx: x, cy: y, r: 2 }));
      occupied.push({ cx: (x + cx) / 2, cy: (y + cy) / 2, width: 3, height: 3 });
    }
  }
}

function splitName(name) {
  if (name.length <= 20) return [name];
  const breaks = [...name.matchAll(/[ -]/g)].map((match) => match.index + 1);
  if (!breaks.length) return [name];
  const middle = name.length / 2;
  const split = breaks.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0];
  return [name.slice(0, split), name.slice(split)];
}

function drawMapReveal(scale) {
  revealOverlay.replaceChildren();
  if (!mapReveal) return;
  const { target, guess, missed } = mapReveal;
  for (const offset of [-360, 0, 360]) {
    const [x, y] = target;
    if (guess) {
      revealOverlay.append(
        el("line", {
          x1: x + offset,
          y1: y,
          x2: guess[0] + offset,
          y2: guess[1],
          stroke: "#273a4d",
          "stroke-width": 2,
          "stroke-dasharray": "4 3",
          "vector-effect": "non-scaling-stroke",
        }),
      );
    }
    revealOverlay.append(
      el("path", {
        d: "M0,-8 L8,0 L0,8 L-8,0 Z",
        class: "reveal-target",
        transform: `translate(${x + offset} ${y}) scale(${scale})`,
      }),
    );
    if (guess)
      revealOverlay.append(
        el("circle", {
          cx: guess[0] + offset,
          cy: guess[1],
          r: 9 * scale,
          class: missed ? "reveal-guess missed" : "reveal-guess",
          "vector-effect": "non-scaling-stroke",
        }),
      );
  }
}
const pinLayer = el("g", { "pointer-events": "none", "aria-hidden": "true" });
const pin = el("circle", {
  r: 6,
  fill: "#fff",
  stroke: "#9a382a",
  "stroke-width": 3,
  "vector-effect": "non-scaling-stroke",
});
const radiusRing = el("ellipse", {
  fill: "#284aa418",
  stroke: "#284aa4",
  "stroke-width": 1,
  "stroke-dasharray": "4 3",
  "vector-effect": "non-scaling-stroke",
});
pinLayer.append(radiusRing, pin);
svg.append(pinLayer);
let pendingPosition = null;
let pendingCountry = null;

function drawPin(scale) {
  pinLayer.setAttribute(
    "display",
    pendingPosition && !locked ? "inline" : "none",
  );
  if (!pendingPosition || locked) return;
  const [lon, lat] = pendingPosition;
  const x = lon + 360 * Math.round((view[0] + view[2] / 2 - lon) / 360);
  pinLayer.setAttribute("transform", `translate(${x} ${-lat})`);
  pin.setAttribute("r", scale * 5);
  radiusRing.setAttribute(
    "display",
    questions[idx].mode === "city" ? "inline" : "none",
  );
  radiusRing.setAttribute("ry", cityRadiusKm / 111.2);
  radiusRing.setAttribute(
    "rx",
    cityRadiusKm / (111.2 * Math.max(0.01, Math.cos((lat * Math.PI) / 180))),
  );
}

function placeAt(x, y, countryId = null) {
  if (Math.abs(y) > 90) return;
  if (pendingCountry !== countryId) {
    for (const node of nodes.get(pendingCountry) || []) node.classList.remove("target");
    pendingCountry = countryId;
    if (countryId) paint(countryId, "target");
  }
  pendingPosition = [x, -y];
  $("confirmPlace").disabled = false;
  const lon = ((((x + 180) % 360) + 360) % 360) - 180;
  $("placementStatus").hidden = false;
  $("placementStatus").textContent =
    t("Marker at ") +
    number(Math.abs(y), { maximumFractionDigits: 2 }) +
    "° " +
    (y > 0 ? "S" : "N") +
    ", " +
    number(Math.abs(lon), { maximumFractionDigits: 2 }) +
    "° " +
    (lon < 0 ? t("W") : "E");
  draw();
}

function countryAt([lon, lat]) {
  if (typeof DOMPoint === "undefined") return;
  const point = new DOMPoint(((((lon + 180) % 360) + 360) % 360) - 180, -lat);
  return C.findLast((country) => {
    const path = nodes.get(country.id).find((node) => node.tagName === "path");
    return path?.isPointInFill?.(point);
  });
}

function confirmPosition() {
  if (locked || !pendingPosition) return;
  if (questions[idx].mode === "city") {
    respond(pendingPosition);
    return;
  }
  if (pendingCountry) {
    respond(pendingCountry);
    return;
  }
  const rect = svg.getBoundingClientRect();
  const [lon, lat] = pendingPosition;
  const x = lon + 360 * Math.round((view[0] + view[2] / 2 - lon) / 360),
    y = -lat;
  const px = ((x - view[0]) / view[2]) * rect.width + rect.left,
    py = ((y - view[1]) / view[3]) * rect.height + rect.top;
  if (px < rect.left || px > rect.right || py < rect.top || py > rect.bottom) {
    $("placementStatus").textContent = t(
      "Place the marker inside the visible area.",
    );
    return;
  }
  const land = countryAt(pendingPosition)?.id;
  const scale = view[2] / rect.width;
  // A larger touch target is safe in isolation. Near a border zoom before choosing.
  const nearby = C.filter((c) => c.dot)
    .map((c) => {
      const dx = c.dot[0] + 360 * Math.round((x - c.dot[0]) / 360) - x;
      return { id: c.id, pixels: Math.hypot(dx, c.dot[1] - y) / scale };
    })
    .filter((c) => c.pixels <= (land ? 4.5 : 11))
    .sort((a, b) => a.pixels - b.pixels);
  const first = nearby[0];
  if (
    first &&
    scale > 0.025 &&
    (nearby.length > 1 || (land && land !== first.id))
  ) {
    zoom(0.4, [x, y]);
    $("placementStatus").textContent = t(
      "Several countries are close. Adjust the marker and confirm.",
    );
    return;
  }
  const id = first?.id || land;
  if (id) respond(id);
  else
    $("placementStatus").textContent = t("No country here. Move the marker.");
}
$("confirmPlace").onclick = confirmPosition;
svg.addEventListener("keydown", (e) => {
  if (locked || !mapQuestion(questions[idx]?.mode)) return;
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    e.stopPropagation();
    if (pendingPosition) confirmPosition();
    else placeAt(view[0] + view[2] / 2, view[1] + view[3] / 2);
    return;
  }
  const direction = {
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
  }[e.key];
  if (!direction) return;
  e.preventDefault();
  const step = (view[2] / svg.clientWidth) * (e.shiftKey ? 1 : 10);
  const x =
    (pendingPosition?.[0] ?? view[0] + view[2] / 2) + step * direction[0];
  const y = Math.max(
    -90,
    Math.min(
      90,
      (pendingPosition ? -pendingPosition[1] : view[1] + view[3] / 2) +
        step * direction[1],
    ),
  );
  if (x < view[0] || x > view[0] + view[2]) view[0] = x - view[2] / 2;
  if (y < view[1] || y > view[1] + view[3]) view[1] = y - view[3] / 2;
  placeAt(x, y);
});
let manualView = false;
function initialView() {
  const q = questions[idx];
  if (mapReveal) return revealView();
  if (!q || mapQuestion(q.mode)) return fit(regions[sessionRegion]);
  return countryView(q);
}
function countryView(question) {
  let [west, north, east, south] = question.c.bounds;
  if (question.mode === "capital") {
    const [lon, lat] = question.c.capitalCoords;
    const wrappedLon = lon + 360 * Math.round(((west + east) / 2 - lon) / 360);
    west = Math.min(west, wrappedLon);
    east = Math.max(east, wrappedLon);
    north = Math.min(north, -lat);
    south = Math.max(south, -lat);
  }
  const width = Math.max(3, (east - west) * 1.65);
  const height = Math.max(2, (south - north) * 1.65);
  return fit([
    (west + east - width) / 2,
    (north + south - height) / 2,
    width,
    height,
  ]);
}

function resetView() {
  manualView = false;
  base = fit(regions[sessionRegion]);
  view = initialView();
  draw();
}
function zoom(f, anchor) {
  if (!view) return;
  // Releasing a pointer held during a zoom must not select a country or place a pin.
  if (gesture) gesture.moved = true;
  manualView = true;
  let [x, y, w, h] = view,
    nw = Math.max(0.18, Math.min(base[2] * 2, w * f)),
    k = nw / w;
  let a = anchor || [x + w / 2, y + h / 2];
  view = [a[0] - (a[0] - x) * k, a[1] - (a[1] - y) * k, nw, h * k];
  draw();
}
function worldPoint(x, y) {
  const r = svg.getBoundingClientRect();
  return [
    view[0] + ((x - r.left) / r.width) * view[2],
    view[1] + ((y - r.top) / r.height) * view[3],
  ];
}
$("zin").onclick = () => zoom(0.6);
$("zout").onclick = () => zoom(1 / 0.6);
$("reset").onclick = resetView;
$("focusCountry").onclick = () => {
  manualView = true;
  view = countryView(questions[idx]);
  draw();
};
svg.addEventListener(
  "wheel",
  (e) => {
    if (!mapQuestion(questions[idx]?.mode) && !e.ctrlKey) return;
    e.preventDefault();
    const rect = svg.getBoundingClientRect();
    const unit = e.deltaMode === WheelEvent.DOM_DELTA_PAGE ? rect.height
      : e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
    if (e.ctrlKey) {
      zoom(Math.exp(e.deltaY * unit * 0.01), worldPoint(e.clientX, e.clientY));
      return;
    }
    if (gesture) gesture.moved = true;
    manualView = true;
    view[0] += e.deltaX * unit * view[2] / rect.width;
    view[1] += e.deltaY * unit * view[3] / rect.height;
    draw();
  },
  { passive: false },
);
let pointers = new Map(),
  gesture = null;
function measures() {
  const p = [...pointers.values()];
  if (p.length > 1)
    return {
      cx: (p[0].x + p[1].x) / 2,
      cy: (p[0].y + p[1].y) / 2,
      dist: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y),
    };
  return { cx: p[0].x, cy: p[0].y, dist: 0 };
}
svg.addEventListener("pointerdown", (e) => {
  if (!mapQuestion(questions[idx]?.mode)) return;
  if (e.button !== 0 && e.pointerType === "mouse") return;
  svg.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, {
    x: e.clientX,
    y: e.clientY,
    id: e.target.closest("[data-id]")?.dataset.id,
  });
  if (pointers.size === 1) gesture = { ...measures(), moved: false };
  else gesture = { ...measures(), moved: true };
});
svg.addEventListener("pointermove", (e) => {
  if (!pointers.has(e.pointerId)) return;
  let p = pointers.get(e.pointerId);
  pointers.set(e.pointerId, { ...p, x: e.clientX, y: e.clientY });
  const m = measures();
  if (
    pointers.size === 1 &&
    !gesture.moved &&
    Math.hypot(m.cx - gesture.cx, m.cy - gesture.cy) < 5
  )
    return;
  const rect = svg.getBoundingClientRect();
  let old = gesture;
  manualView = true;
  view[0] -= ((m.cx - old.cx) * view[2]) / rect.width;
  view[1] -= ((m.cy - old.cy) * view[3]) / rect.height;
  if (m.dist && old.dist) zoom(old.dist / m.dist, worldPoint(m.cx, m.cy));
  else draw();
  gesture = { ...m, moved: true };
});
function pointerEnd(e, cancel) {
  if (!pointers.has(e.pointerId)) return;
  const p = pointers.get(e.pointerId);
  const tap =
    !cancel &&
    pointers.size === 1 &&
    !gesture.moved &&
    Math.hypot(e.clientX - p.x, e.clientY - p.y) < 7;
  pointers.delete(e.pointerId);
  gesture = pointers.size ? { ...measures(), moved: true } : null;
  if (!tap || locked) return;
  if (questions[idx].mode === "city") {
    placeAt(...worldPoint(e.clientX, e.clientY));
  } else if (questions[idx].mode === "click") {
    if (p.id) {
      placeAt(...worldPoint(p.x, p.y), p.id);
    } else if (!pendingPosition) {
      $("placementStatus").hidden = false;
      $("placementStatus").textContent = t(
        "Tap a country or its dot on the map.",
      );
    }
  }
}
svg.addEventListener("pointerup", (e) => pointerEnd(e, false));
svg.addEventListener("pointercancel", (e) => pointerEnd(e, true));
svg.addEventListener("lostpointercapture", (e) => {
  if (e.target === svg) pointerEnd(e, true);
});
window.addEventListener("resize", () => {
  if (!$("game").hidden && !$("mapbox").hidden && view) {
    if (!manualView) {
      resetView();
      return;
    }
    const [x, y, w, h] = view,
      cy = y + h / 2;
    view = [x, cy - w / aspect() / 2, w, w / aspect()];
    base = fit(regions[sessionRegion]);
    draw();
  }
});
function showScreen(active) {
  for (const id of ["home", "game", "results"]) $(id).hidden = id !== active;
  window.scrollTo(0, 0);
}
const roundDuration = 60_000;
let timer = null;
function remainingTime() {
  return timer.deadline === null
    ? timer.remaining
    : Math.max(0, timer.deadline - performance.now());
}
function pauseTimer() {
  if (!timer || timer.deadline === null) return;
  timer.remaining = remainingTime();
  timer.deadline = null;
  clearInterval(timer.interval);
}
function timeExpired() {
  if (!timer || timer.deadline === null || remainingTime() > 0) return false;
  finish();
  return true;
}
function renderClock() {
  const seconds = Math.ceil(remainingTime() / 1000);
  $("progress").textContent = t("Time left: {seconds}s", { seconds });
  $("bar").style.width = ((seconds * 1000) / roundDuration) * 100 + "%";
}
function tick() {
  if (timer?.deadline != null && !timeExpired()) renderClock();
}
function runTimer() {
  if (!timer) return;
  timer.deadline = performance.now() + timer.remaining;
  timer.interval = setInterval(tick, 200);
  tick();
}
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && timer?.deadline != null) tick();
});
function returnToMenu() {
  if (timeExpired()) return;
  pauseTimer();
  renderStatistics();
  $("resume").hidden = idx >= questions.length;
  showScreen("home");
  ($("resume").hidden ? $("start") : $("resume")).focus({
    preventScroll: true,
  });
}
$("resume").onclick = () => {
  showScreen("game");
  if (!$("mapbox").hidden) draw();
  runTimer();
  focusGameControl();
};
$("leave").onclick = returnToMenu;
$("resultMenu").onclick = returnToMenu;
function selectedMode() {
  return $("mode").querySelector("input:checked").value;
}
const formatSelect = $("format");
try {
  const saved = localStorage.getItem("atlas.format");
  if ([...formatSelect.options].some((option) => option.value === saved))
    formatSelect.value = saved;
} catch {}
formatSelect.addEventListener("change", () => {
  try {
    localStorage.setItem("atlas.format", formatSelect.value);
  } catch {}
});

function updateFormatSetting() {
  const mode = selectedMode();
  $("formatLabel").hidden = mapQuestion(mode);
  $("modeDescription").textContent = t(descriptions[mode], { radius: cityRadiusKm });
  $("survivalHelp").hidden = $("count").value !== "survival";
  const key = selectedKey();
  $("selectedBest").hidden = !bests[key];
  $("selectedBest").textContent = bests[key] ? bestMessage(key) : "";
}
for (const id of ["mode", "format", "region", "count"])
  $(id).onchange = updateFormatSetting;

function selectedKey() {
  const mode = selectedMode();
  const format = mapQuestion(mode) ? 0 : Number($("format").value);
  const region = $("region").value;
  const count = $("count").value;
  // Some regions contain fewer countries than the requested round length.
  const pool = mode === "city" ? cities : C;
  const size = pool.filter(
    (c) => region === "World" || (c.country ?? c).region === region,
  ).length;
  const length = Number(count) ? Math.min(Number(count), size) : count;
  return [mode, region, format, length].join(":");
}

function bestScore(key) {
  const length = Number(key.split(":")[3]);
  return number(bests[key]) + (length ? " / " + length : "");
}

function bestMessage(key, improved = false) {
  return t(improved ? "New personal best: {score}!" : "Personal best: {score}", {
    score: bestScore(key),
  });
}

function renderBests() {
  $("personalBests").hidden = !Object.keys(bests).length;
  const list = $("bestList");
  list.replaceChildren();
  for (const key of Object.keys(bests)) {
    const [mode, region, format, length] = key.split(":");
    const parts = [t(labels[mode]), t(region)];
    if (!mapQuestion(mode))
      parts.push(t(format === "0" ? "Type an answer" : format + " choices"));
    if (!Number(length))
      parts.push(t(length === "timed" ? "60-second challenge" : "Survival · 3 lives"));
    const li = document.createElement("li");
    const value = document.createElement("strong");
    value.textContent = bestScore(key);
    li.append(parts.join(" · "), value);
    list.append(li);
  }
}

function saveBest() {
  if (!roundKey || score <= (bests[roundKey] ?? 0)) return;
  newBest = true;
  bests[roundKey] = score;
  try {
    localStorage.setItem(BESTS, JSON.stringify(bests));
  } catch {
    storageOK = false;
  }
}

function start(retry) {
  pauseTimer();
  roundKey = retry ? null : selectedKey();
  newBest = false;
  lives = !retry && $("count").value === "survival" ? 3 : null;
  timer =
    !retry && $("count").value === "timed"
      ? {
          remaining: roundDuration,
          deadline: null,
          interval: null,
        }
      : null;
  sessionRegion = retry?.region || $("region").value;
  if (retry) {
    questions = shuffled(retry);
  } else {
    const mode = selectedMode();
    const inZone = (c) =>
      sessionRegion === "World" || c.region === sessionRegion;
    const cityPool = balancedCities(
      cities.filter((city) => inZone(city.country)),
    );
    const countryPool = shuffled(C.filter(inZone));
    const pool = mode === "city" ? cityPool : countryPool;
    const count = timer || lives ? pool.length : Number($("count").value);
    const order = shuffled(modes);
    let cityIndex = 0;
    questions = pool.slice(0, count).map((item, i) => {
      const kind = mode === "mix" ? order[i % order.length] : mode;
      return {
        c: mode === "mix" && kind === "city" ? cityPool[cityIndex++] : item,
        mode: kind,
      };
    });
  }
  const format = Number($("format").value);
  questions = questions.map((q) => ({
    ...q,
    format: mapQuestion(q.mode) ? 0 : (q.format ?? format),
  }));
  $("resume").hidden = true;
  history = [];
  score = 0;
  idx = 0;
  playSound("start");
  showScreen("game");
  show();
  runTimer();
}
function weakQuestions() {
  return Object.entries(records)
    .flatMap(([key, r]) => {
      const [id, mode] = key.split(":");
      const c = (mode === "city" ? cityById : byId).get(id);
      return c && modes.includes(mode)
        ? pendingFormats(r).map((format) => ({ c, mode, r, format }))
        : [];
    })
    .sort((a, b) => b.r.wrong - a.r.wrong);
}
function renderStatistics() {
  const totals = new Map(
    modes.map((mode) => [mode, { played: 0, correct: 0 }]),
  );
  let played = 0,
    correct = 0;
  for (const [key, record] of Object.entries(records)) {
    const total = totals.get(key.split(":")[1]);
    if (!total) continue;
    total.played += record.n;
    total.correct += record.ok;
    played += record.n;
    correct += record.ok;
  }
  const accuracy = (hits, attempts) =>
    number(hits / attempts, { style: "percent" });
  $("statPlayed").textContent = number(played);
  $("statCorrect").textContent = number(correct);
  $("statAccuracy").textContent = played ? accuracy(correct, played) : "—";
  $("modeStats").hidden = !played;
  renderBests();
  updateFormatSetting();
  $("clearStatistics").disabled = !played && $("personalBests").hidden;
  const rows = $("modeStatsRows");
  rows.replaceChildren();
  for (const [mode, total] of totals) {
    if (!total.played) continue;
    const row = rows.insertRow();
    const heading = document.createElement("th");
    heading.scope = "row";
    heading.textContent = t(labels[mode]);
    row.append(heading);
    row.insertCell().textContent =
      number(total.correct) + " / " + number(total.played);
    row.insertCell().textContent = accuracy(total.correct, total.played);
  }
}
function renderStudy() {
  const weak = weakQuestions();
  const count = weak.length;
  $("reviewCount").textContent = count
    ? t(
        count === 1
          ? "{count} question to practise."
          : "{count} questions to practise.",
        { count },
      )
    : t("Nothing to review. Questions you miss will appear here.");
  if (!storageOK) $("reviewCount").textContent += t(" · Saving unavailable");
  $("weak").hidden = $("reviewDetails").hidden = !count;
  $("weakList").replaceChildren(
    ...weak.map((q) => {
      const li = document.createElement("li");
      const format = mapQuestion(q.mode)
        ? ""
        : q.format
          ? t(" · Multiple choice ") + q.format
          : t(" · Written answer");
      li.textContent = displayName(q.c) + " — " + t(labels[q.mode]) + format;
      return li;
    }),
  );
}
function record(c, mode, ok, format) {
  const key = c.id + ":" + mode;
  records[key] = updateRecord(
    records[key] || { n: 0, ok: 0, wrong: 0 },
    format,
    ok,
  );
  try {
    localStorage.setItem(STORE, JSON.stringify(records));
  } catch {
    storageOK = false;
  }
  renderStudy();
}
$("weak").onclick = () => {
  const q = weakQuestions();
  if (q.length) {
    q.region = "World";
    start(q);
  }
};
$("clearReviews").onclick = () => {
  if (!confirm(t("Clear your review list?"))) return;
  for (const record of Object.values(records)) record.pending = [];
  try {
    localStorage.setItem(STORE, JSON.stringify(records));
  } catch {
    storageOK = false;
  }
  renderStudy();
};
$("clearStatistics").onclick = () => {
  if (
    !confirm(
      t(
        "Reset all quiz statistics and personal bests on this device? Your review list will be kept.",
      ),
    )
  )
    return;
  const remaining = {};
  for (const [key, record] of Object.entries(records)) {
    const pending = pendingFormats(record);
    if (pending.length) remaining[key] = { n: 0, ok: 0, wrong: 0, pending };
  }
  try {
    localStorage.setItem(STORE, JSON.stringify(remaining));
    localStorage.removeItem(BESTS);
  } catch {
    alert(t("Could not save the reset on this device."));
    return;
  }
  records = remaining;
  bests = {};
  renderStatistics();
  renderStudy();
};
window.addEventListener("storage", (event) => {
  if (
    event.storageArea !== localStorage ||
    (event.key !== STORE && event.key !== BESTS && event.key !== null)
  )
    return;
  loadRecords();
  renderStatistics();
  renderStudy();
});
function paint(id, cl) {
  for (const node of nodes.get(id) || []) node.classList.add(cl);
}
function clearPaint() {
  for (const list of nodes.values())
    for (const n of list) n.classList.remove("target", "correct", "wrong");
}
function update() {
  $("score").textContent = t("Score: ") + score + " / " + history.length;
  $("track").hidden = lives !== null;
  $("progress").classList.toggle("lives", lives !== null);
  if (lives !== null) $("progress").setAttribute("role", "status");
  else $("progress").removeAttribute("role");
  $("progress").removeAttribute("aria-label");
  if (timer) {
    renderClock();
  } else if (lives !== null) {
    $("progress").textContent = "♥".repeat(lives) + "♡".repeat(3 - lives);
    $("progress").setAttribute("aria-label", t("Lives left: {count}", { count: lives }));
  } else {
    $("progress").textContent = `Question ${idx + 1} / ${questions.length}`;
    $("bar").style.width = `${(100 * history.length) / questions.length}%`;
  }
}
const populationYear = 2023;

function readEstimate(raw, unit) {
  const digits = raw
    .trim()
    .replace(/[ \u00a0\u202f]/g, "")
    .replace(",", ".");
  if (!/^\d+(?:\.\d+)?$/.test(digits)) return null;
  const n = Math.round(Number(digits) * unit);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function buildChoices(c, mode, count) {
  if (mode === "population") {
    return populationOptions(c.population, count).map(String);
  }
  const answer = terms(c, mode)[0];
  const used = new Set(terms(c, mode).map(normalize));
  const options = [answer];
  const pool = shuffled(C);
  // Prefer distractors from the same region and fill smaller pools from elsewhere.
  pool.sort(
    (a, b) => Number(b.region === c.region) - Number(a.region === c.region),
  );
  for (const other of pool) {
    const label = terms(other, mode)[0];
    const key = normalize(label);
    if (used.has(key)) continue;
    used.add(key);
    options.push(label);
    if (options.length === count) break;
  }
  return shuffled(options);
}

function renderQuestionText() {
  const { c, mode } = questions[idx];
  $("kind").textContent = t(labels[mode]);
  const name = displayName(c);
  const capital = capitalPrompt(c);
  const prompts = {
    flag: t("Which country does this flag belong to?"),
    silhouette: t("Which country has this outline?"),
    name: t("Which country is highlighted?"),
    capital: t(capital, { name }),
    city: t("Where is {name}?", { name }),
    click: t("Where is {name}?", { name }),
    population: t("{name} · What was its population in {year}?", {
      name,
      year: populationYear,
    }),
  };
  $("question").textContent = prompts[mode];
  $("capitalKey").textContent =
    t(c.id === "NRU" ? "◆ Seat of government." : "◆ Capital.") + " ";
  $("cityHint").hidden = mode !== "city" || locked;
  $("cityHint").textContent = t(
    "Aim within {radius} km. The ring around your marker shows the tolerance.",
    { radius: cityRadiusKm },
  );
  $("revealKey").hidden = !mapReveal;
  if (mapReveal) {
    const result = history.at(-1);
    $("targetKey").textContent = t("◆ Target: {name}", { name: answerText(result) });
    $("guessKey").hidden = !mapReveal.guess;
    $("guessKey").classList.toggle("missed", mapReveal.missed);
    $("guessKey").textContent = mode === "city"
      ? t("○ Your marker") + (result.guess ? " · " + displayName(result.guess) : "")
      : t("○ Your choice: {name}", { name: guessText(result) });
  }
  $("mapHelp").textContent = t(
    locked
      ? "Zoom in to explore the correct location."
      : mode === "click"
        ? "Tap a country or its dot, then confirm. Tap another country to change your choice. On a keyboard, use the arrow keys and Enter."
        : mode === "city"
          ? "Place the marker, then confirm. Drag to pan. On a keyboard use the arrow keys and Enter."
          : "Use + and − to zoom.",
  );
  $("focusCountry").hidden = mode !== "name" || !mapReveal;
  if (locked && mode === "name") {
    const names = neighbours(c).map((id) => displayName(byId.get(id)));
    $("mapHelp").textContent = names.length
      ? t("Land neighbours: {names}", { names: names.sort(new Intl.Collator(language).compare).join(", ") })
      : t("No land neighbours in the quiz.");
  }
  $("answer").placeholder = t(
    mode === "population"
      ? "Your estimate"
      : mode === "capital"
        ? "Capital name"
        : "Country name",
  );
}
function focusGameControl() {
  const control = locked
    ? $("next")
    : !$("answerform").hidden
      ? $("answer")
      : !$("choices").hidden
        ? $("choices").firstElementChild
        : svg;
  control.focus({ preventScroll: true });
  if (locked) $("correction").scrollIntoView({ block: "nearest", behavior: "instant" });
}
const flagViewport = $("flagViewport");
const flagImage = $("flag");
let flagZoom = 1;
function zoomFlag(level) {
  const { clientWidth: width, clientHeight: height } = flagViewport;
  const x = (flagViewport.scrollLeft + width / 2) / (flagViewport.scrollWidth || 1);
  const y = (flagViewport.scrollTop + height / 2) / (flagViewport.scrollHeight || 1);
  flagZoom = level;
  $("flagIn").disabled = level >= 8;
  $("flagOut").disabled = level <= 1;
  if (level === 1) {
    flagViewport.removeAttribute("tabindex");
    flagImage.style.removeProperty("width");
    flagImage.style.removeProperty("height");
    flagViewport.scrollLeft = flagViewport.scrollTop = 0;
    return;
  }
  // Resize the SVG at its natural aspect ratio so the browser redraws fine lines.
  const ratio = flagImage.naturalWidth / flagImage.naturalHeight;
  const scaledWidth = Math.min(width * 0.94, height * 0.86 * ratio) * level;
  flagImage.style.width = scaledWidth + "px";
  flagImage.style.height = "auto";
  flagViewport.tabIndex = 0;
  flagViewport.scrollLeft = x * flagViewport.scrollWidth - width / 2;
  flagViewport.scrollTop = y * flagViewport.scrollHeight - height / 2;
}
$("flagIn").onclick = () => zoomFlag(flagZoom * 2);
$("flagOut").onclick = () => zoomFlag(flagZoom / 2);
flagImage.onload = () => {
  $("flagIn").disabled = false;
};
flagViewport.addEventListener("pointerdown", (event) => {
  if (flagZoom > 1 && event.pointerType === "mouse" && event.button === 0)
    flagViewport.setPointerCapture(event.pointerId);
});
flagViewport.addEventListener("pointermove", (event) => {
  if (event.pointerType === "mouse" && flagViewport.hasPointerCapture(event.pointerId)) {
    flagViewport.scrollLeft -= event.movementX;
    flagViewport.scrollTop -= event.movementY;
  }
});
function show() {
  locked = false;
  mapReveal = null;
  pendingPosition = null;
  pendingCountry = null;
  const { c, mode } = questions[idx];
  const choiceCount = questions[idx].format;
  const typing = !mapQuestion(mode) && !choiceCount;
  const picture = mode === "flag" || mode === "silhouette";
  $("picture").hidden = !picture;
  $("mapbox").hidden = $("legend").hidden = picture;
  flagViewport.hidden = $("flagControls").hidden = mode !== "flag";
  $("silhouette").toggleAttribute("hidden", mode !== "silhouette");
  $("outlineKey").hidden = mode !== "silhouette";
  if (mode === "flag") {
    zoomFlag(1);
    $("flagIn").disabled = true;
    flagImage.src = "./flags/" + c.id + ".svg";
  }
  if (mode === "silhouette")
    $("outline").setAttribute("href", "./silhouettes.svg#" + c.id);
  $("capitalMarkers").setAttribute(
    "display",
    mode === "capital" ? "inline" : "none",
  );
  $("capitalKey").hidden = mode !== "capital";
  $("capitalKey").textContent =
    t(c.id === "NRU" ? "◆ Seat of government." : "◆ Capital.") + " ";
  const interactive = mapQuestion(mode);
  svg.setAttribute("tabindex", interactive ? "0" : "-1");
  svg.setAttribute("role", interactive ? "application" : "img");
  svg.classList.toggle("read-map", !interactive);
  $("confirmPlace").hidden = !interactive;
  $("confirmPlace").disabled = true;
  $("placementStatus").hidden = true;
  clearPaint();
  renderQuestionText();
  svg.classList.toggle("clickable", mode === "click");
  svg.classList.toggle("city-guess", mode === "city");
  $("answerform").hidden = !typing;
  $("answer").value = "";
  $("answer").disabled = false;
  $("answerform").querySelector("button").disabled = false;
  const estimating = mode === "population" && typing;
  $("populationHint").hidden = !estimating;
  $("populationUnit").hidden = !estimating;
  $("populationUnit").disabled = false;
  $("answer").inputMode = estimating ? "decimal" : "text";
  $("answer").setCustomValidity("");

  const choices = $("choices");
  choices.replaceChildren();
  choices.hidden = !choiceCount;
  if (choiceCount) {
    for (const label of buildChoices(c, mode, choiceCount)) {
      const button = document.createElement("button");
      button.type = "button";
      button.value = label;
      button.textContent = optionText(label, mode);
      button.onclick = () => respond(label);
      choices.append(button);
    }
  }
  $("answerActions").hidden = false;
  $("skip").hidden = false;
  $("next").hidden = true;
  $("feedback").hidden = true;
  $("flagNote").hidden = true;
  $("flagMeaning").textContent = "";
  $("emblemDetail").open = false;
  $("emblemDetail").hidden = true;
  if (!picture) {
    resetView();
    if (!interactive) paint(c.id, "target");
  }
  update();
  window.scrollTo(0, 0);
  focusGameControl();
}

function distanceKm([lon, lat], [targetLon, targetLat]) {
  const rad = Math.PI / 180;
  const a =
    Math.sin(((targetLat - lat) * rad) / 2) ** 2 +
    Math.cos(lat * rad) *
      Math.cos(targetLat * rad) *
      Math.sin(((targetLon - lon) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, a)));
}

function revealView() {
  const { target, guess } = mapReveal;
  const [x, y] = target;
  const [gx, gy] = guess || target;
  const { mode, c } = questions[idx];
  if (mode === "name" || mode === "click") {
    // Include both outlines, even when the capitals are close to the border.
    let left = Math.min(x, gx), right = Math.max(x, gx);
    let top = Math.min(y, gy), bottom = Math.max(y, gy);
    for (const [country, lon] of [[c, x], [history.at(-1).guess, gx]]) {
      const [west, north, east, south] = country.bounds;
      const offset = 360 * Math.round((lon - (west + east) / 2) / 360);
      left = Math.min(left, west + offset);
      right = Math.max(right, east + offset);
      top = Math.min(top, north);
      bottom = Math.max(bottom, south);
    }
    const width = Math.max(0.3, (right - left) * 1.25);
    const height = Math.max(0.3, (bottom - top) * 1.25);
    return fit([(left + right - width) / 2, (top + bottom - height) / 2, width, height]);
  }
  const minimum = mode === "city" ? 4 : 0.3;
  const width = Math.max(minimum, Math.abs(gx - x) * 1.4);
  const height = Math.max(minimum, Math.abs(gy - y) * 1.4);
  return fit([(gx + x - width) / 2, (gy + y - height) / 2, width, height]);
}

function revealLocations(target, position, missed) {
  // Use the nearest copy of the guess when the pair straddles the date line.
  const guess = position && [
    position[0] + 360 * Math.round((target[0] - position[0]) / 360),
    -position[1],
  ];
  mapReveal = { target, guess, missed };
  manualView = false;
  view = revealView();
}

function identifyGuess(raw, mode) {
  if (mode === "click") return byId.get(raw);
  if (mode === "city") return countryAt(raw);
  if (mode === "population") return;
  const country = identifyAnswer(raw, mode, C);
  if (mode !== "capital") return country;
  if (country) return cityById.get(country.id + "-capital");
  const key = normalize(raw);
  return cities.find((city) =>
    !city.id.endsWith("-capital") &&
    [city.name, city.nameEn].some((name) => normalize(name) === key),
  );
}

function respond(raw, skip = false) {
  if (locked || timeExpired()) return;
  const { c, mode } = questions[idx];
  if (!skip && !mapQuestion(mode) && !raw.trim()) return;
  if (!skip && countryAnswer(mode) && !questions[idx].format) {
    const hint = clarification(c, raw);
    if (hint) {
      $("answer").setCustomValidity(t(hint));
      $("answer").reportValidity();
      return;
    }
  }
  let estimate = null;
  if (mode === "population" && !skip) {
    estimate = readEstimate(
      raw,
      $("choices").hidden ? Number($("populationUnit").value) : 1,
    );
    if (estimate === null) {
      $("answer").setCustomValidity(
        t("Enter a positive number, such as 65 or 1.4."),
      );
      $("answer").reportValidity();
      return;
    }
  }
  locked = true;
  const answer = mode === "capital" ? c.capital : c.name;
  let km = null,
    ok = false;
  if (mode === "city") {
    if (!skip) {
      km = Math.round(distanceKm(raw, c.coords) * 10) / 10;
      ok = km <= cityRadiusKm;
    }
    revealLocations([c.coords[0], -c.coords[1]], skip ? null : raw, !ok && !skip);
  } else if (mode === "population" && !skip) {
    ok = Math.abs(estimate - c.population) <= c.population * populationMargin;
  } else if (mode === "click") {
    ok = !skip && raw === c.id;
  } else {
    ok =
      !skip &&
      ($("choices").hidden ? validAnswer(raw, c, mode, C) : raw === answer);
  }
  const guess = !skip && !ok ? identifyGuess(raw, mode) : undefined;
  history.push({
    c,
    mode,
    guess,
    format: questions[idx].format,
    ok,
    km,
    skip,
    raw,
    estimate,
  });
  if (ok) score++;
  else if (lives !== null) lives--;
  record(c, mode, ok, questions[idx].format);
  if (mode === "name" && !guess) {
    manualView = false;
    view = countryView({ c, mode });
  }
  if (mode === "click" && skip) view = countryView({ c, mode });
  if (guess && (mode === "click" || mode === "name")) {
    const target = c.dot || [c.capitalCoords[0], -c.capitalCoords[1]];
    // A small country's hit area can be much wider than its territory before zooming.
    const position = guess.dot
      ? [guess.dot[0], -guess.dot[1]]
      : mode === "click" ? pendingPosition : guess.capitalCoords;
    revealLocations(target, position, true);
  } else if (guess && mode === "capital") {
    $("capitalMarkers").setAttribute("display", "none");
    $("capitalKey").hidden = true;
    revealLocations([c.capitalCoords[0], -c.capitalCoords[1]], guess.coords, true);
  }
  if (mapQuestion(mode) || mapReveal || mode === "name") {
    $("placementStatus").hidden = true;
    renderQuestionText();
    draw();
  }
  if (mode === "click" || mode === "name" || mode === "capital") {
    clearPaint();
    paint(c.id, "correct");
    const chosen = guess?.country || guess;
    if (chosen && chosen !== c) paint(chosen.id, "wrong");
  }
  playSound(feedbackOutcome(history.at(-1)));
  renderFeedback(history.at(-1));
  $("next").hidden = false;
  $("choices").hidden = true;
  $("answerActions").hidden = true;
  $("answer").disabled = true;
  $("populationUnit").disabled = true;
  $("answerform").querySelector("button").disabled = true;
  $("skip").hidden = true;
  focusGameControl();

  update();
}
function answerText(q) {
  if (q.mode === "population") return number(q.c.population);
  return q.mode === "capital" ? displayCapital(q.c) : displayName(q.c);
}
function guessText(q) {
  if (q.skip) return t("Skipped");
  if (q.mode === "city") {
    const location = q.guess ? displayName(q.guess) + " · " : "";
    return location + number(q.km) + " km";
  }
  if (q.mode === "population") return number(q.estimate);
  if (q.guess) return displayName(q.guess);
  return q.format ? optionText(q.raw, q.mode) : q.raw;
}
function feedbackOutcome(q) {
  return q.skip ? "skipped" : q.ok ? "correct" : "incorrect";
}
const verdicts = {
  correct: ["✓", "Correct!"],
  incorrect: ["×", "Incorrect answer"],
  skipped: ["→", "Question skipped."],
};
function feedbackFlag(country) {
  const flag = document.createElement("img");
  flag.alt = "";
  flag.src = "./flags/" + country.id + ".svg";
  return flag;
}

function renderSuccess(q, expected) {
  const country = q.mode === "city" ? q.c.country : q.c;
  const facts = document.createElement("span");
  const name = document.createElement("strong");
  name.textContent = q.mode === "city" && !q.c.id.endsWith("-capital")
    ? expected
    : displayName(country);
  const capital = document.createElement("span");
  capital.textContent = country.note
    ? (language === "en" ? country.noteEn : country.note)
    : t("Capital: {name}", { name: displayCapital(country) });
  facts.append(name, capital);
  if (q.mode === "population") {
    const population = document.createElement("span");
    population.textContent = expected;
    facts.append(population);
  }
  $("expectedAnswer").replaceChildren(feedbackFlag(country), facts);
}

function renderComparison(q, chosen) {
  const row = $(chosen ? "answerDetail" : "expectedAnswer");
  const country = chosen ? q.guess?.country || q.guess : q.c;
  const label = document.createElement("span");
  label.textContent = chosen
    ? t(q.mode === "click" || q.format ? "You selected" : "You answered")
    : t("Correct answer");
  const name = document.createElement("strong");
  name.textContent = chosen ? guessText(q) : answerText(q);
  row.replaceChildren(label);
  if (country) {
    if (q.mode === "silhouette") {
      const shape = el("svg", { viewBox: "-6 -6 412 412", "aria-hidden": "true" });
      shape.append(el("use", { href: "./silhouettes.svg#" + country.id, "fill-rule": "evenodd" }));
      row.append(shape);
    } else {
      row.append(feedbackFlag(country));
    }
  }
  row.append(name);
  if (!country) return;
  const context = document.createElement("span");
  if (q.mode === "capital") {
    context.textContent = displayName(country);
    if (chosen && !q.guess.id.endsWith("-capital") && country !== q.c && !country.note)
      context.textContent += " · " + t("Capital: {name}", { name: displayCapital(country) });
  } else if (!country.note) {
    context.textContent = t("Capital: {name}", { name: displayCapital(country) });
  }
  if (context.textContent) row.append(context);
}

function renderFeedback(q) {
  const outcome = feedbackOutcome(q);
  const [icon, title] = verdicts[outcome];
  const feedback = $("feedback");
  feedback.dataset.outcome = outcome;
  $("feedbackIcon").textContent = icon;
  $("verdict").textContent = t(title);
  const answer = answerText(q);
  let expected = q.ok ? answer : t("Expected answer: {answer}", { answer });
  const details = [];
  const compare = outcome === "incorrect" && q.mode !== "city" && q.mode !== "population";
  $("answerPair").classList.toggle("compare", compare);
  $("answerNote").textContent = !q.ok && q.mode === "capital" && q.c.note
    ? (language === "en" ? q.c.noteEn : q.c.note)
    : "";
  if (q.mode === "city") {
    expected = answer + " · " + displayName(q.c.country);
    if (!q.skip) {
      if (q.guess)
        details.push(t("Your marker: {country}.", { country: displayName(q.guess) }));
      details.push(
        t("{distance} km from the city (target: {radius} km or less).", {
          distance: number(q.km),
          radius: number(cityRadiusKm),
        }),
      );
    }
  } else if (q.mode === "population") {
    expected = t("{count} people in {year}", {
      count: answer,
      year: populationYear,
    });
    if (!q.skip) {
      const error = (q.estimate - q.c.population) / q.c.population;
      const difference = error === 0
        ? t("Exactly right!")
        : (error > 0 ? t("Over by ") : t("Under by ")) +
          number(Math.abs(error), { style: "percent", maximumFractionDigits: 1 }) + ".";
      details.push(t("Your estimate: ") + guessText(q) + " · " + difference);
      details.push(t("Score a point for an estimate within 20%."));
      if (!q.ok) {
        const margin = Math.floor(q.c.population * populationMargin);
        details.push(t("Accepted range: {min} to {max}.", {
          min: number(q.c.population - margin),
          max: number(q.c.population + margin),
        }));
      }
    }
  }
  if (compare) {
    renderComparison(q, false);
    renderComparison(q, true);
  } else {
    if (q.ok) renderSuccess(q, expected);
    else $("expectedAnswer").textContent = expected;
    $("answerDetail").textContent = details.join(" ");
  }
  $("flagNote").hidden = q.mode !== "flag";
  $("flagMeaning").textContent = q.mode === "flag" ? flagNotes[q.c.id][language] : "";
  $("emblemDetail").hidden = q.mode !== "flag" || q.c.id !== "MEX";
  if (!$("emblemDetail").hidden) $("emblem").src = $("flag").src;
  let streak = 0;
  for (let i = history.length - 1; i >= 0 && history[i].ok; i--) streak++;
  $("streak").hidden = streak < 2;
  $("streak").textContent = streak >= 2 ? streak + t(" correct in a row!") : "";
  feedback.hidden = false;
  const last =
    lives === 0 || (!timer && lives === null && idx + 1 === questions.length);
  $("next").textContent = t(last ? "See results" : "Next");
}

function renderResults() {
  $("resultTitle").textContent = t(
    lives === 0
      ? "Out of lives!"
      : timer
        ? "Time’s up!"
        : score === history.length
          ? "Perfect game!"
          : "Game complete!",
  );
  $("total").textContent = history.length
    ? score +
      " / " +
      history.length +
      " · " +
      number(score / history.length, { style: "percent" })
    : t("No questions answered.");
  const parts = [];
  $("resultBest").hidden = !roundKey || !bests[roundKey];
  $("resultBest").textContent = $("resultBest").hidden
    ? ""
    : bestMessage(roundKey, newBest);
  $("resultBest").classList.toggle("improved", newBest);
  for (const mode of modes) {
    const rows = history.filter((q) => q.mode === mode);
    if (rows.length)
      parts.push(
        t(labels[mode]) +
          " " +
          rows.filter((q) => q.ok).length +
          "/" +
          rows.length,
      );
  }
  const placed = history.filter((q) => q.km != null),
    cityCount = history.filter((q) => q.mode === "city").length;
  if (cityCount)
    parts.push(placed.length + "/" + cityCount + t(" cities placed"));
  if (placed.length)
    parts.push(
      t("Average distance: ") +
        number(
          Math.round(placed.reduce((sum, q) => sum + q.km, 0) / placed.length),
        ) +
        " km",
    );
  $("breakdown").textContent = parts.join(" · ");
  const bad = history.filter((q) => !q.ok);
  $("retry").disabled = !bad.length;
  $("review").replaceChildren();
  if (history.length && !bad.length)
    $("review").textContent = t("All correct!");
  for (const q of bad) {
    const row = document.createElement("div"),
      a = document.createElement("div"),
      b = document.createElement("div");
    row.className = "reviewrow";
    a.textContent = displayName(q.c) + " — " + t(labels[q.mode]);
    const association = q.mode === "capital" && q.guess
      ? " (" + displayName(q.guess.country) + ")"
      : "";
    b.textContent = guessText(q) + association + " → " + answerText(q);
    row.append(a, b);
    $("review").append(row);
  }
}
function finish() {
  playSound("finish");
  pauseTimer();
  idx = questions.length;
  locked = true;
  saveBest();
  showScreen("results");
  renderResults();
  $("resultTitle").focus({ preventScroll: true });
}
$("answer").oninput = $("populationUnit").onchange = () =>
  $("answer").setCustomValidity("");
$("answerform").onsubmit = (e) => {
  e.preventDefault();
  respond($("answer").value);
};
$("answer").addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || event.isComposing || event.keyCode === 229)
    return;
  event.preventDefault();
  $("answerform").requestSubmit();
});
$("skip").onclick = () => respond("", true);
function advance() {
  if (!locked || idx >= questions.length || timeExpired()) return;
  idx++;
  if ((timer || lives) && idx === questions.length) {
    const previous = questions.at(-1);
    questions = shuffled(questions);
    if (questions[0] === previous) questions.push(questions.shift());
    idx = 0;
  }
  if (lives === 0 || idx === questions.length) finish();
  else {
    playSound("next");
    show();
  }
}
$("next").onclick = advance;
$("start").onclick = () => start();
$("again").onclick = () => start();
$("retry").onclick = () => {
  let q = history
    .filter((x) => !x.ok)
    .map(({ c, mode, format }) => ({ c, mode, format }));
  q.region = sessionRegion;
  start(q);
};
// Keep a held Enter from activating the newly focused control a second time.
$("game").addEventListener(
  "keydown",
  (event) => {
    if (event.key === "Enter" && event.repeat && !event.isComposing) {
      event.preventDefault();
      event.stopPropagation();
    }
  },
  true,
);

$("scriptwarning").hidden = true;
let offlineMessage = "Preparing offline play…";
function setOffline(message) {
  offlineMessage = message;
  $("offlineStatus").textContent = t(message);
}
function refreshLanguage() {
  renderStudy();
  renderStatistics();
  setOffline(offlineMessage);
  if (questions[idx]) {
    renderQuestionText();
    update();
    $("answer").setCustomValidity("");
    for (const button of $("choices").children)
      button.textContent = optionText(button.value, questions[idx].mode);
    if (locked) {
      renderFeedback(history.at(-1));
      if (questions[idx].mode === "name") draw();
    } else if (pendingPosition) placeAt(pendingPosition[0], -pendingPosition[1], pendingCountry);
  }
  if (history.length && idx === questions.length) renderResults();
}
initSound();
initLanguages(refreshLanguage);
if (
  import.meta.env.PROD &&
  "serviceWorker" in navigator &&
  window.isSecureContext
) {
  navigator.serviceWorker
    .register("./sw.js")
    .then(() => navigator.serviceWorker.ready)
    .then(() => setOffline("Ready to play offline on this browser."))
    .catch(() => setOffline("Offline play is unavailable."));
} else
  setOffline(
    import.meta.env.DEV
      ? "Development preview."
      : "Open over HTTPS to enable offline play.",
  );
loadDetailedMap().catch(() => {});
