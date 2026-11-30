import assert from "node:assert/strict";
import test from "node:test";

process.env.WAQI_API_TOKEN = "server-only-test-token";
const { default: airQualityHandler } = await import("../api/air-quality.mjs");

function createResponse() {
  return {
    statusCode: undefined,
    payload: undefined,
    setHeader() {},
    writeHead(statusCode) {
      this.statusCode = statusCode;
    },
    end(payload) {
      this.payload = JSON.parse(payload);
    },
  };
}

async function lookupWaqi({ aqi, time }) {
  const requestedUrls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    requestedUrls.push(url);
    if (url.pathname === "/search/") {
      return new Response(JSON.stringify({
        status: "ok",
        data: [{
          uid: 123,
          station: {
            country: "IN",
            name: "Anand Vihar, Delhi",
            geo: [28.65, 77.3],
          },
          time: { v: 1795998000 },
        }],
      }));
    }
    if (url.pathname === "/feed/@123/") {
      return new Response(JSON.stringify({
        status: "ok",
        data: {
          aqi,
          time,
          city: {
            name: "Anand Vihar, Delhi, Delhi, India",
            geo: [28.65, 77.3],
          },
          attributions: [],
        },
      }));
    }
    throw new Error(`Unexpected WAQI request: ${url.pathname}`);
  };

  try {
    const response = createResponse();
    await airQualityHandler(
      { method: "GET", url: "/api/air-quality?city=Delhi" },
      response,
    );
    return { response, requestedUrls };
  } finally {
    globalThis.fetch = originalFetch;
  }
}

const verifiedTime = { s: "2026-11-30 06:00:00", tz: "+05:30" };

test("WAQI AQI 500 stays numeric", async () => {
  const { response } = await lookupWaqi({ aqi: 500, time: verifiedTime });

  assert.equal(response.statusCode, 200);
  assert.equal(response.payload.status, "available");
  assert.equal(response.payload.aqi, 500);
});

test("WAQI's verified raw AQI 999 is passed through with station and timestamp", async () => {
  const { response, requestedUrls } = await lookupWaqi({ aqi: 999, time: verifiedTime });

  assert.equal(response.statusCode, 200);
  assert.equal(response.payload.aqi, 999);
  assert.equal(response.payload.station, "Anand Vihar, Delhi, Delhi, India");
  assert.equal(response.payload.readingTime, "2026-11-30 06:00:00 (+05:30)");
  assert.ok(requestedUrls.every((url) => url.searchParams.get("token") === "server-only-test-token"));
  assert.equal(JSON.stringify(response.payload).includes("server-only-test-token"), false);
});

test("invalid WAQI value or timestamp is unavailable", async () => {
  const invalidValue = await lookupWaqi({ aqi: null, time: verifiedTime });
  const invalidTime = await lookupWaqi({ aqi: 999, time: { s: "not a timestamp" } });

  for (const { response } of [invalidValue, invalidTime]) {
    assert.equal(response.statusCode, 200);
    assert.equal(response.payload.status, "unavailable");
    assert.equal(response.payload.message, "Station reading unavailable");
  }
});
