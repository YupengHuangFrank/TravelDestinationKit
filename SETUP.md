# Setup

Everything here is free. It takes about 15 minutes, once. No Mac needed.

## 1. Get a Gemini API key (2 minutes)

1. Open [aistudio.google.com](https://aistudio.google.com) and sign in with a Google account.
2. Open **Get API key** and create a key. Copy it somewhere for step 2.

The free tier is enough for personal use (each screenshot is one request, plus one more the first time a new city appears, for its "When to go" guide). On the free tier Google may use requests to improve its products, so don't send private chats.

## 2. Put the backend and app on Cloudflare (10 minutes)

1. Create a free account at [dash.cloudflare.com](https://dash.cloudflare.com/sign-up).
2. Go to **Workers & Pages › Create › Import a repository**. Connect GitHub and pick **TravelDestinationKit**, branch `main`. Keep the default build settings (deploy command `npx wrangler deploy`) and click **Deploy**. The database (`travel-place-saver`) already exists and is linked in `wrangler.jsonc`.
3. When it finishes, open the Worker's **Settings › Variables and Secrets** and add two **Secrets**:
   - `GEMINI_API_KEY`: the key from step 1.
   - `APP_TOKEN`: a long password you make up, for example four random words. The app and the Shortcut both use it.
4. Note the Worker's address, shown at the top: `https://travel-place-saver.<your-name>.workers.dev`.

From now on, every change merged into `main` on GitHub deploys by itself.

## 3. Add the app to the Home Screen (1 minute)

1. On the iPhone, open the Worker address in **Safari**.
2. Enter the `APP_TOKEN` password.
3. Tap **Share › Add to Home Screen**. It now opens like a normal app, called **Places**.

## 4. Make the capture Shortcut (3 minutes)

In the **Shortcuts** app, create a new shortcut named **Save Places** with four actions:

1. **Get Latest Screenshots**, count 1. (See the note below if you use Back Tap.)
2. **Extract Text from Image** (input: *Latest Screenshots*)
3. **Get Contents of URL**
   - URL: `https://travel-place-saver.<your-name>.workers.dev/api/capture`
   - Tap **Show More**. Method: **POST**.
   - Headers: add `Authorization` with the value `Bearer ` followed by your password (a space after `Bearer`).
   - Request Body: **JSON**. Add a **Text** field named `text`, and set its value to the **Text from Image** variable.
4. **Show Notification**, with the **Contents of URL** variable as the body.

**How to use it:** take a normal screenshot (side button + volume up), then run the shortcut. The easiest way to run it is from **Control Center**: swipe down from the top right, press and hold an empty spot, tap **Add a Control**, and choose **Shortcut › Save Places**. The first run asks for permission to read photos; allow it.

**Back Tap instead (no screenshot needed):** replace step 1 with **Take Screenshot**, and set **Settings › Accessibility › Touch › Back Tap › Double Tap › Save Places**. Then a double-tap on the back of the phone does everything. Don't use **Take Screenshot** with the Control Center button: it captures Control Center itself.

**Try it:** open a 小红书 post that names a few places, take a screenshot, and run the shortcut. A notification like "📍 Saved 3 to 成都: …" appears within a few seconds, and the places show up in the app under the country and city.

If the AI is busy (free-tier limit), the notification says "Saved for later". The text is kept, and the places are added the next time you open the app.

## Using the app

- **Countries › cities › places.** Each place has its note, where it came from, and a button to open it in your map app.
- **城市指南 (city guide)** at the top of each city, in Chinese: background on the city, places worth going to, the best months, when to avoid it (weather, crowds, holidays), dated holidays and events for the next year, and timing tips. Gemini writes it once when the city first appears; tap **刷新** to rewrite it. A photo of the city's most iconic sight sits above it: a freely licensed lead image from Wikipedia / Wikimedia Commons, credited under the photo (author, license, link). Tap the guide's heading to fold it away. Names are in Chinese characters for China, Japan, Korea, Thailand, Vietnam, Malaysia and Singapore, and in the Latin alphabet elsewhere.
- **Plan route** on a city, or **Plan route for all of …** on a country. Choose the days, an optional hotel, how you'll get around, and Apple, Google or Baidu Maps. You get a day-by-day plan with route buttons that open the map app with the stops filled in.
  - Apple Maps: one route per day.
  - Google Maps: one route per day, split in two when a day has more than 9 stops in between.
  - Baidu Maps: one link per leg (place to place), because Baidu's links can't hold stops in between.
- **Place checks:** each saved place is checked in the background. Its name must appear in the screenshot text, and it's looked up on OpenStreetMap, which also fixes its map position when found. Badges show ✓ On map, ? Not on map (OpenStreetMap misses many small places, especially in China, so check those yourself), or ⚠︎ Not found (not in the text and not on the map, so the AI probably made it up). ⚠︎ places go to a "Possibly not real" section and are left out of route plans until you tap **Keep, it's real**.
- **Unsorted:** when the post never says which city a place is in, the AI names the nearest city or town itself. If it still can't tell, the place goes under **Unsorted** until the place check finds it on OpenStreetMap, which then moves it into the right city (joining a city you already have when the names match).
- **Visited** removes a place from future plans without deleting it.
- **Swipe left** on a place, a city or a country to delete it. A short swipe shows a red **Delete** button; a long swipe deletes straight away. Deleting a city or a country asks first and says how many places go with it.
- **Edit** fixes a name, the search text used for maps, or moves the place to another city.
- **＋ Add places from text** on the home screen: paste any text (a comment, a list from a friend).
- **Recent screenshots** on the home screen shows, for the last 30 screenshots, the exact text that was sent to the AI, what the AI answered, and any error. **Run again** re-sends one.
- The last plan for each city or country is kept, so you can reopen it without waiting.

## If something goes wrong

| Problem | Fix |
|---|---|
| The app or Shortcut says "Wrong or missing token" | The password must match `APP_TOKEN` exactly. In the Shortcut, the header value is `Bearer yourpassword`. |
| "GEMINI_API_KEY is not set on the server" | Add the secret in Cloudflare (step 2.3). |
| "Gemini 404: model … not found" | Google renamed the model. Pick a current Flash-Lite and Flash name at [ai.google.dev/gemini-api/docs/models](https://ai.google.dev/gemini-api/docs/models) and change `GEMINI_MODEL` and `PLAN_MODEL` in `wrangler.jsonc` (or as variables in Cloudflare). |
| The app doesn't load in mainland China | `workers.dev` addresses are often blocked there. Adding a cheap custom domain to the Worker usually fixes it. |
| A place opens the wrong spot in the map app | Tap **Edit** and make the "Search text for maps" more specific, for example add the district. |
