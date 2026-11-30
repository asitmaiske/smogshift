import assert from "node:assert/strict";
import test from "node:test";
import { getAqiDisplay } from "../node_modules/.cache/smogshift-tests/aqiDisplay.js";

const verifiedReading = {
  mode: "live",
  station: "Anand Vihar, Delhi, Delhi, India",
  readingTime: "2026-11-30 06:00:00 (+05:30)",
  source: "World Air Quality Index (WAQI)",
};

test("AQI 500 remains a numeric reading on the scale", () => {
  assert.deepEqual(getAqiDisplay({ ...verifiedReading, value: 500 }), {
    status: "available",
    label: "500",
    beyondScale: false,
  });
});

test("verified WAQI AQI 999 is labeled beyond scale and retained in station details", () => {
  assert.deepEqual(getAqiDisplay({ ...verifiedReading, value: 999 }), {
    status: "available",
    label: "Beyond AQI scale (>500)",
    beyondScale: true,
    providerNote: "WAQI reported 999",
  });
});

test("an invalid or unverifiable AQI reading is unavailable", () => {
  assert.deepEqual(
    getAqiDisplay({ ...verifiedReading, value: 999, readingTime: "not a timestamp" }),
    {
      status: "unavailable",
      label: "Station reading unavailable",
      beyondScale: false,
    },
  );
  assert.equal(
    getAqiDisplay({ ...verifiedReading, value: 999, station: "" }).label,
    "Station reading unavailable",
  );
});
