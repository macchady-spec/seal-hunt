# Seal Hunt 🦭 vs 🐋

A two-player hide-and-chase game for iPad or laptop. One player is a chubby seal, the other is an orca hunting her under the sea ice.

## How the host and invite work
- **Only the host can start games.** Open `…/seal-hunt/?host` once on the host's device (laptop or iPad). From then on that device opens the host lobby.
- The host lobby shows a **game code** and an **📨 Send invite** button. On iPad and Mac it opens the share sheet, so you can send the link by Messages. Otherwise it copies the link.
- The player taps the link, then **Share → Add to Home Screen**. The icon remembers the code.
- When the player opens the game, it keeps looking for the host. It **lights up and chimes** as soon as the host opens the lobby, and the host's lobby chimes when the player arrives.
- "new code" makes a fresh link. The old link stops working.

## Rules (v3: Snow Fort Battle, big island)
- A big mirrored snowy island (about 3× the old one): two forts, a big lake with an island, a river with ice bridges, four half-frozen ponds, two snowy peaks each side (Splat Cannons on top), pine forests and old walls for cover. **First to 10 splats**, or the most splats after 6:00.
- Characters: 🦭 Seal, 😈 Evil Seal, 🐻 Polar Bear. The host picks who plays what, plus bonus hearts for the other player.
- Weapons: ⚪ snowballs (always) · 🔫 Paint Blaster and 💣 Splat Cannon from crates. Paint splats stay on the snow.
- 🧱 Build mode: place snow blocks for forts, stairs and bridges. ⛏️ digs them back. Snow refills over time.
- 🐟 Fish heal you; every 3 fish = chonkier (+1 heart). Hide for 6 s and hearts come back by themselves.
- **Splat streaks** (splats in a row without being splatted): 3 = 🎶 Orca Pack (whistle), 4 = 🌨️ Ice Storm (giant ice rains on the other player), 5 = 🐻🐻🐻 Polar Bear Gang (three bears charge and maul them). The gold crate on the lake island and every 5 fish also give an Orca Whistle.
- 🌊 Dive underwater to hide (watch your air). Seals: 💨 belly slide. Bear: 👃 sniff, 🐾 swipe.

## Controls
- iPad: left thumb moves (push all the way to sprint), right thumb aims, 🎯 zooms in; buttons for throw/fire, jump, build/fight, dig, slide/sniff, dive, orcas.
- Laptop: click to capture the mouse · WASD · Space jump · Shift sprint · click fire (hold for the blaster) · right-click aim · E dig/swipe · R build/fight · Q slide/sniff · G whistle · C dive.

## Tech
Static files only (Three.js + PeerJS from CDN). The two devices connect directly (WebRTC). The free PeerJS server only introduces them. The host's device runs the rules. Host on GitHub Pages or any static host.

Local test: `python3 -m http.server 8833` then open `http://127.0.0.1:8833/?host` and, in another browser or origin, `http://localhost:8833/?join=CODE`.
