import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";
import {
  getFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc,
  onSnapshot, collection, query, where, limit, getDocs, increment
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

let onlineHeartbeatTimer = null;
let inviteUnsub = null;
let pkChallengeUnsub = null;
let activePkUnsub = null;
let activePkId = null;
let pkCountdownTimer = null;
let pkGiftSide = 'left';
let pkOpponentClient = null;
let guestCoHostClient = null;
let guestAudioTrack = null;
let guestVideoTrack = null;
let guestTabMode = 'followers';

function esc(s) {
  return typeof escapeHtml === 'function' ? escapeHtml(s) : String(s || '').replace(/[<>&"']/g, '');
}

async function fetchAgoraTok(channelName, uid, role) {
  const r = await fetch(`${API_BASE}/api/agora-token`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ channelName, uid, role })
  });
  const d = await r.json();
  if (!r.ok || !d.token || !d.appId) throw new Error(d.error || 'Token error');
  return d;
}

/* ================= 1. REAL ONLINE / OFFLINE STATUS HEARTBEAT ================= */
function startOnlineHeartbeat(user) {
  clearInterval(onlineHeartbeatTimer);
  if (!user) return;
  const ping = () => {
    updateDoc(doc(db, 'publicProfiles', user.uid), {
      online: true,
      lastSeen: Date.now()
    }).catch(() => {});
  };
  setTimeout(ping, 1500);
  onlineHeartbeatTimer = setInterval(ping, 30000);
  window.addEventListener('beforeunload', () => {
    updateDoc(doc(db, 'publicProfiles', user.uid), { online: false, lastSeen: Date.now() }).catch(() => {});
  });
}

function isUserOnline(uObj) {
  if (!uObj) return false;
  if (uObj.online && uObj.lastSeen && (Date.now() - uObj.lastSeen < 75000)) return true;
  return !!uObj.isLive;
}

/* ================= 2. INVITE GUEST VIDEO CALL (FOLLOWERS & FOLLOWING) ================= */
window.openInviteGuestModal = async function () {
  const u = auth.currentUser;
  const ctx = window.tikkiLiveCtx || {};
  if (!u || ctx.hostUid !== u.uid) {
    showToast('⚠️ Sirf LIVE Host hi Guest ko Invite kar sakta hai');
    return;
  }
  await renderInviteGuestList();
};

window.switchInviteTab = function (tab) {
  guestTabMode = tab;
  renderInviteGuestList();
};

async function renderInviteGuestList() {
  const u = auth.currentUser;
  if (!u) return;

  document.getElementById('modal-backdrop').style.zIndex = '95';
  document.getElementById('modal-content').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <span style="font-size:15.5px;font-weight:900;">👥 Invite Guest (Video Call)</span>
      <button class="icon-btn" onclick="closeModal()">✕</button>
    </div>
    <div class="tabs-row" style="margin:6px 0 10px;">
      <div class="tab-pill ${guestTabMode === 'followers' ? 'active' : ''}" onclick="switchInviteTab('followers')">👤 Followers</div>
      <div class="tab-pill ${guestTabMode === 'following' ? 'active' : ''}" onclick="switchInviteTab('following')">➡️ Following</div>
    </div>
    <div id="invite-guest-list-box" style="max-height:290px;overflow-y:auto;">
      <div style="text-align:center;padding:20px;color:#c4b5fd;font-size:12px;">Loading users...</div>
    </div>`;
  document.getElementById('modal-backdrop').classList.add('active');

  try {
    const folSnap = await getDocs(query(
      collection(db, 'follows'),
      where(guestTabMode === 'followers' ? 'toUid' : 'fromUid', '==', u.uid),
      limit(40)
    ));
    const uids = [];
    folSnap.forEach(d => {
      const x = d.data();
      const target = guestTabMode === 'followers' ? x.fromUid : x.toUid;
      if (target && target !== u.uid) uids.push(target);
    });

    const box = document.getElementById('invite-guest-list-box');
    if (!box) return;
    if (!uids.length) {
      box.innerHTML = `<div style="text-align:center;padding:24px;color:#c4b5fd;font-size:12px;">Abhi aapke koi ${guestTabMode === 'followers' ? 'Followers' : 'Following'} nahi hain.</div>`;
      return;
    }

    const profiles = [];
    for (const tid of uids) {
      const ps = await getDoc(doc(db, 'publicProfiles', tid)).catch(() => null);
      if (ps && ps.exists()) profiles.push(ps.data());
    }

    box.innerHTML = profiles.length ? profiles.map(p => {
      const online = isUserOnline(p);
      const av = p.dpUrl ? `background-image:url('${p.dpUrl}');` : '';
      return `
        <div class="viewer-row">
          <div style="display:flex;align-items:center;gap:10px;">
            <div class="mini-avatar" style="width:38px;height:38px;${av}">${p.dpUrl ? '' : '👤'}</div>
            <div>
              <div style="font-size:13px;font-weight:800;">${esc(p.name || 'User')}</div>
              <div style="font-size:11px;color:#c4b5fd;">${esc(p.handle || '@User')} • <span style="color:${online ? '#4ade80' : '#9ca3af'};font-weight:700;">${online ? '🟢 Online' : '⚫ Offline'}</span></div>
            </div>
          </div>
          <button class="follow-btn" style="background:linear-gradient(90deg,#9333ea,#ec4899);" onclick="sendGuestInvite('${p.uid}','${esc(p.name || p.handle)}')">📞 Invite</button>
        </div>`;
    }).join('') : '<div style="text-align:center;padding:20px;color:#c4b5fd;font-size:12px;">Koi user profile nahi mila.</div>';
  } catch (err) {
    showToast('⚠️ List load error');
  }
}

window.sendGuestInvite = async function (targetUid, targetName) {
  const u = auth.currentUser;
  const ctx = window.tikkiLiveCtx || {};
  const room = ctx.room || {};
  if (!u || !room.channelName) return;
  closeModal();
  try {
    await setDoc(doc(db, 'liveInvites', targetUid), {
      hostUid: u.uid,
      hostName: state.profile.name || 'Host',
      hostHandle: state.profile.handle || '@Host',
      hostDp: state.profile.dpUrl && state.profile.dpUrl.length < 35000 ? state.profile.dpUrl : '',
      channelName: room.channelName,
      status: 'pending',
      createdAt: Date.now()
    });
    showToast(`📩 ${targetName} ko Video LIVE Invitation bhej diya gaya!`);
  } catch (err) {
    showToast('⚠️ Invite error: ' + (err.message || err));
  }
};

function showGuestInvitePopup(inv) {
  document.getElementById('modal-backdrop').style.zIndex = '98';
  const av = inv.hostDp ? `background-image:url('${inv.hostDp}');background-size:cover;background-position:center;` : 'background:linear-gradient(135deg,#ec4899,#9333ea);';
  document.getElementById('modal-content').innerHTML = `
    <div style="text-align:center;padding:6px 0;">
      <div style="width:74px;height:74px;border-radius:50%;margin:0 auto 10px;border:3px solid #facc15;display:flex;align-items:center;justify-content:center;font-size:32px;${av}">${inv.hostDp ? '' : '🔴'}</div>
      <div style="font-size:16px;font-weight:900;color:#fff;">📞 Video LIVE Invitation</div>
      <div style="font-size:13px;color:#fde047;margin:6px 0 14px;"><b>${esc(inv.hostName)}</b> (${esc(inv.hostHandle)}) aapko apne LIVE mein Guest Video Call par bula rahe hain!</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
        <button class="primary-btn" style="background:#ef4444;" onclick="respondGuestInvite('rejected')">❌ Reject</button>
        <button class="gold-btn" style="background:linear-gradient(90deg,#22c55e,#16a34a);color:#fff;" onclick="respondGuestInvite('accepted','${esc(inv.hostUid)}','${esc(inv.channelName)}')">✅ Accept & Join</button>
      </div>
    </div>`;
  document.getElementById('modal-backdrop').classList.add('active');
}

window.respondGuestInvite = async function (decision, hostUid, channelName) {
  const u = auth.currentUser;
  closeModal();
  if (!u) return;
  await updateDoc(doc(db, 'liveInvites', u.uid), { status: decision }).catch(() => {});
  if (decision !== 'accepted' || !hostUid || !channelName) {
    showToast('❌ Invitation rejected');
    return;
  }
  await joinAsAgoraGuestCoHost(hostUid, channelName);
};

async function joinAsAgoraGuestCoHost(hostUid, channelName) {
  const u = auth.currentUser;
  if (!u || !window.AgoraRTC) { showToast('⚠️ Agora SDK ready nahi hai'); return; }
  await window.watchAgoraLive(hostUid);
  try {
    const ctx = window.tikkiLiveCtx || {};
    const client = ctx.client;
    if (!client) return;
    await client.setClientRole('host');
    guestAudioTrack = await window.AgoraRTC.createMicrophoneAudioTrack({ AEC: true, ANS: true, AGC: true });
    guestVideoTrack = await window.AgoraRTC.createCameraVideoTrack({ encoderConfig: '480p_1', facingMode: 'user' });

    const stage = document.getElementById('agora-live-stage');
    if (stage) {
      let guestBox = document.getElementById('agora-guest-cohost-box');
      if (!guestBox) {
        guestBox = document.createElement('div');
        guestBox.id = 'agora-guest-cohost-box';
        guestBox.style.cssText = 'position:absolute;right:12px;top:92px;width:120px;height:175px;border-radius:16px;overflow:hidden;border:2px solid #facc15;z-index:4;box-shadow:0 6px 20px rgba(0,0,0,0.7);background:#000;';
        stage.appendChild(guestBox);
      }
      guestVideoTrack.play('agora-guest-cohost-box');
    }
    await client.publish([guestAudioTrack, guestVideoTrack]);
    showToast('🎉 Aap Guest Co-Host ke roop mein LIVE jud gaye hain!');
  } catch (err) {
    showToast('⚠️ Guest Co-Host Error: ' + (err.message || err));
  }
}

const _origCloseLiveForGuest = window.closeLiveScreen;
window.closeLiveScreen = async function () {
  try { if (guestAudioTrack) { guestAudioTrack.stop(); guestAudioTrack.close(); guestAudioTrack = null; } } catch {}
  try { if (guestVideoTrack) { guestVideoTrack.stop(); guestVideoTrack.close(); guestVideoTrack = null; } } catch {}
  await stopPkSystem();
  if (_origCloseLiveForGuest) return _origCloseLiveForGuest();
};

/* ================= 3. REAL 2-PHONE PK BATTLE SYSTEM ================= */
window.openPkChallengeModal = async function () {
  const u = auth.currentUser;
  const ctx = window.tikkiLiveCtx || {};
  if (!u || ctx.hostUid !== u.uid) {
    showToast('⚠️ Sirf LIVE Host hi PK Battle start kar sakta hai');
    return;
  }
  if (activePkId) {
    showToast('⚔️ PK Battle pehle se chal raha hai!');
    return;
  }

  const rooms = (ctx.rooms || []).filter(r => r.active && r.hostUid !== u.uid);
  document.getElementById('modal-backdrop').style.zIndex = '95';
  const rows = rooms.length ? rooms.map(r => {
    const av = r.hostDp ? `background-image:url('${r.hostDp}');` : '';
    return `
      <div class="viewer-row">
        <div style="display:flex;align-items:center;gap:10px;">
          <div class="mini-avatar" style="${av}">${r.hostDp ? '' : '🔴'}</div>
          <div><b>${esc(r.hostName || 'Creator')}</b><div style="font-size:10.5px;color:#4ade80;">● LIVE Now • ${esc(r.hostHandle)}</div></div>
        </div>
        <button class="follow-btn" style="background:linear-gradient(90deg,#ec4899,#9333ea);" onclick="sendRealPkChallenge('${r.hostUid}','${esc(r.hostName || 'Creator')}','${esc(r.hostHandle || '')}','${esc(r.channelName)}')">⚔️ Challenge</button>
      </div>`;
  }).join('') : '<div style="text-align:center;padding:24px;color:#c4b5fd;font-size:12px;">Abhi koi doosra creator LIVE nahi hai.<br>Doosre phone par bhi LIVE aayein, phir real PK Challenge bhejein!</div>';

  document.getElementById('modal-content').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <span style="font-size:16px;font-weight:900;color:var(--gold);">⚔️ Real LIVE PK Battle</span>
      <button class="icon-btn" onclick="closeModal()">✕</button>
    </div>
    <div style="font-size:12px;color:#d8b4fe;margin-bottom:10px;">Kisi real LIVE Creator ko 2-minute PK Battle ke liye challenge karein:</div>
    ${rows}`;
  document.getElementById('modal-backdrop').classList.add('active');
};

window.sendRealPkChallenge = async function (targetUid, targetName, targetHandle, targetChannel) {
  const u = auth.currentUser;
  const ctx = window.tikkiLiveCtx || {};
  const myRoom = ctx.room || {};
  if (!u || !myRoom.channelName) return;
  closeModal();

  await setDoc(doc(db, 'pkChallenges', targetUid), {
    fromUid: u.uid,
    fromName: state.profile.name || 'Host',
    fromHandle: state.profile.handle || '@Host',
    fromDp: myRoom.hostDp || '',
    fromChannel: myRoom.channelName,
    toUid: targetUid,
    toName: targetName,
    toHandle: targetHandle,
    toChannel: targetChannel,
    status: 'pending',
    createdAt: Date.now()
  });
  showToast(`⚔️ ${targetName} ko PK Challenge bhej diya gaya!`);
};

function showIncomingPkChallenge(ch) {
  document.getElementById('modal-backdrop').style.zIndex = '98';
  document.getElementById('modal-content').innerHTML = `
    <div style="text-align:center;padding:8px 0;">
      <div style="font-size:44px;">⚔️</div>
      <div style="font-size:17px;font-weight:900;color:var(--gold);">PK Battle Challenge!</div>
      <div style="font-size:13px;color:#f3e8ff;margin:8px 0 14px;"><b>${esc(ch.fromName)}</b> (${esc(ch.fromHandle)}) aapko 2-minute LIVE PK Battle ke liye challenge kar rahe hain!</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
        <button class="primary-btn" style="background:#ef4444;" onclick="respondPkChallenge('declined')">❌ Decline</button>
        <button class="gold-btn" onclick="respondPkChallenge('accepted')">⚔️ Accept PK</button>
      </div>
    </div>`;
  document.getElementById('modal-backdrop').classList.add('active');
}

window.respondPkChallenge = async function (decision) {
  const u = auth.currentUser;
  closeModal();
  if (!u) return;
  const chSnap = await getDoc(doc(db, 'pkChallenges', u.uid)).catch(() => null);
  const ch = chSnap && chSnap.exists() ? chSnap.data() : null;
  await updateDoc(doc(db, 'pkChallenges', u.uid), { status: decision }).catch(() => {});
  if (decision !== 'accepted' || !ch) return;

  const battleId = 'pk_' + Date.now();
  const endsAt = Date.now() + 120000; // 2 Minutes PK
  await setDoc(doc(db, 'pkBattles', battleId), {
    battleId,
    leftHostUid: ch.fromUid,
    leftName: ch.fromName,
    leftHandle: ch.fromHandle,
    leftDp: ch.fromDp || '',
    leftChannel: ch.fromChannel,
    rightHostUid: u.uid,
    rightName: state.profile.name || ch.toName,
    rightHandle: state.profile.handle || ch.toHandle,
    rightDp: (window.tikkiLiveCtx?.room?.hostDp) || '',
    rightChannel: ch.toChannel,
    leftScore: 0,
    rightScore: 0,
    endsAt,
    active: true
  });
  await updateDoc(doc(db, 'liveRooms', ch.fromUid), { activePkId: battleId }).catch(() => {});
  await updateDoc(doc(db, 'liveRooms', u.uid), { activePkId: battleId }).catch(() => {});
};

async function stopPkSystem() {
  clearInterval(pkCountdownTimer);
  if (activePkUnsub) { try { activePkUnsub(); } catch {} activePkUnsub = null; }
  try { if (pkOpponentClient) { await pkOpponentClient.leave(); pkOpponentClient = null; } } catch {}
  const arena = document.getElementById('real-pk-arena');
  if (arena) arena.remove();
  const st = document.getElementById('agora-live-stage');
  if (st) { st.style.width = '100%'; st.style.left = '0'; }
  activePkId = null;
}

async function attachPkBattle(battleId) {
  if (!battleId || activePkId === battleId) return;
  await stopPkSystem();
  activePkId = battleId;
  pkGiftSide = 'left';

  const bg = document.querySelector('#overlay-live .live-bg');
  const st = document.getElementById('agora-live-stage');
  if (st) { st.style.width = '50%'; st.style.left = '0'; }

  const arena = document.createElement('div');
  arena.id = 'real-pk-arena';
  arena.style.cssText = 'position:absolute;left:0;right:0;top:88px;bottom:235px;z-index:3;display:flex;flex-direction:column;';
  arena.innerHTML = `
    <div style="padding:6px 10px;background:rgba(9,2,20,0.85);border-top:1px solid #facc15;border-bottom:1px solid #facc15;">
      <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;font-weight:900;margin-bottom:4px;">
        <span style="color:#60a5fa;" id="rpk-left-txt">🪙 0</span>
        <span style="background:#ef4444;padding:2px 10px;border-radius:12px;font-size:11px;">⚔️ PK • <span id="rpk-timer">02:00</span></span>
        <span style="color:#f472b6;" id="rpk-right-txt">0 🪙</span>
      </div>
      <div style="height:10px;border-radius:8px;overflow:hidden;display:flex;background:#1e0536;border:1px solid rgba(255,255,255,0.3);">
        <div id="rpk-left-bar" style="width:50%;background:linear-gradient(90deg,#2563eb,#60a5fa);transition:width 0.3s;"></div>
        <div id="rpk-right-bar" style="width:50%;background:linear-gradient(90deg,#ec4899,#f43f5e);transition:width 0.3s;"></div>
      </div>
    </div>
    <div style="flex:1;display:flex;position:relative;">
      <div onclick="setRealPkGiftSide('left')" style="flex:1;border-right:2px solid #facc15;display:flex;align-items:flex-end;justify-content:center;padding:8px;cursor:pointer;">
        <span id="rpk-left-pill" style="background:rgba(0,0,0,0.7);padding:3px 8px;border-radius:10px;font-size:10px;font-weight:800;border:1px solid #60a5fa;">Left Gift ✓</span>
      </div>
      <div style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);background:linear-gradient(135deg,#facc15,#ef4444);color:#fff;font-weight:900;font-size:12px;padding:6px 8px;border-radius:50%;border:2px solid #fff;z-index:5;">VS</div>
      <div id="rpk-right-video-box" onclick="setRealPkGiftSide('right')" style="flex:1;position:relative;background:#1a0736;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;padding:8px;cursor:pointer;overflow:hidden;">
        <span id="rpk-right-pill" style="position:relative;z-index:3;background:rgba(0,0,0,0.7);padding:3px 8px;border-radius:10px;font-size:10px;font-weight:800;border:1px solid rgba(255,255,255,0.4);">Right Gift</span>
      </div>
    </div>`;
  bg?.appendChild(arena);

  let oppVideoJoined = false;
  activePkUnsub = onSnapshot(doc(db, 'pkBattles', battleId), async snap => {
    if (!snap.exists()) return;
    const pk = snap.data();
    const ls = pk.leftScore || 0, rs = pk.rightScore || 0;
    const lt = document.getElementById('rpk-left-txt'); if (lt) lt.textContent = `${esc(pk.leftName)} 🪙 ${ls}`;
    const rt = document.getElementById('rpk-right-txt'); if (rt) rt.textContent = `${rs} 🪙 ${esc(pk.rightName)}`;
    const tot = ls + rs;
    const pct = tot === 0 ? 50 : Math.max(10, Math.min(90, Math.round((ls / tot) * 100)));
    const lb = document.getElementById('rpk-left-bar'); if (lb) lb.style.width = pct + '%';
    const rb = document.getElementById('rpk-right-bar'); if (rb) rb.style.width = (100 - pct) + '%';

    // Opponent camera side-by-side subscribe karein
    if (!oppVideoJoined && window.AgoraRTC) {
      oppVideoJoined = true;
      const myHost = window.tikkiLiveCtx?.hostUid;
      const oppChannel = myHost === pk.rightHostUid ? pk.leftChannel : pk.rightChannel;
      if (oppChannel) {
        try {
          const tok = await fetchAgoraTok(oppChannel, Math.floor(100000 + Math.random() * 90000000), 'audience');
          pkOpponentClient = window.AgoraRTC.createClient({ mode: 'live', codec: 'vp8' });
          await pkOpponentClient.setClientRole('audience');
          pkOpponentClient.on('user-published', async (ru, mt) => {
            await pkOpponentClient.subscribe(ru, mt);
            if (mt === 'video' && ru.videoTrack) ru.videoTrack.play('rpk-right-video-box');
            if (mt === 'audio' && ru.audioTrack) ru.audioTrack.play();
          });
          await pkOpponentClient.join(tok.appId, oppChannel, tok.token, tok.uid);
        } catch {}
      }
    }

    clearInterval(pkCountdownTimer);
    pkCountdownTimer = setInterval(() => {
      const rem = Math.max(0, Math.floor((pk.endsAt - Date.now()) / 1000));
      const m = String(Math.floor(rem / 60)).padStart(2, '0');
      const s = String(rem % 60).padStart(2, '0');
      const tEl = document.getElementById('rpk-timer');
      if (tEl) tEl.textContent = `${m}:${s}`;
      if (rem <= 0) {
        clearInterval(pkCountdownTimer);
        finishRealPkBattle(pk);
      }
    }, 1000);
  });
}

window.setRealPkGiftSide = function (side) {
  pkGiftSide = side;
  const lp = document.getElementById('rpk-left-pill');
  const rp = document.getElementById('rpk-right-pill');
  if (lp) lp.textContent = side === 'left' ? 'Left Gift ✓' : 'Left Gift';
  if (rp) rp.textContent = side === 'right' ? 'Right Gift ✓' : 'Right Gift';
};

window.onTikkiLiveGiftSent = async function (coins) {
  if (!activePkId || !coins) return;
  const field = pkGiftSide === 'left' ? 'leftScore' : 'rightScore';
  await updateDoc(doc(db, 'pkBattles', activePkId), { [field]: increment(coins) }).catch(() => {});
};

async function finishRealPkBattle(pk) {
  if (!pk || !pk.active) return;
  const ls = pk.leftScore || 0, rs = pk.rightScore || 0;
  let winTitle = '🤝 PK Match Draw!', sub = `Score: ${ls} vs ${rs} 🪙`;
  if (ls > rs) { winTitle = `🏆 ${pk.leftName} WINS!`; sub = `${ls} vs ${rs} 🪙`; }
  else if (rs > ls) { winTitle = `🏆 ${pk.rightName} WINS!`; sub = `${rs} vs ${ls} 🪙`; }

  const myUid = auth.currentUser?.uid;
  if (myUid && (myUid === pk.leftHostUid || myUid === pk.rightHostUid)) {
    updateDoc(doc(db, 'pkBattles', pk.battleId), { active: false }).catch(() => {});
    updateDoc(doc(db, 'liveRooms', myUid), { activePkId: null }).catch(() => {});
  }
  await stopPkSystem();
  if (typeof showPkCongratsScreen === 'function') showPkCongratsScreen(winTitle, sub, false);
  else showToast(winTitle);
}

// Watch activePkId on current room
setInterval(() => {
  const room = window.tikkiLiveCtx?.room;
  const isLive = document.getElementById('overlay-live')?.classList.contains('active');
  if (isLive && room && room.activePkId && activePkId !== room.activePkId) {
    attachPkBattle(room.activePkId);
  }
}, 900);

/* ================= 4. DAILY & MONTHLY RANKING LEADERBOARD ================= */
let rankPeriod = 'daily';
let rankRole = 'creators';

(function injectRankingButton() {
  const hdr = document.querySelector('#screen-home .header-actions');
  if (hdr && !document.getElementById('hdr-ranking-btn')) {
    const b = document.createElement('button');
    b.id = 'hdr-ranking-btn';
    b.className = 'icon-btn';
    b.textContent = '🏆';
    b.onclick = () => window.openRankingModal();
    hdr.insertBefore(b, hdr.firstChild);
  }
})();

window.openRankingModal = async function () {
  document.getElementById('modal-backdrop').style.zIndex = '95';
  document.getElementById('modal-content').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <span style="font-size:16px;font-weight:900;color:var(--gold);">🏆 Tikki Nova Ranking</span>
      <button class="icon-btn" onclick="closeModal()">✕</button>
    </div>
    <div class="tabs-row" style="margin:6px 0;">
      <div class="tab-pill ${rankPeriod === 'daily' ? 'active' : ''}" onclick="setRankFilter('daily',null)">📅 Daily</div>
      <div class="tab-pill ${rankPeriod === 'monthly' ? 'active' : ''}" onclick="setRankFilter('monthly',null)">🗓️ Monthly</div>
    </div>
    <div class="tabs-row" style="margin:6px 0 10px;">
      <div class="tab-pill ${rankRole === 'creators' ? 'active' : ''}" onclick="setRankFilter(null,'creators')">👑 Top Creators</div>
      <div class="tab-pill ${rankRole === 'gifters' ? 'active' : ''}" onclick="setRankFilter(null,'gifters')">🎁 Top Gifters</div>
    </div>
    <div id="ranking-list-box" style="max-height:280px;overflow-y:auto;">
      <div style="text-align:center;padding:20px;color:#c4b5fd;font-size:12px;">Loading Ranking...</div>
    </div>`;
  document.getElementById('modal-backdrop').classList.add('active');
  await loadRankingData();
};

window.setRankFilter = function (p, r) {
  if (p) rankPeriod = p;
  if (r) rankRole = r;
  window.openRankingModal();
};

async function loadRankingData() {
  const box = document.getElementById('ranking-list-box');
  if (!box) return;
  const now = new Date();
  const field = rankPeriod === 'daily' ? 'dayKey' : 'monthKey';
  const keyVal = rankPeriod === 'daily' ? now.toISOString().slice(0, 10) : now.toISOString().slice(0, 7);

  try {
    const snap = await getDocs(query(collection(db, 'giftRecords'), where(field, '==', keyVal), limit(200)));
    const map = {};
    snap.forEach(d => {
      const g = d.data();
      const uid = rankRole === 'creators' ? g.receiverUid : g.senderUid;
      if (!uid) return;
      if (!map[uid]) {
        map[uid] = {
          uid,
          name: rankRole === 'creators' ? g.receiverName : g.senderName,
          handle: rankRole === 'creators' ? g.receiverHandle : g.senderHandle,
          dp: rankRole === 'creators' ? g.receiverDp : g.senderDp,
          coins: 0
        };
      }
      map[uid].coins += Number(g.coins || 0);
    });

    const list = Object.values(map).sort((a, b) => b.coins - a.coins).slice(0, 20);
    if (!list.length) {
      box.innerHTML = `<div style="text-align:center;padding:24px;color:#c4b5fd;font-size:12px;">Is ${rankPeriod === 'daily' ? 'din' : 'mahine'} abhi koi Gift record nahi hai.</div>`;
      return;
    }

    box.innerHTML = list.map((item, i) => {
      const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `#${i + 1}`;
      const av = item.dp ? `background-image:url('${item.dp}');` : '';
      return `
        <div class="viewer-row" style="cursor:pointer;" onclick="closeModal();openUserPublicProfile('${esc(item.uid)}')">
          <div style="display:flex;align-items:center;gap:10px;">
            <span style="font-size:16px;font-weight:900;width:28px;text-align:center;">${medal}</span>
            <div class="mini-avatar" style="${av}">${item.dp ? '' : '👤'}</div>
            <div>
              <div style="font-size:13px;font-weight:800;">${esc(item.name || 'User')}</div>
              <div style="font-size:11px;color:#c4b5fd;">${esc(item.handle || '@User')}</div>
            </div>
          </div>
          <span style="color:var(--gold);font-weight:900;font-size:13px;">🪙 ${item.coins.toLocaleString('en-IN')}</span>
        </div>`;
    }).join('');
  } catch (err) {
    box.innerHTML = `<div style="text-align:center;padding:20px;color:#fca5a5;font-size:12px;">Ranking load error</div>`;
  }
}

/* ================= REALTIME INVITE & PK LISTENERS ================= */
onAuthStateChanged(auth, user => {
  if (inviteUnsub) { try { inviteUnsub(); } catch {} inviteUnsub = null; }
  if (pkChallengeUnsub) { try { pkChallengeUnsub(); } catch {} pkChallengeUnsub = null; }
  clearInterval(onlineHeartbeatTimer);
  if (!user) return;

  startOnlineHeartbeat(user);

  inviteUnsub = onSnapshot(doc(db, 'liveInvites', user.uid), snap => {
    if (!snap.exists()) return;
    const inv = snap.data();
    if (inv.status === 'pending' && (Date.now() - (inv.createdAt || 0) < 60000)) {
      showGuestInvitePopup(inv);
    }
  });

  pkChallengeUnsub = onSnapshot(doc(db, 'pkChallenges', user.uid), snap => {
    if (!snap.exists()) return;
    const ch = snap.data();
    if (ch.status === 'pending' && (Date.now() - (ch.createdAt || 0) < 60000)) {
      showIncomingPkChallenge(ch);
    }
  });
});