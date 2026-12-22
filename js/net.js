// Peer-to-peer link (PeerJS). The host owns a fixed room id made from the game code;
// the guest keeps knocking every few seconds until the host's room is open.
/* global Peer */
const PREFIX = 'sealhunt-v1-';
// a lasting id for this device, so a player whose iPad dropped off can get back in even if the old link looks open
const DEV = (() => { try { let d = localStorage.getItem('sh_dev'); if (!d) { d = Math.random().toString(36).slice(2, 10); localStorage.setItem('sh_dev', d); } return d; } catch (e) { return Math.random().toString(36).slice(2, 10); } })();
const OPTS = { debug: 1, config: { iceServers: [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:global.stun.twilio.com:3478' },
] } };

export function hostRoom(code, h) {
  let peer, conn = null, dead = false;
  function open() {
    peer = new Peer(PREFIX + code, OPTS);
    peer.on('open', () => h.onStatus('open'));
    peer.on('connection', c => {
      c.on('open', () => {
        // one guest at a time: a third device is told the game is full instead of kicking the player who is already in
        if (conn && conn !== c && conn.open && c.metadata?.dev !== conn.metadata?.dev) { try { c.send({ t: 'full' }); } catch (e) { /* */ } setTimeout(() => { try { c.close(); } catch (e) { /* */ } }, 400); return; }
        if (conn && conn !== c) { const old = conn; conn = null; try { old.close(); } catch (e) { /* old link */ } }
        conn = c; h.onConn(c);
      });
      c.on('data', d => { if (c === conn) h.onData(d); });
      c.on('close', () => { if (c === conn) { conn = null; h.onClose(); } });
      c.on('error', () => {});
    });
    peer.on('disconnected', () => { if (!dead) { h.onStatus('reconnecting'); setTimeout(() => !dead && peer.reconnect(), 1500); } });
    peer.on('error', e => {
      if (e.type === 'unavailable-id') { h.onStatus('taken'); setTimeout(() => { if (!dead) { peer.destroy(); open(); } }, 4000); }
      else if (e.type === 'network' || e.type === 'server-error' || e.type === 'socket-error') { h.onStatus('reconnecting'); }
      else h.onStatus('error', e);
    });
  }
  open();
  return {
    send(m) { if (conn && conn.open) conn.send(m); },
    get connected() { return !!(conn && conn.open); },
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
    peer.on('disconnected', () => { if (!dead) setTimeout(() => !dead && peer.reconnect(), 1500); });
    peer.on('error', e => {
      if (e.type === 'peer-unavailable') { h.onStatus('waiting'); schedule(); }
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
