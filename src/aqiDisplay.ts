export type AqiReading = {
  value?: unknown;
  mode?: unknown;
  station?: unknown;
  readingTime?: unknown;
  source?: unknown;
};

export type AqiDisplay =
  | {
      status: "available";
      label: string;
      beyondScale: boolean;
      providerNote?: string;
    }
  | {
      status: "unavailable";
      label: "Station reading unavailable";
      beyondScale: false;
    };

export function getAqiDisplay(reading: AqiReading): AqiDisplay {
  const { value, mode, station, readingTime, source } = reading;
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < 0 ||
    typeof station !== "string" ||
    !station.trim() ||
    !isVerifiedTimestamp(readingTime, mode)
  ) {
    return { status: "unavailable", label: "Station reading unavailable", beyondScale: false };
  }

  if (value > 500) {
    return {
      status: "available",
      label: "Beyond AQI scale (>500)",
      beyondScale: true,
      ...(source === "World Air Quality Index (WAQI)"
        ? { providerNote: `WAQI reported ${value}` }
        : {}),
    };
  }

  return { status: "available", label: String(value), beyondScale: false };
}

function isVerifiedTimestamp(value: unknown, mode: unknown): boolean {
  if (typeof value !== "string" || !value.trim()) return false;
  if (mode === "demo") return true;

  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(?:\s|$)/.exec(value.trim());
  if (!match) return false;
  const timestamp = new Date(`${match[1]}T${match[2]}Z`);
  return Number.isFinite(timestamp.getTime()) &&
    timestamp.toISOString().slice(0, 19) === `${match[1]}T${match[2]}`;
}
