import assert from "node:assert/strict";
import test from "node:test";

delete process.env.GEMINI_API_KEY;
delete process.env.WAQI_API_TOKEN;

const [
  { default: planHandler },
  { default: airQualityHandler },
  { default: weatherHandler },
] = await Promise.all([
  import("../api/plan.mjs"),
  import("../api/air-quality.mjs"),
  import("../api/weather.mjs"),
]);

function createResponse() {
  return {
    headers: {},
    statusCode: undefined,
    payload: undefined,
    setHeader(name, value) {
      this.headers[name] = value;
    },
    writeHead(statusCode) {
      this.statusCode = statusCode;
    },
    end(payload) {
      this.payload = JSON.parse(payload);
    },
  };
}

test("Vercel plan function accepts parsed JSON and returns demo availability without Gemini", async () => {
  const response = createResponse();
  await planHandler(
    {
      method: "POST",
      url: "/api/plan",
      body: { message: "School drop-off at 8 AM and a fixed 2 PM pickup" },
    },
    response,
  );

  assert.equal(response.statusCode, 200);
  assert.equal(response.payload.source, "demo");
  assert.match(response.payload.message, /Gemini key not configured/);
});

test("Vercel AQI function serves clearly labeled Delhi demo data without WAQI", async () => {
  const response = createResponse();
  await airQualityHandler(
    { method: "GET", url: "/api/air-quality?city=Delhi" },
    response,
  );

  assert.equal(response.statusCode, 200);
  assert.equal(response.payload.mode, "demo");
  assert.equal(response.payload.station, "Central Delhi · demo station");
});

test("Vercel weather function handles the AQI panel's city lookup", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.startsWith("https://geocoding-api.open-meteo.com/")) {
      return new Response(
        JSON.stringify({ results: [{ name: "Delhi", latitude: 28.6, longitude: 77.2 }] }),
        { status: 200 },
      );
    }
    if (url.startsWith("https://api.open-meteo.com/")) {
      return new Response(
        JSON.stringify({ current: { temperature_2m: 18, time: "2026-11-30T09:00" } }),
        { status: 200 },
      );
    }
    throw new Error(`Unexpected external request: ${url}`);
  };
  try {
    const response = createResponse();
    await weatherHandler(
      { method: "GET", url: "/api/weather?city=Delhi" },
      response,
    );

    assert.equal(response.statusCode, 200);
    assert.equal(response.payload.status, "available");
    assert.equal(response.payload.celsius, 18);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
