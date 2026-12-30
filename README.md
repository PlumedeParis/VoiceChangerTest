# Hrmm: villager voice changer

Talk like a Minecraft villager, entirely in the browser.

- **Instant**: hear yourself live, about 27 ms of processing plus your device's own delay.
- **Studio**: record or open a clip (up to 2 minutes). It hears the whole clip first, matches each phrase to a real villager call, and exports a WAV.

## Put it on GitHub Pages

Settings → Pages → Source: *Deploy from a branch* → pick the branch and `/ (root)` → Save. There is no build step.

## Run it locally

`npm start`, then open http://localhost:8000. The microphone needs https or localhost.

## How it works

It is not a pitch shifter. `js/engine.js` splits speech into pitch, loudness and mouth shape, then builds a new voice from them:

- your average voice spectrum is replaced by the villager's (weak at 200-450 Hz, strong at 600-1000 Hz); what you say is kept on top of it
- your melody is replaced by calls whose pitch, mouth movement and loudness were measured from the 12 calm in-game sounds
- pitch moves the whole voice, as in the game, where a baby is an adult played 1.5x faster

`js/profile.js` holds those measurements as plain numbers. No game audio or artwork is included.

`npm test` runs the engine tests. Third party: Three.js (MIT, `vendor/`), Pixelify Sans (OFL, `fonts/`).

Fan project. Not an official Minecraft product, not approved by or associated with Mojang or Microsoft.
