export type MapCoordinate = [longitude: number, latitude: number];

export type RouteStation = {
  id: string;
  name: string;
  area: string;
  coordinate: MapCoordinate;
  aqi: number;
  scale: string;
  readingTime: string;
  source: string;
  distanceKm: number;
  routeId: string;
};

export type ComparedRoute = {
  id: string;
  name: string;
  durationMin: number;
  distanceKm: number;
  areas: string[];
  coordinates: MapCoordinate[];
  stations: RouteStation[];
  uncoveredCoordinates: MapCoordinate[];
  sampledSections: number;
  coveredSections: number;
};

export type RouteComparisonResult = {
  mode: "live" | "demo";
  routes: ComparedRoute[];
  aqiMessage?: string;
  areaMessage?: string;
};

export type SharedLocation = {
  label: string;
  latitude: number;
  longitude: number;
};

export type TemperatureResult =
  | {
      status: "available";
      mode: "live" | "demo";
      city: string;
      celsius: number;
      source: string;
      sourceUrl?: string;
      updatedAt: string;
    }
  | {
      status: "unavailable";
      mode: "live" | "demo";
      city: string;
      message: string;
    };

export const delhiDemoDurations = {
  baselineMin: 26,
  lowerAqiRouteMin: 30,
} as const;

export function isWithinDetourLimit(
  routeDurationMin: number,
  baselineDurationMin: number,
  maxExtraMinutes: number,
): boolean {
  return routeDurationMin - baselineDurationMin <= maxExtraMinutes;
}
