import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { getAqiDisplay } from "./aqiDisplay";
import type { SharedLocation, TemperatureResult } from "./routes";

export type AirQualityContext = {
  status: "available" | "unavailable";
  mode?: "live" | "demo";
  city: string;
  value?: number;
  scale?: string;
  station?: string;
  readingTime?: string;
  source?: string;
  message?: string;
};

type Attribution = {
  name: string;
  url?: string;
};

type AirQualityResult =
  | {
      status: "available";
      mode: "live" | "demo";
      city: string;
      aqi: number;
      scale: string;
      station: string;
      area?: string;
      nearby: boolean;
      distanceNote?: string;
      readingTime: string;
      source: string;
      sourceUrl?: string;
      attributions: Attribution[];
    }
  | {
      status: "unavailable";
      mode: "live" | "demo";
      city: string;
      message: string;
    };

const demoDelhi: AirQualityResult = {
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

const demoTemperature: TemperatureResult = {
  status: "available",
  mode: "demo",
  city: "Delhi",
  celsius: 16,
  source: "SmogShift demo data",
  updatedAt: "Demo sample · not a live update",
};

function isDelhi(city: string): boolean {
  return ["delhi", "new delhi", "delhi ncr"].includes(
    city.split(",")[0].trim().toLowerCase(),
  );
}

export default function AirQualityPanel({
  onResultChange,
  onTemperatureChange,
  onLocationSelected,
  demoModeKey,
  onLoadDemo,
}: {
  onResultChange: (context: AirQualityContext) => void;
  onTemperatureChange: (temperature: TemperatureResult) => void;
  onLocationSelected: (location: SharedLocation) => void;
  demoModeKey: number;
  onLoadDemo: () => void;
}) {
  const [city, setCity] = useState("Delhi");
  const [result, setResult] = useState<AirQualityResult | null>(demoDelhi);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [weather, setWeather] = useState<TemperatureResult>(demoTemperature);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherTarget, setWeatherTarget] = useState("Delhi");
  const [locationLoading, setLocationLoading] = useState(false);
  const [locationError, setLocationError] = useState("");
  const airQualityRequest = useRef(0);
  const weatherRequest = useRef(0);
  const locationRequest = useRef(0);

  const aqiDisplay = useMemo(
    () =>
      result?.status === "available"
        ? getAqiDisplay({
            value: result.aqi,
            mode: result.mode,
            station: result.station,
            readingTime: result.readingTime,
            source: result.source,
          })
        : null,
    [result],
  );
  const unavailableMessage =
    result?.status === "unavailable"
      ? result.message
      : aqiDisplay?.status === "unavailable"
        ? aqiDisplay.label
        : "";

  useEffect(() => {
    if (!result) {
      onResultChange({ status: "unavailable", city });
      return;
    }
    if (result.status === "unavailable" || aqiDisplay?.status !== "available") {
      onResultChange({
        status: "unavailable",
        city: result.city,
        message: unavailableMessage,
      });
      return;
    }
    onResultChange({
      status: "available",
      mode: result.mode,
      city: result.city,
      value: result.aqi,
      scale: result.scale,
      station: result.station,
      readingTime: result.readingTime,
      source: result.source,
    });
  }, [result, city, onResultChange, aqiDisplay, unavailableMessage]);

  useEffect(() => {
    onTemperatureChange(weather);
  }, [weather, onTemperatureChange]);

  useEffect(() => {
    if (demoModeKey === 0) return;
    airQualityRequest.current += 1;
    weatherRequest.current += 1;
    locationRequest.current += 1;
    setCity("Delhi");
    setResult(demoDelhi);
    setWeather(demoTemperature);
    setLoading(false);
    setWeatherLoading(false);
    setLocationLoading(false);
    setError("");
    setLocationError("");
  }, [demoModeKey]);

  async function lookupWeather(query: string | { latitude: number; longitude: number }) {
    const requestId = ++weatherRequest.current;
    setWeatherLoading(true);
    setWeatherTarget(typeof query === "string" ? query : "Your shared location");
    const url = typeof query === "string"
      ? `/api/weather?city=${encodeURIComponent(query)}`
      : `/api/weather?lat=${encodeURIComponent(query.latitude)}&lon=${encodeURIComponent(query.longitude)}`;
    try {
      const response = await fetch(url);
      const body = (await response.json().catch(() => ({}))) as TemperatureResult & { error?: string };
      if (!response.ok) {
        throw new Error(body.error ?? `Weather service returned ${response.status}`);
      }
      if (body.status !== "available" && body.status !== "unavailable") {
        throw new Error("Weather service returned an unexpected response.");
      }
      if (requestId === weatherRequest.current) setWeather(body);
    } catch (requestError) {
      if (requestId !== weatherRequest.current) return;
      const message = requestError instanceof Error
        ? requestError.message
        : "Current temperature is unavailable.";
      const weatherCity = typeof query === "string" ? query : "Your shared location";
      setWeather(isDelhi(weatherCity)
        ? { ...demoTemperature, city: weatherCity }
        : { status: "unavailable", mode: "live", city: weatherCity, message });
    } finally {
      if (requestId === weatherRequest.current) setWeatherLoading(false);
    }
  }

  async function checkAirQuality(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const searchCity = city.trim();
    if (!searchCity) return;

    const requestId = ++airQualityRequest.current;
    setLoading(true);
    setError("");
    void lookupWeather(searchCity);
    try {
      const response = await fetch(`/api/air-quality?city=${encodeURIComponent(searchCity)}`);
      const body = (await response.json().catch(() => ({}))) as AirQualityResult & { error?: string };
      if (!response.ok) {
        throw new Error(body.error ?? `AQI service returned ${response.status}`);
      }
      if (body.status !== "available" && body.status !== "unavailable") {
        throw new Error("AQI service returned an unexpected response.");
      }
      if (requestId === airQualityRequest.current) setResult(body);
    } catch (requestError) {
      if (requestId !== airQualityRequest.current) return;
      setResult(isDelhi(searchCity) ? demoDelhi : null);
      setError(
        requestError instanceof TypeError
          ? "Live AQI service is unavailable. You can still use the planner."
          : requestError instanceof Error
            ? `${requestError.message} You can still use the planner.`
            : "Could not check air quality. You can still use the planner.",
      );
    } finally {
      if (requestId === airQualityRequest.current) setLoading(false);
    }
  }

  function useMyLocation() {
    const locationRequestId = ++locationRequest.current;
    setLocationError("");
    if (!navigator.geolocation) {
      setLocationError("Location is not available in this browser. Enter a city or start point instead.");
      return;
    }
    setLocationLoading(true);
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        if (locationRequestId !== locationRequest.current) return;
        const { latitude, longitude } = coords;
        onLocationSelected({ label: "My location", latitude, longitude });
        void lookupWeather({ latitude, longitude });
        const requestId = ++airQualityRequest.current;
        try {
          const response = await fetch(
            `/api/air-quality/nearby?lat=${encodeURIComponent(latitude)}&lon=${encodeURIComponent(longitude)}`,
          );
          const body = (await response.json().catch(() => ({}))) as AirQualityResult & { error?: string };
          if (!response.ok) {
            throw new Error(body.error ?? `Nearby AQI service returned ${response.status}`);
          }
          if (body.status !== "available" && body.status !== "unavailable") {
            throw new Error("Nearby AQI service returned an unexpected response.");
          }
          if (requestId === airQualityRequest.current) setResult(body);
        } catch (requestError) {
          if (requestId !== airQualityRequest.current) return;
          const message = requestError instanceof Error
            ? requestError.message
            : "Nearby AQI could not be retrieved.";
          setResult({
            status: "unavailable",
            mode: "live",
            city: "Your shared location",
            message: `${message} The location is still available as your route start.`,
          });
        } finally {
          if (locationRequestId === locationRequest.current) setLocationLoading(false);
        }
      },
      (locationFailure) => {
        if (locationRequestId !== locationRequest.current) return;
        const message = locationFailure.code === 1
          ? "Location permission denied. Search a city or enter a start point instead."
          : locationFailure.code === 2
            ? "Your device could not determine a location. Enter a start point instead."
            : "Location request timed out. You can enter a start point manually.";
        setLocationError(message);
        setLocationLoading(false);
      },
      { enableHighAccuracy: false, maximumAge: 0, timeout: 12_000 },
    );
  }

  return (
    <section className="air-quality-panel" aria-labelledby="air-quality-title">
      <div className="air-quality-top">
        <div className="air-quality-heading">
          <div className="air-icon" aria-hidden="true">⌁</div>
          <div>
            <div className="eyebrow">LOCAL CONDITIONS · OPTIONAL</div>
            <h2 id="air-quality-title">Check air quality</h2>
            <p>Look up the latest available station reading. Planning works without it.</p>
          </div>
        </div>
        <div className="air-quality-actions">
          <button type="button" className="try-demo-button" onClick={onLoadDemo}>Try Delhi demo</button>
          <span className="india-tag"><span>●</span> INDIA</span>
        </div>
      </div>

      <form className="air-quality-search" onSubmit={checkAirQuality}>
        <label className="sr-only" htmlFor="aqi-city">Search an Indian city</label>
        <span className="search-icon" aria-hidden="true">⌕</span>
        <input
          id="aqi-city"
          value={city}
          onChange={(event) => setCity(event.target.value)}
          placeholder="Search an Indian city"
          autoComplete="off"
        />
        <button className="aqi-search-button" type="submit" disabled={loading || !city.trim()}>
          {loading ? "Checking…" : "Check air quality"}
          {!loading && <span aria-hidden="true">↗</span>}
        </button>
        <button
          className="location-button"
          type="button"
          onClick={useMyLocation}
          disabled={locationLoading}
        >
          {locationLoading ? "Finding…" : "Use my location"}
        </button>
      </form>

      {error && <p className="aqi-error" role="status">{error}</p>}
      {locationError && <p className="aqi-error" role="status">{locationError}</p>}

      {result?.status === "available" && aqiDisplay?.status === "available" && (
        <div className={`aqi-result ${result.mode === "demo" ? "aqi-demo" : ""}`} aria-live="polite">
          <div className="aqi-value-block">
            <div className="aqi-mode">
              <span className={`status-dot ${result.mode === "live" ? "live-dot" : ""}`} />
              {result.city} · {result.mode === "demo" ? "DEMO MODE · SAMPLE ONLY" : "LIVE STATION READING"}
            </div>
            <div className={`aqi-number ${aqiDisplay.beyondScale ? "aqi-beyond-scale" : ""}`}>
              {aqiDisplay.label}
            </div>
            <div className="aqi-scale">{result.scale}</div>
          </div>
          <div className="aqi-details">
            <div className="aqi-detail">
              <span>MONITORING STATION / AREA</span>
              <strong>{result.nearby ? "Nearby station · " : ""}{result.station}</strong>
              {aqiDisplay.providerNote && <small>{aqiDisplay.providerNote}</small>}
              {result.area && result.area !== result.station && <small>{result.area}</small>}
              {result.distanceNote && (
                <small>{result.distanceNote}</small>
              )}
            </div>
            <div className="aqi-detail">
              <span>READING TIME</span>
              <strong>{result.readingTime}</strong>
            </div>
            <div className="aqi-detail aqi-source">
              <span>SOURCE</span>
              <strong>
                {result.sourceUrl ? (
                  <a href={result.sourceUrl} target="_blank" rel="noreferrer">{result.source}</a>
                ) : result.source}
              </strong>
              {result.attributions.map((attribution) => (
                <small key={`${attribution.name}-${attribution.url ?? ""}`}>
                  {attribution.url ? (
                    <a href={attribution.url} target="_blank" rel="noreferrer">{attribution.name}</a>
                  ) : attribution.name}
                </small>
              ))}
            </div>
          </div>
        </div>
      )}

      {(result?.status === "unavailable" || aqiDisplay?.status === "unavailable") && (
        <div className="aqi-unavailable" role="status">
          <span className="unavailable-icon" aria-hidden="true">⌕</span>
          <div>
            <strong>
              {unavailableMessage === "Station reading unavailable"
                ? unavailableMessage
                : "No local AQI available"}
            </strong>
            <p>
              {unavailableMessage === "Station reading unavailable"
                ? "The station value, name, or timestamp could not be verified. You can still continue planning."
                : unavailableMessage || `No station reading was found for ${result?.city ?? city}. You can still continue planning.`}
            </p>
          </div>
        </div>
      )}
      <div className="weather-attribution" aria-live="polite">
        <span className={`status-mark ${weather.status === "available" ? weather.mode : "unavailable"}`} />
        <span>
          {weatherLoading
            ? `Checking temperature for ${weatherTarget}…`
            : weather.status === "available"
              ? `Temperature ${weather.celsius.toFixed(1)} °C · ${weather.source} · Updated ${weather.updatedAt}${weather.mode === "demo" ? " · Demo" : ""}`
              : `Temperature unavailable · ${weather.message}`}
        </span>
      </div>
      <div className="aqi-footnote">
        {result?.status === "available" && result.mode === "demo"
          ? "Demo Mode is illustrative—not a current Delhi reading. Add a server-side WAQI token to enable live station data."
          : result?.mode === "demo"
            ? "Only the Delhi demo sample is available without a token. The planner remains available."
            : "Station readings can differ across a city. Check the station and timestamp before using a result."}
      </div>
    </section>
  );
}
