export const normalize = (value) =>
  value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .replace(/[^a-z0-9]/g, "");

function answerKey(text) {
  return normalize(text.trim().replace(/^(?:(?:les|le|la|the)\s+|l['’])/i, ""));
}

function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [
    i,
    ...Array(b.length).fill(0),
  ]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(
        d[i - 1][j] + 1,
        d[i][j - 1] + 1,
        d[i - 1][j - 1] + Number(a[i - 1] !== b[j - 1]),
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[a.length][b.length];
}

export const countryAnswer = (mode) =>
  mode === "name" || mode === "flag" || mode === "silhouette";

export const terms = (c, mode) =>
  countryAnswer(mode)
    ? [c.name, c.nameEn, ...c.na].filter(Boolean)
    : [c.capital, c.capitalEn, ...c.ca].filter(Boolean);

// A correction should only identify a place when the match is unambiguous.
export function identifyAnswer(raw, mode, countries) {
  const key = answerKey(raw);
  if (!key) return;
  const matches = countries.filter((c) =>
    terms(c, mode).some((term) => answerKey(term) === key),
  );
  if (matches.length === 1) return matches[0];
}

export function validAnswer(raw, c, mode, countries) {
  const key = answerKey(raw);
  if (!key) return false;
  const good = terms(c, mode).map(answerKey);
  if (good.includes(key)) return true;
  if (
    countries.some(
      (other) =>
        other.id !== c.id &&
        terms(other, mode).some((s) => answerKey(s) === key),
    )
  )
    return false;
  return good.some(
    (s) =>
      s.length >= 5 &&
      key.length >= 5 &&
      distance(key, s) <= (s.length < 9 ? 1 : 2),
  );
}

const capitalPrompts = {
  NRU: "Which district is the seat of government of Nauru?",
  ZAF: "What is the administrative capital of South Africa?",
  BOL: "What is the constitutional capital of Bolivia?",
  SWZ: "What is the administrative capital of Eswatini?",
  PSE: "Which city does Palestine claim as its capital?",
  ISR: "Which city does Israel declare as its capital?",
  LKA: "What is the legislative capital of Sri Lanka?",
  CHE: "What is the federal city of Switzerland?",
  YEM: "What is the constitutional capital of Yemen?",
};
export const capitalPrompt = (c) =>
  capitalPrompts[c.id] || "{name} · What is its capital?";

export function clarification(c, raw) {
  const key = answerKey(raw);
  if (c.id === "GBR" && ["grandebretagne", "greatbritain"].includes(key))
    return "Great Britain is the main island. Which state also includes Northern Ireland?";
  if (c.id === "NLD" && ["hollande", "holland"].includes(key))
    return "Holland refers to two provinces. What is the name of the whole country?";
  return "";
}

export function shuffled(items) {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function balancedCities(pool) {
  const capitals = shuffled(pool.filter((c) => c.id.endsWith("-capital")));
  const others = shuffled(pool.filter((c) => !c.id.endsWith("-capital")));
  const firstCapital = Math.random() < 0.5;
  const result = [];
  while (capitals.length && others.length) {
    const pair = [capitals.pop(), others.pop()];
    result.push(...(firstCapital ? pair : pair.reverse()));
  }
  return result.concat(capitals, others);
}

export const populationMargin = 0.2;
export const roundedPopulation = (n) => Number(n.toPrecision(2));

export function populationOptions(n, count) {
  const answer = roundedPopulation(n);
  // All options are estimates. Nearby choices sit outside the scoring margin.
  const factors = shuffled([
    0.3, 0.42, 0.53, 0.65, 0.7, 1.42, 1.58, 1.75, 2.1, 2.8, 3.8, 4.7,
  ]);
  const near = shuffled([0.66, 1.45])[0];
  const options = new Set([answer, roundedPopulation(n * near)]);
  for (const factor of factors) {
    if (options.size === count) break;
    const value = roundedPopulation(n * factor);
    if (value <= 8_100_000_000 && Math.abs(value - n) > n * populationMargin)
      options.add(value);
  }
  return shuffled([...options]);
}

export function pendingFormats(record) {
  return record.pending ?? (record.n && record.lastOK === false ? [0] : []);
}
export function updateRecord(record, format, ok) {
  const pending = new Set(pendingFormats(record));
  if (ok) pending.delete(format);
  else pending.add(format);
  return {
    n: record.n + 1,
    ok: record.ok + Number(ok),
    wrong: record.wrong + Number(!ok),
    lastOK: ok,
    pending: [...pending],
  };
}
