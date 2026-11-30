# SmogShift

A small, interactive winter-smog planning demo for Indian families and neighbourhoods.

## Run locally

Requires Node.js 22.12 or newer and npm.

1. Install dependencies with `npm install`.
2. Start the app with `npm run dev`.
3. Open the local URL printed by Vite.

The Delhi sample routine and scripted Plot Twists work without credentials. Live routine generation requires Gemini; if it is unavailable, the planner keeps the current schedule and offers the Delhi sample routine instead.

Run the deterministic tests with `npm test`. The suite covers the confirmed milk-stop receipt, Plot Twist Apply/Undo, locked pickup protection, Delhi detour limits, WAQI AQI validation/display, independent route area/AQI lookups, Vercel handler responses, and the Delhi sample-planner browser flow. After `npm install`, install the browser once with `npx playwright install chromium`.

### Vercel API configuration

The root `api/` directory contains Vercel Functions for `/api/plan`, `/api/air-quality`, `/api/air-quality/nearby`, `/api/weather`, `/api/route-comparison`, `/api/chat`, and `/api/health`. They reuse the handlers in `server/api.mjs`. The proxy in `vite.config.ts` is only for local development.

In the Vercel project, add these under **Settings → Environment Variables**:

- `GEMINI_API_KEY` — optional; required for live routine generation and custom Gemini chat. Without it, routine planning offers the Delhi sample and preset Plot Twists still work.
- `WAQI_API_TOKEN` — optional; required for live AQI. Without it, Delhi uses clearly labeled demo data and other cities report no local AQI.
- `ORS_API_KEY` — optional; required for live route comparison.
- `GEMINI_MODEL` — optional model override; defaults to `gemini-2.5-flash`.

Keep these values server-side. Do not prefix them with `VITE_` or put them in browser code.

### Optional Gemini routine interpreter

1. Copy `.env.example` to `.env`.
2. Add your Gemini API key to `GEMINI_API_KEY` in `.env`.
3. In a second terminal, run `npm run dev:api`.
4. Click **Plan my day** in the app.

The key is read by the local Node API server and is not sent to the browser. The AI interprets routines and drafts suggestions; impact calculations remain deterministic in `src/planner.ts`. The API validates the generated schedule before returning it.

### Ask SmogShift and Plot Twist

Open **Ask SmogShift** from the floating launcher to ask about the selected city/AQI result, current timeline, locked commitments, accepted swaps, or Impact Receipt. The three Delhi Plot Twist presets and common plan/AQI/receipt replies run locally without credentials and are labelled **Demo Mode**. A twist is previewed before it changes the plan; **Apply** updates the timeline and calculated receipt, and **Undo** restores the prior plan. Locked school drop-off and pickup activities cannot be moved or removed. Other questions and custom twists use the server-side Gemini key when configured.

The Delhi milk-stop demo requires confirming that the shop is open and on the pickup route before accepting the swap. Its receipt counts one separate scooter trip avoided only when that swap is accepted. Trip counts are not emissions estimates.

### Optional live AQI

Set `WAQI_API_TOKEN` in `.env` to enable city searches against the [World Air Quality Index API](https://aqicn.org/api/), and run `npm run dev:api` in a second terminal if it is not already running. The server calls WAQI's station search and station feed endpoints; the browser never receives the token. Results show the station, its reported reading time, the WAQI/US EPA AQI scale, and available provider attributions. For supported major cities, a nearby station can be labeled with an approximate distance from the city centre.

Without a token, Delhi uses a clearly labeled sample in **Demo Mode** and other cities return **No local AQI available**. Searches never block the planner. WAQI terms require attribution and restrict use of its data in paid apps/services and redistribution; review its current [API terms](https://aqicn.org/api/) before deployment.

### Local AQI and route comparison

- **Try Delhi route demo** needs no key or location permission. It displays fictional route geometry, sample station observations, and a sample Delhi temperature, all labelled Demo Mode.
- **Use my location** requests browser geolocation only after the button is tapped. Nearby AQI uses `WAQI_API_TOKEN`; temperature uses Open-Meteo and needs no key. The route start is filled in memory. Coordinates are used only for the requested AQI, weather, geocoding, and routing lookups; they are not sent to Gemini, saved to browser storage, or written to application logs.
- Live directions, alternative-route geometry, address geocoding, and area labels use OpenRouteService. Create a key at [openrouteservice.org](https://openrouteservice.org/), set `ORS_API_KEY` in the server `.env`, and restart `npm run dev:api`. Keep it server-side. Select a start and destination, travel mode, and maximum extra minutes, then choose **Compare live routes**.
- To compare live AQI along those routes, also set `WAQI_API_TOKEN` in `.env`. Only station readings updated within the previous three hours and using the same AQI scale are compared. If station coverage is sparse or unavailable, travel times and distances still display with **Not enough nearby AQI data to compare** or a provider-status message.
- Current temperatures come from Open-Meteo independently of AQI. The card shows the weather source and provider update time; a failure in one lookup does not suppress the other.

## Demo assumptions

- The AQI series in `src/planner.ts` is invented demo data, not a live feed or forecast. Its highest sample values are 260 at 7 AM and 8 AM.
- Unspecified activity durations default to 30 minutes in the demo; edit them in either schedule.
- Exposure is the overlap between outdoor schedule minutes and the highest-AQI period in that sample series. It is a planning estimate, not a health-risk score.
- The grocery swap assumes a nearby shop on the school route and a feasible pickup. Reject it if that assumption does not fit.
- The milk-stop swap is only available after confirming that the Delhi demo shop is open and on the route; its accepted trip saving is hypothetical.
- Preset Plot Twists are scripted demo scenarios. Their preview calculations use the current schedule and accepted swaps; participation and route assumptions are not verified in the real world.
- The Delhi route comparison uses fictional route shapes, durations, areas, and station readings; its AQI and temperature values are samples, not current conditions. Live station measurements are observations near a route, not street-level readings or a guarantee of lower personal exposure.
- The community preview assumes one baseline school trip per household, two households per shared ride, and perfect matching. It counts one-way trips and is hypothetical.
- No emissions estimate is shown: this demo has neither a supplied route distance nor an explicit emissions factor.
- Indoor-air suggestions are curated demo guidance. The current no-cost suggestion addresses particles from indoor incense smoke; it does not purport to clean outdoor pollution.

## Build

Run `npm run build` to type-check the app and create the static production bundle in `dist/`.
