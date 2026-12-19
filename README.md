# Seal Hunt 🦭 vs 🐋

A two-player hide-and-chase game for iPad or laptop. One player is a chubby seal, the other is an orca hunting her under the sea ice.

## How the host and invite work
- **Only the host can start games.** Open `…/seal-hunt/?host` once on the host's device (laptop or iPad). From then on that device opens the host lobby.
- The host lobby shows a **game code** and an **📨 Send invite** button. On iPad and Mac it opens the share sheet, so you can send the link by Messages. Otherwise it copies the link.
- The player taps the link, then **Share → Add to Home Screen**. The icon remembers the code.
- When the player opens the game, it keeps looking for the host. It **lights up and chimes** as soon as the host opens the lobby, and the host's lobby chimes when the player arrives.
- "new code" makes a fresh link. The old link stops working.

## Rules (v2: Snow Fort Battle)
- A snowy island with a lake, two rivers, the sea and a fort at each base. **Splat the other player 7 times**, or have the most splats after 5:00.
- Characters: 🦭 Seal, 😈 Evil Seal, 🐻 Polar Bear. The host picks who plays what, plus bonus hearts for the other player.
- Weapons: ⚪ snowballs (always) · 🔫 Paint Blaster and 💣 Splat Cannon from crates. The cannon smashes snow walls.
- 🧱 Build mode: place snow blocks (Minecraft-style) to make forts, stairs and bridges over water. ⛏️ digs them back. Snow refills over time.
- 🐟 Fish in the lake and rivers heal you. Every 3 fish = chonkier (+1 heart).
- 🎶 **Orca Whistle** (gold crate on the lake island, or every 5 fish): 3 orcas belly-slide over the snow and hunt the other player for 20 s. They can be splatted.
- 🌊 Dive underwater to hide. Paint can't reach you there and you vanish from the radar, but watch your air.
- Seals: 💨 belly slide. Bear: 👃 sniff (shows the other player for 4 s), 🐾 swipe (hits and smashes walls).
- Radar shows crates, plus the other player for a moment whenever they shoot.

## Controls
- iPad: left thumb moves, right thumb aims, buttons for throw/fire, jump, build/fight, dig, slide/sniff, dive, orcas.
- Laptop: click to capture the mouse · WASD · Space jump · click fire (hold for the blaster) · right-click or E dig/swipe · R build/fight · Q slide/sniff · G whistle · C dive.

## Tech
Static files only (Three.js + PeerJS from CDN). The two devices connect directly (WebRTC). The free PeerJS server only introduces them. The host's device runs the rules. Host on GitHub Pages or any static host.

Local test: `python3 -m http.server 8833` then open `http://127.0.0.1:8833/?host` and, in another browser or origin, `http://localhost:8833/?join=CODE`.
