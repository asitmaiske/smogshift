import assert from "node:assert/strict";
import test from "node:test";

process.env.ORS_API_KEY = "server-only-test-ors-key";
process.env.WAQI_API_TOKEN = "server-only-test-waqi-key";
const { handleApiRequest } = await import("../server/api.mjs?route-efficiency-test");

function jsonResponse(body) {
  return new Response(JSON.stringify(body));
}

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

async function waitFor(predicate) {
  const deadline = Date.now() + 2_000;
  while (!predicate() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
}

test("route AQI lookup starts while independent area lookups are still pending", async () => {
  let resolveAreaLookup;
  const delayedAreaResponse = new Promise((resolve) => {
    resolveAreaLookup = resolve;
  });
  let areaRequestsStarted = 0;
  let stationRequestsStarted = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname === "/geocode/search") {
      const coordinates = url.searchParams.get("text") === "Start"
        ? [77.2, 28.6]
        : [77.24, 28.64];
      return jsonResponse({
        features: [{ geometry: { coordinates } }],
      });
    }
    if (url.pathname.endsWith("/directions/driving-car/geojson")) {
      const coordinates = [
        [77.2, 28.6],
        [77.21, 28.61],
        [77.22, 28.62],
        [77.23, 28.63],
        [77.24, 28.64],
      ];
      return jsonResponse({
        features: [0, 1].map((index) => ({
          geometry: { coordinates },
          properties: {
            summary: { duration: 600 + index * 60, distance: 5_000 + index * 100 },
            segments: [],
          },
        })),
      });
    }
    if (url.pathname === "/geocode/reverse") {
      areaRequestsStarted += 1;
      return delayedAreaResponse;
    }
    if (url.pathname.includes("/feed/geo:")) {
      stationRequestsStarted += 1;
      const match = /\/feed\/geo:([^/]+)\//.exec(url.pathname);
      assert.ok(match);
      const [latitude, longitude] = match[1].split(";").map(Number);
      return jsonResponse({
        status: "ok",
        data: {
          aqi: 100,
          idx: `station-${latitude}-${longitude}`,
          city: {
            name: "Test route station",
            geo: [latitude, longitude],
          },
          time: { s: new Date().toISOString(), tz: "UTC" },
        },
      });
    }
    throw new Error(`Unexpected provider request: ${url}`);
  };

  const response = createResponse();
  const request = handleApiRequest(
    {
      method: "POST",
      url: "/api/route-comparison",
      body: {
        start: "Start",
        destination: "Destination",
        mode: "scooter",
        maxExtraMinutes: 5,
      },
    },
    response,
  );

  try {
    await waitFor(() => areaRequestsStarted > 0);
    assert.ok(areaRequestsStarted > 0, "reverse geocoding should have started");
    assert.ok(
      stationRequestsStarted > 0,
      "independent WAQI station lookups should not wait for reverse geocoding",
    );
  } finally {
    resolveAreaLookup(jsonResponse({
      features: [{ properties: { locality: "Test Area" } }],
    }));
    await request;
    globalThis.fetch = originalFetch;
  }

  assert.equal(response.statusCode, 200);
});
