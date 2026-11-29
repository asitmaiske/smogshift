import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

await loadLocalEnv();

const port = Number(process.env.API_PORT ?? 3001);
const model = process.env.GEMINI_MODEL ?? "gemini-2.5-flash";
const waqiToken = process.env.WAQI_API_TOKEN;
const orsApiKey = process.env.ORS_API_KEY;
const allowedKinds = new Set(["walk", "school", "groceries", "milk", "indoor"]);
const allowedSwapIds = new Set(["walk", "groceries", "milk"]);
const presetTwists = new Set([
  "The milk shop is closed",
  "The scooter is unavailable",
  "I have no extra time after pickup",
]);
const indiaCityCenters = [
  { name: "Delhi", aliases: ["delhi", "new delhi", "delhi ncr"], geo: [28.6139, 77.209] },
  { name: "Mumbai", aliases: ["mumbai", "bombay"], geo: [19.076, 72.8777] },
  { name: "Bengaluru", aliases: ["bengaluru", "bangalore"], geo: [12.9716, 77.5946] },
  { name: "Chennai", aliases: ["chennai", "madras"], geo: [13.0827, 80.2707] },
  { name: "Kolkata", aliases: ["kolkata", "calcutta"], geo: [22.5726, 88.3639] },
  { name: "Hyderabad", aliases: ["hyderabad"], geo: [17.385, 78.4867] },
  { name: "Pune", aliases: ["pune"], geo: [18.5204, 73.8567] },
  { name: "Ahmedabad", aliases: ["ahmedabad"], geo: [23.0225, 72.5714] },
  { name: "Jaipur", aliases: ["jaipur"], geo: [26.9124, 75.7873] },
  { name: "Lucknow", aliases: ["lucknow"], geo: [26.8467, 80.9462] },
  { name: "Chandigarh", aliases: ["chandigarh"], geo: [30.7333, 76.7794] },
  { name: "Patna", aliases: ["patna"], geo: [25.5941, 85.1376] },
  { name: "Bhopal", aliases: ["bhopal"], geo: [23.2599, 77.4126] },
  { name: "Nagpur", aliases: ["nagpur"], geo: [21.1458, 79.0882] },
  { name: "Kochi", aliases: ["kochi", "cochin"], geo: [9.9312, 76.2673] },
  { name: "Dehradun", aliases: ["dehradun"], geo: [30.3165, 78.0322] },
  { name: "Amritsar", aliases: ["amritsar"], geo: [31.634, 74.8723] },
  { name: "Varanasi", aliases: ["varanasi", "banaras"], geo: [25.3176, 82.9739] },
  { name: "Surat", aliases: ["surat"], geo: [21.1702, 72.8311] },
];

createServer(async (request, response) => {
  setHeaders(response);
  if (request.method === "GET" && request.url === "/api/health") {
    return sendJson(response, 200, { enabled: Boolean(process.env.GEMINI_API_KEY) });
  }
  if (request.method === "GET" && request.url?.startsWith("/api/air-quality/nearby")) {
    try {
      const url = new URL(request.url, "http://localhost");
      const coordinates = parseCoordinatePair(
        url.searchParams.get("lat"),
        url.searchParams.get("lon"),
      );
      if (!coordinates) {
        return sendJson(response, 400, { error: "Valid latitude and longitude are required." });
      }
      return sendJson(response, 200, await getNearbyStation(...coordinates));
    } catch (error) {
      const status = error instanceof RequestError ? error.status : 502;
      const message = error instanceof Error ? error.message : "Could not retrieve nearby AQI.";
      return sendJson(response, status, { error: message });
    }
  }
  if (request.method === "GET" && request.url?.startsWith("/api/air-quality")) {
    try {
      const city = new URL(request.url, "http://localhost").searchParams.get("city")?.trim() ?? "";
      if (!city || city.length > 80 || !/^[\p{L}\p{M}\s,.'’\-]+$/u.test(city)) {
        return sendJson(response, 400, { error: "Enter a valid Indian city name." });
      }
      const result = await getAirQuality(city);
      return sendJson(response, 200, result);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not retrieve air quality.";
      return sendJson(response, 502, { error: message });
    }
  }
  if (request.method === "GET" && request.url?.startsWith("/api/weather")) {
    try {
      const url = new URL(request.url, "http://localhost");
      const lat = url.searchParams.get("lat");
      const lon = url.searchParams.get("lon");
      if (lat !== null || lon !== null) {
        const coordinates = parseCoordinatePair(lat, lon);
        if (!coordinates) {
          return sendJson(response, 400, { error: "Valid latitude and longitude are required." });
        }
        return sendJson(response, 200, await getWeatherAt(...coordinates));
      }
      const city = url.searchParams.get("city")?.trim() ?? "";
      if (!city || city.length > 80 || !/^[\p{L}\p{M}\s,.'’\-]+$/u.test(city)) {
        return sendJson(response, 400, { error: "Enter a valid city name for weather." });
      }
      return sendJson(response, 200, await getWeatherForCity(city));
    } catch (error) {
      const status = error instanceof RequestError ? error.status : 502;
      const message = error instanceof Error ? error.message : "Could not retrieve current temperature.";
      return sendJson(response, status, { error: message });
    }
  }
  if (request.method === "POST" && request.url === "/api/route-comparison") {
    try {
      const body = await readRequestBody(request);
      validateRouteRequest(body);
      return sendJson(response, 200, await getRouteComparison(body));
    } catch (error) {
      const status = error instanceof RequestError ? error.status : 502;
      const message = error instanceof Error ? error.message : "Could not compare routes.";
      return sendJson(response, status, { error: message });
    }
  }
  if (request.method === "POST" && request.url === "/api/chat") {
    try {
      const body = await readRequestBody(request);
      const message = typeof body.message === "string" ? body.message.trim() : "";
      if (!message || message.length > 500) {
        return sendJson(response, 400, { error: "Enter a chat message under 500 characters." });
      }
      const context = validateChatContext(body.context);
      const preset = typeof body.preset === "string" ? body.preset : null;
      if (preset && !presetTwists.has(preset)) {
        return sendJson(response, 400, { error: "Choose one of the available demo twists." });
      }
      if (preset) {
        return sendJson(response, 200, scriptedTwist(preset, context));
      }
      if (process.env.GEMINI_API_KEY) {
        return sendJson(response, 200, await generateChatReply(message, context));
      }
      return sendJson(response, 200, localChatReply(message, context));
    } catch (error) {
      const status = error instanceof RequestError ? error.status : 502;
      const message = error instanceof Error ? error.message : "Ask SmogShift could not complete the request.";
      return sendJson(response, status, { error: message });
    }
  }
  if (request.method !== "POST" || request.url !== "/api/plan") {
    return sendJson(response, 404, { error: "Not found" });
  }

  try {
    const body = await readRequestBody(request);
    const message = typeof body.message === "string" ? body.message.trim() : "";
    if (!message || message.length > 4000) {
      return sendJson(response, 400, { error: "Enter a routine under 4,000 characters." });
    }
    if (!process.env.GEMINI_API_KEY) {
      return sendJson(response, 200, {
        source: "demo",
        message: "Gemini key not configured; using the local demo planner",
      });
    }

    const plan = await generatePlan(message);
    return sendJson(response, 200, { plan, source: "gemini" });
  } catch (error) {
    const status = error instanceof RequestError ? error.status : 502;
    const message = error instanceof Error ? error.message : "The AI planner could not complete the request.";
    return sendJson(response, status, { error: message });
  }
}).listen(port, "127.0.0.1", () => {
  console.log(`SmogShift API listening at http://127.0.0.1:${port}`);
});

async function getAirQuality(city) {
  const searchCity = city.split(",")[0].trim();
  if (!waqiToken) {
    if (["delhi", "new delhi", "delhi ncr"].includes(searchCity.toLowerCase())) {
      return {
        status: "available",
        mode: "demo",
        city: "Delhi",
        aqi: 260,
        scale: "Illustrative AQI · US EPA-style scale",
        station: "Central Delhi · demo station",
        nearby: false,
        readingTime: "Demo sample · not a live timestamp",
        source: "SmogShift demo data",
        attributions: [],
      };
    }
    return {
      status: "unavailable",
      mode: "demo",
      city,
      message: `No station reading was found for ${city}. You can still continue planning.`,
    };
  }

  const cityInfo = resolveIndiaCity(searchCity);
  const search = await fetchWaqi(
    `https://api.waqi.info/search/?keyword=${encodeURIComponent(searchCity)}&token=${encodeURIComponent(waqiToken)}`,
  );
  if (search.status !== "ok" || !Array.isArray(search.data)) {
    if (search.status === "nope" && /unknown|not found|no station/i.test(search.data ?? "")) {
      return unavailable(city, "live");
    }
    throw new Error("The AQI provider could not complete this search.");
  }

  const stations = search.data
    .filter(
      (entry) =>
        Number.isInteger(Number(entry.uid)) &&
        Number(entry.uid) > 0 &&
        entry.station?.country?.toUpperCase() === "IN",
    )
    .map((entry) => {
      const stationName = entry.station?.name ?? "";
      const nameMatch = matchesCity(stationName, cityInfo, searchCity);
      const geo = parseGeo(entry.station?.geo);
      const distanceKm = cityInfo?.geo && geo ? distanceBetween(cityInfo.geo, geo) : undefined;
      const nearby = !nameMatch && distanceKm !== undefined && distanceKm <= 50;
      return { entry, nameMatch, nearby, distanceKm };
    })
    .filter((candidate) => candidate.nameMatch || candidate.nearby)
    .sort((left, right) => {
      if (left.nameMatch !== right.nameMatch) return left.nameMatch ? -1 : 1;
      if (!left.nameMatch && left.distanceKm !== right.distanceKm) {
        return (left.distanceKm ?? Infinity) - (right.distanceKm ?? Infinity);
      }
      return (Number(right.entry.time?.v) || 0) - (Number(left.entry.time?.v) || 0);
    })
    .slice(0, 5);
  if (!stations.length) return unavailable(city, "live");

  for (const candidate of stations) {
    const match = candidate.entry;
    const feed = await fetchWaqi(
      `https://api.waqi.info/feed/@${Number(match.uid)}/?token=${encodeURIComponent(waqiToken)}`,
    );
    const data = feed.status === "ok" ? feed.data : null;
    const aqi = Number(data?.aqi);
    if (!Number.isFinite(aqi) || aqi < 0 || !data?.time?.s) continue;

    const station = data.city?.name || match.station?.name;
    if (typeof station !== "string" || !station.trim()) continue;
    const feedGeo = parseGeo(data.city?.geo);
    const matchGeo = parseGeo(match.station?.geo);
    const sameStation = feedGeo && matchGeo && distanceBetween(feedGeo, matchGeo) <= 3;
    const feedMatchesCity = matchesCity(station, cityInfo, searchCity);
    const feedIsNearby =
      cityInfo?.geo && feedGeo && distanceBetween(cityInfo.geo, feedGeo) <= 50;
    if (!sameStation && !feedMatchesCity && !feedIsNearby) continue;

    const nearby = candidate.nearby;
    const attributions = Array.isArray(data.attributions)
      ? data.attributions
          .filter((item) => typeof item?.name === "string")
          .map((item) => ({
            name: item.name.slice(0, 100),
            ...(isHttpsUrl(item.url) ? { url: item.url } : {}),
          }))
          .slice(0, 5)
      : [];
    const distanceKm = candidate.distanceKm;

    return {
      status: "available",
      mode: "live",
      city,
      aqi,
      scale: "WAQI AQI · US EPA scale",
      station: station.trim(),
      nearby,
      ...(Number.isFinite(distanceKm) && distanceKm >= 0
        ? {
            distanceNote: `Approx. ${distanceKm.toFixed(1)} km from ${cityInfo.name} city centre`,
          }
        : {}),
      readingTime: `${data.time.s}${data.time.tz ? ` (${data.time.tz})` : ""}`,
      source: "World Air Quality Index (WAQI)",
      sourceUrl: "https://waqi.info/",
      attributions,
    };
  }
  return unavailable(city, "live");
}

function parseCoordinatePair(latitudeValue, longitudeValue) {
  if (latitudeValue === null || longitudeValue === null) return null;
  const latitude = Number(latitudeValue);
  const longitude = Number(longitudeValue);
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180
  ) {
    return null;
  }
  return [latitude, longitude];
}

function validateRouteRequest(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new RequestError(400, "A route request is required.");
  }
  const validPlace = (place) =>
    typeof place === "string"
      ? place.trim().length > 1 && place.trim().length <= 120
      : place &&
          typeof place === "object" &&
          parseCoordinatePair(String(place.latitude), String(place.longitude));
  if (
    !validPlace(body.start) ||
    typeof body.destination !== "string" ||
    body.destination.trim().length < 2 ||
    body.destination.trim().length > 120 ||
    !["scooter", "cycling", "walking"].includes(body.mode)
  ) {
    throw new RequestError(400, "Enter a start, destination, and supported travel mode.");
  }
  if (
    body.maxExtraMinutes !== undefined &&
    (!Number.isInteger(body.maxExtraMinutes) ||
      body.maxExtraMinutes < 0 ||
      body.maxExtraMinutes > 60)
  ) {
    throw new RequestError(400, "Maximum extra travel time must be between 0 and 60 minutes.");
  }
}

async function getNearbyStation(latitude, longitude) {
  if (!waqiToken) {
    return {
      status: "unavailable",
      mode: "live",
      city: "Your shared location",
      message: "Nearby live AQI needs a server-side WAQI_API_TOKEN. You can still use the route planner.",
    };
  }
  const feed = await fetchWaqi(
    `https://api.waqi.info/feed/geo:${latitude};${longitude}/?token=${encodeURIComponent(waqiToken)}`,
  );
  const data = feed.status === "ok" ? feed.data : null;
  const aqi = Number(data?.aqi);
  const coordinate = parseGeo(data?.city?.geo);
  const name = typeof data?.city?.name === "string" ? data.city.name.trim() : "";
  const readingTime = data?.time?.s;
  if (
    !Number.isFinite(aqi) ||
    aqi < 0 ||
    !coordinate ||
    !name ||
    typeof readingTime !== "string"
  ) {
    return {
      status: "unavailable",
      mode: "live",
      city: "Your shared location",
      message: "No nearby station returned a usable AQI reading. You can still use the route planner.",
    };
  }
  const distanceKm = distanceBetween([latitude, longitude], coordinate);
  if (distanceKm > 50) {
    return {
      status: "unavailable",
      mode: "live",
      city: "Your shared location",
      message: `The nearest station is about ${distanceKm.toFixed(1)} km away, outside the 50 km nearby-search radius. You can still use the route planner.`,
    };
  }
  return {
    status: "available",
    mode: "live",
    city: "Your shared location",
    aqi,
    scale: "WAQI AQI · US EPA scale",
    station: name,
    area: name.split(",").slice(0, 2).join(",").trim() || name,
    nearby: true,
    ...(Number.isFinite(distanceKm)
      ? { distanceNote: `Approx. ${distanceKm.toFixed(1)} km from your shared location` }
      : {}),
    readingTime: `${readingTime}${data.time.tz ? ` (${data.time.tz})` : ""}`,
    source: "World Air Quality Index (WAQI)",
    sourceUrl: "https://waqi.info/",
    attributions: [],
  };
}

async function getWeatherForCity(city) {
  const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
  url.searchParams.set("name", city);
  url.searchParams.set("count", "1");
  url.searchParams.set("language", "en");
  url.searchParams.set("format", "json");
  const geocodingResponse = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!geocodingResponse.ok) throw new Error("Open-Meteo geocoding is temporarily unavailable.");
  const geocoding = await geocodingResponse.json();
  const location = Array.isArray(geocoding.results) ? geocoding.results[0] : null;
  if (!location || !Number.isFinite(location.latitude) || !Number.isFinite(location.longitude)) {
    return {
      status: "unavailable",
      mode: "live",
      city,
      message: `No weather location was found for ${city}.`,
    };
  }
  return getWeatherAt(location.latitude, location.longitude, location.name ?? city);
}

async function getWeatherAt(latitude, longitude, city = "Your shared location") {
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.searchParams.set("latitude", String(latitude));
  url.searchParams.set("longitude", String(longitude));
  url.searchParams.set("current", "temperature_2m");
  url.searchParams.set("timezone", "auto");
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error("Open-Meteo current weather is temporarily unavailable.");
  const data = await response.json();
  const celsius = Number(data.current?.temperature_2m);
  const updatedAt = data.current?.time;
  if (!Number.isFinite(celsius) || typeof updatedAt !== "string") {
    return {
      status: "unavailable",
      mode: "live",
      city,
      message: "No current temperature was returned for this location.",
    };
  }
  return {
    status: "available",
    mode: "live",
    city,
    celsius,
    source: "Open-Meteo",
    sourceUrl: "https://open-meteo.com/",
    updatedAt,
  };
}

async function getRouteComparison(body) {
  if (!orsApiKey) {
    throw new RequestError(
      503,
      "Live routing needs ORS_API_KEY on the server. Try the Delhi route demo or configure the key in .env.",
    );
  }
  const start = typeof body.start === "string"
    ? await geocodeWithOrs(body.start.trim())
    : parseCoordinatePair(String(body.start.latitude), String(body.start.longitude));
  const destination = await geocodeWithOrs(body.destination.trim());
  if (!start || !destination) {
    throw new RequestError(422, "Could not locate the start or destination. Try a more specific Indian address.");
  }
  const profile = {
    scooter: "driving-car",
    cycling: "cycling-regular",
    walking: "foot-walking",
  }[body.mode];
  const url = `https://api.openrouteservice.org/v2/directions/${profile}/geojson`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: orsApiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      coordinates: [
        [start[1], start[0]],
        [destination[1], destination[0]],
      ],
      alternative_routes: { target_count: 2, share_factor: 0.6, weight_factor: 1.4 },
      instructions: true,
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new RequestError(502, "OpenRouteService rejected the server key. Check ORS_API_KEY.");
    }
    throw new Error(`OpenRouteService routing failed (${response.status}).`);
  }
  const routeData = await response.json();
  if (!Array.isArray(routeData.features) || !routeData.features.length) {
    throw new Error("OpenRouteService returned no routes for those places.");
  }
  const routes = await Promise.all(
    routeData.features.slice(0, 2).map(async (feature, index) => {
      const coordinates = normalizeRouteCoordinates(feature.geometry?.coordinates);
      const summary = feature.properties?.summary;
      if (!coordinates || !summary || !Number.isFinite(summary.duration) || !Number.isFinite(summary.distance)) {
        throw new Error("OpenRouteService returned an invalid route.");
      }
      const id = `route-${String.fromCharCode(97 + index)}`;
      const steps = (feature.properties?.segments ?? [])
        .flatMap((segment) => segment.steps ?? [])
        .map((step) => (typeof step.name === "string" ? step.name.trim() : ""))
        .filter((name) => name && name.toLowerCase() !== "-")
        .filter((name, position, names) => names.indexOf(name) === position)
        .slice(0, 4);
      const areaLookup = await getRouteAreaLabels(coordinates, steps);
      const stationResult = await getRouteStations(id, coordinates);
      return {
        id,
        name: `Route ${String.fromCharCode(65 + index)}`,
        durationMin: Math.max(1, Math.round(summary.duration / 60)),
        distanceKm: Math.round((summary.distance / 1000) * 10) / 10,
        areas: areaLookup.areas,
        coordinates,
        stations: stationResult.stations,
        uncoveredCoordinates: stationResult.uncoveredCoordinates,
        sampledSections: stationResult.sampledSections,
        coveredSections: stationResult.coveredSections,
        areaLookupFailed: areaLookup.failed,
        stationLookupFailed: stationResult.failed,
      };
    }),
  );
  routes.sort((left, right) => left.durationMin - right.durationMin);
  if (!waqiToken) {
    return {
      mode: "live",
      routes,
      aqiMessage: "Live route AQI needs WAQI_API_TOKEN. Travel times and distances are available.",
    };
  }
  if (routes.every((route) => route.stations.length < 2)) {
    const lookupFailed = routes.some((route) => route.stationLookupFailed);
    return {
      mode: "live",
      routes,
      aqiMessage: lookupFailed
        ? "Nearby AQI lookup failed. Travel times and distances are still available."
        : "Not enough nearby AQI data to compare",
    };
  }
  return {
    mode: "live",
    routes,
    ...(routes.some((route) => route.areaLookupFailed)
      ? { areaMessage: "Some area labels were unavailable; route timing and shape are still available." }
      : {}),
  };
}

async function geocodeWithOrs(query) {
  const url = new URL("https://api.openrouteservice.org/geocode/search");
  url.searchParams.set("text", query);
  url.searchParams.set("boundary.country", "IND");
  url.searchParams.set("size", "1");
  const response = await fetch(url, {
    headers: { Authorization: orsApiKey },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new Error(`OpenRouteService geocoding failed (${response.status}).`);
  }
  const data = await response.json();
  const coordinates = data.features?.[0]?.geometry?.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length < 2) return null;
  return parseCoordinatePair(String(coordinates[1]), String(coordinates[0]));
}

function normalizeRouteCoordinates(value) {
  if (!Array.isArray(value) || value.length < 2 || value.length > 10_000) return null;
  const coordinates = value.map((point) => {
    if (!Array.isArray(point) || point.length < 2) return null;
    const longitude = Number(point[0]);
    const latitude = Number(point[1]);
    if (
      !Number.isFinite(longitude) ||
      !Number.isFinite(latitude) ||
      Math.abs(longitude) > 180 ||
      Math.abs(latitude) > 90
    ) {
      return null;
    }
    return [longitude, latitude];
  });
  return coordinates.every(Boolean) ? coordinates : null;
}

async function getRouteAreaLabels(coordinates, routeSteps) {
  const sampleIndexes = [...new Set([Math.floor(coordinates.length * 0.3), Math.floor(coordinates.length * 0.7)])];
  let failed = false;
  const labels = await Promise.all(
    sampleIndexes.map(async (index) => {
      const [longitude, latitude] = coordinates[index];
      const url = new URL("https://api.openrouteservice.org/geocode/reverse");
      url.searchParams.set("point.lat", String(latitude));
      url.searchParams.set("point.lon", String(longitude));
      url.searchParams.set("size", "1");
      try {
        const response = await fetch(url, {
          headers: { Authorization: orsApiKey },
          signal: AbortSignal.timeout(10_000),
        });
        if (!response.ok) throw new Error("Area lookup failed.");
        const data = await response.json();
        const place = data.features?.[0]?.properties;
        return place?.locality ?? place?.neighbourhood ?? place?.borough ?? place?.county ?? null;
      } catch {
        failed = true;
        return null;
      }
    }),
  );
  const areas = [...new Set(labels.filter((label) => typeof label === "string" && label.trim()))];
  return {
    areas: areas.length ? areas : routeSteps,
    failed: failed && areas.length === 0,
  };
}

async function getRouteStations(routeId, coordinates) {
  const samples = sampleRouteCoordinates(coordinates, 5);
  if (!waqiToken) {
    return {
      stations: [],
      uncoveredCoordinates: samples,
      sampledSections: samples.length,
      coveredSections: 0,
      failed: false,
    };
  }
  let failed = false;
  const results = await Promise.all(
    samples.map(async (sample) => {
      try {
        const feed = await fetchWaqi(
          `https://api.waqi.info/feed/geo:${sample[1]};${sample[0]}/?token=${encodeURIComponent(waqiToken)}`,
        );
        const data = feed.status === "ok" ? feed.data : null;
        const aqi = Number(data?.aqi);
        const stationCoordinates = parseGeo(data?.city?.geo);
        const readingDate = parseWaqiDate(data?.time);
        const name = typeof data?.city?.name === "string" ? data.city.name.trim() : "";
        if (
          !Number.isFinite(aqi) ||
          aqi < 0 ||
          !stationCoordinates ||
          !name ||
          !readingDate ||
          Date.now() - readingDate.getTime() > 3 * 60 * 60 * 1000 ||
          readingDate.getTime() - Date.now() > 15 * 60 * 1000
        ) {
          return null;
        }
        const distanceKm = distanceBetween(
          [sample[1], sample[0]],
          stationCoordinates,
        );
        if (distanceKm > 3) return null;
        return {
          id: String(data.idx ?? name),
          name,
          area: name.split(",").slice(0, 2).join(",").trim() || name,
          coordinate: [stationCoordinates[1], stationCoordinates[0]],
          aqi,
          scale: "WAQI AQI · US EPA scale",
          readingTime: `${data.time.s}${data.time.tz ? ` (${data.time.tz})` : ""}`,
          source: "World Air Quality Index (WAQI)",
          distanceKm: Math.round(distanceKm * 10) / 10,
          routeId,
        };
      } catch {
        failed = true;
        return null;
      }
    }),
  );
  const stations = [...new Map(results.filter(Boolean).map((station) => [station.id, station])).values()];
  return {
    stations,
    uncoveredCoordinates: samples.filter((_, index) => !results[index]),
    sampledSections: samples.length,
    coveredSections: results.filter(Boolean).length,
    failed,
  };
}

function sampleRouteCoordinates(coordinates, count) {
  return [...new Set(
    Array.from({ length: count }, (_, index) =>
      coordinates[Math.round((index * (coordinates.length - 1)) / (count - 1))],
    ),
  )];
}

function parseWaqiDate(time) {
  if (!time || typeof time !== "object") return null;
  const value = typeof time.iso === "string" ? time.iso : time.s;
  if (typeof value !== "string") return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

async function fetchWaqi(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error("The AQI provider is temporarily unavailable.");
  return response.json();
}

function unavailable(city, mode) {
  return {
    status: "unavailable",
    mode,
    city,
    message: `No station reading was found for ${city}. You can still continue planning.`,
  };
}

function normalizePlace(value) {
  return value.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

function resolveIndiaCity(query) {
  const normalized = normalizePlace(query);
  return indiaCityCenters.find((city) =>
    city.aliases.some((alias) => normalizePlace(alias) === normalized),
  );
}

function matchesCity(stationName, cityInfo, query) {
  const station = normalizePlace(stationName);
  const aliases = cityInfo?.aliases ?? [query];
  return aliases.some((alias) => station.includes(normalizePlace(alias)));
}

function parseGeo(geo) {
  if (!Array.isArray(geo) || geo.length < 2) return null;
  const coordinates = geo.slice(0, 2).map(Number);
  if (
    !coordinates.every(Number.isFinite) ||
    Math.abs(coordinates[0]) > 90 ||
    Math.abs(coordinates[1]) > 180
  ) {
    return null;
  }
  return coordinates;
}

function distanceBetween([lat1, lon1], [lat2, lon2]) {
  const radians = (degrees) => (degrees * Math.PI) / 180;
  const latitudeDifference = radians(lat2 - lat1);
  const longitudeDifference = radians(lon2 - lon1);
  const arc =
    Math.sin(latitudeDifference / 2) ** 2 +
    Math.cos(radians(lat1)) *
      Math.cos(radians(lat2)) *
      Math.sin(longitudeDifference / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(arc), Math.sqrt(1 - arc));
}

function isHttpsUrl(value) {
  if (typeof value !== "string") return false;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function validateChatContext(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new RequestError(400, "The current plan context is missing.");
  }
  const city = typeof value.city === "string" ? value.city.trim().slice(0, 80) : "";
  const aqiInput = value.aqi;
  if (
    !city ||
    !aqiInput ||
    !["available", "unavailable"].includes(aqiInput.status) ||
    !Array.isArray(value.timeline) ||
    value.timeline.length > 30
  ) {
    throw new RequestError(400, "The current plan context is invalid.");
  }
  const ids = new Set();
  const timeline = value.timeline.map((activity) => {
    if (
      !activity ||
      typeof activity.id !== "string" ||
      !/^[a-z0-9-]{1,60}$/i.test(activity.id) ||
      ids.has(activity.id) ||
      typeof activity.title !== "string" ||
      !activity.title.trim() ||
      !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(activity.start) ||
      !Number.isInteger(activity.durationMin) ||
      activity.durationMin < 5 ||
      activity.durationMin > 240 ||
      typeof activity.outdoor !== "boolean" ||
      typeof activity.fixed !== "boolean"
    ) {
      throw new RequestError(400, "The current timeline contains an invalid activity.");
    }
    ids.add(activity.id);
    return {
      id: activity.id,
      title: activity.title.slice(0, 100),
      start: activity.start,
      durationMin: activity.durationMin,
      outdoor: activity.outdoor,
      fixed: activity.fixed,
      ...(typeof activity.note === "string" ? { note: activity.note.slice(0, 120) } : {}),
    };
  });
  const protectedIds = new Set(["school-dropoff", "school-pickup"]);
  const lockedCommitments = timeline
    .filter((activity) => activity.fixed || protectedIds.has(activity.id))
    .map((activity) => ({
      id: activity.id,
      title: activity.title,
      start: activity.start,
    }));
  const numeric = (number) => (Number.isFinite(number) ? Math.max(0, number) : 0);
  const receipt = value.receipt && typeof value.receipt === "object" ? value.receipt : {};
  const confirmations =
    value.confirmations && typeof value.confirmations === "object" ? value.confirmations : {};
  return {
    city,
    aqi: {
      status: aqiInput.status,
      ...(Number.isFinite(aqiInput.value) ? { value: aqiInput.value } : {}),
      ...(typeof aqiInput.scale === "string" ? { scale: aqiInput.scale.slice(0, 100) } : {}),
      ...(typeof aqiInput.station === "string" ? { station: aqiInput.station.slice(0, 120) } : {}),
      ...(typeof aqiInput.readingTime === "string" ? { readingTime: aqiInput.readingTime.slice(0, 120) } : {}),
      ...(typeof aqiInput.source === "string" ? { source: aqiInput.source.slice(0, 100) } : {}),
    },
    timeline,
    lockedCommitments,
    acceptedSwaps: Array.isArray(value.acceptedSwaps)
      ? value.acceptedSwaps.filter((id) => allowedSwapIds.has(id))
      : [],
    receipt: {
      outdoorPeakMinutes: numeric(receipt.outdoorPeakMinutes),
      minutesReduced: numeric(receipt.minutesReduced),
      scooterTripsAvoided: numeric(receipt.scooterTripsAvoided),
    },
    confirmations: {
      shopOpen: confirmations.shopOpen === true,
      onRoute: confirmations.onRoute === true,
      scooterAvailable: confirmations.scooterAvailable !== false,
    },
  };
}

function scriptedTwist(twist, context) {
  const hasActivity = (id) => context.timeline.some((activity) => activity.id === id);
  if (twist === "The milk shop is closed") {
    return {
      mode: "demo",
      reply: "Demo Mode: The milk shop is closed. I’ll remove just the milk stop; your locked 2 PM pickup stays in place.",
      proposal: {
        updates: [],
        removeActivityIds: hasActivity("milk-stop") ? ["milk-stop"] : [],
        swapUpdates: [{ id: "milk", accepted: false }],
        highlightedIds: ["milk-stop", "school-pickup"].filter(hasActivity),
        atRiskIds: [],
        followUp: null,
        confirmations: { shopOpen: false },
      },
    };
  }
  if (twist === "The scooter is unavailable") {
    return {
      mode: "demo",
      reply: "Demo Mode: The scooter is unavailable. I’ll pause scooter errands and flag the school rides for you to sort out. Locked times stay untouched.",
      proposal: {
        updates: [],
        removeActivityIds: ["groceries", "milk-stop"].filter(hasActivity),
        swapUpdates: [
          { id: "groceries", accepted: false },
          { id: "milk", accepted: false },
        ],
        highlightedIds: [
          "school-dropoff",
          "school-pickup",
          "groceries",
          "milk-stop",
        ].filter(hasActivity),
        atRiskIds: ["school-dropoff", "school-pickup"].filter(hasActivity),
        followUp: "Can someone else cover the 8 AM drop-off and 2 PM pickup, or do they need another ride?",
        confirmations: { scooterAvailable: false },
      },
    };
  }
  const milk = context.timeline.find((activity) => activity.id === "milk-stop");
  const canMoveMilk =
    milk &&
    context.confirmations.shopOpen &&
    context.confirmations.onRoute &&
    context.confirmations.scooterAvailable;
  return {
    mode: "demo",
    reply: canMoveMilk
      ? "Demo Mode: There’s no time after pickup, so I’ve moved the milk stop before the locked 2 PM pickup."
      : "Demo Mode: There’s no extra time after pickup. I won’t assume the shop is open or on your route.",
    proposal: {
      updates: canMoveMilk
        ? [{ id: "milk-stop", start: "13:15", durationMin: 15, note: "Moved before the locked 2 PM pickup" }]
        : [],
      removeActivityIds: [],
      swapUpdates: [],
      highlightedIds: ["milk-stop", "school-pickup"].filter(hasActivity),
      atRiskIds: [],
      followUp: canMoveMilk
        ? null
        : "Is the milk shop open and on your route before the 2 PM pickup?",
    },
  };
}

function localChatReply(message, context) {
  const text = message.toLocaleLowerCase();
  const hinglish = /\b(kya|kyun|kaise|hai|kar|kal|mujhe|batao|chahiye)\b/.test(text);
  if (/milk|tomorrow|tonight/.test(text)) {
    return {
      mode: "demo",
      reply: hinglish
        ? "Agar aaj raat milk chahiye, nearby shop ya delivery try karein; warna kal grocery trip tak wait kar sakta hai. 2 PM pickup locked rahega."
        : "If you need milk tonight, try a nearby shop or delivery; otherwise it can wait until tomorrow’s grocery trip. Your 2 PM pickup stays locked.",
    };
  }
  if (/receipt|trip|exposure|minutes|impact/.test(text)) {
    return {
      mode: "demo",
      reply: hinglish
        ? `Demo receipt mein sample peak ke dauran ${context.receipt.minutesReduced} kam outdoor minutes aur ${context.receipt.scooterTripsAvoided} separate scooter trip avoid dikhte hain. Yeh schedule-based estimates hain, health ya emissions claims nahi.`
        : `Your current demo receipt shows ${context.receipt.minutesReduced} fewer outdoor minutes during the sample peak and ${context.receipt.scooterTripsAvoided} separate scooter trip${context.receipt.scooterTripsAvoided === 1 ? "" : "s"} avoided. These are schedule-based estimates, not health or emissions claims.`,
    };
  }
  if (/aqi|air quality|pollution|smog/.test(text)) {
    return {
      mode: "demo",
      reply:
        context.aqi.status === "available"
          ? hinglish
            ? `${context.city} mein AQI ${context.aqi.value} (${context.aqi.scale ?? "scale nahi diya"}) ${context.aqi.station ?? "selected station"} par hai; reading time ${context.aqi.readingTime ?? "nahi diya"}. Action se pehle source check karein.`
            : `${context.city} has AQI ${context.aqi.value} (${context.aqi.scale ?? "scale not provided"}) at ${context.aqi.station ?? "the selected station"}, reading time ${context.aqi.readingTime ?? "not provided"}. Check the source before acting; planning does not depend on AQI being available.`
          : hinglish
            ? `${context.city} ke liye local AQI available nahi hai. Hum routine plan kar sakte hain; schedule estimates live air data se alag rahenge.`
            : `No local AQI is available for ${context.city}. We can still work with your routine and keep the schedule estimates separate from live air data.`,
    };
  }
  if (/why|suggest|walk|schedule|plan/.test(text)) {
    return {
      mode: "demo",
      reply: hinglish
        ? "Suggestions aapki timeline aur demo AQI window par based hain. Fixed commitments apni jagah rahenge; flexible swaps accept ya undo kar sakte hain."
        : "The current suggestions are based on your timeline and the demo AQI window. Fixed commitments stay in place; you can accept or undo each flexible swap.",
    };
  }
  return {
    mode: "demo",
    reply: "I can answer about the current plan in Demo Mode. Custom Plot Twists need a server-side Gemini key; the three preset twists work without one.",
  };
}

async function generateChatReply(message, context) {
  const prompt = [
    "You are Ask SmogShift, a practical assistant for Indian families planning around winter smog.",
    "Reply in simple English or Hinglish matching the user's style. Be brief and non-alarmist.",
    "Use only the supplied context. Never claim an hour has cleaner air unless the supplied data proves it.",
    "Keep every listed locked commitment at its exact time. Never modify or remove a locked event.",
    "If AQI is unavailable, state that plainly and continue helping with the routine.",
    "For questions, answer without proposing changes. For a requested plan change, propose only realistic edits and state assumptions in plain language.",
    "Do not estimate emissions. Do not claim real community participation.",
    `Current plan context: ${JSON.stringify(context)}`,
    `User message: ${message}`,
  ].join("\n\n");
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(process.env.GEMINI_API_KEY)}`;
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: {
          type: "OBJECT",
          required: ["reply", "proposal"],
          properties: {
            reply: { type: "STRING" },
            proposal: {
              type: "OBJECT",
              required: [
                "updates",
                "removeActivityIds",
                "swapUpdates",
                "highlightedIds",
                "atRiskIds",
                "followUp",
              ],
              properties: {
                updates: {
                  type: "ARRAY",
                  items: {
                    type: "OBJECT",
                    required: ["id"],
                    properties: {
                      id: { type: "STRING" },
                      start: { type: "STRING" },
                      durationMin: { type: "INTEGER" },
                      note: { type: "STRING" },
                    },
                  },
                },
                removeActivityIds: { type: "ARRAY", items: { type: "STRING" } },
                swapUpdates: {
                  type: "ARRAY",
                  items: {
                    type: "OBJECT",
                    required: ["id", "accepted"],
                    properties: {
                      id: { type: "STRING", enum: [...allowedSwapIds] },
                      accepted: { type: "BOOLEAN" },
                    },
                  },
                },
                highlightedIds: { type: "ARRAY", items: { type: "STRING" } },
                atRiskIds: { type: "ARRAY", items: { type: "STRING" } },
                followUp: { type: "STRING" },
                confirmations: {
                  type: "OBJECT",
                  properties: {
                    shopOpen: { type: "BOOLEAN" },
                    onRoute: { type: "BOOLEAN" },
                    scooterAvailable: { type: "BOOLEAN" },
                  },
                },
              },
            },
          },
        },
      },
    }),
  });
  const result = await response.json();
  if (!response.ok) {
    throw new Error(result.error?.message ?? `Gemini returned HTTP ${response.status}`);
  }
  const generatedText = result.candidates?.[0]?.content?.parts?.[0]?.text;
  if (typeof generatedText !== "string") {
    throw new Error("Gemini returned no chat reply. Please try again.");
  }
  let parsed;
  try {
    parsed = JSON.parse(generatedText);
  } catch {
    throw new Error("Gemini returned an unreadable chat reply.");
  }
  if (typeof parsed.reply !== "string" || parsed.reply.length > 1000) {
    throw new Error("Gemini returned an invalid chat reply.");
  }
  const proposal = validateChatProposal(parsed.proposal, context, message);
  return {
    mode: "gemini",
    reply: parsed.reply,
    ...(proposalHasChanges(proposal) ? { proposal } : {}),
  };
}

function validateChatProposal(value, context, message) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Gemini returned an invalid plan proposal.");
  }
  const arrays = ["updates", "removeActivityIds", "swapUpdates", "highlightedIds", "atRiskIds"];
  if (arrays.some((key) => !Array.isArray(value[key]) || value[key].length > 20)) {
    throw new Error("Gemini returned an invalid plan proposal.");
  }
  const activityById = new Map(context.timeline.map((activity) => [activity.id, activity]));
  const lockedIds = new Set(context.lockedCommitments.map((activity) => activity.id));
  const explicitConfirmations = {
    shopOpen: /\b(shop|milk shop)\b.{0,30}\b(open|available)\b/i.test(message),
    onRoute: /\b(on|along)\b.{0,20}\b(route|way)\b/i.test(message),
    scooterAvailable: /\b(scooter|bike)\b.{0,25}\b(available|working|here)\b/i.test(message),
  };
  const confirmations = {};
  if (value.confirmations !== undefined) {
    if (!value.confirmations || typeof value.confirmations !== "object" || Array.isArray(value.confirmations)) {
      throw new Error("Gemini returned invalid household confirmations.");
    }
    for (const key of ["shopOpen", "onRoute", "scooterAvailable"]) {
      if (value.confirmations[key] !== undefined) {
        if (
          typeof value.confirmations[key] !== "boolean" ||
          (value.confirmations[key] === true &&
            !context.confirmations[key] &&
            !explicitConfirmations[key])
        ) {
          throw new Error("Gemini cannot assume an unconfirmed household detail.");
        }
        confirmations[key] = value.confirmations[key];
      }
    }
  }
  const effectiveConfirmations = { ...context.confirmations, ...confirmations };
  const updates = value.updates.map((update) => {
    const activity = activityById.get(update?.id);
    if (!activity || lockedIds.has(update.id)) {
      throw new Error("Gemini tried to change a locked or unknown activity.");
    }
    const clean = { id: update.id };
    if (update.start !== undefined) {
      if (typeof update.start !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(update.start)) {
        throw new Error("Gemini returned an invalid activity time.");
      }
      clean.start = update.start;
    }
    if (update.durationMin !== undefined) {
      if (!Number.isInteger(update.durationMin) || update.durationMin < 5 || update.durationMin > 240) {
        throw new Error("Gemini returned an invalid activity duration.");
      }
      clean.durationMin = update.durationMin;
    }
    if (update.note !== undefined) {
      if (typeof update.note !== "string" || update.note.length > 120) {
        throw new Error("Gemini returned an invalid activity note.");
      }
      clean.note = update.note;
    }
    const updatedStart = clean.start ?? activity.start;
    const updatedDuration = clean.durationMin ?? activity.durationMin;
    const startMinutes = timeToMinutes(updatedStart);
    const endMinutes = startMinutes + updatedDuration;
    const conflictsWithLocked = context.timeline.some((locked) => {
      if (!lockedIds.has(locked.id)) return false;
      const lockedStart = timeToMinutes(locked.start);
      const lockedEnd = lockedStart + locked.durationMin;
      return startMinutes < lockedEnd && lockedStart < endMinutes;
    });
    if (conflictsWithLocked) {
      throw new Error("Gemini proposed an activity that overlaps a locked commitment.");
    }
    return clean;
  });
  const updateIds = new Set(updates.map((update) => update.id));
  const removeActivityIds = value.removeActivityIds.map((id) => {
    if (!activityById.has(id) || lockedIds.has(id) || updateIds.has(id)) {
      throw new Error("Gemini tried to remove a locked or unknown activity.");
    }
    return id;
  });
  const swapUpdates = value.swapUpdates.map((item) => {
    if (!allowedSwapIds.has(item?.id) || typeof item.accepted !== "boolean") {
      throw new Error("Gemini returned an invalid swap update.");
    }
    if (
      item.id === "milk" &&
      item.accepted &&
      (!effectiveConfirmations.shopOpen ||
        !effectiveConfirmations.onRoute ||
        !effectiveConfirmations.scooterAvailable)
    ) {
      throw new Error("Gemini proposed a milk stop without the required confirmations.");
    }
    return { id: item.id, accepted: item.accepted };
  });
  const highlightedIds = value.highlightedIds.map((id) => {
    if (typeof id !== "string" || !activityById.has(id)) {
      throw new Error("Gemini returned an unknown highlighted activity.");
    }
    return id;
  });
  const atRiskIds = value.atRiskIds.map((id) => {
    if (typeof id !== "string" || !lockedIds.has(id)) {
      throw new Error("Gemini flagged a non-locked activity as at risk.");
    }
    return id;
  });
  if (typeof value.followUp !== "string" || value.followUp.length > 240) {
    throw new Error("Gemini returned an invalid follow-up question.");
  }
  return {
    updates,
    removeActivityIds,
    swapUpdates,
    highlightedIds: [...new Set(highlightedIds)],
    atRiskIds: [...new Set(atRiskIds)],
    followUp: value.followUp.trim() || null,
    ...(Object.keys(confirmations).length ? { confirmations } : {}),
  };
}

function timeToMinutes(value) {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

function proposalHasChanges(proposal) {
  return (
    proposal.updates.length > 0 ||
    proposal.removeActivityIds.length > 0 ||
    proposal.swapUpdates.length > 0 ||
    Object.keys(proposal.confirmations ?? {}).length > 0
  );
}

async function generatePlan(message) {
  const prompt = [
    "Convert this household routine into a practical, editable schedule for a severe-winter-smog planning demo.",
    "Keep every explicitly fixed activity at its stated time. Preserve school-dropoff and school-pickup when mentioned. Do not invent a cleaner hour or claim a health outcome.",
    "Use only these activity IDs when applicable: grandma-walk, school-dropoff, school-pickup, groceries, milk-stop, indoor-movement.",
    "Use swap IDs walk for a shorter outdoor walk plus indoor movement, groceries for combining a grocery pickup with the school journey, and milk for an explicitly confirmed milk stop.",
    "Only propose combining groceries if the user can plausibly collect them on the school route; say that route/pickup availability is an assumption.",
    "Keep route assumptions explicit. New grocery and milk swaps start unaccepted; do not assume the shop is open or on-route.",
    "Return valid JSON matching the requested schema. Preserve all user details you can identify.",
    `Household routine: ${message}`,
  ].join("\n");
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(process.env.GEMINI_API_KEY)}`;
  const apiResponse = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: {
          type: "OBJECT",
          required: ["activities", "swaps"],
          properties: {
            activities: {
              type: "ARRAY",
              items: {
                type: "OBJECT",
                required: ["id", "title", "start", "durationMin", "outdoor", "fixed", "kind"],
                properties: {
                  id: { type: "STRING" },
                  title: { type: "STRING" },
                  start: { type: "STRING" },
                  durationMin: { type: "INTEGER" },
                  outdoor: { type: "BOOLEAN" },
                  fixed: { type: "BOOLEAN" },
                  kind: { type: "STRING", enum: [...allowedKinds] },
                  note: { type: "STRING" },
                },
              },
            },
            swaps: {
              type: "ARRAY",
              items: {
                type: "OBJECT",
                required: ["id", "title", "reason"],
                properties: {
                  id: { type: "STRING", enum: [...allowedSwapIds] },
                  title: { type: "STRING" },
                  reason: { type: "STRING" },
                },
              },
            },
          },
        },
      },
    }),
  });
  const result = await apiResponse.json();
  if (!apiResponse.ok) {
    const detail = result.error?.message ?? `Gemini returned HTTP ${apiResponse.status}`;
    throw new Error(detail);
  }
  const generatedText = result.candidates?.[0]?.content?.parts?.[0]?.text;
  if (typeof generatedText !== "string") {
    throw new Error("Gemini returned no schedule. Please try again.");
  }
  let parsed;
  try {
    parsed = JSON.parse(generatedText);
  } catch {
    throw new Error("Gemini returned an unreadable schedule. Please try again.");
  }
  return validatePlan(parsed, message);
}

function validatePlan(value, message) {
  if (!value || !Array.isArray(value.activities) || !Array.isArray(value.swaps)) {
    throw new Error("Gemini returned a schedule in an unexpected format.");
  }
  if (value.activities.length > 12 || value.swaps.length > 3) {
    throw new Error("Gemini returned too many activities or suggestions.");
  }
  const ids = new Set();
  const activities = value.activities.map((activity) => {
    if (
      !activity ||
      typeof activity.id !== "string" ||
      ids.has(activity.id) ||
      typeof activity.title !== "string" ||
      !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(activity.start) ||
      !Number.isInteger(activity.durationMin) ||
      activity.durationMin < 5 ||
      activity.durationMin > 240 ||
      typeof activity.outdoor !== "boolean" ||
      typeof activity.fixed !== "boolean" ||
      !allowedKinds.has(activity.kind)
    ) {
      throw new Error("Gemini returned an invalid activity. Please try again.");
    }
    ids.add(activity.id);
    return {
      id: activity.id,
      title: activity.title.slice(0, 100),
      start: activity.start,
      durationMin: activity.durationMin,
      outdoor: activity.outdoor,
      fixed: activity.fixed,
      kind: activity.kind,
      ...(typeof activity.note === "string" ? { note: activity.note.slice(0, 120) } : {}),
    };
  });
  const fixedSchoolTime = extractFixedSchoolTime(message);
  if (fixedSchoolTime) {
    const school = activities.find((activity) => activity.id === "school-dropoff");
    if (school) {
      school.start = fixedSchoolTime;
      school.fixed = true;
    } else {
      activities.push({
        id: "school-dropoff",
        title: "School drop-off",
        start: fixedSchoolTime,
        durationMin: 30,
        outdoor: true,
        fixed: true,
        kind: "school",
        note: "Fixed commitment",
      });
    }
  }
  const fixedPickupTime = extractFixedPickupTime(message);
  if (fixedPickupTime) {
    const pickup = activities.find((activity) => activity.id === "school-pickup");
    if (pickup) {
      pickup.start = fixedPickupTime;
      pickup.fixed = true;
    } else {
      activities.push({
        id: "school-pickup",
        title: "School pickup",
        start: fixedPickupTime,
        durationMin: 30,
        outdoor: true,
        fixed: true,
        kind: "school",
        note: "Fixed commitment",
      });
    }
  }
  const swaps = value.swaps.map((swap) => {
    if (
      !swap ||
      !allowedSwapIds.has(swap.id) ||
      typeof swap.title !== "string" ||
      typeof swap.reason !== "string"
    ) {
      throw new Error("Gemini returned an invalid suggestion. Please try again.");
    }
    return {
      id: swap.id,
      title: swap.title.slice(0, 100),
      reason: swap.reason.slice(0, 400),
      accepted: swap.id === "walk",
    };
  });
  return {
    activities,
    fixedCommitments: activities.filter((activity) => activity.fixed).map((activity) => activity.title),
    swaps,
  };
}

function extractFixedSchoolTime(message) {
  const match = message.match(
    /school.{0,45}?\bfixed\b.{0,20}?\bat\s*(\d{1,2})(?::([0-5]\d))?\s*(am|pm)\b/i,
  );
  if (!match) return null;
  let hour = Number(match[1]);
  if (hour < 1 || hour > 12) return null;
  const period = match[3].toLowerCase();
  if (period === "pm" && hour < 12) hour += 12;
  if (period === "am" && hour === 12) hour = 0;
  return `${String(hour).padStart(2, "0")}:${match[2] ?? "00"}`;
}

function extractFixedPickupTime(message) {
  const match =
    message.match(/\bfixed\s+(\d{1,2})(?::([0-5]\d))?\s*(am|pm)\s+(?:school\s+)?pickup\b/i) ??
    message.match(/\bpickup\b.{0,40}?\bfixed\b.{0,20}?\bat\s*(\d{1,2})(?::([0-5]\d))?\s*(am|pm)\b/i);
  if (!match) return null;
  const hourIndex = match[1] ? 1 : 4;
  const minuteIndex = hourIndex + 1;
  const periodIndex = hourIndex + 2;
  let hour = Number(match[hourIndex]);
  if (hour < 1 || hour > 12) return null;
  const period = match[periodIndex].toLowerCase();
  if (period === "pm" && hour < 12) hour += 12;
  if (period === "am" && hour === 12) hour = 0;
  return `${String(hour).padStart(2, "0")}:${match[minuteIndex] ?? "00"}`;
}

async function readRequestBody(request) {
  let data = "";
  for await (const chunk of request) {
    data += chunk;
    if (data.length > 16_000) throw new RequestError(413, "Request is too large.");
  }
  try {
    return JSON.parse(data);
  } catch {
    throw new RequestError(400, "Request must contain valid JSON.");
  }
}

async function loadLocalEnv() {
  try {
    const contents = await readFile(resolve(process.cwd(), ".env"), "utf8");
    for (const line of contents.split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (!match || match[1] in process.env) continue;
      process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, "$2");
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

function setHeaders(response) {
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.setHeader("X-Content-Type-Options", "nosniff");
}

function sendJson(response, status, body) {
  response.writeHead(status);
  response.end(JSON.stringify(body));
}

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
