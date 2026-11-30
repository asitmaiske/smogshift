import { expect, test } from "@playwright/test";

test("no-key planner offers the Delhi sample and shows both schedules", async ({ page }) => {
  let planRequests = 0;
  await page.route("**/api/**", async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === "/api/plan" && route.request().method() === "POST") {
      planRequests += 1;
      await route.fulfill({
        json: {
          source: "demo",
          message: "Gemini key not configured; using the local demo planner",
        },
      });
      return;
    }
    if (pathname === "/api/air-quality") {
      await route.fulfill({
        json: {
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
        },
      });
      return;
    }
    if (pathname === "/api/weather") {
      await route.fulfill({
        json: {
          status: "available",
          mode: "demo",
          city: "Delhi",
          celsius: 16,
          source: "SmogShift demo data",
          updatedAt: "Demo sample · not a live update",
        },
      });
      return;
    }
    await route.fulfill({ status: 404, json: { error: "Not found" } });
  });

  await page.goto("/");
  await page.getByRole("button", { name: /^Plan my day/ }).click();
  await expect(page.getByRole("button", { name: "Use Delhi sample routine" })).toBeVisible();
  await page.getByRole("button", { name: "Use Delhi sample routine" }).click();

  await expect(page.getByRole("status")).toContainText("Delhi demo routine loaded");
  const originalDay = page.locator(".schedule-panel").filter({
    has: page.getByRole("heading", { name: "Original Day", exact: true }),
  });
  const suggestedDay = page.locator(".schedule-panel").filter({
    has: page.getByRole("heading", { name: "Suggested Day", exact: true }),
  });
  await expect(originalDay).toBeVisible();
  await expect(
    originalDay.locator(".activity-title").filter({ hasText: "Grandma’s walk" }),
  ).toBeVisible();
  await expect(suggestedDay).toBeVisible();
  await expect(
    suggestedDay.locator(".activity-title").filter({ hasText: "2 PM pickup" }),
  ).toBeVisible();
  expect(planRequests).toBe(1);
});

test("verified WAQI 999 is labeled beyond scale without changing temperature or hourly demo data", async ({ page }) => {
  await page.route("**/api/air-quality**", (route) =>
    route.fulfill({
      json: {
        status: "available",
        mode: "live",
        city: "Delhi",
        aqi: 999,
        scale: "WAQI AQI · US EPA scale",
        station: "Anand Vihar, Delhi, Delhi, India",
        nearby: false,
        readingTime: "2026-11-30 06:00:00 (+05:30)",
        source: "World Air Quality Index (WAQI)",
        sourceUrl: "https://waqi.info/",
        attributions: [],
      },
    }),
  );
  await page.route("**/api/weather**", (route) =>
    route.fulfill({
      json: {
        status: "available",
        mode: "live",
        city: "Delhi",
        celsius: 13.6,
        source: "Open-Meteo",
        updatedAt: "2026-11-30T06:00",
      },
    }),
  );

  await page.goto("/");
  await page.getByLabel("Search an Indian city").fill("Delhi");
  await page.getByRole("button", { name: "Check air quality" }).click();

  await expect(page.locator(".aqi-number")).toHaveText("Beyond AQI scale (>500)");
  await expect(page.locator(".header-aqi")).toContainText("Beyond AQI scale (>500)");
  const stationDetails = page.locator(".aqi-detail").filter({
    hasText: "MONITORING STATION / AREA",
  });
  await expect(stationDetails).toContainText("WAQI reported 999");
  await expect(stationDetails).toContainText("Anand Vihar");
  await expect(page.locator(".weather-attribution")).toContainText("Temperature 13.6 °C");
  await expect(page.locator(".hourly-aqi-card")).toContainText("Delhi demo data");
});

test("unverifiable live AQI shows station reading unavailable", async ({ page }) => {
  await page.route("**/api/air-quality**", (route) =>
    route.fulfill({
      json: {
        status: "available",
        mode: "live",
        city: "Delhi",
        aqi: 999,
        scale: "WAQI AQI · US EPA scale",
        station: "Anand Vihar, Delhi, Delhi, India",
        nearby: false,
        readingTime: "not a timestamp",
        source: "World Air Quality Index (WAQI)",
        attributions: [],
      },
    }),
  );
  await page.route("**/api/weather**", (route) =>
    route.fulfill({
      json: {
        status: "available",
        mode: "live",
        city: "Delhi",
        celsius: 13.6,
        source: "Open-Meteo",
        updatedAt: "2026-11-30T06:00",
      },
    }),
  );

  await page.goto("/");
  await page.getByLabel("Search an Indian city").fill("Delhi");
  await page.getByRole("button", { name: "Check air quality" }).click();

  await expect(page.locator(".aqi-unavailable strong")).toHaveText("Station reading unavailable");
  await expect(page.locator(".header-aqi")).toHaveText("Station reading unavailable");
  await expect(page.locator(".weather-attribution")).toContainText("Temperature 13.6 °C");
});
