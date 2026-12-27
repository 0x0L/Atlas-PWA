import test from "node:test";
import assert from "node:assert/strict";
import data from "../src/data.json" with { type: "json" };
import { neighbours } from "../src/map-labels.js";
import {
  validAnswer,
  clarification,
  balancedCities,
  populationOptions,
  populationMargin,
  pendingFormats,
  updateRecord,
} from "../src/rules.js";

const countries = data.countries;
const country = (id) => countries.find((item) => item.id === id);

test("map neighbours are reciprocal, include enclaves and exclude sea crossings", () => {
  for (const c of countries) {
    for (const id of neighbours(c)) {
      assert.notEqual(c.id, id);
      assert.ok(neighbours(country(id)).includes(c.id));
    }
  }
  assert.deepEqual(neighbours(country("VAT")), ["ITA"]);
  assert.ok(neighbours(country("ZMB")).includes("BWA"));
  assert.deepEqual(neighbours(country("LUX")).sort(), ["BEL", "DEU", "FRA"]);
  assert.deepEqual(neighbours(country("JPN")), []);
  assert.deepEqual(neighbours(country("GBR")), ["IRL"]);
});

test("the bundled map includes Australia and all quiz countries have a capital location", () => {
  assert.equal(countries.length, 197);
  assert.ok(country("AUS").path);
  for (const item of countries) {
    assert.ok(item.capitalCoords.every(Number.isFinite));
    assert.ok(item.path || item.dot);
  }
});
test("country answers accept articles and spelling variants while keeping distinct places distinct", () => {
  for (const answer of ["France", "la France", "Frnace"])
    assert.ok(validAnswer(answer, country("FRA"), "name", countries));
  assert.equal(validAnswer("Bali", country("MLI"), "name", countries), false);
  assert.ok(clarification(country("NLD"), "Holland"));
  assert.ok(clarification(country("GBR"), "Grande-Bretagne"));
  assert.equal(
    validAnswer("La Paz", country("BOL"), "capital", countries),
    false,
  );
});
test("each population quiz has a single scoring answer and a nearby distractor", () => {
  for (const { population } of countries)
    for (const count of [5, 10]) {
      const choices = populationOptions(population, count);
      assert.equal(new Set(choices).size, count);
      assert.equal(
        choices.filter(
          (n) => Math.abs(n - population) <= population * populationMargin,
        ).length,
        1,
      );
      assert.ok(
        choices.some(
          (n) =>
            Math.abs(n - population) > population * populationMargin &&
            n > population / 2 &&
            n < population * 2,
        ),
      );
    }
});
test("short city games draw equally from capital and non-capital cities", () => {
  const pool = Array.from({ length: 30 }, (_, i) => ({
    id: i < 20 ? i + "-capital" : String(i),
  }));
  const cities = balancedCities(pool);
  assert.equal(new Set(cities).size, pool.length);
  assert.equal(
    cities.slice(0, 10).filter((c) => c.id.endsWith("-capital")).length,
    5,
  );
});
test("legacy mistakes migrate and each format is cleared separately", () => {
  const record = { n: 1, ok: 0, wrong: 1, lastOK: false };
  assert.deepEqual(pendingFormats(record), [0]);
  const missed = updateRecord(record, 5, false);
  assert.deepEqual(updateRecord(missed, 5, true).pending, [0]);
  assert.deepEqual(updateRecord(missed, 0, true).pending, [5]);
});
