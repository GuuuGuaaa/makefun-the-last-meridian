# The Last Meridian

An offline, single-room escape game set inside the Aurel Observatory. Its art is an original SVG scene with CSS lighting and interaction, and its game logic uses only browser APIs and local files.

## Play

Use Node.js 22.18 or later to serve the static files:

```powershell
node serve.ts
```

Open `http://127.0.0.1:8080` in Chrome. The clock starts with your first interaction. Click a room object to inspect it; click a found object in the field kit to select it, then click the room object where you want to use it. The cabinet wheels use their arrow buttons. Enter the exit code with its on-screen keypad or your number keys; `Enter` submits, `Backspace` edits, and `Escape` closes a dialog. Keeper's notes unlock after 40 seconds of play.

The page makes no external requests. It can also be opened directly as `game/index.html`; serving it locally is recommended for consistent browser file access.

## Automated real-UI playthrough

Run:

```powershell
node test-playthrough.cjs
```

The script first runs the pure puzzle-rule checks, then launches the repository's local server and an isolated Chrome instance. It plays with real Chrome mouse clicks and key events: discovers the key, unlocks the desk, photographs the full room with the lens in inventory before chart discovery, reveals the chart, operates the three-wheel dial, studies the orbit token, and enters the transformed exit cipher. It checks wrong-code and wrong-order rejection, both physical-key and clue prerequisites, the completed escape, local-file play, the 768×480 cover layout, browser exceptions, and network requests. It does not set hidden game state, use timed screenshot modes, or change the in-game clock. Four unedited 1280×720 JPGs are captured from the live UI in `screenshots/`. Set `CHROME_PATH` if Chrome is not installed in its standard Windows location.

On a successful run, gameplay captures keep the chart concealed on the cover, show only an incomplete cabinet-dial attempt and an empty exit keypad, and clear the chart markings from the victory room. They are taken from the visible game during the normal click-through, never edited after capture.

Run the expiry regression separately:

```powershell
node test-timeout.cjs
```

This launches its own Chrome process, completes the puzzles through the accepted key-turn state, then advances virtual time only in that isolated timeout test. It captures no screenshots and checks terminal failure, ignored stale actions, blocked mouse/keyboard/hints/inventory, and restart.

## Build dossier

```powershell
$env:MAKEFUN_OUTPUT_DIR = "$PWD\verify-output"
node main.ts
```

The command copies `game/` and `screenshots/` and creates `dossier.json` in the selected output directory. The kit's `vendor/makefun-game.ts` and the repository license are left unchanged.

<details>
<summary>Playthrough checks (spoilers)</summary>

1. Find the sunburst key on the telescope shelf and use it on drawer IV.
2. Select the brass lens and use it on the celestial chart to reveal the ordered bearings **4–8–2**.
3. Set the cabinet's three wheels to **4–8–2**. It releases the orbit token and the exit key.
4. Select and study the physical token. Its clockwise loop moves the first chart bearing to the end of the order; its tick mark advances each bearing by one. The transformed sequence is **9–3–5**.
5. Enter **9–3–5**, then insert and turn the cabinet key.

</details>

## Make.fun competition
[![make.fun bounty](https://make.fun/badge/best-escape-room-game-20261221-1600.svg)](https://make.fun/bounty/best-escape-room-game-20261221-1600) [![Live rank](https://make.fun/badge/best-escape-room-game-20261221-1600/GuuuGuaaa/makefun-the-last-meridian/rank.svg)](https://make.fun/bounty/best-escape-room-game-20261221-1600) [![Live reward](https://make.fun/badge/best-escape-room-game-20261221-1600/GuuuGuaaa/makefun-the-last-meridian/reward.svg)](https://make.fun/bounty/best-escape-room-game-20261221-1600)

[Competition details](https://make.fun/bounty/best-escape-room-game-20261221-1600)

