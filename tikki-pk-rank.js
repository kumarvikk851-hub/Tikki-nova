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
let pkFinishedHandled = false;
let pkCountdownTimer = null;
let pkGiftSide = 'left';
let pkOpponentClient = null;
let guestAudioTrack = null;
let guestVideoTrack = null;
let guestTabMode = 'followers';

let _outgoingPk = null;
let _outgoingTimer = null;
let _outgoingUnsub = null;
let _incomingCardTimer = null;
let _incomingSeenAt = 0;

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
  } catch {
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
        <button class="gold-btn" style="background:linear-gradient(90deg,#22c55e,#16a34a);color:#fff;" onclick="respondGuestInvite('accepted','${esc(inv.hostUid)}','${esc(inv.channelName)}')">✅ Accept &amp; Join</button>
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
  clearOutgoingPkUi();
  removeIncomingLiveCard();
  const myUid = auth.currentUser?.uid;
  if (activePkId && myUid && (window.tikkiLiveCtx?.hostUid === myUid)) {
    updateDoc(doc(db, 'pkBattles', activePkId), { active: false }).catch(() => {});
  }
  await stopPkSystem();
  if (_origCloseLiveForGuest) return _origCloseLiveForGuest();
};
/* ================= 3. REAL 2-PHONE PK BATTLE (REQUEST + TIMER + DIRECT LIVE CARD) ================= */
function getRealLiveRooms(u) {
  const now = Date.now();
  return (window.tikkiLiveCtx?.rooms || []).filter(r =>
    r.active === true &&
    r.hostUid &&
    r.hostUid !== u.uid &&
    !(r.lastPing && (now - r.lastPing > 75000)) &&
    !(typeof isUserBlocked === 'function' && isUserBlocked(r.hostUid))
  );
}

function clearOutgoingPkUi() {
  clearInterval(_outgoingTimer);
  _outgoingTimer = null;
  if (_outgoingUnsub) { try { _outgoingUnsub(); } catch {} _outgoingUnsub = null; }
  document.getElementById('pk-sender-wait-pill')?.remove();
  if (_outgoingPk && _outgoingPk.targetUid) {
    const cell = document.getElementById('pk-act-' + _outgoingPk.targetUid);
    if (cell) {
      const d = cell.dataset;
      cell.innerHTML = `<button class="follow-btn" style="background:linear-gradient(90deg,#ec4899,#9333ea);" onclick="sendRealPkChallenge('${esc(d.uid)}','${esc(d.name)}','${esc(d.handle)}','${esc(d.channel)}','${esc(d.mode)}')">⚔️ Challenge</button>`;
    }
  }
  _outgoingPk = null;
}

function renderSenderWaitPill() {
  if (!_outgoingPk) return;
  const rem = Math.max(0, Math.ceil((_outgoingPk.endsAt - Date.now()) / 1000));
  const bg = document.querySelector('#overlay-live.active .live-bg');
  if (bg) {
    let pill = document.getElementById('pk-sender-wait-pill');
    if (!pill) {
      pill = document.createElement('div');
      pill.id = 'pk-sender-wait-pill';
      pill.style.cssText = 'position:relative;z-index:16;margin-top:6px;background:rgba(15,5,32,0.92);border:1.5px solid #facc15;border-radius:14px;padding:7px 10px;display:flex;align-items:center;justify-content:space-between;gap:8px;box-shadow:0 4px 16px rgba(0,0,0,0.65);';
      const liveTop = bg.querySelector('.live-top');
      if (liveTop && liveTop.firstElementChild) liveTop.firstElementChild.appendChild(pill);
    }
    pill.innerHTML = `
      <div style="font-size:11.5px;font-weight:800;color:#fff;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
        📩 Request Sent to <span style="color:#fde047;">${esc(_outgoingPk.targetHandle || _outgoingPk.targetName)}</span>
      </div>
      <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
        <span style="background:#9333ea;color:#fde047;border:1px solid #facc15;padding:2px 8px;border-radius:10px;font-size:11px;font-weight:900;">⏳ ${rem}s</span>
        <button class="follow-btn" style="padding:2px 8px;font-size:10px;background:#ef4444;border-color:#fca5a5;" onclick="cancelOutgoingPkRequest()">Cancel</button>
      </div>`;
  }

  const cell = document.getElementById('pk-act-' + _outgoingPk.targetUid);
  if (cell) {
    cell.innerHTML = `
      <div style="display:flex;align-items:center;gap:5px;">
        <span style="background:linear-gradient(90deg,#7e22ce,#9333ea);border:1px solid #facc15;color:#fff;padding:5px 9px;border-radius:12px;font-size:11px;font-weight:800;">📩 Request</span>
        <span style="background:#1e0a42;border:1px solid #a855f7;color:#fde047;padding:5px 8px;border-radius:12px;font-size:11px;font-weight:900;">⏱️ ${rem}s</span>
      </div>`;
  }

  if (rem <= 0) {
    const tUid = _outgoingPk.targetUid;
    clearOutgoingPkUi();
    updateDoc(doc(db, 'pkChallenges', tUid), { status: 'timeout' }).catch(() => {});
    showToast('⌛ PK Request time khatam ho gaya (No response)');
  }
}

window.cancelOutgoingPkRequest = async function () {
  if (!_outgoingPk) return;
  const tUid = _outgoingPk.targetUid;
  clearOutgoingPkUi();
  await updateDoc(doc(db, 'pkChallenges', tUid), { status: 'cancelled' }).catch(() => {});
  showToast('❌ PK Request cancel kar di gayi');
};

function renderPkListModal(title, subtitle, rooms, emptyMsg, pkMode) {
  document.getElementById('modal-backdrop').style.zIndex = '95';
  const rows = rooms.length ? rooms.map(r => {
    const av = r.hostDp ? `background-image:url('${r.hostDp}');` : '';
    const busy = !!r.activePkId;
    const isReq = _outgoingPk && _outgoingPk.targetUid === r.hostUid;
    const rem = isReq ? Math.max(0, Math.ceil((_outgoingPk.endsAt - Date.now()) / 1000)) : 60;

    let actHtml = `<button class="follow-btn" style="background:linear-gradient(90deg,#ec4899,#9333ea);" onclick="sendRealPkChallenge('${esc(r.hostUid)}','${esc(r.hostName || 'Creator')}','${esc(r.hostHandle || '')}','${esc(r.channelName)}','${esc(pkMode)}')">⚔️ Challenge</button>`;
    if (busy) {
      actHtml = `<span style="font-size:11px;color:#fde047;font-weight:700;">⚔️ In PK</span>`;
    } else if (isReq) {
      actHtml = `<div style="display:flex;align-items:center;gap:5px;"><span style="background:linear-gradient(90deg,#7e22ce,#9333ea);border:1px solid #facc15;color:#fff;padding:5px 9px;border-radius:12px;font-size:11px;font-weight:800;">📩 Request</span><span style="background:#1e0a42;border:1px solid #a855f7;color:#fde047;padding:5px 8px;border-radius:12px;font-size:11px;font-weight:900;">⏱️ ${rem}s</span></div>`;
    }

    return `
      <div class="viewer-row">
        <div style="display:flex;align-items:center;gap:10px;min-width:0;">
          <div class="mini-avatar" style="flex-shrink:0;${av}">${r.hostDp ? '' : '🔴'}</div>
          <div style="min-width:0;">
            <b style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(r.hostName || 'Creator')}</b>
            <div style="font-size:10.5px;color:#4ade80;">● LIVE Now • ${esc(r.hostHandle || '')}</div>
            ${r.title ? `<div style="font-size:10px;color:#d8b4fe;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(r.title)}</div>` : ''}
          </div>
        </div>
        <div id="pk-act-${esc(r.hostUid)}" data-uid="${esc(r.hostUid)}" data-name="${esc(r.hostName || 'Creator')}" data-handle="${esc(r.hostHandle || '')}" data-channel="${esc(r.channelName || '')}" data-mode="${esc(pkMode)}" style="flex-shrink:0;">
          ${actHtml}
        </div>
      </div>`;
  }).join('') : `<div style="text-align:center;padding:24px;color:#c4b5fd;font-size:12px;">${emptyMsg}</div>`;

  document.getElementById('modal-content').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <span style="font-size:16px;font-weight:900;color:var(--gold);">${title}</span>
      <button class="icon-btn" onclick="closeModal()">✕</button>
    </div>
    <div style="font-size:12px;color:#d8b4fe;margin-bottom:10px;">${subtitle}</div>
    <div style="max-height:300px;overflow-y:auto;">${rows}</div>`;
  document.getElementById('modal-backdrop').classList.add('active');
}

window.openPublicPkModal = async function () {
  const u = auth.currentUser;
  const ctx = window.tikkiLiveCtx || {};
  if (!u || ctx.hostUid !== u.uid) { showToast('⚠️ Sirf LIVE Host hi PK Battle start kar sakta hai'); return; }
  if (activePkId) { showToast('⚔️ PK Battle pehle se chal raha hai!'); return; }
  const publicRooms = getRealLiveRooms(u).filter(r => !r.audience || r.audience === 'public');
  renderPkListModal('🌍 Public LIVE PK Battle', 'Sabhi Public LIVE Creators — Challenge bhejein:', publicRooms, 'Abhi koi aur Public Creator LIVE nahi hai.', 'public');
};

window.openFollowingPkModal = async function () {
  const u = auth.currentUser;
  const ctx = window.tikkiLiveCtx || {};
  if (!u || ctx.hostUid !== u.uid) { showToast('⚠️ Sirf LIVE Host hi PK Battle start kar sakta hai'); return; }
  if (activePkId) { showToast('⚔️ PK Battle pehle se chal raha hai!'); return; }

  document.getElementById('modal-backdrop').style.zIndex = '95';
  document.getElementById('modal-content').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <span style="font-size:16px;font-weight:900;color:var(--gold);">👥 Following LIVE PK</span>
      <button class="icon-btn" onclick="closeModal()">✕</button>
    </div>
    <div style="text-align:center;padding:24px;color:#c4b5fd;font-size:12px;">Following LIVE creators check ho rahe hain...</div>`;
  document.getElementById('modal-backdrop').classList.add('active');

  try {
    const folSnap = await getDocs(query(collection(db, 'follows'), where('fromUid', '==', u.uid)));
    const followedUids = new Set();
    folSnap.forEach(d => { const x = d.data(); if (x.toUid) followedUids.add(x.toUid); });
    const followedLiveRooms = getRealLiveRooms(u).filter(r => followedUids.has(r.hostUid));
    renderPkListModal('👥 Following LIVE PK', 'Sirf wahi creators jinhe aapne Follow kiya hai aur jo abhi LIVE hain:', followedLiveRooms, 'Jinko aapne follow kiya hai unme se abhi koi LIVE nahi hai.', 'following');
  } catch {
    showToast('⚠️ Following list load error');
    closeModal();
  }
};

window.openPkChallengeModal = window.openPublicPkModal;

window.sendRealPkChallenge = async function (targetUid, targetName, targetHandle, targetChannel, pkMode = 'public') {
  const u = auth.currentUser;
  const ctx = window.tikkiLiveCtx || {};
  const myRoom = ctx.room || {};
  if (!u || !myRoom.channelName) { showToast('⚠️ Pehle apna LIVE shuru karein'); return; }

  const targetRoom = getRealLiveRooms(u).find(r => r.hostUid === targetUid);
  if (!targetRoom) { showToast('⚠️ Yeh creator abhi LIVE nahi hai'); return; }
  if (targetRoom.activePkId) { showToast('⚠️ Yeh creator abhi kisi aur PK me busy hai'); return; }
  if (_outgoingPk && _outgoingPk.targetUid === targetUid) return;

  clearOutgoingPkUi();
  const reqAt = Date.now();
  _outgoingPk = {
    targetUid,
    targetName,
    targetHandle: targetHandle || '@' + targetName,
    reqAt,
    endsAt: reqAt + 60000
  };

  renderSenderWaitPill();
  _outgoingTimer = setInterval(renderSenderWaitPill, 1000);

  try {
    const myDp = myRoom.hostDp || ((state.profile.dpUrl && state.profile.dpUrl.length < 35000) ? state.profile.dpUrl : '');
    await setDoc(doc(db, 'pkChallenges', targetUid), {
      fromUid: u.uid,
      fromName: state.profile.name || 'Host',
      fromHandle: state.profile.handle || '@Host',
      fromDp: myDp,
      fromChannel: myRoom.channelName,
      toUid: targetUid,
      toName: targetName,
      toHandle: targetHandle,
      toChannel: targetChannel,
      pkMode,
      status: 'pending',
      battleId: '',
      createdAt: reqAt
    });
    showToast(`📩 ${targetHandle || targetName} ko PK Request bhej di gayi!`);

    _outgoingUnsub = onSnapshot(doc(db, 'pkChallenges', targetUid), snap => {
      if (!snap.exists() || !_outgoingPk) return;
      const ch = snap.data();
      if (ch.fromUid !== u.uid || ch.createdAt !== reqAt) return;

      if (ch.status === 'accepted') {
        const bid = ch.battleId;
        clearOutgoingPkUi();
        closeModal();
        showToast(`✅ ${targetHandle || targetName} ne PK Accept kar li!`);
        if (bid && !activePkId) attachPkBattle(bid);
      } else if (ch.status === 'rejected' || ch.status === 'declined') {
        clearOutgoingPkUi();
        showToast(`❌ ${targetHandle || targetName} ne PK Request Reject kar di`);
      } else if (ch.status === 'cancelled' || ch.status === 'timeout') {
        clearOutgoingPkUi();
      }
    });
  } catch (err) {
    clearOutgoingPkUi();
    alert('PK Request Error: ' + (err.message || err));
  }
};

function removeIncomingLiveCard() {
  clearInterval(_incomingCardTimer);
  _incomingCardTimer = null;
  document.getElementById('pk-receiver-live-card')?.remove();
}

function showDirectLivePkCard(ch) {
  const u = auth.currentUser;
  const liveOverlay = document.getElementById('overlay-live');
  const bg = liveOverlay?.querySelector('.live-bg');
  const isLiveHost = Boolean(u && window.tikkiLiveCtx?.hostUid === u.uid && liveOverlay?.classList.contains('active') && bg);
  if (!isLiveHost || activePkId) return;
  if (ch.createdAt && _incomingSeenAt === ch.createdAt) return;
  _incomingSeenAt = ch.createdAt || Date.now();

  removeIncomingLiveCard();
  if (typeof playNovaChime === 'function') playNovaChime([523.25, 659.25, 783.99], 0.35);

  const card = document.createElement('div');
  card.id = 'pk-receiver-live-card';
  card.style.cssText = 'position:absolute;top:118px;left:12px;right:12px;z-index:90;background:linear-gradient(145deg,rgba(36,10,77,0.96),rgba(15,5,32,0.96));border:2px solid #facc15;border-radius:20px;padding:12px 14px;box-shadow:0 10px 30px rgba(0,0,0,0.8);backdrop-filter:blur(10px);';

  const dpHtml = ch.fromDp
    ? `<img src="${esc(ch.fromDp)}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;" onerror="this.style.display='none';this.nextElementSibling.style.display='flex';" /><span style="display:none;width:100%;height:100%;align-items:center;justify-content:center;">⚔️</span>`
    : `<span>⚔️</span>`;

  let secLeft = 60;
  card.innerHTML = `
    <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px;">
      <div class="mini-avatar" style="width:46px;height:46px;border:2px solid #facc15;overflow:hidden;padding:0;flex-shrink:0;">${dpHtml}</div>
      <div style="flex:1;min-width:0;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
          <span style="font-size:13px;font-weight:900;color:#fff;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(ch.fromName || 'Creator')}</span>
          <span id="pk-recv-timer-badge" style="background:#ef4444;color:#fff;font-size:11px;font-weight:900;padding:2px 8px;border-radius:10px;">⏱️ 60s</span>
        </div>
        <div style="font-size:11.5px;font-weight:800;color:#fde047;">${esc(ch.fromHandle || '@Host')}</div>
        <div style="font-size:11px;color:#e9d5ff;margin-top:2px;">⚔️ Aapko LIVE PK Battle ke liye invite kar rahe hain!</div>
      </div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
      <button class="primary-btn" style="background:#ef4444;padding:9px;font-size:12.5px;" onclick="respondPkChallenge('rejected')">❌ Reject</button>
      <button class="gold-btn" style="background:linear-gradient(90deg,#22c55e,#16a34a);color:#fff;padding:9px;font-size:12.5px;" onclick="respondPkChallenge('accepted')">✅ Accept</button>
    </div>`;
  bg.appendChild(card);

  _incomingCardTimer = setInterval(() => {
    secLeft--;
    const tb = document.getElementById('pk-recv-timer-badge');
    if (tb) tb.textContent = `⏱️ ${Math.max(0, secLeft)}s`;
    if (secLeft <= 0) removeIncomingLiveCard();
  }, 1000);
}

window.respondPkChallenge = async function (decision) {
  const u = auth.currentUser;
  removeIncomingLiveCard();
  closeModal();
  if (!u) return;
  const chSnap = await getDoc(doc(db, 'pkChallenges', u.uid)).catch(() => null);
  const ch = chSnap && chSnap.exists() ? chSnap.data() : null;

  if (decision !== 'accepted' || !ch) {
    await updateDoc(doc(db, 'pkChallenges', u.uid), { status: 'rejected' }).catch(() => {});
    showToast('❌ PK Request Rejected');
    return;
  }

  const battleId = 'pk_' + Date.now();
  const endsAt = Date.now() + 120000;
  const myDp = (window.tikkiLiveCtx?.room?.hostDp) || ((state.profile.dpUrl && state.profile.dpUrl.length < 35000) ? state.profile.dpUrl : '');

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
    rightDp: myDp,
    rightChannel: ch.toChannel,
    leftScore: 0,
    rightScore: 0,
    endsAt,
    active: true
  });

  await updateDoc(doc(db, 'pkChallenges', u.uid), { status: 'accepted', battleId }).catch(() => {});
  await updateDoc(doc(db, 'liveRooms', ch.fromUid), { activePkId: battleId }).catch(() => {});
  await updateDoc(doc(db, 'liveRooms', u.uid), { activePkId: battleId }).catch(() => {});
  attachPkBattle(battleId);
};

async function stopPkSystem() {
  clearInterval(pkCountdownTimer);
  if (activePkUnsub) { try { activePkUnsub(); } catch {} activePkUnsub = null; }
  try { if (pkOpponentClient) { await pkOpponentClient.leave(); pkOpponentClient = null; } } catch {}
  const arena = document.getElementById('real-pk-arena');
  if (arena) arena.remove();
  const st = document.getElementById('agora-live-stage');
  if (st) {
    st.style.width = '100%';
    st.style.left = '0';
    st.style.right = '0';
    st.style.top = '0';
    st.style.bottom = '0';
  }
  activePkId = null;
  pkFinishedHandled = false;
}

async function attachPkBattle(battleId) {
  if (!battleId || activePkId === battleId) return;
  await stopPkSystem();
  activePkId = battleId;
  pkFinishedHandled = false;

  const initSnap = await getDoc(doc(db, 'pkBattles', battleId)).catch(() => null);
  if (!initSnap || !initSnap.exists()) { activePkId = null; return; }
  const initPk = initSnap.data();
  if (!initPk.active) { activePkId = null; return; }

  const myHost = window.tikkiLiveCtx?.hostUid;
  const isRightSide = myHost === initPk.rightHostUid;
  pkGiftSide = isRightSide ? 'right' : 'left';

  const bg = document.querySelector('#overlay-live .live-bg');
  const liveTop = bg?.querySelector('.live-top');
  const topPx = liveTop ? Math.max(96, liveTop.offsetHeight + 12) : 115;
  const botPx = 228;

  const st = document.getElementById('agora-live-stage');
  if (st) {
    st.style.top = (topPx + 42) + 'px';
    st.style.bottom = botPx + 'px';
    st.style.height = 'auto';
    st.style.width = '50%';
    st.style.left = isRightSide ? '50%' : '0';
    st.style.right = 'auto';
  }

  const arena = document.createElement('div');
  arena.id = 'real-pk-arena';
  arena.style.cssText = `position:absolute;left:0;right:0;top:${topPx}px;bottom:${botPx}px;z-index:3;display:flex;flex-direction:column;`;
  arena.innerHTML = `
    <div style="height:42px;padding:4px 10px;background:rgba(9,2,20,0.88);border-top:1px solid #facc15;border-bottom:1px solid #facc15;box-sizing:border-box;">
      <div style="display:flex;justify-content:space-between;align-items:center;font-size:11.5px;font-weight:900;margin-bottom:3px;">
        <span style="color:#60a5fa;max-width:34%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" id="rpk-left-txt">${esc(initPk.leftName)} 🪙 0</span>
        <span style="background:#ef4444;padding:1px 9px;border-radius:12px;font-size:10.5px;">⚔️ PK • <span id="rpk-timer">02:00</span></span>
        <span style="color:#f472b6;max-width:34%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" id="rpk-right-txt">0 🪙 ${esc(initPk.rightName)}</span>
      </div>
      <div style="height:9px;border-radius:8px;overflow:hidden;display:flex;background:#1e0536;border:1px solid rgba(255,255,255,0.3);">
        <div id="rpk-left-bar" style="width:50%;background:linear-gradient(90deg,#2563eb,#60a5fa);transition:width 0.3s;"></div>
        <div id="rpk-right-bar" style="width:50%;background:linear-gradient(90deg,#ec4899,#f43f5e);transition:width 0.3s;"></div>
      </div>
    </div>
    <div style="flex:1;display:flex;position:relative;">
      <div id="rpk-left-pane" onclick="setRealPkGiftSide('left')" style="flex:1;position:relative;border-right:2px solid #facc15;display:flex;align-items:flex-end;justify-content:center;padding:8px;cursor:pointer;overflow:hidden;${isRightSide ? 'background:#1a0736;' : 'background:transparent;'}">
        ${isRightSide ? '<div id="rpk-opp-video" style="position:absolute;inset:0;z-index:1;"></div>' : ''}
        <span id="rpk-left-pill" style="position:relative;z-index:3;background:rgba(0,0,0,0.72);padding:3px 8px;border-radius:10px;font-size:10px;font-weight:800;border:1px solid #60a5fa;">${!isRightSide ? 'Left Gift ✓' : 'Tap to Gift'}</span>
      </div>
      <div style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);background:linear-gradient(135deg,#facc15,#ef4444);color:#fff;font-weight:900;font-size:12px;padding:6px 8px;border-radius:50%;border:2px solid #fff;z-index:5;pointer-events:none;">VS</div>
      <div id="rpk-right-pane" onclick="setRealPkGiftSide('right')" style="flex:1;position:relative;display:flex;align-items:flex-end;justify-content:center;padding:8px;cursor:pointer;overflow:hidden;${!isRightSide ? 'background:#1a0736;' : 'background:transparent;'}">
        ${!isRightSide ? '<div id="rpk-opp-video" style="position:absolute;inset:0;z-index:1;"></div>' : ''}
        <span id="rpk-right-pill" style="position:relative;z-index:3;background:rgba(0,0,0,0.72);padding:3px 8px;border-radius:10px;font-size:10px;font-weight:800;border:1px solid #f472b6;">${isRightSide ? 'Right Gift ✓' : 'Tap to Gift'}</span>
      </div>
    </div>`;
  bg?.appendChild(arena);

  const curUid = auth.currentUser?.uid;
  if (curUid && (curUid === initPk.leftHostUid || curUid === initPk.rightHostUid)) {
    const cBtn = document.createElement('button');
    cBtn.style.cssText = 'position:absolute;top:48px;left:50%;transform:translateX(-50%);z-index:7;background:rgba(239,68,68,0.88);color:#fff;border:1px solid #fca5a5;border-radius:14px;padding:3px 10px;font-size:10.5px;font-weight:800;cursor:pointer;';
    cBtn.textContent = '✖ Cancel PK';
    cBtn.onclick = () => window.cancelActivePkBattle();
    arena.appendChild(cBtn);
  }

  const oppChannel = isRightSide ? initPk.leftChannel : initPk.rightChannel;
  if (oppChannel && window.AgoraRTC) {
    try {
      const oppUid = Math.floor(100000 + Math.random() * 90000000);
      const tok = await fetchAgoraTok(oppChannel, oppUid, 'audience');
      pkOpponentClient = window.AgoraRTC.createClient({ mode: 'live', codec: 'vp8' });
      await pkOpponentClient.setClientRole('audience');
      pkOpponentClient.on('user-published', async (ru, mt) => {
        await pkOpponentClient.subscribe(ru, mt);
        if (mt === 'video' && ru.videoTrack) ru.videoTrack.play('rpk-opp-video');
        if (mt === 'audio' && ru.audioTrack) ru.audioTrack.play();
      });
      await pkOpponentClient.join(tok.appId, oppChannel, tok.token, tok.uid || oppUid);
    } catch {}
  }

  activePkUnsub = onSnapshot(doc(db, 'pkBattles', battleId), snap => {
    if (!snap.exists()) return;
    const pk = snap.data();
    const ls = pk.leftScore || 0, rs = pk.rightScore || 0;
    const lt = document.getElementById('rpk-left-txt'); if (lt) lt.textContent = `${esc(pk.leftName)} 🪙 ${ls}`;
    const rt = document.getElementById('rpk-right-txt'); if (rt) rt.textContent = `${rs} 🪙 ${esc(pk.rightName)}`;
    const tot = ls + rs;
    const pct = tot === 0 ? 50 : Math.max(10, Math.min(90, Math.round((ls / tot) * 100)));
    const lb = document.getElementById('rpk-left-bar'); if (lb) lb.style.width = pct + '%';
    const rb = document.getElementById('rpk-right-bar'); if (rb) rb.style.width = (100 - pct) + '%';

    if (!pk.active && !pkFinishedHandled) {
      finishRealPkBattle(pk);
      return;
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
  if (lp) lp.textContent = side === 'left' ? 'Left Gift ✓' : 'Tap to Gift';
  if (rp) rp.textContent = side === 'right' ? 'Right Gift ✓' : 'Tap to Gift';
  showToast(side === 'left' ? '🎁 Left side par Gift jayega!' : '🎁 Right side par Gift jayega!');
};

window.onTikkiLiveGiftSent = async function (coins) {
  if (!activePkId || !coins) return;
  const field = pkGiftSide === 'left' ? 'leftScore' : 'rightScore';
  await updateDoc(doc(db, 'pkBattles', activePkId), { [field]: increment(coins) }).catch(() => {});
};

window.cancelActivePkBattle = async function () {
  const u = auth.currentUser;
  if (!u || !activePkId) return;
  const bid = activePkId;
  const snap = await getDoc(doc(db, 'pkBattles', bid)).catch(() => null);
  const pk = snap && snap.exists() ? snap.data() : null;
  await updateDoc(doc(db, 'pkBattles', bid), {
    active: false,
    cancelled: true,
    cancelledByName: state.profile.name || state.profile.handle || 'Host'
  }).catch(() => {});
  if (pk) {
    updateDoc(doc(db, 'liveRooms', pk.leftHostUid), { activePkId: null }).catch(() => {});
    updateDoc(doc(db, 'liveRooms', pk.rightHostUid), { activePkId: null }).catch(() => {});
  }
};

async function finishRealPkBattle(pk) {
  if (!pk || pkFinishedHandled) return;
  pkFinishedHandled = true;
  const myUid = auth.currentUser?.uid;
  if (myUid && (myUid === pk.leftHostUid || myUid === pk.rightHostUid)) {
    updateDoc(doc(db, 'pkBattles', pk.battleId), { active: false }).catch(() => {});
    updateDoc(doc(db, 'liveRooms', myUid), { activePkId: null }).catch(() => {});
  }
  await stopPkSystem();
  if (pk.cancelled) {
    showToast(`🏳️ ${pk.cancelledByName || 'Host'} ne PK Battle cancel kar diya`);
    return;
  }
  const ls = pk.leftScore || 0, rs = pk.rightScore || 0;
  let winTitle = '🤝 PK Match Draw!', sub = `Score: ${ls} vs ${rs} 🪙`;
  if (ls > rs) { winTitle = `🏆 ${pk.leftName} WINS!`; sub = `${ls} vs ${rs} 🪙`; }
  else if (rs > ls) { winTitle = `🏆 ${pk.rightName} WINS!`; sub = `${rs} vs ${ls} 🪙`; }
  if (typeof showPkCongratsScreen === 'function') showPkCongratsScreen(winTitle, sub, false);
  else showToast(winTitle);
}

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
  } catch {
    box.innerHTML = `<div style="text-align:center;padding:20px;color:#fca5a5;font-size:12px;">Ranking load error</div>`;
  }
}

onAuthStateChanged(auth, user => {
  if (inviteUnsub) { try { inviteUnsub(); } catch {} inviteUnsub = null; }
  if (pkChallengeUnsub) { try { pkChallengeUnsub(); } catch {} pkChallengeUnsub = null; }
  clearInterval(onlineHeartbeatTimer);
  removeIncomingLiveCard();
  clearOutgoingPkUi();
  _incomingSeenAt = 0;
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
    if (!snap.exists()) { removeIncomingLiveCard(); return; }
    const ch = snap.data();
    if (ch.status === 'pending') {
      if (Math.abs(Date.now() - (ch.createdAt || 0)) < 300000) {
        showDirectLivePkCard(ch);
      }
    } else {
      removeIncomingLiveCard();
    }
  });
});