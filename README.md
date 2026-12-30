# Memory Constellation

An Obsidian-inspired **3D & 2D constellation map** of your thoughts, events, and plans that helps turn scattered feelings into clear, actionable decisions.

- **Coordinates:** `X` = time (`-100` long past → `0` now → `+100` distant future), `Y` = impact (`-100` harmful → `+100` beneficial), `Z` = intensity (`1–10`, neutral `5` at `Z = 0`). Literal **`(0, 0, 0)`** is the **Present** origin beacon.
- **Visual language:** Compact glowing dots that expand into full orbs when hovered/selected, colored by emotion (always paired with emotion names, never stored as a `color` field), ringed by life domains (`Finance`, `Work/Study`, `Family`, `Friends`).
- **Time-based fading:** Completed `past` memories and active `present` moments stay vivid. Dropped, overdue (`waiting`), and forgotten ideas darken toward obsidian black over time.
- **First-launch AI onboarding:** On a clean start, Memory Constellation invites you to connect the AI that knows you best (**Claude**, **ChatGPT**, **Gemini**, **Custom / Ollama**, or **Instant Browser Mode**) and paste what it already knows about you to populate your graph with your approval.

> **Reflection aid only** — not therapy, crisis care, or financial advice. Entries signaling self-harm or immediate danger pause analysis immediately and surface local emergency and helpline resources.

## Test Live (GitHub Pages Static Mode)
When deployed to GitHub Pages, the app works 100% inside your browser using `localStorage` and **Instant Browser Mode** — no API key is ever sent to or stored in the browser.

This repository includes `.github/workflows/deploy-pages.yml` to automatically test, build, and deploy to GitHub Pages on every push to `main`.

## Run Locally (With Live Claude / ChatGPT / Gemini / Ollama)
1. Install dependencies:
   ```bash
   npm install
   ```
   *(On Windows PowerShell where script policy blocks `npm.ps1`, use `npm.cmd install`.)*
2. Optional: copy `.env.example` to `.env`, or connect your model right inside **AI Chat → Connect Model** (or the welcome modal). API keys stay strictly on the local Node server (`server/index.mjs`) and never enter the browser.
   - Supported providers: **Anthropic (Claude)**, **OpenAI (ChatGPT)**, **Google Gemini**, **OpenAI-compatible / Ollama**, and offline **Demo** mode (`AI_PROVIDER=demo`).
3. Start the API server (`http://127.0.0.1:8787`) and Vite web app (`http://localhost:5173`):
   ```bash
   npm run dev
   ```
   To open on a phone over your local Wi-Fi:
   ```bash
   npm run dev:lan
   ```
4. Test & build:
   ```bash
   npm test
   npm run build
   ```

## Privacy
- All thoughts, links, and reflections live in your browser's `localStorage` with **JSON Export / Import / Delete All** inside **Data**.
- **Read my map** and **Fill my map** toggles control what your connected model can see and propose.
- Explicit consent is requested before sending entries to any external cloud AI provider.
