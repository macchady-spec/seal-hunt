# Seal Hunt 🦭 vs 🐻 (2–4 players)

A two-player hide-and-chase game for iPad or laptop. One player is a chubby seal, the other is an orca hunting her under the sea ice.

## Rooms (how kids find each other)
- **Every QR code is a room.** Scan it with the Camera app and you're in that room. Seal Hunt remembers it, so next time just open the game (or the Home Screen icon).
- **Whoever opens the room first is the leader.** The leader picks the animals and presses Start. The next person to open the same room joins automatically. If the leader leaves, the other player becomes the leader.
- No links to send: the leader's screen and the waiting screen both show the room's QR code.
- **Kids can't change rooms by tapping.** Once a device is in a room, the only way to switch is to scan a different QR code. (A brand-new device with no room can make one or type a code.)
- Pinch-zoom and double-tap zoom are blocked; if a page ever gets zoomed it snaps back.
- **Up to 4 players per room**, everyone against everyone. Each player picks their own animal on their own screen; the leader presses Start once 2+ are in. A 5th device sees "already has 4 players" and waits for a free spot. Someone who joins mid-game plays from the next round. If a player leaves mid-game, the others keep playing.
- Devices from before rooms keep their old code as their room, so old invite links still work.
- On a phone held upright, the game asks you to turn it sideways (tap to skip).

## Printed QR codes (never break these)
A printed room card holds exactly this address: `https://macchady-spec.github.io/seal-hunt/?room=CODE`.
Make a card from any device in the room: leader screen → **🖨️ Print this QR code** (or `print.html?room=CODE`).
To keep every printed card working forever, future versions must:
- keep the GitHub account `macchady-spec` and the repo name `seal-hunt` with Pages on (renaming either breaks every card);
- keep reading `?room=` (and the older `?join=`) and treating it as the room code;
- keep room codes as 5 letters/numbers and keep `print.html` and the game's QR making the same address;
- never add anything to the game that sends a device to a different room unless it scans a different QR code.
Changing the networking (PeerJS id prefix, servers) is fine: the code on paper is only the room name.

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
