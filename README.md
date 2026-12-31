# Hrmm: villager voice changer

Talk like a Minecraft villager, entirely in the browser.

- **Instant**: hear yourself live, about 42 ms of processing (67 ms with the AI voice) plus your device's own delay.
- **Studio**: record or open a clip (up to 2 minutes). It hears the whole clip first, shapes the melody of every phrase, and exports a WAV. You can also type what he should say, and choose English or French.

## Put it on GitHub Pages

Settings → Pages → Source: *Deploy from a branch* → pick the branch and `/ (root)` → Save. There is no build step.

## Run it locally

`npm start`, then open http://localhost:8000. The microphone needs https or localhost.

## The villager AI

`model/villager.bin` (2.8 MB, 1.36 million weights) is a small neural network that does one thing: hear speech and say how a villager would sound. It runs in plain JavaScript in your browser (`js/net.js`, `js/ai.js`); your voice is never sent anywhere. If it cannot load, the page uses the older engine, which is also there as "Clearer words".

It learned by copying a much larger fan model on 1,200 clips of English and French speech. Four English test clips, live mode:

| | sounds like the villagers (0-1) | words a speech recogniser got right |
|---|---|---|
| Clearer words (older engine) | 0.63 | 97% |
| **AI villager** | **0.92** | **89%** |
| the large model it copies | 0.91 | 93% |

On speakers it never heard (English and French) it kept 83% of the words, and 67% in a noisy room. Names suffer most.

`training/` holds the scripts, for reference; the speech and the large model are not included.

**Credits.** The voice is that of the villagers by [Element Animation](https://www.youtube.com/@elementanimation), who have not endorsed this. Teacher: `VillagerElemAnim-v2` from [SyberGen/Minecraft-VModels](https://huggingface.co/SyberGen/Minecraft-VModels), listed as OpenRAIL by its uploader. Speech: LibriSpeech and Multilingual LibriSpeech (CC BY 4.0).

### Studio's full voice

Studio does not use the small network's sound. It runs the large model itself in the browser (`js/hd.js`, `model/studio/`, 71 MB with its engine, fetched once; "Delete AI" removes it from the device): clean the recording, work out what was said, pull it toward sounds the villagers really made, act it (long words swell and are held, punchy ones drop, questions rise, with the total swing kept at a real newsreader's), speak it, then match his tone. On two test clips the melody came out at 305 Hz moving 0.49 semitones per 10 ms; a real newsreader line measured 321 Hz and 0.47. The speech recogniser got 89% and 100% of the words. The numbers inside are stored in 8 bits or fewer and zipped, which halves the download. If it cannot load, Studio falls back to the small network.

`sw.js` adds two headers GitHub Pages cannot send, so the browser may use several processor cores.

## How it works

"Clearer words": `js/engine.js` cuts speech into one slice per vocal-cord pulse, re-spaces the slices to a new melody and re-colours them. The words live inside the slices, so they survive. The Hrmm slider travels between two measured voices in `js/profile.js`:

- **talking**: high (around 225 Hz), exaggerated melody that droops at the end of a phrase, hooty at 200-350 Hz and hollow at 650-950 Hz. Measured from villagers speaking in fan animation.
- **calls**: low, wordless "hrrm", synthesised from pitch, mouth and loudness curves measured from the 12 calm in-game sounds.

`js/echo.js` cancels the echo when you use speakers. The villager says hello first; from how that returns to the microphone it learns the room, and it turns him down if the speakers would drown you out.

Only numbers are stored. No recordings, game audio or game artwork are included.

**Speed.** Most of the work is the part that makes the sound, so it has its own engine: `engine/mouth.c`, compiled to `js/mouth*.wasm` by `python3 engine/build.py` (needs clang and wasm-ld). Long convolutions go through short Fourier blocks, which give the same numbers with far fewer multiplications, and pieces of the clip are shared between processor cores. While you record, the models are already being opened, and moving a slider reuses what was understood before.

**Size.** The weights are rounded to coarse steps, one step size per row, and each rounding error is passed on to the weights not yet rounded, using what real speech does to that layer (the GPTQ method). That took the files from 154 to 110 MB with the same scores for words, likeness and clarity on our test clips.

**French.** The villager model only learned from English villagers. For French, Studio skips the English sound memory, stays closer to your own melody, acts more gently, and moves his mouth like yours (`shapeMouth` in `js/hd.js`). It needs no extra download.

**Typed words** (`js/say.js`) are read by a small speech model (39 MB, fetched only when first used), and that clip then goes through the same steps as a recording. If you publish the result, say that the voice is computer-made; the model's licence asks for it.

`npm test` runs the engine tests. Third party: Three.js (MIT, `vendor/`), ONNX Runtime Web (MIT, `vendor/ort/`), ContentVec via `lengyue233/content-vec-best` (`model/studio/content.*`), Supertonic 2 by Supertone Inc. (OpenRAIL-M, `model/studio/say-*`, changed: weights stored in 8 bits; licence and use restrictions in `model/studio/SPEECH-LICENSE.txt`), Pixelify Sans (OFL, `fonts/`).

Fan project. Not an official Minecraft product, not approved by or associated with Mojang or Microsoft.
