// Peer-to-peer link (PeerJS). The host owns a fixed room id made from the game code;
// the guest keeps knocking every few seconds until the host's room is open.
/* global Peer */
const PREFIX = 'sealhunt-v1-';
// a lasting id for this device, so a player whose iPad dropped off can get back in even if the old link looks open
const DEV = (() => { try { let d = localStorage.getItem('sh_dev'); if (!d) { d = Math.random().toString(36).slice(2, 10); localStorage.setItem('sh_dev', d); } return d; } catch (e) { return Math.random().toString(36).slice(2, 10); } })();
const OPTS = { debug: 0, config: { iceServers: [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:global.stun.twilio.com:3478' },
] } };

// The leader holds up to 3 friends. Each friend gets a player slot ('g', 'c', 'd'); a device that drops off
// and comes back gets its old slot again. A 5th device is told the room is full and keeps waiting.
export const GUEST_SLOTS = ['g', 'c', 'd'];
export function hostRoom(code, h) {
  let peer, dead = false;
  const conns = new Map(), slotOfDev = new Map();
  const freeSlot = dev => {
    const had = slotOfDev.get(dev);
    if (had && !conns.has(had)) return had;
    return GUEST_SLOTS.find(id => !conns.has(id)) || null;
  };
  function open() {
    peer = new Peer(PREFIX + code, OPTS);
    peer.on('open', () => h.onStatus('open'));
    peer.on('connection', c => {
      let id = null;
      c.on('open', () => {
        const dev = c.metadata?.dev || Math.random().toString(36).slice(2);
        // the same device coming back (its old link may still look open): give it its old slot
        for (const [sid, old] of conns) if (old !== c && old.metadata?.dev === dev) { conns.delete(sid); try { old.close(); } catch (e) { /* */ } id = sid; }
        if (!id) id = freeSlot(dev);
        if (!id) { try { c.send({ t: 'full' }); } catch (e) { /* */ } setTimeout(() => { try { c.close(); } catch (e) { /* */ } }, 400); return; }
        slotOfDev.set(dev, id); conns.set(id, c); h.onConn(id);
      });
      c.on('data', d => { if (id && conns.get(id) === c) h.onData(d, id); });
      c.on('close', () => { if (id && conns.get(id) === c) { conns.delete(id); h.onClose(id); } });
      c.on('error', () => {});
    });
    const me = peer; // the code below must only touch this peer, never a newer one
    peer.on('disconnected', () => { if (!dead && peer === me && !me.destroyed) { h.onStatus('reconnecting'); setTimeout(() => { if (!dead && peer === me && !me.destroyed && me.disconnected) { try { me.reconnect(); } catch (e) { /* */ } } }, 1500); } });
    peer.on('error', e => {
      if (e.type === 'unavailable-id') {
        if (peer !== me) return;
        try { me.destroy(); } catch (x) { /* */ }
        if (h.onTaken) { dead = true; h.onTaken(); return; } // rooms: someone is already leading, so join them instead
        h.onStatus('taken'); setTimeout(() => { if (!dead && peer === me) open(); }, 5000);
      }
      else if (e.type === 'network' || e.type === 'server-error' || e.type === 'socket-error') { h.onStatus('reconnecting'); }
      else h.onStatus('error', e);
    });
  }
  open();
  const put = (c, m) => { if (c && c.open) { try { c.send(m); } catch (e) { /* */ } } };
  return {
    send(m) { for (const c of conns.values()) put(c, m); },
    sendTo(id, m) { put(conns.get(id), m); },
    sendExcept(id, m) { for (const [k, c] of conns) if (k !== id) put(c, m); },
    ids() { return [...conns.keys()].filter(k => conns.get(k).open); },
    get connected() { return [...conns.values()].some(c => c.open); },
    close() { dead = true; try { peer.destroy(); } catch (e) { /* gone */ } },
  };
}

export function joinRoom(code, h) {
  let peer, conn = null, timer = null, dead = false, ready = false;
  function knock() {
    clearTimeout(timer);
    if (dead || !ready || (conn && conn.open)) return;
    const c = peer.connect(PREFIX + code, { reliable: true, serialization: 'json', metadata: { dev: DEV } });
    conn = c;
    const giveUp = setTimeout(() => { if (!c.open) { try { c.close(); } catch (e) { /* */ } schedule(); } }, 6000);
    c.on('open', () => { clearTimeout(giveUp); h.onOpen(); });
    c.on('data', d => h.onData(d));
    c.on('close', () => { clearTimeout(giveUp); if (conn === c) { conn = null; h.onClose(); schedule(); } });
    c.on('error', () => {});
  }
  function schedule(ms = 3000) { clearTimeout(timer); if (!dead) timer = setTimeout(knock, ms); }
  function open() {
    peer = new Peer(OPTS);
    peer.on('open', () => { ready = true; h.onStatus('waiting'); knock(); });
    peer.on('disconnected', () => { if (!dead) setTimeout(() => { if (!dead && !peer.destroyed && peer.disconnected) { try { peer.reconnect(); } catch (x) { /* */ } } }, 1500); });
    peer.on('error', e => {
      if (e.type === 'peer-unavailable') { if (h.onEmpty && !dead) { h.onEmpty(); return; } h.onStatus('waiting'); schedule(); }
      else if (e.type === 'network' || e.type === 'server-error' || e.type === 'socket-error') { h.onStatus('offline'); schedule(5000); }
      else { h.onStatus('error', e); schedule(5000); }
    });
  }
  open();
  return {
    send(m) { if (conn && conn.open) conn.send(m); },
    get connected() { return !!(conn && conn.open); },
    close() { dead = true; clearTimeout(timer); try { peer.destroy(); } catch (e) { /* gone */ } },
  };
}
