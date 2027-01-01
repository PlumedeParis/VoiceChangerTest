# villager-talker: villager voice changer

Talk like a Minecraft villager, entirely in the browser.

- **Instant**: hear yourself live, about 42 ms of processing (67 ms with the AI voice) plus your device's own delay.
- **Studio**: record or open a clip (up to 2 minutes). It hears the whole clip first, shapes the melody of every phrase, and exports a WAV. You can also type what he should say, and choose English or French.
- **Library**: give a sound a name and save it. Only the villager is kept, only in this browser. Play, rename, share, download or delete it later.
- **Pack**: make a Minecraft Java resource pack. Every sound is for everyone or for the jobs you tick. It works without mods. With [ETF](https://modrinth.com/mod/entitytexturefeatures), [EMF](https://modrinth.com/mod/entity-model-features) and [ESF](https://modrinth.com/mod/esf), the same pack also moves the face, head and arms of the villager who talks, and children never use your sounds (`js/pack-mods.js`).

## Put it on GitHub Pages

Settings → Pages → Source: *Deploy from a branch* → pick the branch and `/ (root)` → Save. There is no build step.

## Run it locally

`npm start`, then open http://localhost:8000. The microphone needs https or localhost.

## The villager AI

`model/villager.bin` (1.4 MB, 1.36 million weights) is a small neural network that does one thing: hear speech and say how a villager would sound. It runs in plain JavaScript in your browser (`js/net.js`, `js/ai.js`); your voice is never sent anywhere. If it cannot load, the page falls back to the older engine.

It learned by copying the large Studio model: first 1,200 clips of English and French speech, then 640 (mostly English) in Studio's current voice.

**The Instant voice** (since 0.18.0). The small network above now only finds your pitch. The sound comes from a second network, `model/voice.bin` (5.9 MB, 5.9 million weights), run by `js/voice.js` and `engine/voice.c`. It listens 80 ms ahead and shapes a hum and a hiss into his voice, so nothing is stretched or glued together any more. It learned from 2,100 clips said by Studio, with a second network judging whether it sounded real. Instant is meant for English for now. Eleven English clips, live mode:

| | before | now |
|---|---|---|
| words a speech recogniser got right | 81% | **83%** |
| voice likeness to the newsreader (0-1) | 0.88 | **0.91** |
| estimated speech quality (1-5) | **3.4** | 3.2 (Studio: also 3.2) |

If `voice.bin` cannot load, the earlier voice steps in.

`training/` holds the scripts, for reference; the speech and the large model are not included.

**Credits.** The voice is that of the villagers by [Element Animation](https://www.youtube.com/@elementanimation), who have not endorsed this. Teacher: `VillagerElemAnim-v2` from [SyberGen/Minecraft-VModels](https://huggingface.co/SyberGen/Minecraft-VModels), listed as OpenRAIL by its uploader. Speech: LibriSpeech and Multilingual LibriSpeech (CC BY 4.0).

### Studio's full voice

Studio does not use the small network's sound. It runs the large model itself in the browser (`js/hd.js`, `model/studio/`, 71 MB with its engine, fetched once; "Delete AI" removes it from the device): clean the recording, work out what was said, pull it toward sounds the villagers really made, act it (long words swell and are held, punchy ones drop, questions rise, with the total swing kept at a real newsreader's), speak it, then match his tone. On two test clips the melody came out at 305 Hz moving 0.49 semitones per 10 ms; a real newsreader line measured 321 Hz and 0.47. The speech recogniser got 89% and 100% of the words. The numbers inside are stored in 8 bits or fewer and zipped, which halves the download. If it cannot load, Studio falls back to the small network.

`sw.js` adds two headers GitHub Pages cannot send, so the browser may use several processor cores.

## How it works

The older engine, `js/engine.js`, is only a backup now. It cuts speech into one slice per vocal-cord pulse, re-spaces the slices to a new melody and re-colours them. The words live inside the slices, so they survive. The Hrmm slider travels between two measured voices in `js/profile.js`:

- **talking**: high (around 225 Hz), exaggerated melody that droops at the end of a phrase, hooty at 200-350 Hz and hollow at 650-950 Hz. Measured from villagers speaking in fan animation.
- **calls**: low, wordless "hrrm", synthesised from pitch, mouth and loudness curves measured from the 12 calm in-game sounds.

`js/echo.js` cancels the echo when you use speakers. The villager says hello first; from how that returns to the microphone it learns the room, and it turns him down if the speakers would drown you out.

Only numbers are stored. No recordings, game audio or game artwork are included.

**Speed.** Most of the work is the part that makes the sound, so it has its own engine: `engine/mouth.c`, compiled to `js/mouth*.wasm` by `python3 engine/build.py` (needs clang and wasm-ld). Long convolutions go through short Fourier blocks, which give the same numbers with far fewer multiplications, and pieces of the clip are shared between processor cores. While you record, the models are already being opened, and moving a slider reuses what was understood before.

**Size.** The weights are rounded to coarse steps, one step size per row, and each rounding error is passed on to the weights not yet rounded, using what real speech does to that layer (the GPTQ method). That took the files from 154 to 110 MB with the same scores for words, likeness and clarity on our test clips.

**Grunts** (`js/grunts.js`, `model/grunts.bin`, 0.14 MB). His wordless "huhhh"s were made once by the full Studio voice from computer-spoken hums, with melodies shaped like the villagers' calls. The Hrmm slider adds them in your pauses, so every word stays; only the last bit of the slider swaps the words for grunts.

**Calls.** In Instant, "Use him in calls and games" finds a virtual audio cable and plays into it, so other programs can use it as a microphone. This needs a computer with Chrome or Edge.

**French.** The villager model only learned from English villagers. For French, Studio skips the English sound memory, stays closer to your own melody, acts more gently, and moves his mouth like yours (`shapeMouth` in `js/hd.js`). It needs no extra download.

**As an app.** The page can be installed (`app.webmanifest`). `sw.js` keeps one whole copy of the page, so it also opens without internet; the AI parts are already on the device. A new version replaces the copy only when all of it has arrived.

**Clean goofy.** Studio fades what is left of the room after each of his words, and his grunts, made with the same voice, were cleaned once.

**Installing.** "Start using the voice changer" fetches every part once (160 MB, `install` in `js/voice-store.js`). Finished parts are kept, a stopped download goes on where it was, also when you come back to the tab, and at every visit the page checks that nothing is missing. If the AI cannot run, Studio says so instead of using a simpler voice.

**Timing.** Acting holds some words longer, and every sentence makes up for it (`perform` in `js/hd.js`), so he takes as long as you did. The Speed slider goes from 0.7 to 1.5 times that.

**Goofy villager.** Studio's second voice (since 0.20.0) is a fan-made RVC v2 villager voice, `villager.zip` from [analogspiderweb/analogspiderweb_RVC](https://huggingface.co/analogspiderweb/analogspiderweb_RVC), listed as OpenRAIL by its uploader; the same file is shared on several other pages. Changed: weights stored in 8 bits. If it is yours and you want it removed, open an issue. It is funnier but harder to understand than the newsreader: a speech recogniser got 62% of the words on eight English clips, against 87% for the goofy voice used before.

**The chat** (`js/chat.js`, `js/understand.js`, 17.8 MB). You write, he answers in his voice. It does not invent sentences: a small language network turns what you wrote into 384 numbers that are close together for sentences with the same meaning, in English or French, and he picks the nearest of about 800 example sentences in `js/chat-talk.js`. Item names, numbers and bargaining are read separately, with the real Java Edition trades in `js/chat-trades.js`. On 111 test sentences he had never seen, he understood 85%; when unsure he says so. The network is [paraphrase-multilingual-MiniLM-L12-v2](https://huggingface.co/sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2) (Apache 2.0), cut down to English and French words and 4-bit weights (471 MB to 19 MB). After changing the examples, run `node training/chat_bank.mjs`.

**How the chat speaks** (`js/chat-voice.js`). His fixed answers were recorded ahead of time in the Studio voice (`training/chat_lines.mjs`), so they start at once. Offers and wiki answers are made on the spot with the Instant voice, and only start when the rest is sure to be ready in time. Noises such as "hrmm", "orgggg" or "grrr" become his real grunts, stretched words ("noooo") get their normal length, and silences longer than 0.16 s are cut.

**The Minecraft pack** (`js/pack.js`). The Pack tab makes a resource pack for Java Edition 1.20 and newer: your own sounds for each moment (talking, trading, yes, no, hurt, dying), and the game's own sounds kept or removed one by one. No game audio is included; kept sounds are only named. The game plays villagers at a random speed (and children faster still), so each sound is stored at half speed and asks for four times: the game stops at twice, always, and the voice is never bent. "Open an old pack" (`js/pack-open.js`) reads a .zip back, from any version of this site or another villager sound pack, so it can be built again. Sounds are written as Ogg Vorbis by [wasm-media-encoders](https://github.com/arseneyr/wasm-media-encoders) (MIT), and the unfinished pack stays in the browser.

**The wiki** (`js/wiki.js`). A question he has no answer to is sent to the Minecraft Wiki (English or French). The page reads the best matching articles in full, tables included, and picks the sentence or fact that fits. Each answer links to its page; the text is from the Minecraft Wiki, CC BY-NC-SA.

**Typed words** (`js/say.js`) are read by a small speech model (39 MB, fetched only when first used), and that clip then goes through the same steps as a recording. If you publish the result, say that the voice is computer-made; the model's licence asks for it.

`npm test` runs the engine tests. Third party: Three.js (MIT, `vendor/`), ONNX Runtime Web (MIT, `vendor/ort/`), ContentVec via `lengyue233/content-vec-best` (`model/studio/content.*`), Supertonic 2 by Supertone Inc. (OpenRAIL-M, `model/studio/say-*`, changed: weights stored in 8 bits; licence and use restrictions in `model/studio/SPEECH-LICENSE.txt`), Rubik (OFL, `fonts/`).

Fan project. Not an official Minecraft product, not approved by or associated with Mojang or Microsoft.
