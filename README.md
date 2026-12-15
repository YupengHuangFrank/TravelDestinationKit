# TravelDestinationKit

Save places you spot on 小红书, Bilibili or anywhere else on your iPhone, then plan a route when you travel there.

1. **Capture:** double-tap the back of the iPhone. A Shortcut reads the screen and sends the text to a small backend, where Gemini finds the places, the city and the country and saves them.
2. **Browse:** a web app on the Home Screen, organised by country › city › places.
3. **Plan:** tap **Plan route** on a city or a whole country. You get a day-by-day plan with route links for Apple Maps, Google Maps or Baidu Maps.

Everything runs on free tiers: Cloudflare Workers + D1 for the backend and app, and the Gemini API free tier for the AI.

| Home | City | Plan |
|---|---|---|
| ![Home](docs/screenshots/home.png) | ![City](docs/screenshots/city.png) | ![Plan](docs/screenshots/plan.png) |

- **Set it up:** [SETUP.md](SETUP.md)
- **Design notes:** [docs/design.md](docs/design.md)

## Code

- `src/index.ts`: API (capture, browse, edit, plan) and database setup
- `src/ai.ts`: Gemini calls and the two prompts
- `src/guide.ts`: the prompt and cleanup for each city's guide
- `src/photo.ts`: finds a freely licensed Wikipedia / Commons photo for each city, with its credit
- `src/links.ts`: Apple, Google and Baidu Maps links
- `public/`: the web app (plain HTML, CSS and JavaScript, no build step)

Run the tests with `npm test`. For local development, put `APP_TOKEN` and `GEMINI_API_KEY` in `.dev.vars` and run `npm run dev`.
