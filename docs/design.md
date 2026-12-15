# Travel Place Saver: design

Status: draft for review · December 2026

## Goal

Save places I spot while browsing (小红书, Bilibili, comments, anything on screen) into a per-city list with almost no effort, then turn a city's list into a day-by-day route when I travel there.

- **Capture:** one gesture. Take the screenshot and tap once, or less.
- **Plan:** one tap, pick a city and a number of days, get one map link per day.
- **Constraints:** free, iPhone only, built with the Shortcuts app, no Claude API key, no Mac.

## Overview

```
Capture (iPhone, Shortcuts)
  Back Tap / Action button
  -> take screenshot
  -> Extract Text (on-device OCR)
  -> LLM: places + city as JSON
  -> look up each place in Apple Maps
  -> append to iCloud Drive/TravelPlaces/<city>.jsonl
  -> notification: "Saved 3 places to 成都"

Plan (iPhone, Shortcuts)
  "Plan trip" shortcut
  -> pick city, days, hotel, travel mode, map app
  -> read places + coordinates
  -> LLM: group into days, order stops
  -> one Apple / Google / Baidu link per day
  -> save a note, open day 1
```

Two shortcuts. Both run entirely on the phone. The LLM is Apple Intelligence (Shortcuts "Use Model"), the free Gemini API, or the free Zhipu GLM Flash API, chosen by one setting at the top of each shortcut.

## 1. Capture shortcut: "Save places"

**Trigger.** The Shortcuts **Take Screenshot** action lets the shortcut grab the screen itself, so the trigger can be the whole interaction:

- **Back Tap** (Settings > Accessibility > Touch > Back Tap > Double Tap > Save places). Works on iPhone 8 and later. Recommended.
- **Action button** on iPhone 15 Pro and later, as an alternative.
- Fallback: take a normal screenshot, then share it to the shortcut from the screenshot preview (Share > Save places). That one path takes an image input instead of calling Take Screenshot.

**Steps.**

1. Take Screenshot (or use the shared image).
2. **Extract Text from Image.** Live Text runs on-device and reads Simplified and Traditional Chinese, so it handles 小红书 and Bilibili comments. It costs nothing and sends only text to the LLM.
3. **LLM extraction.** Send the text with a fixed prompt (below) and ask for JSON only.
4. **Get Dictionary from Input**, then for each place:
   - **Search Local Businesses** with `"<name> <city>"` (Apple Maps data), then **Get Details of Locations** for the top hit's name, address, latitude and longitude.
   - If nothing comes back, save the place anyway with `status: "unresolved"` so nothing is lost.
5. **Append to Text File** at `iCloud Drive/Shortcuts/TravelPlaces/<city>.jsonl`, one JSON object per line. Shortcuts creates the file on first save.
6. **Show Notification:** "Saved 3 places to 成都: 人民公园鹤鸣茶社, …". If the LLM found no city, save to `_Unsorted.jsonl` and say so.

**Extraction prompt (sketch).**

```
You read text OCR'd from a phone screenshot of a social media post or its
comments, often in Chinese. List every specific place someone could visit
(restaurant, shop, viewpoint, street, museum, park, hotel). Skip vague mentions
("那家店", "附近的小吃") unless a name is given.
Return JSON only:
{"city": "<city in the post's language, or null>",
 "places": [{"name": "<as written>", "name_en": "<English if well known, else null>",
             "type": "food|sight|shop|nightlife|stay|other",
             "note": "<why it was recommended, max 15 words>",
             "confidence": 0.0-1.0}]}
```

Ask Gemini for `responseMimeType: "application/json"` so the reply is always parseable. "Use Model" returns text; ask for JSON in the prompt and set its output to Dictionary where offered.

**Record format** (one line per place):

```json
{"name":"鹤鸣茶社","name_en":"Heming Teahouse","city":"成都","type":"food",
 "note":"老成都盖碗茶, 人民公园里","lat":30.6578,"lng":104.0583,
 "address":"人民公园内","source":"xiaohongshu","saved":"2026-12-15","status":"ok"}
```

## 2. Plan shortcut: "Plan trip"

1. **Choose from List** of files in `TravelPlaces/` (the cities).
2. **Ask for trip settings.** These are asked every time, because every trip is different:
   - number of days;
   - hotel or start address (optional);
   - **travel mode for this trip:** walking + transit, driving, or cycling;
   - **map app for this trip:** Apple Maps, Google Maps, or Baidu Maps. The default is picked from the city (Baidu or Apple inside mainland China, Google or Apple elsewhere), so usually it is just a confirm.
3. Read the file, drop duplicates by name.
4. **LLM planning.** Send places with coordinates and the travel mode, and ask for:
   - groups of places that are close together, one group per day. The travel mode sets how much fits: about 4 to 6 stops a day on foot and transit, more by car, and a wider radius per day when driving;
   - an order within each day that avoids backtracking, starting and ending near the hotel;
   - meals placed at sensible times (`type: food` near midday or evening);
   - leftovers that did not fit, listed separately.

   Return JSON: `{"days":[{"title":"...","stops":[index, ...]}],"leftover":[index, ...]}`. Asking for indexes, not names, keeps the model from inventing or renaming places.
5. Build one link per day for the chosen map app and travel mode, from the saved coordinates (see Maps below). If a day has more stops than that app's link allows, split it into two links ("Day 2, morning" and "Day 2, afternoon").
6. **Create Note** "成都 trip plan": each day's title, its stops with notes, and its link. Open the day 1 link.

Travel mode is never a hard limit. It only changes how many stops go into a day and which mode the map link opens in; you can switch mode inside the map app at any time.

**Why coordinates go to the LLM.** LLMs are weak at routing from names alone. Giving latitude and longitude lets it cluster by distance, which is what matters. The order inside a day is "good enough", not optimal; the map app still computes the real path.

## Maps

All three apps are supported as link targets. The saved list never depends on one of them.

| | Apple Maps | Google Maps | Baidu Maps (百度地图) |
|---|---|---|---|
| Place lookup in Shortcuts | Built in (Search Local Businesses) | Needs a paid API key | Needs a Baidu developer key |
| Multi-stop link | `maps.apple.com/directions?source=…&waypoint=…&waypoint=…&destination=…&mode=walking` (iOS 18.4+) | `google.com/maps/dir/?api=1&origin=…&waypoints=a%7Cb&destination=…&travelmode=…` | `baidumap://map/direction?origin=…&destination=…&viaPoints={…}&coord_type=gcj02&mode=…&src=…` (needs the Baidu Maps app installed) |
| Stop limit | No limit documented | 9 waypoints in the app, 3 in a mobile browser; 2,048-char URL | Few stops, and stops in between may work only for driving. To be confirmed when building; days are split if needed. |
| Mainland China | Works (Chinese map data) | Blocked without VPN, and map positions are shifted | Best local coverage and reviews |
| Outside China | Good | Best | Limited |

**Recommendation.** Look places up in Apple Maps at capture time, because it is free, built into Shortcuts, and works both inside and outside China. Each place's coordinates are stored once; the Plan shortcut converts them to whatever the chosen app expects. Apple's coordinates in China use the same Chinese standard (GCJ-02) that Baidu accepts with `coord_type=gcj02`, so no conversion code is needed for Baidu.

Default map app per trip: **Baidu** for mainland China cities, **Google** elsewhere, with **Apple** always available as the fallback that never hits a stop limit. If Baidu's in-between stops turn out to be driving-only, walking and transit days in China fall back to one Baidu link per leg or to Apple Maps. Amap (高德) could be added the same way later.

No map is drawn or stored by us, so there is no map licensing to deal with: we only open links in the user's own map apps. Neither app lets a free tool add pins to a saved list, so links are the integration point. If you want all pins on one map, the `.jsonl` converts to CSV that Google My Maps can import; that can come later.

## Where the list lives

| Option | Verdict |
|---|---|
| **iCloud Drive file per city (`.jsonl`)** | **Recommended.** Native Shortcuts actions read and append, works offline, no account or token, one file per city matches the "folder per place" idea, easy to export later. |
| Apple Notes | Readable, but Shortcuts can only append text, not parse it back reliably, so planning gets fragile. |
| Google Sheet | Nice to browse and feeds My Maps, but writing from Shortcuts needs an Apps Script web app or OAuth. More setup and another thing to break. Can be added later as a mirror. |

## Choosing the LLM

The phone is an iPhone 17, which can run Apple Intelligence. But where the phone was bought and its region settings matter more than the model. So the AI provider is a setting, not a fixed choice. Both shortcuts start with one `provider` variable, and every LLM call goes through one shared step that reads it.

**Apple Intelligence "Use Model"** (Shortcuts, iOS 26+)
- Free, no key, private (on-device or Private Cloud Compute). Supports Chinese.
- Needs iPhone 15 Pro or later (the iPhone 17 qualifies), Apple Intelligence turned on, and a supported region. Apple Intelligence is not offered on iPhones sold for mainland China, so if this phone was bought there, this provider is out.
- Use the **Cloud** model, not On-Device: the on-device model is small and weaker at messy Chinese slang. Cloud models have unpublished daily usage limits, and Apple says expanded access will be paid in future. A few captures a day should be well within limits.

**Gemini API, free tier**
- Free key from Google AI Studio; called with Shortcuts **Get Contents of URL** (POST to `generativelanguage.googleapis.com`, header `x-goog-api-key`). Use the current Flash-Lite or Flash model.
- Limits are low and change often: around 5 to 15 requests a minute, and Google has cut free daily quotas sharply before (to roughly 20 a day for some models in December 2025). One capture is one request, so this is still fine for personal use. Check AI Studio for your project's real numbers.
- On the free tier Google may use prompts to improve its products. Screenshots of public posts are low risk, but don't capture private chats.
- Blocked on mainland China networks without a VPN.

**Zhipu GLM Flash (智谱), free tier**
- A free model from a Chinese provider, reachable from mainland China without a VPN. It uses an OpenAI-style chat API, so it plugs into the same Get Contents of URL step with a different address and key.
- The free tier allows one request at a time, which is fine for one capture at a time. Signing up may need a Chinese phone number; to be confirmed.
- Good at Chinese text, which is most of what the capture step reads.

**How to pick.** If Apple Intelligence works on the phone, use it. If the phone is a mainland China model or Apple Intelligence is off, use Gemini when outside China and GLM Flash when inside. The shortcut can also try the next provider automatically when one fails, so a trip across the border does not break capture.

## Handling Chinese text from 小红书 and Bilibili

- **OCR:** Live Text handles Simplified and Traditional Chinese, including small comment text. Screenshots of video frames with stylised subtitles are less reliable; the shared-image path lets you crop first.
- **Names as written:** keep the original Chinese name for the Maps lookup, since Apple Maps in China indexes Chinese names. Store an English name only as a label.
- **City inference:** posts often name the city only in the title or a hashtag (#成都美食). If the screenshot has no city, the place goes to `_Unsorted` and the notification says so; a small "Sort places" shortcut can move them later.
- **Slang and nicknames:** the prompt asks for a confidence score. Places under 0.6 are saved with `status: "check"` and shown in the plan as "unverified".
- **Chains and branches:** the lookup may return the wrong branch of a chain. Including the district if mentioned (`"<name> <district> <city>"`) helps; otherwise the plan flags places whose coordinates are far from the rest of the city.

## Known limits

- Shortcuts has no real error handling; a bad LLM reply stops the run. Mitigation: wrap parsing in an If on the dictionary's `places` key and fall back to saving the raw OCR text to `_Unsorted`.
- Take Screenshot from Back Tap captures whatever is on screen, including the keyboard and notifications.
- Back Tap is occasionally triggered by accident; the notification makes a stray save obvious.
- Route order is a heuristic. Opening hours are not checked in v1.

## Changes made while building (v1)

The first version is built by hand in the Shortcuts app ([build guide](../shortcuts/README.md)), so it trades a few features for fewer actions:

- **Gemini is the default AI**, through one helper shortcut ("Ask AI"). Apple Intelligence and GLM Flash are swaps inside that one shortcut.
- **No Apple Maps lookup when saving.** The AI writes a "maps query" (name + district + city in the local language) and an approximate coordinate for each place. The coordinate is only used to group places into days; route links use the maps query, so the map app finds the real place. This cut about ten actions and works the same for Apple, Google and Baidu.
- **City files are plain text** (`TravelPlaces/<City>.txt`, one `name | maps query | type | note | lat,lng | source` line per place) instead of JSON Lines. Easy to read and edit in the Files app, and the planning AI reads it as-is.
- **Back Tap only.** The share-a-screenshot path can be added later.
- **Baidu links are one per leg** (place to place), because Baidu's web link has no stops in between.

## Build order

1. Shared "Ask LLM" step with the provider switch (Apple Intelligence, Gemini, GLM Flash).
2. Capture shortcut with iCloud file and notification. Test on 10 real 小红书 and Bilibili screenshots.
3. Plan shortcut with per-trip travel mode and map app, Apple Maps links first.
4. Google and Baidu links, including the Baidu stop limit check and day splitting.
5. Later: "Sort places" for `_Unsorted`, CSV export for My Maps, opening hours, Amap.

The shortcuts themselves will be shared as iCloud links, with the prompts kept in this repo so they can be versioned.

## Open questions

1. Where was the iPhone 17 bought, and is its region set to mainland China? Open Settings > Apple Intelligence & Siri: if that page is there and can be turned on, Apple Intelligence is available.
2. Which iOS version is on it? Apple Maps multi-stop links need iOS 18.4 or later, and "Use Model" needs iOS 26 or later.
3. Is the Baidu Maps app installed on that phone? Baidu links open only in the app.
4. Back Tap, Action button, or share-from-screenshot: which trigger feels most natural?
5. Do you want a map view of all saved pins (via My Maps) in the first version, or are per-day links enough for now?
