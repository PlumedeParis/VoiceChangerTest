# Hrmm: villager voice changer

Talk like a Minecraft villager, entirely in the browser.

- **Instant**: hear yourself live, about 42 ms of processing plus your device's own delay.
- **Studio**: record or open a clip (up to 2 minutes). It hears the whole clip first, shapes the melody of every phrase, and exports a WAV.

## Put it on GitHub Pages

Settings → Pages → Source: *Deploy from a branch* → pick the branch and `/ (root)` → Save. There is no build step.

## Run it locally

`npm start`, then open http://localhost:8000. The microphone needs https or localhost.

## How it works

`js/engine.js` cuts speech into one slice per vocal-cord pulse, re-spaces the slices to a new melody and re-colours them. The words live inside the slices, so they survive. The Hrmm slider travels between two measured voices in `js/profile.js`:

- **talking**: high (around 225 Hz), exaggerated melody that droops at the end of a phrase, hooty at 200-350 Hz and hollow at 650-950 Hz. Measured from villagers speaking in fan animation.
- **calls**: low, wordless "hrrm", synthesised from pitch, mouth and loudness curves measured from the 12 calm in-game sounds.

`js/echo.js` cancels the echo when you use speakers. The villager says hello first; from how that returns to the microphone it learns the room, and it turns him down if the speakers would drown you out.

Only numbers are stored. No recordings, game audio or game artwork are included.

`npm test` runs the engine tests. Third party: Three.js (MIT, `vendor/`), Pixelify Sans (OFL, `fonts/`).

Fan project. Not an official Minecraft product, not approved by or associated with Mojang or Microsoft.
