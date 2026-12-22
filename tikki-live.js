import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";
import {
  getFirestore, doc, setDoc, addDoc, deleteDoc, updateDoc,
  onSnapshot, collection, increment, arrayUnion
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";

const API_BASE = (location.protocol === 'http:' || location.protocol === 'https:') && location.hostname.includes('vercel.app')
  ? '' : 'https://tikki-nova.vercel.app';

const firebaseConfig = {
  apiKey: "AIzaSyA6C4A2iLh7IxIZYJIL0NMr2TaCRCYLlns",
  authDomain: "tikki-87f96.firebaseapp.com",
  projectId: "tikki-87f96",
  storageBucket: "tikki-87f96.firebasestorage.app",
  messagingSenderId: "261597745927",
  appId: "1:261597745927:web:4d9fe602c90bcd90b72ba2",
  measurementId: "G-BB3RPMYRV1"
};

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

let setupStream = null;
let setupCamOn = true;
let setupMicOn = true;
let setupFacing = 'user';
let setupCoverDataUrl = '';

let agoraClient = null;
let agoraAudioTrack = null;
let agoraVideoTrack = null;
let liveHostUid = null;
let liveRoomUnsub = null;
let liveChatUnsub = null;
let liveDurationTimer = null;
let liveStartedAt = 0;
let liveIsCamOn = true;
let liveIsMicOn = true;
let liveReplyTo = null;
let _activeLiveRooms = [];
let _publicProfilesMap = {};
let _currentRoomData = null;

window.tikkiLiveCtx = {
  get hostUid() { return liveHostUid; },
  get room() { return _currentRoomData; },
  get rooms() { return _activeLiveRooms; },
  get client() { return agoraClient; },
  get audioTrack() { return agoraAudioTrack; },
  get videoTrack() { return agoraVideoTrack; },
  db, auth, API_BASE
};

function esc(s) {
  return typeof escapeHtml === 'function' ? escapeHtml(s) : String(s || '').replace(/[<>&"']/g, '');
}

function compressSmallImg(dataUrl, maxDim = 220) {
  return new Promise(resolve => {
    if (!dataUrl || !dataUrl.startsWith('data:image/') || dataUrl.length < 40000) { resolve(dataUrl || ''); return; }
    const img = new Image();
    img.onload = () => {
      try {
        const r = Math.min(maxDim / img.width, maxDim / img.height, 1);
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * r));
        c.height = Math.max(1, Math.round(img.height * r));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.72));
      } catch { resolve(''); }
    };
    img.onerror = () => resolve('');
    img.src = dataUrl;
  });
}

function loadAgoraSdk() {
  return new Promise((res, rej) => {
    if (window.AgoraRTC) { res(window.AgoraRTC); return; }
    const s = document.createElement('script');
    s.src = 'https://download.agora.io/sdk/release/AgoraRTC_N-4.24.10.js';
    s.onload = () => window.AgoraRTC ? res(window.AgoraRTC) : rej(new Error('Agora SDK load failed'));
    s.onerror = () => rej(new Error('Agora SDK internet error'));
    document.head.appendChild(s);
  });
}
loadAgoraSdk().catch(() => {});

async function fetchAgoraToken(channelName, uid, role) {
  const r = await fetch(`${API_BASE}/api/agora-token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ channelName, uid, role })
  });
  const d = await r.json();
  if (!r.ok || !d.token || !d.appId) throw new Error(d.error || 'Token server error (/api/agora-token)');
  return d;
}

/* ================= 1. LIVE SETUP SCREEN ================= */
function ensureLiveSetupOverlay() {
  let ov = document.getElementById('overlay-live-setup');
  if (ov) return ov;
  ov = document.createElement('div');
  ov.id = 'overlay-live-setup';
  ov.className = 'overlay-screen';
  ov.style.zIndex = '55';
  ov.innerHTML = `
    <div style="position:relative;flex:1;display:flex;flex-direction:column;background:#090214;overflow:hidden;">
      <video id="live-setup-video" autoplay muted playsinline style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:1;"></video>
      <div id="live-setup-cam-off" style="position:absolute;inset:0;z-index:2;display:none;flex-direction:column;align-items:center;justify-content:center;background:radial-gradient(circle,#2e0a59,#090214);">
        <div style="font-size:56px;">📷</div>
        <div style="font-size:13px;color:#d8b4fe;margin-top:6px;">Camera Off</div>
      </div>
      <div style="position:relative;z-index:5;display:flex;justify-content:space-between;align-items:center;padding:14px;">
        <button class="icon-btn" style="background:rgba(0,0,0,0.6);" onclick="closeLiveSetup()">✕</button>
        <div style="font-size:15px;font-weight:900;background:rgba(0,0,0,0.55);padding:5px 12px;border-radius:16px;">🔴 LIVE Setup</div>
        <button class="icon-btn" style="background:rgba(0,0,0,0.6);" onclick="flipSetupCamera()">🔄</button>
      </div>

      <div style="position:relative;z-index:5;margin:auto 14px 16px;background:rgba(15,5,32,0.88);border:1px solid rgba(168,85,247,0.45);border-radius:22px;padding:14px;backdrop-filter:blur(10px);">
        <div style="display:flex;gap:10px;align-items:center;margin-bottom:10px;">
          <label style="width:58px;height:58px;border-radius:14px;background:#1e0a42;border:1.5px dashed #facc15;display:flex;flex-direction:column;align-items:center;justify-content:center;cursor:pointer;overflow:hidden;flex-shrink:0;background-size:cover;background-position:center;" id="live-setup-cover-box">
            <span style="font-size:18px;" id="live-setup-cover-icon">🎨</span>
            <span style="font-size:9px;color:#fde047;font-weight:700;" id="live-setup-cover-txt">Cover</span>
            <input type="file" accept="image/*" style="display:none;" onchange="handleLiveCoverPick(event)" />
          </label>
          <div style="flex:1;">
            <input class="input-field" id="live-setup-title" style="margin-bottom:6px;padding:8px 10px;font-size:13px;" placeholder="📝 LIVE Title likhein..." />
            <select class="input-field" id="live-setup-audience" style="margin-bottom:0;padding:7px 10px;font-size:12px;">
              <option value="public">🌍 Audience: Public (All Users)</option>
              <option value="followers">👥 Audience: Followers Only</option>
            </select>
          </div>
        </div>

        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:12px;">
          <button class="t-chip active" id="setup-cam-btn" style="justify-content:center;" onclick="toggleSetupCamera()">📸 Cam On</button>
          <button class="t-chip active" style="justify-content:center;" onclick="flipSetupCamera()">🔄 Switch</button>
          <button class="t-chip active" id="setup-mic-btn" style="justify-content:center;" onclick="toggleSetupMic()">🎤 Mic On</button>
        </div>

        <button class="gold-btn" style="background:linear-gradient(90deg,#ef4444,#ec4899);color:#fff;font-size:14px;" onclick="confirmStartLive()">🔴 Start LIVE Now</button>
      </div>
    </div>`;
  document.querySelector('.app-shell')?.appendChild(ov);
  return ov;
}

async function startSetupCameraPreview() {
  const v = document.getElementById('live-setup-video');
  const off = document.getElementById('live-setup-cam-off');
  if (setupStream) { setupStream.getTracks().forEach(t => t.stop()); setupStream = null; }
  if (!setupCamOn) {
    if (v) v.style.display = 'none';
    if (off) off.style.display = 'flex';
    return;
  }
  try {
    setupStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: setupFacing }, audio: false });
    if (v) {
      v.srcObject = setupStream;
      v.style.display = 'block';
      v.style.transform = setupFacing === 'user' ? 'scaleX(-1)' : 'none';
    }
    if (off) off.style.display = 'none';
  } catch {
    if (v) v.style.display = 'none';
    if (off) off.style.display = 'flex';
    showToast('⚠️ Camera permission allow karein');
  }
}

window.openLiveSetup = function () {
  if (!auth.currentUser) { showToast('⚠️ Pehle Login karein!'); return; }
  document.querySelectorAll('video').forEach(v => { try { v.pause(); } catch {} });
  setupCamOn = true; setupMicOn = true; setupFacing = 'user'; setupCoverDataUrl = '';
  const ov = ensureLiveSetupOverlay();
  const cBox = document.getElementById('live-setup-cover-box');
  if (cBox) cBox.style.backgroundImage = '';
  const ci = document.getElementById('live-setup-cover-icon'); if (ci) ci.style.display = 'block';
  const ct = document.getElementById('live-setup-cover-txt'); if (ct) ct.style.display = 'block';
  const cb = document.getElementById('setup-cam-btn'); if (cb) { cb.textContent = '📸 Cam On'; cb.classList.add('active'); }
  const mb = document.getElementById('setup-mic-btn'); if (mb) { mb.textContent = '🎤 Mic On'; mb.classList.add('active'); }
  ov.classList.add('active');
  startSetupCameraPreview();
};

window.closeLiveSetup = function () {
  if (setupStream) { setupStream.getTracks().forEach(t => t.stop()); setupStream = null; }
  document.getElementById('overlay-live-setup')?.classList.remove('active');
};

window.toggleSetupCamera = function () {
  setupCamOn = !setupCamOn;
  const b = document.getElementById('setup-cam-btn');
  if (b) { b.textContent = setupCamOn ? '📸 Cam On' : '🚫 Cam Off'; b.classList.toggle('active', setupCamOn); }
  startSetupCameraPreview();
};

window.toggleSetupMic = function () {
  setupMicOn = !setupMicOn;
  const b = document.getElementById('setup-mic-btn');
  if (b) { b.textContent = setupMicOn ? '🎤 Mic On' : '🔇 Mic Off'; b.classList.toggle('active', setupMicOn); }
};

window.flipSetupCamera = function () {
  setupFacing = setupFacing === 'user' ? 'environment' : 'user';
  startSetupCameraPreview();
};

window.handleLiveCoverPick = function (e) {
  const f = e.target.files && e.target.files[0]; if (!f) return;
  const r = new FileReader();
  r.onload = async ev => {
    setupCoverDataUrl = await compressSmallImg(ev.target.result, 240);
    const box = document.getElementById('live-setup-cover-box');
    if (box) box.style.backgroundImage = `url('${setupCoverDataUrl}')`;
    const ci = document.getElementById('live-setup-cover-icon'); if (ci) ci.style.display = 'none';
    const ct = document.getElementById('live-setup-cover-txt'); if (ct) ct.style.display = 'none';
  };
  r.readAsDataURL(f);
};

window.confirmStartLive = async function () {
  const title = (document.getElementById('live-setup-title')?.value || '').trim() || 'Live on Tikki Nova! 🔴';
  const audience = document.getElementById('live-setup-audience')?.value || 'public';
  window.closeLiveSetup();
  await startRealAgoraHostLive({ title, audience, coverUrl: setupCoverDataUrl, camOn: setupCamOn, micOn: setupMicOn, facing: setupFacing });
};

/* ================= 2. LIVE SCREEN UI UPGRADE ================= */
function ensureLiveProHud() {
  const overlay = document.getElementById('overlay-live');
  const bg = overlay ? overlay.querySelector('.live-bg') : null;
  if (!bg) return;

  let stage = document.getElementById('agora-live-stage');
  if (!stage) {
    stage = document.createElement('div');
    stage.id = 'agora-live-stage';
    stage.style.cssText = 'position:absolute;inset:0;z-index:1;display:none;background:#090214;';
    bg.insertBefore(stage, bg.firstChild);
  }

  let statsBar = document.getElementById('live-pro-stats-bar');
  const liveTop = bg.querySelector('.live-top');
  if (liveTop && !statsBar) {
    statsBar = document.createElement('div');
    statsBar.id = 'live-pro-stats-bar';
    statsBar.style.cssText = 'display:flex;gap:5px;flex-wrap:wrap;margin-top:6px;align-items:center;';
    statsBar.innerHTML = `
      <span class="tag-live">🔴 LIVE</span>
      <span class="tag-viewers" id="live-pro-viewers">👁️ 0</span>
      <span class="tag-viewers" id="live-pro-timer">⏱️ 00:00</span>
      <span class="tag-viewers" style="color:#fde047;" id="live-pro-gifts">🎁 0</span>
      <span class="tag-viewers" style="color:#facc15;" id="live-pro-coins" onclick="closeLiveScreen();openWallet('buy')">🪙 0</span>
      <span class="tag-viewers" id="live-pro-likes">❤️ 0</span>`;
    const meta = liveTop.querySelector('.live-meta');
    if (meta) meta.style.display = 'none';
    liveTop.firstElementChild?.appendChild(statsBar);

    let titleEl = document.getElementById('live-pro-title-pill');
    if (!titleEl) {
      titleEl = document.createElement('div');
      titleEl.id = 'live-pro-title-pill';
      titleEl.style.cssText = 'margin-top:5px;font-size:11.5px;font-weight:700;color:#f3e8ff;background:rgba(0,0,0,0.45);padding:3px 9px;border-radius:10px;display:inline-block;';
      liveTop.firstElementChild?.appendChild(titleEl);
    }
  }

  // Pinned Comment Banner
  const chatBox = document.getElementById('live-chat-box');
  if (chatBox && !document.getElementById('live-pinned-banner')) {
    const pin = document.createElement('div');
    pin.id = 'live-pinned-banner';
    pin.style.cssText = 'display:none;background:linear-gradient(90deg,rgba(250,204,21,0.22),rgba(147,51,234,0.65));border:1px solid #facc15;border-radius:12px;padding:5px 10px;font-size:11.5px;margin-bottom:6px;position:relative;z-index:5;';
    chatBox.parentNode.insertBefore(pin, chatBox);
  }

  // Action Toolbar (Like, Comment, Gift, Invite Guest, PK Battle, More ...)
  const inputRow = bg.querySelector('.live-input-row');
  if (inputRow && !document.getElementById('live-pro-actions-bar')) {
    const giftBar = bg.querySelector('.gift-bar');
    if (giftBar) giftBar.style.display = 'none'; // Gift Store button se khulega

    const act = document.createElement('div');
    act.id = 'live-pro-actions-bar';
    act.style.cssText = 'display:flex;justify-content:space-between;gap:5px;margin-bottom:8px;position:relative;z-index:5;';
    act.innerHTML = `
      <button class="t-chip" style="flex:1;justify-content:center;" onclick="sendRealLiveLike()">❤️ Like</button>
      <button class="t-chip" style="flex:1;justify-content:center;" onclick="document.getElementById('live-chat-input')?.focus()">💬 Chat</button>
      <button class="t-chip active" style="flex:1;justify-content:center;border-color:#facc15;" onclick="openLiveGiftStore()">🎁 Gift</button>
      <button class="t-chip" id="btn-invite-guest" style="flex:1;justify-content:center;" onclick="openInviteGuestModal()">👥 Guest</button>
      <button class="t-chip" id="btn-pk-battle" style="flex:1;justify-content:center;" onclick="openPkChallengeModal()">⚔️ PK</button>
      <button class="t-chip" style="justify-content:center;" onclick="openLiveMoreOptions()">⋯</button>`;
    inputRow.parentNode.insertBefore(act, inputRow);

    // Replace old Send Gift button on inputRow with Send Comment
    const oldGiftBtn = inputRow.querySelector('.send-gift-btn');
    if (oldGiftBtn) oldGiftBtn.style.display = 'none';
    const inp = document.getElementById('live-chat-input');
    if (inp) inp.onkeydown = e => { if (e.key === 'Enter') window.sendLiveChat(); };
  }
}

function startLiveDurationTicker(startTime) {
  clearInterval(liveDurationTimer);
  liveStartedAt = startTime || Date.now();
  const update = () => {
    const sec = Math.max(0, Math.floor((Date.now() - liveStartedAt) / 1000));
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    const el = document.getElementById('live-pro-timer');
    if (el) el.textContent = `⏱️ ${m}:${s}`;
  };
  update();
  liveDurationTimer = setInterval(update, 1000);
}

async function stopRealAgoraLive() {
  clearInterval(liveDurationTimer);
  if (liveRoomUnsub) { try { liveRoomUnsub(); } catch {} liveRoomUnsub = null; }
  if (liveChatUnsub) { try { liveChatUnsub(); } catch {} liveChatUnsub = null; }
  try { if (agoraAudioTrack) { agoraAudioTrack.stop(); agoraAudioTrack.close(); agoraAudioTrack = null; } } catch {}
  try { if (agoraVideoTrack) { agoraVideoTrack.stop(); agoraVideoTrack.close(); agoraVideoTrack = null; } } catch {}
  try { if (agoraClient) { await agoraClient.leave(); agoraClient = null; } } catch {}

  const st = document.getElementById('agora-live-stage');
  if (st) { st.innerHTML = ''; st.style.display = 'none'; }

  const u = auth.currentUser;
  if (u && liveHostUid === u.uid && state.isSelfLive) {
    state.isSelfLive = false;
    deleteDoc(doc(db, 'liveRooms', u.uid)).catch(() => {});
    updateDoc(doc(db, 'publicProfiles', u.uid), { isLive: false }).catch(() => {});
  } else if (u && liveHostUid && liveHostUid !== u.uid) {
    updateDoc(doc(db, 'liveRooms', liveHostUid), { viewersCount: increment(-1) }).catch(() => {});
  }
  liveHostUid = null;
  _currentRoomData = null;
  liveReplyTo = null;
}

function subscribeLiveRoomMeta(hostUid) {
  if (liveRoomUnsub) { try { liveRoomUnsub(); } catch {} }
  liveRoomUnsub = onSnapshot(doc(db, 'liveRooms', hostUid), snap => {
    if (!snap.exists()) {
      if (auth.currentUser && hostUid !== auth.currentUser.uid && document.getElementById('overlay-live')?.classList.contains('active')) {
        showToast('🔴 Host ne LIVE khatam kar diya hai');
        window.closeLiveScreen();
      }
      return;
    }
    const r = snap.data();
    _currentRoomData = r;
    const vEl = document.getElementById('live-pro-viewers'); if (vEl) vEl.textContent = `👁️ ${Math.max(0, r.viewersCount || 0)}`;
    const gEl = document.getElementById('live-pro-gifts'); if (gEl) gEl.textContent = `🎁 ${r.giftCount || 0}`;
    const cEl = document.getElementById('live-pro-coins'); if (cEl) cEl.textContent = `🪙 ${(r.totalGiftCoins || 0).toLocaleString('en-IN')}`;
    const lEl = document.getElementById('live-pro-likes'); if (lEl) lEl.textContent = `❤️ ${r.likesCount || 0}`;
    const tEl = document.getElementById('live-pro-title-pill'); if (tEl) tEl.textContent = r.title || 'LIVE';

    const pin = document.getElementById('live-pinned-banner');
    if (pin) {
      if (r.pinnedComment && r.pinnedComment.text) {
        pin.style.display = 'flex';
        pin.style.justifyContent = 'space-between';
        pin.innerHTML = `<span>📌 <b>${esc(r.pinnedComment.user)}</b>: ${esc(r.pinnedComment.text)}</span>${auth.currentUser && auth.currentUser.uid === hostUid ? `<span style="cursor:pointer;color:#fca5a5;" onclick="unpinLiveComment()">✕</span>` : ''}`;
      } else {
        pin.style.display = 'none';
      }
    }
  });
}

function subscribeLiveComments(hostUid) {
  if (liveChatUnsub) { try { liveChatUnsub(); } catch {} }
  const box = document.getElementById('live-chat-box'); if (!box) return;
  const myUid = auth.currentUser ? auth.currentUser.uid : '';
  const isHost = myUid === hostUid;

  liveChatUnsub = onSnapshot(collection(db, 'liveRooms', hostUid, 'chat'), snap => {
    const rows = [];
    snap.forEach(d => rows.push({ id: d.id, ...d.data() }));
    rows.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

    const blocked = (_currentRoomData && Array.isArray(_currentRoomData.blockedUids)) ? _currentRoomData.blockedUids : [];
    const visible = rows.filter(m => !blocked.includes(m.uid));

    box.innerHTML = visible.slice(-30).map(m => {
      if (m.isGift) {
        return `<div class="chat-line gift-alert">🎁 <b>${esc(m.user)}</b> sent ${esc(m.emoji)} <b>${esc(m.giftName)}</b> (${m.cost || 0} 🪙)</div>`;
      }
      const rep = m.replyTo ? `<span style="color:#a78bfa;font-size:10.5px;">↩️ @${esc(m.replyTo)} </span>` : '';
      return `<div class="chat-line" style="cursor:pointer;" onclick="handleLiveCommentTap('${m.id}','${esc(m.uid || '')}','${esc(m.user || 'User')}','${esc(m.text || '')}',${isHost})">${rep}<span class="chat-user">${esc(m.user || 'User')}</span>${esc(m.text || '')}</div>`;
    }).join('') || '<div class="chat-line"><span class="chat-user">Tikki Nova</span>Welcome to LIVE! Say Hi 👋</div>';
    box.scrollTop = box.scrollHeight;
  });
}

window.handleLiveCommentTap = function (commentId, userUid, userHandle, text, isHost) {
  if (!isHost) {
    liveReplyTo = userHandle;
    const inp = document.getElementById('live-chat-input');
    if (inp) { inp.placeholder = `Replying to ${userHandle}...`; inp.focus(); }
    return;
  }
  document.getElementById('modal-content').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <span style="font-size:15px;font-weight:800;">💬 ${esc(userHandle)}</span>
      <button class="icon-btn" onclick="closeModal()">✕</button>
    </div>
    <div class="card-box" style="font-size:12.5px;margin-bottom:10px;">${esc(text)}</div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
      <button class="t-chip active" style="justify-content:center;padding:10px;" onclick="replyToLiveUser('${esc(userHandle)}')">↩️ Reply</button>
      <button class="t-chip" style="justify-content:center;padding:10px;border-color:#facc15;" onclick="pinLiveComment('${esc(userHandle)}','${esc(text)}')">📌 Pin Comment</button>
      <button class="t-chip" style="justify-content:center;padding:10px;border-color:#f87171;color:#fca5a5;" onclick="deleteLiveComment('${commentId}')">🗑️ Delete</button>
      <button class="t-chip" style="justify-content:center;padding:10px;" onclick="muteLiveUser('${userUid}','${esc(userHandle)}')">🔇 Mute User</button>
    </div>
    <button class="primary-btn" style="background:#ef4444;margin-top:8px;" onclick="blockLiveUser('${userUid}','${esc(userHandle)}')">🚫 Block from LIVE</button>`;
  document.getElementById('modal-backdrop').classList.add('active');
};

window.replyToLiveUser = function (userHandle) {
  closeModal();
  liveReplyTo = userHandle;
  const inp = document.getElementById('live-chat-input');
  if (inp) { inp.placeholder = `Replying to ${userHandle}...`; inp.focus(); }
};
window.pinLiveComment = async function (user, text) {
  closeModal();
  if (!liveHostUid) return;
  await updateDoc(doc(db, 'liveRooms', liveHostUid), { pinnedComment: { user, text } }).catch(() => {});
  showToast('📌 Comment Pinned!');
};
window.unpinLiveComment = async function () {
  if (!liveHostUid) return;
  await updateDoc(doc(db, 'liveRooms', liveHostUid), { pinnedComment: null }).catch(() => {});
};
window.deleteLiveComment = async function (cid) {
  closeModal();
  if (!liveHostUid || !cid) return;
  await deleteDoc(doc(db, 'liveRooms', liveHostUid, 'chat', cid)).catch(() => {});
  showToast('🗑️ Comment Deleted!');
};
window.muteLiveUser = async function (uid, handle) {
  closeModal();
  if (!liveHostUid || !uid) return;
  await updateDoc(doc(db, 'liveRooms', liveHostUid), { mutedUids: arrayUnion(uid) }).catch(() => {});
  showToast(`🔇 ${handle} muted from commenting`);
};
window.blockLiveUser = async function (uid, handle) {
  closeModal();
  if (!liveHostUid || !uid) return;
  await updateDoc(doc(db, 'liveRooms', liveHostUid), { blockedUids: arrayUnion(uid) }).catch(() => {});
  showToast(`🚫 ${handle} blocked from LIVE`);
};

async function startRealAgoraHostLive(opts) {
  const u = auth.currentUser;
  if (!u) return;
  await stopRealAgoraLive();
  ensureLiveProHud();
  document.getElementById('overlay-live').classList.add('active');

  liveHostUid = u.uid;
  state.isSelfLive = true;
  state.liveFacing = opts.facing || 'user';
  liveIsCamOn = opts.camOn !== false;
  liveIsMicOn = opts.micOn !== false;

  document.getElementById('live-host-name').textContent = state.profile.name || 'You';
  document.getElementById('live-host-handle').textContent = state.profile.handle || '@TikkiUser';
  const hAv = document.getElementById('live-host-avatar');
  if (hAv) { if (state.profile.dpUrl) { hAv.style.backgroundImage = `url('${state.profile.dpUrl}')`; hAv.textContent = ''; } else { hAv.style.backgroundImage = ''; hAv.textContent = '👤'; } }
  const fBtn = document.getElementById('live-host-follow-btn'); if (fBtn) fBtn.style.display = 'none';
  const lv = document.getElementById('live-camera-el'); if (lv) lv.style.display = 'none';
  const fb = document.getElementById('live-stage-fallback'); if (fb) fb.style.display = 'none';
  const bar = document.getElementById('live-filter-bar'); if (bar) bar.style.display = 'none';

  const stg = document.getElementById('agora-live-stage');
  if (stg) { stg.style.display = 'block'; stg.style.filter = 'none'; }

  try {
    showToast('⏳ Agora LIVE start ho raha hai...');
    const AgoraRTC = await loadAgoraSdk();
    const ch = 'tikki_live_' + u.uid.slice(0, 12);
    const nUid = Math.floor(100000 + Math.random() * 90000000);
    const tok = await fetchAgoraToken(ch, nUid, 'publisher');

    agoraClient = AgoraRTC.createClient({ mode: 'live', codec: 'vp8' });
    await agoraClient.setClientRole('host');
    await agoraClient.join(tok.appId, ch, tok.token, nUid);

    agoraAudioTrack = await AgoraRTC.createMicrophoneAudioTrack({ AEC: true, ANS: true, AGC: true });
    agoraVideoTrack = await AgoraRTC.createCameraVideoTrack({ encoderConfig: '720p_2', facingMode: state.liveFacing });

    if (!liveIsMicOn) await agoraAudioTrack.setMuted(true);
    if (!liveIsCamOn) await agoraVideoTrack.setMuted(true);

    agoraVideoTrack.play('agora-live-stage');
    await agoraClient.publish([agoraAudioTrack, agoraVideoTrack]);

    const dpSmall = await compressSmallImg(state.profile.dpUrl || '', 150);
    const now = Date.now();
    await setDoc(doc(db, 'liveRooms', u.uid), {
      hostUid: u.uid,
      hostName: state.profile.name || 'Creator',
      hostHandle: state.profile.handle || '@TikkiUser',
      hostDp: dpSmall,
      coverUrl: opts.coverUrl || dpSmall,
      title: opts.title || 'LIVE on Tikki Nova',
      audience: opts.audience || 'public',
      channelName: ch,
      active: true,
      viewersCount: 1,
      likesCount: 0,
      giftCount: 0,
      totalGiftCoins: 0,
      mutedUids: [],
      blockedUids: [],
      startedAt: now
    });
    await updateDoc(doc(db, 'publicProfiles', u.uid), { isLive: true }).catch(() => {});

    startLiveDurationTicker(now);
    subscribeLiveRoomMeta(u.uid);
    subscribeLiveComments(u.uid);
    if (typeof syncLiveBadges === 'function') syncLiveBadges();
    showToast('🔴 Aap LIVE hain! Clean Voice & Video Active');
  } catch (err) {
    alert('Go Live Error: ' + (err.message || err));
    window.closeLiveScreen();
  }
};

window.watchAgoraLive = async function (hostUid) {
  const u = auth.currentUser;
  const room = _activeLiveRooms.find(r => r.hostUid === hostUid && r.active);
  if (!u || !room) { showToast('Yeh LIVE stream khatam ho gayi hai'); return; }
  if (Array.isArray(room.blockedUids) && room.blockedUids.includes(u.uid)) {
    showToast('🚫 Aapko is LIVE se block kiya gaya hai');
    return;
  }

  document.querySelectorAll('video').forEach(v => { try { v.pause(); } catch {} });
  await stopRealAgoraLive();
  ensureLiveProHud();
  document.getElementById('overlay-live').classList.add('active');
  liveHostUid = hostUid;

  document.getElementById('live-host-name').textContent = room.hostName || 'Creator';
  document.getElementById('live-host-handle').textContent = room.hostHandle || '';
  const hAv = document.getElementById('live-host-avatar');
  if (hAv) { if (room.hostDp) { hAv.style.backgroundImage = `url('${room.hostDp}')`; hAv.textContent = ''; } else { hAv.style.backgroundImage = ''; hAv.textContent = '👤'; } }
  const fBtn = document.getElementById('live-host-follow-btn');
  if (fBtn) { fBtn.style.display = 'inline-block'; fBtn.onclick = () => toggleUserFollow(hostUid); }
  const lv = document.getElementById('live-camera-el'); if (lv) lv.style.display = 'none';
  const fb = document.getElementById('live-stage-fallback'); if (fb) fb.style.display = 'none';
  const bar = document.getElementById('live-filter-bar'); if (bar) bar.style.display = 'none';

  const stg = document.getElementById('agora-live-stage');
  if (stg) { stg.style.display = 'block'; stg.style.filter = 'none'; }

  try {
    showToast('🔴 LIVE stream join ho rahi hai...');
    const AgoraRTC = await loadAgoraSdk();
    const nUid = Math.floor(100000 + Math.random() * 90000000);
    const tok = await fetchAgoraToken(room.channelName, nUid, 'audience');

    agoraClient = AgoraRTC.createClient({ mode: 'live', codec: 'vp8' });
    await agoraClient.setClientRole('audience');
    agoraClient.on('user-published', async (ru, mt) => {
      await agoraClient.subscribe(ru, mt);
      if (mt === 'video' && ru.videoTrack) ru.videoTrack.play('agora-live-stage');
      if (mt === 'audio' && ru.audioTrack) ru.audioTrack.play();
    });
    await agoraClient.join(tok.appId, room.channelName, tok.token, nUid);

    await updateDoc(doc(db, 'liveRooms', hostUid), { viewersCount: increment(1) }).catch(() => {});
    startLiveDurationTicker(room.startedAt || Date.now());
    subscribeLiveRoomMeta(hostUid);
    subscribeLiveComments(hostUid);
    showToast('🎉 LIVE Connected!');
  } catch (err) {
    alert('Watch Live Error: ' + (err.message || err));
    window.closeLiveScreen();
  }
};

window.openLiveScreen = function (isHost) {
  if (isHost === true) { window.openLiveSetup(); return; }
  const myUid = auth.currentUser ? auth.currentUser.uid : '';
  const firstRoom = _activeLiveRooms.find(r => r.active && r.hostUid !== myUid);
  if (firstRoom) window.watchAgoraLive(firstRoom.hostUid);
  else showToast('Abhi koi LIVE nahi hai — khud + → Go Live karein!');
};

window.closeLiveScreen = async function () {
  if (typeof stopPkArenaUi === 'function') stopPkArenaUi();
  await stopRealAgoraLive();
  if (typeof syncLiveBadges === 'function') syncLiveBadges();
  document.getElementById('overlay-live')?.classList.remove('active');
};

window.sendRealLiveLike = async function () {
  if (!liveHostUid) return;
  await updateDoc(doc(db, 'liveRooms', liveHostUid), { likesCount: increment(1) }).catch(() => {});
  showToast('❤️');
};

window.sendLiveChat = async function () {
  const inp = document.getElementById('live-chat-input');
  const txt = inp ? inp.value.trim() : '';
  const u = auth.currentUser;
  if (!txt || !u || !liveHostUid) return;
  if (_currentRoomData && Array.isArray(_currentRoomData.mutedUids) && _currentRoomData.mutedUids.includes(u.uid)) {
    showToast('🔇 Host ne aapko mute kiya hua hai');
    return;
  }
  inp.value = '';
  inp.placeholder = 'Say something...';
  const payload = {
    uid: u.uid,
    user: state.profile.handle || 'User',
    text: txt,
    isGift: false,
    createdAt: Date.now()
  };
  if (liveReplyTo) { payload.replyTo = liveReplyTo; liveReplyTo = null; }
  await addDoc(collection(db, 'liveRooms', liveHostUid, 'chat'), payload).catch(() => {});
};

window.openLiveMoreOptions = function () {
  const isHost = auth.currentUser && auth.currentUser.uid === liveHostUid;
  document.getElementById('modal-content').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
      <span style="font-size:15.5px;font-weight:800;">⋯ LIVE Options</span>
      <button class="icon-btn" onclick="closeModal()">✕</button>
    </div>
    ${isHost ? `
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px;">
        <button class="t-chip ${liveIsCamOn ? 'active' : ''}" style="justify-content:center;padding:10px;" onclick="toggleLiveCamHost()">📸 ${liveIsCamOn ? 'Camera Off' : 'Camera On'}</button>
        <button class="t-chip ${liveIsMicOn ? 'active' : ''}" style="justify-content:center;padding:10px;" onclick="toggleLiveMicHost()">🎤 ${liveIsMicOn ? 'Mic Mute' : 'Mic Unmute'}</button>
        <button class="t-chip" style="justify-content:center;padding:10px;" onclick="closeModal();flipLiveCameraHost()">🔄 Switch Camera</button>
        <button class="t-chip" style="justify-content:center;padding:10px;" onclick="toggleGiftSoundMute()">🔇 Gift Sound</button>
      </div>` : `
      <button class="follow-btn" style="width:100%;padding:10px;margin-bottom:8px;background:#230c4a;" onclick="toggleGiftSoundMute()">🔇 Mute / Unmute Gift Music</button>
      <button class="follow-btn" style="width:100%;padding:10px;margin-bottom:8px;background:rgba(239,68,68,0.2);border-color:#ef4444;color:#fca5a5;" onclick="reportCloudUser && reportCloudUser('${liveHostUid}')">🚩 Report LIVE</button>`}
    <button class="primary-btn" style="background:#ef4444;" onclick="closeModal();closeLiveScreen()">${isHost ? '🔴 End LIVE' : 'Leave LIVE'}</button>`;
  document.getElementById('modal-backdrop').classList.add('active');
};

window.toggleLiveCamHost = async function () {
  if (!agoraVideoTrack) return;
  liveIsCamOn = !liveIsCamOn;
  await agoraVideoTrack.setMuted(!liveIsCamOn);
  closeModal();
  showToast(liveIsCamOn ? '📸 Camera On' : '🚫 Camera Off');
};
window.toggleLiveMicHost = async function () {
  if (!agoraAudioTrack) return;
  liveIsMicOn = !liveIsMicOn;
  await agoraAudioTrack.setMuted(!liveIsMicOn);
  closeModal();
  showToast(liveIsMicOn ? '🎤 Mic On' : '🔇 Mic Muted');
};
window.flipLiveCameraHost = async function () {
  state.liveFacing = state.liveFacing === 'user' ? 'environment' : 'user';
  if (!agoraClient || !agoraVideoTrack) return;
  try {
    const AgoraRTC = await loadAgoraSdk();
    await agoraClient.unpublish(agoraVideoTrack);
    agoraVideoTrack.stop(); agoraVideoTrack.close();
    agoraVideoTrack = await AgoraRTC.createCameraVideoTrack({ encoderConfig: '720p_2', facingMode: state.liveFacing });
    agoraVideoTrack.play('agora-live-stage');
    await agoraClient.publish(agoraVideoTrack);
    showToast(state.liveFacing === 'user' ? '🤳 Front Camera' : '📷 Back Camera');
  } catch { showToast('⚠️ Camera switch error'); }
};
window.flipLiveCamera = window.flipLiveCameraHost;

// Fallbacks before Step 4 & Step 5 load
if (!window.openLiveGiftStore) window.openLiveGiftStore = () => openVideoGiftModal();
if (!window.toggleGiftSoundMute) window.toggleGiftSoundMute = () => { window._giftSoundMuted = !window._giftSoundMuted; closeModal(); showToast(window._giftSoundMuted ? '🔇 Gift Sound Muted' : '🔊 Gift Sound On'); };
if (!window.openInviteGuestModal) window.openInviteGuestModal = () => showToast('⏳ Step 5 mein Invite Guest add hoga!');

// Live Rooms Badge in Stories Bar
function renderLiveStoriesStrip() {
  const bar = document.querySelector('#screen-home .stories-bar'); if (!bar) return;
  bar.querySelectorAll('.agora-live-item').forEach(el => el.remove());
  const myUid = auth.currentUser ? auth.currentUser.uid : '';
  _activeLiveRooms.forEach(r => {
    if (!r.active || r.hostUid === myUid || (typeof isUserBlocked === 'function' && isUserBlocked(r.hostUid))) return;
    const item = document.createElement('div');
    item.className = 'story-item agora-live-item';
    const dp = r.coverUrl || r.hostDp;
    const st = dp ? `background-image:url('${dp}');` : 'background:linear-gradient(135deg,#ef4444,#9333ea);';
    item.innerHTML = `
      <div class="story-ring" style="background:linear-gradient(135deg,#ef4444,#facc15);">
        <div class="story-avatar" style="${st}">${dp ? '' : '🔴'}</div>
        <span style="position:absolute;bottom:-3px;left:50%;transform:translateX(-50%);background:#ef4444;color:#fff;font-size:8.5px;font-weight:900;padding:1px 5px;border-radius:6px;border:1px solid #fff;">LIVE</span>
      </div>
      <div class="story-name">${esc(r.hostName || 'LIVE')}</div>`;
    item.onclick = () => window.watchAgoraLive(r.hostUid);
    const first = bar.firstElementChild;
    if (first && first.nextSibling) bar.insertBefore(item, first.nextSibling);
    else bar.appendChild(item);
  });
}

onAuthStateChanged(auth, user => {
  if (!user) { _activeLiveRooms = []; renderLiveStoriesStrip(); return; }
  onSnapshot(collection(db, 'liveRooms'), snap => {
    _activeLiveRooms = [];
    snap.forEach(d => _activeLiveRooms.push(d.data()));
    renderLiveStoriesStrip();
  });
  onSnapshot(collection(db, 'publicProfiles'), snap => {
    _publicProfilesMap = {};
    snap.forEach(d => { const x = d.data(); if (x.uid) _publicProfilesMap[x.uid] = x; });
  });
});