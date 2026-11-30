import { useEffect, useMemo, useState, type FormEvent } from "react";
import type {
  ComparedRoute,
  MapCoordinate,
  RouteComparisonResult,
  RouteStation,
  SharedLocation,
} from "./routes";
import { delhiDemoDurations, isWithinDetourLimit } from "./routes";

const routeColors = ["#397958", "#8a6bb2"];

function makeDelhiDemo(): RouteComparisonResult {
  const timestamp = "Demo sample · 8:00 AM";
  const scale = "Illustrative AQI · US EPA-style scale";
  const routeA: ComparedRoute = {
    id: "route-a",
    name: "Route A",
    durationMin: delhiDemoDurations.baselineMin,
    distanceKm: 8.3,
    areas: ["Connaught Place", "Mandi House"],
    coordinates: [
      [77.218, 28.632],
      [77.221, 28.627],
      [77.226, 28.621],
      [77.232, 28.616],
      [77.239, 28.611],
    ],
    stations: [],
    uncoveredCoordinates: [
      [77.221, 28.627],
      [77.226, 28.621],
      [77.232, 28.616],
    ],
    sampledSections: 5,
    coveredSections: 2,
  };
  const routeB: ComparedRoute = {
    id: "route-b",
    name: "Route B",
    durationMin: delhiDemoDurations.lowerAqiRouteMin,
    distanceKm: 9.1,
    areas: ["Lodhi Road", "India Gate"],
    coordinates: [
      [77.218, 28.632],
      [77.213, 28.628],
      [77.215, 28.621],
      [77.226, 28.616],
      [77.239, 28.611],
    ],
    stations: [],
    uncoveredCoordinates: [
      [77.213, 28.628],
      [77.226, 28.616],
    ],
    sampledSections: 5,
    coveredSections: 3,
  };
  const stations: RouteStation[] = [
    {
      id: "delhi-demo-a1",
      name: "Demo station · Connaught Place",
      area: "Connaught Place",
      coordinate: [77.222, 28.626],
      aqi: 252,
      scale,
      readingTime: timestamp,
      source: "SmogShift fictional demo data",
      distanceKm: 0.6,
      routeId: routeA.id,
    },
    {
      id: "delhi-demo-a2",
      name: "Demo station · Mandi House",
      area: "Mandi House",
      coordinate: [77.231, 28.616],
      aqi: 244,
      scale,
      readingTime: timestamp,
      source: "SmogShift fictional demo data",
      distanceKm: 0.8,
      routeId: routeA.id,
    },
    {
      id: "delhi-demo-b1",
      name: "Demo station · Lodhi Road",
      area: "Lodhi Road",
      coordinate: [77.216, 28.62],
      aqi: 158,
      scale,
      readingTime: timestamp,
      source: "SmogShift fictional demo data",
      distanceKm: 0.5,
      routeId: routeB.id,
    },
    {
      id: "delhi-demo-b2",
      name: "Demo station · India Gate",
      area: "India Gate",
      coordinate: [77.23, 28.615],
      aqi: 166,
      scale,
      readingTime: timestamp,
      source: "SmogShift fictional demo data",
      distanceKm: 0.7,
      routeId: routeB.id,
    },
  ];
  routeA.stations = stations.filter((station) => station.routeId === routeA.id);
  routeB.stations = stations.filter((station) => station.routeId === routeB.id);
  return { mode: "demo", routes: [routeA, routeB] };
}

function mean(values: number[]): number {
  return values.reduce((total, value) => total + value, 0) / values.length;
}

function RouteMap({
  routes,
  lowerStationIds,
}: {
  routes: ComparedRoute[];
  lowerStationIds: Set<string>;
}) {
  const points = routes.flatMap((route) => [
    ...route.coordinates,
    ...route.stations.map((station) => station.coordinate),
    ...route.uncoveredCoordinates,
  ]);
  if (!points.length) return null;

  const longitudes = points.map(([longitude]) => longitude);
  const latitudes = points.map(([, latitude]) => latitude);
  const longitudeRange = Math.max(...longitudes) - Math.min(...longitudes) || 0.001;
  const latitudeRange = Math.max(...latitudes) - Math.min(...latitudes) || 0.001;
  const project = ([longitude, latitude]: MapCoordinate): [number, number] => [
    28 + ((longitude - Math.min(...longitudes)) / longitudeRange) * 644,
    24 + ((Math.max(...latitudes) - latitude) / latitudeRange) * 252,
  ];

  return (
    <div className="route-map-wrap">
      <svg className="route-map" viewBox="0 0 700 300" role="img" aria-label="Map showing route alternatives and nearby AQI stations">
        <rect x="0" y="0" width="700" height="300" rx="12" className="map-background" />
        <path d="M0 74H700M0 150H700M0 226H700M160 0V300M350 0V300M540 0V300" className="map-grid-line" />
        {routes.map((route, index) => {
          const routePoints = route.coordinates.map(project).map(([x, y]) => `${x},${y}`).join(" ");
          const [startX, startY] = project(route.coordinates[0]);
          const [endX, endY] = project(route.coordinates.at(-1)!);
          return (
            <g key={route.id}>
              <polyline
                points={routePoints}
                fill="none"
                stroke={routeColors[index % routeColors.length]}
                strokeWidth="6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx={startX} cy={startY} r="7" className="map-endpoint" />
              <circle cx={endX} cy={endY} r="7" className="map-endpoint destination" />
              <text x={startX + 8} y={startY - 9} className="map-label">START</text>
              <text x={endX + 8} y={endY - 9} className="map-label">DESTINATION</text>
              {route.uncoveredCoordinates.map((coordinate, gapIndex) => {
                const [x, y] = project(coordinate);
                return (
                  <g className="map-coverage-gap" key={`${route.id}-gap-${gapIndex}`}>
                    <circle cx={x} cy={y} r="5" />
                    <title>{route.name}: no recent nearby AQI reading at this sampled section</title>
                  </g>
                );
              })}
              {route.stations.map((station) => {
                const [x, y] = project(station.coordinate);
                const isLower = lowerStationIds.has(station.id);
                return (
                  <g key={station.id} className={isLower ? "map-station lower" : "map-station"}>
                    <circle cx={x} cy={y} r={isLower ? 9 : 7} />
                    <text x={x + 11} y={y + 3} className="station-aqi-label">{station.aqi}</text>
                    <title>
                      {station.name} · AQI {station.aqi} · {station.scale} · {station.readingTime} · about {station.distanceKm} km from route
                    </title>
                  </g>
                );
              })}
            </g>
          );
        })}
      </svg>
      <div className="map-legend">
        {routes.map((route, index) => (
          <span key={route.id}><i style={{ backgroundColor: routeColors[index % routeColors.length] }} />{route.name}</span>
        ))}
        <span><i className="station-dot" />Nearby AQI station</span>
        <span><i className="lower-station-dot" />Lower observed AQI</span>
        <span><i className="coverage-gap-dot" />No nearby reading</span>
      </div>
    </div>
  );
}

export default function RouteComparison({
  sharedLocation,
  onLoadDemo,
}: {
  sharedLocation: SharedLocation | null;
  onLoadDemo: () => void;
}) {
  const [start, setStart] = useState("Connaught Place, New Delhi");
  const [destination, setDestination] = useState("");
  const [startCoordinates, setStartCoordinates] = useState<SharedLocation | null>(null);
  const [mode, setMode] = useState<"scooter" | "cycling" | "walking">("scooter");
  const [maxExtraMinutes, setMaxExtraMinutes] = useState(3);
  const [result, setResult] = useState<RouteComparisonResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!sharedLocation) {
      setStart("Connaught Place, New Delhi");
      setStartCoordinates(null);
      return;
    }
    setStart(sharedLocation.label);
    setStartCoordinates(sharedLocation);
    setResult(null);
    setError("");
  }, [sharedLocation]);

  const routes = result?.routes ?? [];
  const baseline = routes.length
    ? routes.reduce((fastest, route) => route.durationMin < fastest.durationMin ? route : fastest)
    : null;
  const comparable = routes.length >= 2 &&
    routes.every((route) => route.stations.length >= 2) &&
    new Set(routes.flatMap((route) => route.stations.map((station) => station.scale))).size === 1;
  const lowerStationIds = useMemo(() => {
    if (!comparable || !baseline) return new Set<string>();
    const baselineValues = baseline.stations.map((station) => station.aqi);
    const referenceAqi = mean(baselineValues);
    const lowerRouteIds = new Set(
      routes
        .filter((route) => route.id !== baseline.id && mean(route.stations.map((station) => station.aqi)) < referenceAqi)
        .map((route) => route.id),
    );
    return new Set(
      routes
        .filter((route) => lowerRouteIds.has(route.id))
        .flatMap((route) => route.stations.filter((station) => station.aqi < referenceAqi).map((station) => station.id)),
    );
  }, [baseline, comparable, routes]);
  const lowerRoute = comparable && baseline
    ? routes.find((route) =>
        route.id !== baseline.id &&
        mean(route.stations.map((station) => station.aqi)) < mean(baseline.stations.map((station) => station.aqi)),
      )
    : undefined;

  async function compareLiveRoutes(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!start.trim() || !destination.trim()) return;
    setLoading(true);
    setError("");
    setResult(null);
    try {
      const response = await fetch("/api/route-comparison", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          start: startCoordinates
            ? { latitude: startCoordinates.latitude, longitude: startCoordinates.longitude }
            : start.trim(),
          destination: destination.trim(),
          mode,
          maxExtraMinutes,
        }),
      });
      const body = (await response.json().catch(() => ({}))) as RouteComparisonResult & { error?: string };
      if (!response.ok) {
        throw new Error(body.error ?? `Route service returned ${response.status}`);
      }
      if (!Array.isArray(body.routes) || (body.mode !== "demo" && body.mode !== "live")) {
        throw new Error("Route service returned an unexpected response.");
      }
      setResult(body);
    } catch (requestError) {
      setError(requestError instanceof Error
        ? requestError.message
        : "Routes could not be compared. Your AQI and planner remain available.");
    } finally {
      setLoading(false);
    }
  }

  function loadDelhiDemo() {
    onLoadDemo();
    setStart("Connaught Place, New Delhi");
    setDestination("India Gate, New Delhi");
    setStartCoordinates(null);
    setMode("scooter");
    setError("");
    setResult(makeDelhiDemo());
  }

  return (
    <section className="route-comparison-card" aria-labelledby="route-comparison-title">
      <div className="route-panel-heading">
        <div>
          <div className="eyebrow">OBSERVATIONS NEAR YOUR ROUTE</div>
          <h2 id="route-comparison-title">Local AQI &amp; Route Comparison</h2>
          <p>Compare travel time with nearby station readings—not street-by-street air quality.</p>
        </div>
        <button type="button" className="demo-route-button" onClick={loadDelhiDemo}>
          Try Delhi route demo
        </button>
      </div>

      <form className="route-form" onSubmit={compareLiveRoutes}>
        <label htmlFor="route-start">
          <span>STARTING POINT</span>
          <input
            id="route-start"
            value={start}
            onChange={(event) => {
              setStart(event.target.value);
              setStartCoordinates(null);
            }}
            placeholder="Enter a starting point"
            maxLength={120}
          />
        </label>
        <label htmlFor="route-destination">
          <span>DESTINATION</span>
          <input
            id="route-destination"
            value={destination}
            onChange={(event) => setDestination(event.target.value)}
            placeholder="Enter a destination"
            maxLength={120}
          />
        </label>
        <label htmlFor="route-mode">
          <span>TRAVEL MODE</span>
          <select id="route-mode" value={mode} onChange={(event) => setMode(event.target.value as typeof mode)}>
            <option value="scooter">Scooter / car</option>
            <option value="cycling">Cycling</option>
            <option value="walking">Walking</option>
          </select>
        </label>
        <label htmlFor="max-extra-time">
          <span>MAX EXTRA TIME</span>
          <div className="detour-input">
            <input
              id="max-extra-time"
              type="number"
              aria-label="Maximum extra travel time in minutes"
              min={0}
              max={60}
              value={maxExtraMinutes}
              onChange={(event) => setMaxExtraMinutes(Math.max(0, Math.min(60, Number(event.target.value) || 0)))}
            />
            <span>min</span>
          </div>
        </label>
        <button className="route-submit-button" type="submit" disabled={loading || !start.trim() || !destination.trim()}>
          {loading ? "Comparing…" : "Compare live routes"}
        </button>
      </form>

      {error && <p className="route-error" role="alert">{error}</p>}

      {result && (
        <div className="route-results" aria-live="polite" aria-label="Route comparison results">
          <div className="route-result-heading">
            <strong>{result.mode === "demo" ? "DELHI ROUTE DEMO · FICTIONAL ROUTES & STATION READINGS" : "LIVE ROUTES · STATION OBSERVATIONS"}</strong>
            {result.mode === "live" && <span>Live routing and AQI</span>}
          </div>
          <RouteMap routes={routes} lowerStationIds={lowerStationIds} />

          {comparable && baseline && lowerRoute ? (
            <p className="route-explanation">
              {lowerRoute.name} adds {lowerRoute.durationMin - baseline.durationMin} minutes and passes near stations reporting lower AQI.
              {routes.some((route) => route.coveredSections < route.sampledSections) && " Some sections have no nearby readings."}
            </p>
          ) : (
            <p className="route-explanation insufficient">
              {result.aqiMessage ?? "Not enough nearby AQI data to compare"}
            </p>
          )}
          {result.areaMessage && <p className="route-explanation insufficient">{result.areaMessage}</p>}

          <div className="route-options">
            {routes.map((route, index) => {
              const isBaseline = baseline?.id === route.id;
              const extraMinutes = baseline ? route.durationMin - baseline.durationMin : 0;
              const eligible = isWithinDetourLimit(
                route.durationMin,
                baseline?.durationMin ?? route.durationMin,
                maxExtraMinutes,
              );
              return (
                <article className={`route-option ${isBaseline ? "baseline-route" : ""}`} key={route.id}>
                  <div className="route-option-top">
                    <span className="route-color-key" style={{ backgroundColor: routeColors[index % routeColors.length] }} />
                    <strong>{route.name}</strong>
                    <span className="route-tag">{isBaseline ? "SHORTEST · BASELINE" : `+${extraMinutes} MIN DETOUR`}</span>
                  </div>
                  <div className="route-metrics">
                    <span><b>{route.durationMin}</b> min</span>
                    <span><b>{route.distanceKm}</b> km</span>
                    {!isBaseline && (
                      <span className={eligible ? "detour-eligible" : "detour-over-limit"}>
                        {eligible ? "Within your limit" : `Exceeds ${maxExtraMinutes}-min limit`}
                      </span>
                    )}
                  </div>
                  <p className="route-areas"><b>Main areas / roads:</b> {route.areas.length ? route.areas.join(" · ") : "Area labels unavailable"}</p>
                  {route.stations.length > 0 ? (
                    <div className="route-stations">
                      {route.stations.map((station) => (
                        <div className={`route-station ${lowerStationIds.has(station.id) ? "lower-reading" : ""}`} key={station.id}>
                          <span>{station.area}</span>
                          <strong>AQI {station.aqi}</strong>
                          <small>{station.distanceKm.toFixed(1)} km from route · {station.readingTime}</small>
                          {lowerStationIds.has(station.id) && <em>Lower observed reading</em>}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="route-no-stations">No recent nearby station readings for this route.</p>
                  )}
                  {route.coveredSections < route.sampledSections && (
                    <small className="coverage-note">
                      Coverage at {route.coveredSections} of {route.sampledSections} sampled sections; some sections have no nearby readings.
                    </small>
                  )}
                </article>
              );
            })}
          </div>
          {result.aqiMessage && comparable && (
            <p className="route-explanation insufficient">{result.aqiMessage}</p>
          )}
          <p className="route-disclaimer">
            AQI readings are recent station observations near the route on a shared scale. They are not values for every street and do not guarantee lower personal exposure. Route B is eligible only when its extra time is within your selected limit.
          </p>
        </div>
      )}
    </section>
  );
}
