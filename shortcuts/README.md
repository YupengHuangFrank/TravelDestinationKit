# Build the shortcuts by hand

This builds three shortcuts in the Shortcuts app on the iPhone. It takes about 30 to 45 minutes, once.

| Shortcut | What it does |
|---|---|
| **Ask AI** | A helper. Sends a prompt to Gemini and gives back the answer. The other two use it, so switching AI later means changing only this one. |
| **Save Places** | Double-tap the back of the phone: it screenshots, reads the text, finds the places and the city, and adds them to that city's list. |
| **Plan Trip** | Pick a city, days, hotel, travel mode and map app. You get a note with a day-by-day plan and one route link per day. |

How to read the steps:

- **Bold names** are actions. Tap **+** (or the search bar at the bottom) in the shortcut editor and type the name.
- ⟦Like This⟧ means a variable. Don't type it: put the cursor there, and tap the variable's name in the bar above the keyboard, or tap **Select Variable** and tap the action that produced it.
- Prompts are long. Open this page on the iPhone, copy the prompt from the `prompts` folder, and paste it into the Text action. Then replace each ⟦…⟧ in the pasted text with the real variable.

## 0. Setup (5 minutes)

1. **Gemini key.** On any browser, go to [aistudio.google.com](https://aistudio.google.com), sign in with a Google account, open **Get API key**, and create a key. Copy it. It's free; don't share it.
2. **Folder.** In the **Files** app, go to **iCloud Drive › Shortcuts** and create a folder named `TravelPlaces`. Each city becomes one text file in it.
3. **Apps.** Install Google Maps and Baidu Maps (百度地图) if you'll use them. Apple Maps is built in.

## 1. Ask AI

Create a new shortcut named **Ask AI**. In its settings (ⓘ), turn on **Receive Text** input, so other shortcuts can send it text.

1. **Text**: paste your Gemini API key.
2. **Get Contents of URL**
   - URL: `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent`
   - Tap **Show More**. Method: **POST**.
   - Headers: add one. Key `x-goog-api-key`, value ⟦Text⟧ (the key from step 1).
   - Request Body: **JSON**. Build this structure with **Add new field**:
     - `contents` as **Array**. Inside it, add an item of type **Dictionary**.
       - In that dictionary, `parts` as **Array**. Inside it, add an item of type **Dictionary**.
         - In that dictionary, `text` as **Text**, value ⟦Shortcut Input⟧.
3. **Get Dictionary Value**: Get **Value** for `candidates.1.content.parts.1.text` in ⟦Contents of URL⟧.
4. **If** ⟦Dictionary Value⟧ **does not have any value**
   - **Show Notification**: `AI request failed: ⟦Contents of URL⟧`
   - **Stop This Shortcut**
   - **End If** (Shortcuts adds it; delete the empty **Otherwise** if one appears).
5. **Replace Text**: find `` ```json|``` `` replace with nothing, in ⟦Dictionary Value⟧. Tap **Show More** and turn on **Regular Expression**. (This strips code fences if the AI adds them.)
6. **Get Dictionary from Input**: ⟦Updated Text⟧.
7. **Stop and Output** ⟦Dictionary⟧.

Test it: run it from the editor, type `Reply with {"ok": true}`. It should finish without an error.

## 2. Save Places

Create a new shortcut named **Save Places**.

1. **Take Screenshot**.
2. **Extract Text from Image**: ⟦Screenshot⟧.
3. **Get Contents of Folder**: tap Folder and pick **Shortcuts › TravelPlaces**.
4. **Get Name**: ⟦Contents of Folder⟧. (The names of cities already saved, so the AI reuses them.)
5. **Text**: paste [`prompts/save-places.txt`](prompts/save-places.txt). Replace ⟦Name⟧ with the **Name** variable and ⟦Text from Image⟧ with the **Text from Image** variable.
6. **Run Shortcut**: **Ask AI**, input ⟦Text⟧. Turn off **Show When Run**.
7. **Get Dictionary Value**: Get **Value** for `city` in ⟦Shortcut Result⟧.
8. **Set Variable**: `City` to ⟦Dictionary Value⟧.
9. **Get Dictionary Value**: Get **Value** for `lines` in ⟦Shortcut Result⟧.
10. **Combine Text**: ⟦Dictionary Value⟧ with **New Lines**.
11. **Append to Text File**: append ⟦Combined Text⟧. File path: `TravelPlaces/⟦City⟧.txt` (in the Shortcuts folder). Turn on **Make New Line**.
12. **Get Dictionary Value**: Get **Value** for `summary` in ⟦Shortcut Result⟧.
13. **Show Notification**: title `📍 Saved to ⟦City⟧`, body ⟦Dictionary Value⟧ (the one from step 12).

**Turn on Back Tap:** Settings › Accessibility › Touch › Back Tap › **Double Tap** › **Save Places**. Now double-tap the back of the phone on any post or comment. If you prefer, the Action button (Settings › Action Button › Shortcut) works the same way.

Test it: open a 小红书 post that names a few places and double-tap the back. You should get a notification within a few seconds, and a file for that city in Files › iCloud Drive › Shortcuts › TravelPlaces.

## 3. Plan Trip

Create a new shortcut named **Plan Trip**. Add it to the Home Screen if you like (share icon › Add to Home Screen).

**Choose the trip**

1. **Get Contents of Folder**: **Shortcuts › TravelPlaces**.
2. **Choose from List**: ⟦Contents of Folder⟧, prompt `Which city?`.
3. **Get Name**: ⟦Chosen Item⟧. Then **Set Variable** `City` to ⟦Name⟧.
4. **Get Text from Input**: ⟦Chosen Item⟧. Then **Set Variable** `Places` to ⟦Text⟧.
5. **Ask for Input**: **Number**, prompt `How many days?`. Then **Set Variable** `Days` to ⟦Provided Input⟧.
6. **Ask for Input**: **Text**, prompt `Hotel or starting point? (leave empty if none)`. Then **Set Variable** `Hotel` to ⟦Provided Input⟧.
7. **List** with three items: `Walking + transit`, `Driving`, `Cycling`. **Choose from List** ⟦List⟧, prompt `How will you get around?`. **Set Variable** `Mode` to ⟦Chosen Item⟧.
8. **List** with three items: `Apple Maps`, `Google Maps`, `Baidu Maps`. **Choose from List** ⟦List⟧, prompt `Which map app?`. **Set Variable** `MapApp` to ⟦Chosen Item⟧.

**Ask the AI for the plan**

9. **Text**: paste [`prompts/plan-trip.txt`](prompts/plan-trip.txt). Replace ⟦City⟧, ⟦Days⟧, ⟦Hotel⟧, ⟦Mode⟧, ⟦Map App⟧ and ⟦Places⟧ with the variables of the same names (⟦Map App⟧ is `MapApp`). ⟦City⟧, ⟦Days⟧ and ⟦Map App⟧ each appear more than once.
10. **Run Shortcut**: **Ask AI**, input ⟦Text⟧. Turn off **Show When Run**.
11. **Set Variable** `Result` to ⟦Shortcut Result⟧.

**Build one link per route**

12. **Get Dictionary Value**: Get **Value** for `links` in ⟦Result⟧.
13. **Repeat with Each** item in ⟦Dictionary Value⟧. Inside the repeat:
    1. **Get Dictionary Value** `origin` in ⟦Repeat Item⟧ → **URL Encode** it → **Set Variable** `O`.
    2. **Get Dictionary Value** `destination` in ⟦Repeat Item⟧ → **URL Encode** it → **Set Variable** `D`.
    3. **Get Dictionary Value** `stops` in ⟦Repeat Item⟧ → **Combine Text** with **Custom** separator `|` → **URL Encode** it → **Set Variable** `S`.
    4. **Get Dictionary Value** `mode` in ⟦Repeat Item⟧ → **Set Variable** `M`.
    5. **If** `MapApp` **is** `Apple Maps`:
       - **Replace Text**: find `%7C`, replace with `&waypoint=`, in ⟦S⟧.
       - **Text**: `https://maps.apple.com/directions?source=⟦O⟧&destination=⟦D⟧&waypoint=⟦Updated Text⟧&mode=⟦M⟧`
    6. **Otherwise**:
       - **If** `MapApp` **is** `Google Maps`:
         - **Text**: `https://www.google.com/maps/dir/?api=1&origin=⟦O⟧&destination=⟦D⟧&waypoints=⟦S⟧&travelmode=⟦M⟧`
       - **Otherwise**:
         - **Get Dictionary Value** `region` in ⟦Repeat Item⟧ → **URL Encode** it.
         - **Text**: `https://api.map.baidu.com/direction?origin=⟦O⟧&destination=⟦D⟧&mode=⟦M⟧&region=⟦URL Encoded Text⟧&output=html&src=webapp.travelplaces`
       - **End If** (nothing after it inside this Otherwise).
    7. **End If**. Then **Set Variable** `Link` to ⟦If Result⟧ of this outer If. It holds the link from whichever branch ran.
    8. **Get Dictionary Value** `label` in ⟦Repeat Item⟧.
    9. **Text**: `⟦Dictionary Value⟧: ⟦Link⟧` (the label from 8, a colon, the link).
    10. **Add to Variable** `Links`: ⟦Text⟧.
14. **End Repeat** (Shortcuts adds it).

**Save the plan**

15. **Get Dictionary Value**: Get **Value** for `plan` in ⟦Result⟧.
16. **Combine Text**: ⟦Links⟧ with **New Lines**.
17. **Text**:

    ```
    ⟦City⟧ · ⟦Days⟧ days · ⟦Mode⟧

    ⟦Dictionary Value⟧

    Routes (⟦MapApp⟧)
    ⟦Combined Text⟧
    ```
18. **Create Note** with ⟦Text⟧ (folder: Notes, or make a "Trips" folder).
19. **Open Note** ⟦Note⟧.

Test it with a city that has at least 5 saved places. Tap a route link in the note: it opens the map app with the stops filled in.

## Switching the AI

All AI calls go through **Ask AI**, so change only that shortcut.

**Apple Intelligence** (if Settings › Apple Intelligence & Siri can be turned on): replace steps 1 to 3 of Ask AI with one **Use Model** action: model **Cloud** (Private Cloud Compute), prompt ⟦Shortcut Input⟧, output **Text**. Point steps 4 and 5 at its ⟦Response⟧. No key needed.

**Zhipu GLM Flash (智谱)** (works in mainland China without a VPN): get a free key at [open.bigmodel.cn](https://open.bigmodel.cn). In Ask AI:
- URL: `https://open.bigmodel.cn/api/paas/v4/chat/completions`
- Header: `Authorization` = `Bearer ⟦Text⟧`
- JSON body: `model` (Text) = the current free Flash model name from their pricing page (for example `glm-4.7-flash`), and `messages` (Array) with one Dictionary item: `role` = `user`, `content` = ⟦Shortcut Input⟧.
- Step 3 key path: `choices.1.message.content`.

Keep a copy of the Gemini version (Duplicate the shortcut) so you can switch back by renaming.

## Where the data lives

`iCloud Drive › Shortcuts › TravelPlaces › <City>.txt`, one place per line:

```
鹤鸣茶社 | 鹤鸣茶社 人民公园 成都 | food | 老成都盖碗茶, 人民公园里 | 30.6578,104.0583 | xiaohongshu
```

You can open, edit or delete lines in the Files app. Moving a line to another city file moves the place. Places the AI couldn't place in a city go to `Unsorted.txt`.

## If something goes wrong

| Problem | Fix |
|---|---|
| "AI request failed" with `429` or `RESOURCE_EXHAUSTED` | Gemini's free limit was hit. Wait a minute (or until tomorrow for the daily limit). |
| "AI request failed" with `API key not valid` | Re-copy the key into step 1 of Ask AI. |
| "AI request failed" with a model not found error | Google renamed the model. Pick a current Flash-Lite model name at [ai.google.dev/gemini-api/docs/models](https://ai.google.dev/gemini-api/docs/models) and change it in the URL. |
| Ask AI fails at **Get Dictionary from Input** | The AI didn't return clean JSON. Run again; if it keeps happening, switch to a bigger model (a Flash model instead of Flash-Lite). |
| Append to Text File says the file doesn't exist | Make sure the `TravelPlaces` folder is inside **iCloud Drive › Shortcuts**. |
| Nothing happens on mainland China networks | Gemini is blocked there. Use GLM Flash in Ask AI. |
| A place is wrong in the map app | The link searches the "maps query". Edit that part of the line in the city file. |
