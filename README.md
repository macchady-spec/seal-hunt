# Seal Hunt 🦭 vs 🐋

A two-player hide-and-chase game for iPad or laptop. One player is a chubby seal, the other is an orca hunting her under the sea ice.

## How the host and invite work
- **Only the host can start games.** Open `…/seal-hunt/?host` once on the host's device (laptop or iPad). From then on that device opens the host lobby.
- The host lobby shows a **game code** and an **📨 Send invite** button. On iPad and Mac it opens the share sheet, so you can send the link by Messages. Otherwise it copies the link.
- The player taps the link, then **Share → Add to Home Screen**. The icon remembers the code.
- When the player opens the game, it keeps looking for the host. It **lights up and chimes** as soon as the host opens the lobby, and the host's lobby chimes when the player arrives.
- "new code" makes a fresh link. The old link stops working.

## Rules
- **Seal** wins by eating 25 fish or surviving 3:00. She must breathe in the light beams (breathing holes). Fish make her chonkier and a bit slower. 10 fish = **MEGA CHONK** (10 s: big, fast, and she bonks the orca).
  - 💨 Dash · 🟤 Mud cloud (blinds the orca) · 🐟 Fish slap (stuns the orca at close range)
- **Orca** wins with 3 boops (swim into her). The seal gets 3 s of shield after each boop.
  - 📡 Sonar (shows the seal for 3 s, but she hears it too) · 🫧 Bubble bomb (makes her dizzy)
- Host lobby options: who is which animal, and a seal speed boost to even things out.
- 🤖 Practice vs robot works on any device, with no host needed.

## Controls
- iPad: left thumb swims (toward where you look), right thumb looks, buttons for tricks, ⬆️⬇️ to rise/dive.
- Laptop: click to capture the mouse, WASD swim, mouse looks, Space/C up/down, click or F = main trick, Q/E = others.

## Tech
Static files only (Three.js + PeerJS from CDN). The two devices connect directly (WebRTC). The free PeerJS server only introduces them. The host's device runs the rules. Host on GitHub Pages or any static host.

Local test: `python3 -m http.server 8833` then open `http://127.0.0.1:8833/?host` and, in another browser or origin, `http://localhost:8833/?join=CODE`.
