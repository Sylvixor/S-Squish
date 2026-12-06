[![Tech used](https://skillicons.dev/icons?i=html,css,ts,react,vite)](https://skillicons.dev)

# S-Squish

Shrink a video under Discord's upload limit, right in the browser.

## Overview

squish compresses MP4 and MOV videos to a target size (100 MB, 50 MB for Discord Nitro Basic, 20 MB for Discord free, or any custom size). Everything runs on your own device: the video is never uploaded anywhere, so there is no queue and no waiting on a busy server.

It looks like a late-80s video recorder: your video is a cassette, the size presets are the tape speeds (SP 100 MB, LP 50 MB, EP 20 MB), and you press REC to compress it.

There are no libraries besides React. The MP4 reader and writer are written from scratch, and the encoding uses WebCodecs, the browser's built-in (usually GPU-accelerated) video encoder.

## Features

-   **Hits the size:** audio is handled first so its size is exact, then the video gets the rest of the budget. The resolution and frame rate are picked so the picture doesn't turn to mush (a long clip drops to 720p or 30 fps instead of becoming blocky). If the encoder misses, squish runs another pass and keeps the best result that fits. It never makes a file bigger than the original.
-   **Fast:** decoding and encoding run on the GPU where the browser allows it, in a Web Worker so the page stays smooth. A 60 MB 1080p60 clip takes about 4 seconds on an M-series Mac.
-   **Reads what phones and recorders make:** H.264, HEVC, VP9 and AV1 video (whatever the browser can decode), AAC, MP3 and Opus audio, plain and fragmented MP4, QuickTime MOV. Phone rotation is kept. Small AAC audio is copied untouched; anything else is re-encoded to AAC, with the encoder's start-up delay measured and removed so sound stays in sync.
-   **Keeps the format:** the output stays in the input's codec, H.264, HEVC (H.265) or AV1, when the browser can encode it, and falls back to H.264 otherwise. The display shows which. HEVC and AV1 outputs may not preview inline on every device or Discord client, and AV1 is encoded in software on most machines, so it is the slowest. Safari's HEVC encoder is slow too (a 1080p clip takes about 2.5 times its length on an M1 Pro). The output is MP4 + AAC with the index at the front, so Discord can start playing it before it has fully loaded.
-   **A tape deck in 3D, drawn from scratch:** the deck is a real box built with CSS 3D transforms: black acrylic, brushed metal and a smoked-glass lid you can look through at the insides (hazy and soft, like looking through tinted acrylic): a power supply with a transformer, heatsink and capacitors, a main board, the capstan flywheel and motor, and the head drum: a chrome cylinder whose reflections stay put while it spins, with two video heads circling its side and its screws blurring into rings at speed. The flywheel, motor and belt turn and a status LED blinks while it records. The cassette's molded corners are rounded in 3D, not just on its face. The keys are real 3D caps that sink when pressed and spring back, preset keys latch down, and the jog knob stands off the panel. The view leans with your cursor (it holds still while you're on the controls, so nothing slides out from under the pointer) and drifts on its own when you leave it. Reflections slide across the glass and the cassette as it turns.
-   **Screen finish:** fine film grain, faint scanlines, a slow VHS tracking band and a vignette sit over the page, in the spirit of the landing page's CRT pass. On load the picture fades up from black while the camera swings in, the display runs its self-test and the cassette drops onto the deck. The grain and band flare briefly when the deck changes state. With reduced motion, the grain and band hold still and the intro and flare are skipped.
-   **Fluid motion:** every moving part runs on damped springs in one animation loop at a steady 30 frames a second, so nothing snaps and a laptop's GPU stays free. The intro runs at the screen's full rate, and it waits behind the black curtain until the first paint is done, so it starts without a stutter. Picking a file tosses the cassette, sticks a torn strip of masking tape on it, and a marker writes the file name stroke by stroke in a hand-drawn alphabet. The compression starts the moment you press REC, even while the marker is still writing; the cassette waits for the label to be finished, then REC tips it flat and glides it through the slot in one continuous move, pushing the flap in (a solid flap with real thickness and a bevelled lip, swinging inside the slot's tunnel), while the camera drops to slot height, so the cassette visibly fits the opening on the way in and out. The cassette follows a fixed path driven by a single spring, so it never cuts through the deck. Inside, guide poles thread the tape round the head drum, the lamp warms up, the drum spins up and the tape moves from one reel to the other. A job that finishes before the cassette is in waits until the tape is inside, the flap has shut behind it and the mechanism has run for a moment, so the tape never turns back halfway. When it's done, the flap swings open first, then the cassette springs back out with a second strip showing the new size, and you click the tape to save it.
-   **Amber display:** seven-segment digits and a dot-matrix text line with the unlit segments faintly visible, a blinking `12:00` while idle, status icons, VU meters while recording, a progress meter and a self-test every time the page loads, whose lights go out in a sweep from left to right.
-   **Jog dial:** drag, scroll or use the arrow keys to pick any size between the presets, with a click per detent. An eighth of a turn or one wheel notch is one step, and fast scrolls are rate-limited so you can stop where you want.
-   **Optional sound:** key clicks, jog detents, the cassette sliding and seating, the loading mechanism, the motor, tape and marker squeaks, all synthesized with the Web Audio API.
-   **Accessible:** real buttons and links, keyboard focus outlines, a screen reader status line, and "reduced motion" turns off the animations and camera movement.
-   **Any screen size:** the deck scales to the screen with no scrolling, from a 280px-wide phone to an ultrawide monitor. It grows up to 1600px wide on big screens and is stacked on phones held upright (same 768px cutoff as the landing page). On phones held sideways the full deck fits the short screen, and the footer drops to one line. On touch screens every key, the jog dial and the FX switch have a touch area of at least 44px, even where the drawn control is smaller. The animation loop only writes a style when its value changes, so a still deck costs almost nothing.
-   **Browser support:** needs WebCodecs, which every current desktop browser has: Chrome and Edge 94+, Safari 16.4+ and Firefox 130+, on Windows, macOS and Linux. On phones it runs in Chrome on Android and in any browser on iOS 16.4+ (they all use Safari's engine). Firefox for Android has no WebCodecs yet. The deck checks this on load and says what to do if the browser can't encode video (on an iPhone or iPad, update iOS; elsewhere, try Chrome or Edge). Which input codecs work depends on the browser and the device: HEVC, for example, needs hardware support, and Firefox can't decode it on every system. Where an encoder is missing or misbehaves, squish works around it: every encoder setup is test-run on a few frames before use, so one that accepts a setup and then stalls (Safari's H.264 in its best-quality mode) is swapped for one that works. Audio falls back from AAC to Opus, or keeps the original track, and a codec that stops responding mid-job ends the job with a message instead of hanging.

## Customizing

Edit `src/config.ts`:

-   `presets`: the speed keys (`mb`, a short `note` and the `speed` printed on the key).
-   `steps`: the sizes the jog dial steps through.
-   `app`: the name and version in the footer and the link back home.

## Prerequisites

Before you begin, ensure you have the following installed:

-   [Node.js](https://nodejs.org/) (v22.18 or higher, required by the tests, which run TypeScript directly)
-   [npm](https://www.npmjs.com/) or [Yarn](https://yarnpkg.com/)

## Installation

1.  Clone the repository:

    ```bash
    git clone https://github.com/Sylvixor/S-Squish.git
    cd S-Squish
    ```

2.  Install the dependencies:

    ```bash
    npm install # or yarn install
    ```

## Development

To start the development server:

```bash
npm run dev # or yarn dev
```

This will start the Vite development server, and you can view the project in your browser.

To run the self-checks (container, planner and spring) with Node's built-in test runner:

```bash
npm test # or yarn test
```

## Build

To build the project for production:

```bash
npm run build # or yarn build
```

This will type-check the code and create an optimized build of the project in the `dist` directory.

## Deploy

To deploy the build to Cloudflare:

```bash
npx wrangler deploy
```

This will upload `dist/` to Cloudflare Workers static assets. With Cloudflare's Git integration, set the build command to `npm run build` and the deploy command to `npx wrangler deploy`. To try the deployed setup locally, headers included, run `npx wrangler dev` after a build.

## Project Structure

```
S-Squish/
├── .gitignore
├── .node-version
├── README.md
├── index.html
├── package-lock.json
├── package.json
├── public/
|   ├── _headers
|   └── favicon.svg
├── src/
│   ├── config.ts
│   ├── main.tsx
│   ├── motion.ts
│   ├── sound.ts
│   ├── spring.ts
│   ├── spring.test.ts
│   ├── useSquish.ts
|   ├── components/
|   |   ├── App.tsx
|   |   ├── Cassette.tsx
|   |   ├── Deck.tsx
|   |   ├── Defs.tsx
|   |   ├── Display.tsx
|   |   ├── Interior.tsx
|   |   ├── JogDial.tsx
|   |   ├── Post.tsx
|   |   ├── Scene.tsx
|   |   └── Tape.tsx
|   ├── ink/
|   |   ├── glyphs.ts
|   |   └── Marker.tsx
|   ├── vfd/
|   |   ├── DotMatrix.tsx
|   |   ├── font5x7.ts
|   |   └── SevenSeg.tsx
|   └── media/
|       ├── av1.ts
|       ├── client.ts
|       ├── demux.ts
|       ├── media.test.ts
|       ├── mux.ts
|       ├── plan.ts
|       ├── protocol.ts
|       └── worker.ts
├── style.css
├── tsconfig.json
└── wrangler.jsonc
```

-   `index.html`: Main HTML file (tab title, favicon, meta tags).
-   `src/`: Contains the React components and TypeScript source code.
    -   `config.ts`: Size presets, custom size steps, name, version and home link.
    -   `main.tsx`: Entry point for the React application.
    -   `motion.ts`: Whether the user asked for reduced motion.
    -   `sound.ts`: Synthesized deck sounds (Web Audio API).
    -   `spring.ts`: The damped spring every moving part follows.
    -   `spring.test.ts`: Spring self-checks.
    -   `useSquish.ts`: The tool's state machine: load, probe, pick a size, compress, save.
    -   `components/`: Contains the components.
        -   `App.tsx`: The room, the caption and the intro on load.
        -   `Cassette.tsx`: The cassette as a box with faceted rounded corners: shell, reels, labels.
        -   `Deck.tsx`: The front panel: the slot opening, keys, jog dial and FX (sound effects) switch.
        -   `Defs.tsx`: Shared SVG gradients and filters (plastic grain, tape crepe, ink bleed).
        -   `Display.tsx`: What the amber display shows in each state.
        -   `Interior.tsx`: Inside the deck: the floor plate, 3D parts built from blocks and cylinders, the head drum and tape path. The softened drawings are baked into canvases once on load, because Safari drops SVG filters on faces turned edge-on in 3D.
        -   `JogDial.tsx`: The custom size dial.
        -   `Post.tsx`: The screen-space finish: film grain, scanlines, a rolling tracking band and a vignette, with a short flare on state changes.
        -   `Scene.tsx`: The 3D world: the box, glass lid, flap and shelf, plus the animation loop that moves the camera, the cassette, the reels, the drum and the screen finish, and plays the mechanism sounds. The insides are a separate 3D scene drawn under the glass, because Safari sorts 3D faces by their centres and would otherwise draw parts over the lid at some angles. The slot's tunnel walls live there too: in the panel's scene, Chrome without a GPU split the panel along their planes and lost half of it.
        -   `Tape.tsx`: A torn strip of masking tape that lands and gets pressed down.
    -   `ink/`: The marker.
        -   `glyphs.ts`: A single-stroke capital alphabet and the handwriting layout with per-letter wobble.
        -   `Marker.tsx`: Draws the label stroke by stroke.
    -   `vfd/`: The display parts.
        -   `DotMatrix.tsx`: The dot-matrix text line.
        -   `font5x7.ts`: Its 5x7 font.
        -   `SevenSeg.tsx`: The seven-segment digits.
    -   `media/`: The compressor.
        -   `av1.ts`: Reads the AV1 sequence header to build the MP4's `av1C` box.
        -   `client.ts`: Starts the worker and talks to it.
        -   `demux.ts`: Reads MP4/MOV boxes and sample tables, only the parts it needs.
        -   `media.test.ts`: Container and planner self-checks.
        -   `mux.ts`: Writes the output MP4 (fast start, interleaved) with an `avc1`, `hvc1` or `av01` track.
        -   `plan.ts`: Turns a target size into resolution, frame rate, bitrates and the codec level string.
        -   `protocol.ts`: The messages between the page and the worker.
        -   `worker.ts`: The pipeline: decode, scale, encode, mux, size search.
-   `public/`: Static assets.
    -   `_headers`: Security and cache headers for Cloudflare: a strict content security policy (no inline scripts or styles, nothing loaded from other sites), and a year of caching for the hashed files in `assets/`.
    -   `favicon.svg`: Tab icon.
-   `style.css`: All styles: the room, the 3D box and cassette faces, the interior, keys, jog dial, display and phone layout.
-   `tsconfig.json`: TypeScript configuration file.
-   `wrangler.jsonc`: Cloudflare deployment configuration (serves `dist/`).
-   `.node-version`: The Node.js version for Cloudflare's builds.
-   `README.md`: Documentation file.

## License

S-Squish © 2026 by Sylvixor is licensed under CC BY-NC-SA 4.0.
