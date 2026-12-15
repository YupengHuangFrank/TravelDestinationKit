# Travel Place Saver: design

Status: draft for review · December 2026

## Goal

Save places I spot while browsing (小红书, Bilibili, comments, anything on screen) into a per-city list with almost no effort, then turn a city's list into a day-by-day route when I travel there.

- **Capture:** one gesture. Take the screenshot and tap once, or less.
- **Plan:** one tap, pick a city and a number of days, get one map link per day.
- **Constraints:** free, iPhone only, built with the Shortcuts app, no Claude API key, no Mac.

## Overview

```
Capture (iPhone, Shortcuts)                       Plan (iPhone, Shortcuts)
-------------------------------                   ----------------------------------
Back Tap / Action button                          "Plan trip" shortcut
  -> take screenshot                                -> pick city file, days, hotel
  -> Extract Text (on-device OCR)                   -> read places + coordinates
  -> LLM: places + city as JSON                     -> LLM: group into days, order stops
  -> look up each place in Apple Maps                    -> build one map link per day
  -> append to iCloud Drive/TravelPlaces/<city>.jsonl  -> save a note, open day 1
  -> notification: "Saved 3 places to 成都"
```

Two shortcuts. Both run entirely on the phone. The LLM is either Apple Intelligence (Shortcuts "Use Model") or the free Gemini API, chosen by one setting at the top of each shortcut.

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
2. **Ask for Input:** number of days, optional hotel or start address, travel mode (walking/transit/driving).
3. Read the file, drop duplicates by name.
4. **LLM planning.** Send places with coordinates and ask for:
   - groups of places that are close together, one group per day, 3 to 6 stops a day;
   - an order within each day that avoids backtracking, starting and ending near the hotel;
   - meals placed at sensible times (`type: food` near midday or evening);
   - leftovers that did not fit, listed separately.

   Return JSON: `{"days":[{"title":"...","stops":[index, ...]}],"leftover":[index, ...]}`. Asking for indexes, not names, keeps the model from inventing or renaming places.
5. Build one link per day from the saved coordinates (see Maps below).
6. **Create Note** "成都 trip plan": each day's title, its stops with notes, and its link. Open the day 1 link.

**Why coordinates go to the LLM.** LLMs are weak at routing from names alone. Giving latitude and longitude lets it cluster by distance, which is what matters. The order inside a day is "good enough", not optimal; Maps still computes the real path.

## Maps

| | Apple Maps | Google Maps |
|---|---|---|
| Place lookup in Shortcuts | Built in (Search Local Businesses) | Needs a paid API key |
| Multi-stop link | `maps.apple.com/directions?source=…&waypoint=…&waypoint=…&destination=…&mode=walking` (iOS 18.4+) | `google.com/maps/dir/?api=1&origin=…&waypoints=a%7Cb&destination=…` |
| Stop limit | No limit documented | 9 waypoints in the app, **3 in a mobile browser**; 2,048-char URL |
| Mainland China | Works (local map data) | Blocked without VPN, and its map tiles are offset |

**Recommendation:** look places up in Apple Maps at capture time, and generate **Apple Maps links by default**, with a Google Maps link added on the same line for cities outside mainland China. Both are built from the same saved coordinates, so switching is one setting. This avoids any map licensing: we only open links, we never draw or store map tiles.

Neither app lets a free tool add pins to a saved list or Guide, so links are the integration point. If you want all pins on one map, the `.jsonl` converts to CSV that Google My Maps can import; that can come later.

## Where the list lives

| Option | Verdict |
|---|---|
| **iCloud Drive file per city (`.jsonl`)** | **Recommended.** Native Shortcuts actions read and append, works offline, no account or token, one file per city matches the "folder per place" idea, easy to export later. |
| Apple Notes | Readable, but Shortcuts can only append text, not parse it back reliably, so planning gets fragile. |
| Google Sheet | Nice to browse and feeds My Maps, but writing from Shortcuts needs an Apps Script web app or OAuth. More setup and another thing to break. Can be added later as a mirror. |

## Choosing the LLM

**Apple Intelligence "Use Model"** (Shortcuts, iOS 26+)
- Free, no key, private (on-device or Private Cloud Compute). Supports Chinese.
- Needs iPhone 15 Pro or later, Apple Intelligence turned on, and a supported region. Apple Intelligence is not offered on iPhones sold for mainland China.
- Use the **Cloud** model, not On-Device: the on-device model is small and weaker at messy Chinese slang. Cloud models have unpublished daily usage limits, and Apple says expanded access will be paid in future. A few captures a day should be well within limits.

**Gemini API, free tier** (fallback, or for older iPhones)
- Free key from Google AI Studio; called with Shortcuts **Get Contents of URL** (POST to `generativelanguage.googleapis.com`, header `x-goog-api-key`). Use the current Flash-Lite or Flash model.
- Limits are low and change often: around 5 to 15 requests a minute, and Google has cut free daily quotas sharply before (to roughly 20 a day for some models in December 2025). One capture is one request, so this is still fine for personal use. Check AI Studio for your project's real numbers.
- On the free tier Google may use prompts to improve its products. Screenshots of public posts are low risk, but don't capture private chats.
- The API is not available in some regions, including mainland China. It works from where the request is made, so it fails while you are on a mainland network without a VPN. Capture usually happens at home, so this mostly matters for re-planning during a trip.

**Recommendation:** Apple Intelligence Cloud if your iPhone supports it, Gemini otherwise. Each shortcut keeps a `provider` variable so you can switch.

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

## Build order

1. Capture shortcut with Gemini, iCloud file, notification. Test on 10 real 小红书 and Bilibili screenshots.
2. Plan shortcut with Apple Maps links and a note.
3. Apple Intelligence provider switch.
4. Later: "Sort places" for `_Unsorted`, CSV export for My Maps, opening hours.

The shortcuts themselves will be shared as iCloud links, with the prompts kept in this repo so they can be versioned.

## Open questions

1. **Which iPhone model and iOS version do you have?** This decides whether Apple Intelligence "Use Model" is available or we use Gemini.
2. Is your Apple ID region (and where you bought the iPhone) mainland China? That affects Apple Intelligence.
3. Will you travel mostly in mainland China, elsewhere, or both? That decides Apple Maps vs Google Maps as the default link.
4. Back Tap, Action button, or share-from-screenshot: which trigger feels most natural?
5. How do you usually get around on a trip: walking plus transit, or driving? This sets the default travel mode and how many stops fit in a day.
6. Do you want a map view of all saved pins (via My Maps) in v1, or are per-day links enough for now?
