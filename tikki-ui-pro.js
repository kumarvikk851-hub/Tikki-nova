import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";
import {
  getFirestore, doc, getDoc, getDocs, addDoc, updateDoc, deleteDoc, setDoc,
  onSnapshot, collection, query, where, arrayUnion, arrayRemove, increment
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";

const CLD_CLOUD = 'zz0xbt8b';
const CLD_PRESET = 'tikki_nova';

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

function esc(s) {
  return typeof escapeHtml === 'function' ? escapeHtml(s) : String(s || '').replace(/[<>&"']/g, '');
}

let savedIds = [];
let hiddenIds = [];
let mutedChats = [];
let inboxFilterTab = 'all';
let inboxSearchTerm = '';
let userSettings = {
  privateAccount: false, whoMsg: 'mutual', whoStory: 'all',
  notifLikes: true, notifComments: true, notifFollows: true, notifLive: true
};

try { savedIds = JSON.parse(localStorage.getItem('tn_saved_ids') || '[]'); } catch {}
try { hiddenIds = JSON.parse(localStorage.getItem('tn_hidden_ids') || '[]'); } catch {}
try { mutedChats = JSON.parse(localStorage.getItem('tn_muted_chats') || '[]'); } catch {}
try { userSettings = { ...userSettings, ...JSON.parse(localStorage.getItem('tn_user_settings') || '{}') }; } catch {}

function savePref(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }

async function uploadMediaCld(fileOrBlob) {
  const fd = new FormData();
  fd.append('file', fileOrBlob);
  fd.append('upload_preset', CLD_PRESET);
  const r = await fetch(`https://api.cloudinary.com/v1_1/${CLD_CLOUD}/auto/upload`, { method: 'POST', body: fd });
  const d = await r.json();
  if (!r.ok || !d.secure_url) throw new Error('Upload failed');
  return d.secure_url;
}

function pauseAllFeedVideos() {
  const rv = document.getElementById('reels-user-video');
  if (rv && !rv.paused) try { rv.pause(); } catch {}
  document.querySelectorAll('#reels-snap-feed video, #home-cloud-feed video').forEach(v => { try { v.pause(); } catch {} });
}

/* ================= LIVE DP TRACKER (REALTIME) ================= */
let _liveRoomsMap = {};

function isRoomActuallyLive(r) {
  if (!r || !r.active || !r.hostUid) return false;
  if (r.lastPing && (Date.now() - r.lastPing > 75000)) return false;
  return true;
}

function getLiveRoomForUid(uid) {
  if (!uid) return null;
  const r = _liveRoomsMap[uid];
  return isRoomActuallyLive(r) ? r : null;
}

function refreshLiveDpIndicators() {
  document.querySelectorAll('#reels-snap-feed .full-post-slide, #overlay-profile-posts .full-post-slide').forEach(sl => {
    const uid = sl.dataset.uid || '';
    const r = getLiveRoomForUid(uid);
    const wrap = sl.querySelector('.reels-avatar-live-wrap');
    const circ = sl.querySelector('.reels-avatar-circle');
    const tag = sl.querySelector('.reels-live-tag');
    const watch = sl.querySelector('.reels-watching-line');
    if (circ) circ.classList.toggle('live-dp-ring', !!r);
    if (tag) tag.style.display = r ? 'inline-block' : 'none';
    if (watch) {
      watch.style.display = r ? 'flex' : 'none';
      if (r) watch.innerHTML = `<span>👁️ ${Math.max(1, r.viewersCount || 1)} watching</span><span style="color:#ef4444;font-size:10px;">●</span><span style="font-weight:800;">LIVE</span>`;
    }
    if (wrap) {
      wrap.onclick = e => {
        e.stopPropagation();
        if (r && typeof window.watchAgoraLive === 'function') window.watchAgoraLive(uid);
        else if (uid) window.openUserPublicProfile(uid);
      };
    }
  });

  document.querySelectorAll('#home-cloud-feed .cloud-home-card').forEach(card => {
    const uid = card.dataset.uid || '';
    const r = getLiveRoomForUid(uid);
    const av = card.querySelector('.creator-row .mini-avatar');
    const badge = card.querySelector('.home-dp-live-tag');
    if (av) av.classList.toggle('live-dp-ring', !!r);
    if (badge) badge.style.display = r ? 'inline-block' : 'none';
  });

  const upOv = document.getElementById('overlay-user-profile');
  if (upOv && upOv.classList.contains('active') && upOv.dataset.uid) {
    const r = getLiveRoomForUid(upOv.dataset.uid);
    const dp = upOv.querySelector('#up-dp-circle');
    const badge = upOv.querySelector('#up-live-pill');
    if (dp) dp.classList.toggle('live-dp-ring', !!r);
    if (badge) badge.style.display = r ? 'inline-block' : 'none';
  }

  if (document.getElementById('screen-inbox')?.classList.contains('active')) window.renderDMUsers();
  if (document.getElementById('overlay-follow-list')?.classList.contains('active') && window._refreshFollowListView) {
    window._refreshFollowListView();
  }
}

/* ================= INBOX UNREAD MESSAGE COUNTER ================= */
function getReadMapKey() {
  const uid = auth.currentUser ? auth.currentUser.uid : 'guest';
  return 'tn_dm_read_map_' + uid;
}
function getDmReadMap() {
  try { return JSON.parse(localStorage.getItem(getReadMapKey()) || '{}'); } catch { return {}; }
}
function saveDmReadMap(m) {
  try { localStorage.setItem(getReadMapKey(), JSON.stringify(m)); } catch {}
}
function getUnreadCountForUser(u) {
  if (!u || !Array.isArray(u.messages) || !u.messages.length) return 0;
  const map = getDmReadMap();
  const lastRead = Number(map[u.id] || 0);
  return u.messages.filter(m => m.from === 'them' && (m.createdAt || 0) > lastRead).length;
}
function getTotalInboxUnread() {
  return (state.usersList || [])
    .filter(u => !(state.blockedUsers || []).includes(u.id))
    .reduce((sum, u) => sum + getUnreadCountForUser(u), 0);
}
window.markPeerChatRead = function (peerUid) {
  if (!peerUid) return;
  const map = getDmReadMap();
  map[peerUid] = Date.now();
  saveDmReadMap(map);
  window.updateInboxUnreadBadge();
};
window.updateInboxUnreadBadge = function () {
  const total = getTotalInboxUnread();
  const nav = document.getElementById('notif-badge-nav');
  if (nav) {
    nav.textContent = total;
    nav.classList.toggle('hidden', total === 0);
  }
};
window.updateNotifBadge = function () {
  const unread = (state.notifications || []).filter(n => n.unread).length;
  const hdr = document.getElementById('notif-badge-hdr');
  if (hdr) { hdr.textContent = unread; hdr.classList.toggle('hidden', unread === 0); }
  const bCnt = document.getElementById('bell-unread-hdr');
  if (bCnt) bCnt.textContent = unread;
  window.updateInboxUnreadBadge();
};
/* ================= 1. SAVE / SHARE / THREE DOT ================= */
window.toggleSaveCloudPost = async function (docId) {
  const p = (window._allCloudPosts || []).find(x => x.docId === docId || String(x.id) === String(docId));
  if (!p) return;
  const key = p.docId || String(p.id);
  const idx = savedIds.indexOf(key);
  const adding = idx < 0;
  if (adding) { savedIds.push(key); showToast('🔖 Saved to Profile!'); }
  else { savedIds.splice(idx, 1); showToast('Removed from Saved'); }
  savePref('tn_saved_ids', savedIds);
  syncSavedProfileUI();
  if (p.docId) {
    p.saves = Math.max(0, (p.saves || 0) + (adding ? 1 : -1));
    updateDoc(doc(db, 'posts', p.docId), { saves: increment(adding ? 1 : -1) }).catch(() => {});
  }
  document.querySelectorAll(`[data-save-key="${key}"]`).forEach(el => {
    const ic = el.querySelector('.save-ic');
    const lbl = el.querySelector('.save-lbl');
    if (ic) ic.textContent = adding ? '🔖' : '📑';
    if (lbl) { lbl.textContent = adding ? 'Saved' : 'Save'; lbl.style.color = adding ? 'var(--gold)' : '#fff'; }
  });
};

function syncSavedProfileUI() {
  const savedPosts = (window._allCloudPosts || []).filter(p => savedIds.includes(p.docId || String(p.id)));
  const cnt = document.getElementById('saved-count-stat');
  if (cnt) cnt.textContent = String(savedPosts.length);
  const list = document.getElementById('saved-videos-list');
  if (list) {
    list.innerHTML = savedPosts.length
      ? savedPosts.map(p => `<div style="padding:6px 0;border-bottom:1px solid rgba(168,85,247,0.15);cursor:pointer;" onclick="openHomeFullScreenFeed('${p.id}')">🔖 <b>${esc(p.authorHandle || '@Creator')}</b> — ${esc(p.caption || 'Post')}</div>`).join('')
      : 'Abhi koi post/video save nahi hai.';
  }
}

window.openCloudPostShare = function (docId) {
  const p = (window._allCloudPosts || []).find(x => x.docId === docId || String(x.id) === String(docId));
  if (p && p.docId) {
    p.shares = (p.shares || 0) + 1;
    updateDoc(doc(db, 'posts', p.docId), { shares: increment(1) }).catch(() => {});
  }
  window.openShareSheet();
};

window.openPostThreeDotMenu = function (docId, isReel) {
  const p = (window._allCloudPosts || []).find(x => x.docId === docId || String(x.id) === String(docId));
  if (!p) return;
  const key = p.docId || String(p.id);
  const isSaved = savedIds.includes(key);
  document.getElementById('modal-backdrop').style.zIndex = '95';
  document.getElementById('modal-content').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <span style="font-size:15px;font-weight:800;">⋯ ${isReel ? 'Reel Options' : 'Post Options'}</span>
      <button class="icon-btn" onclick="closeModal()">✕</button>
    </div>
    <button class="follow-btn" style="width:100%;padding:11px;font-size:13px;background:#230c4a;margin-bottom:8px;" onclick="toggleSaveCloudPost('${key}');closeModal()">${isSaved ? '✓ Saved (Remove)' : (isReel ? '🔖 Save Reel' : '🔖 Save Post')}</button>
    <button class="follow-btn" style="width:100%;padding:11px;font-size:13px;background:#230c4a;margin-bottom:8px;" onclick="closeModal();openCloudPostShare('${key}')">↗️ Share ${isReel ? 'Reel' : 'Post'}</button>
    <button class="follow-btn" style="width:100%;padding:11px;font-size:13px;background:#230c4a;margin-bottom:8px;" onclick="copyText('https://tikki-nova.vercel.app/?post=${key}','🔗 Link Copied!');closeModal()">🔗 Copy Link</button>
    <button class="follow-btn" style="width:100%;padding:11px;font-size:13px;background:#230c4a;margin-bottom:8px;" onclick="markNotInterested('${key}')">🙈 Not Interested</button>
    <button class="follow-btn" style="width:100%;padding:11px;font-size:13px;background:rgba(239,68,68,0.2);border-color:#ef4444;color:#fca5a5;" onclick="reportPostToCloud('${key}')">🚩 Report ${isReel ? 'Reel' : 'Post'}</button>`;
  document.getElementById('modal-backdrop').classList.add('active');
};

window.markNotInterested = function (key) {
  if (!hiddenIds.includes(key)) hiddenIds.push(key);
  savePref('tn_hidden_ids', hiddenIds);
  closeModal();
  if (typeof window.renderCloudHomeAndReels === 'function') window.renderCloudHomeAndReels();
  showToast('🙈 Ab yeh post aapko nahi dikhega');
};

window.reportPostToCloud = async function (key) {
  const myUid = auth.currentUser ? auth.currentUser.uid : '';
  await addDoc(collection(db, 'reports'), { postKey: key, byUid: myUid, reason: 'Post/Reel Report', createdAt: Date.now() }).catch(() => {});
  closeModal();
  showToast('🚩 Report submit ho gayi hai!');
};

/* ================= 2. COMMENTS WITH LIKE & REPLY ================= */
let _proCommUnsub = null;
let _proReplyTarget = null;

window.openCloudPostComments = function (docId) {
  const p = (window._allCloudPosts || []).find(x => x.docId === docId || String(x.id) === String(docId));
  if (!p || !p.docId) return;
  _proReplyTarget = null;
  if (_proCommUnsub) { try { _proCommUnsub(); } catch {} _proCommUnsub = null; }
  document.getElementById('modal-backdrop').style.zIndex = '95';
  document.getElementById('modal-content').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
      <span style="font-size:15px;font-weight:800;">💬 Comments</span>
      <button class="icon-btn" onclick="closeProComments()">✕</button>
    </div>
    <div id="pro-comm-list" style="max-height:250px;overflow-y:auto;margin-bottom:8px;">Loading...</div>
    <div id="pro-reply-bar" style="display:none;background:#230c4a;padding:5px 10px;border-radius:10px;font-size:11px;color:#fde047;margin-bottom:6px;justify-content:space-between;"></div>
    <div class="live-input-row">
      <input class="live-input" id="pro-comm-inp" placeholder="Write a comment..." onkeydown="if(event.key==='Enter') submitProComment('${p.docId}','${p.uid || ''}')" />
      <button class="send-gift-btn" onclick="submitProComment('${p.docId}','${p.uid || ''}')">Send</button>
    </div>`;
  document.getElementById('modal-backdrop').classList.add('active');

  const myUid = auth.currentUser ? auth.currentUser.uid : '';
  _proCommUnsub = onSnapshot(collection(db, 'posts', p.docId, 'comments'), snap => {
    const box = document.getElementById('pro-comm-list'); if (!box) return;
    const rows = []; snap.forEach(d => rows.push({ cid: d.id, ...d.data() }));
    rows.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    box.innerHTML = rows.length ? rows.map(c => {
      const liked = Array.isArray(c.likedBy) && myUid && c.likedBy.includes(myUid);
      const reps = Array.isArray(c.replies) ? c.replies : [];
      const repHtml = reps.length ? `<div id="reps-${c.cid}" style="display:none;margin-left:20px;margin-top:6px;padding-left:8px;border-left:2px solid rgba(168,85,247,0.4);">${reps.map(r => `<div style="font-size:11.5px;margin-bottom:4px;"><b style="cursor:pointer;color:#fde047;" onclick="closeProComments();openUserPublicProfile('${esc(r.uid || '')}')">${esc(r.handle)}</b>: ${esc(r.text)}</div>`).join('')}</div>` : '';
      return `
        <div style="padding:8px 0;border-bottom:1px solid rgba(168,85,247,0.16);">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
            <div style="display:flex;gap:8px;align-items:flex-start;">
              <div class="mini-avatar" style="width:28px;height:28px;cursor:pointer;${c.dp ? `background-image:url('${c.dp}');` : ''}" onclick="closeProComments();openUserPublicProfile('${esc(c.uid || '')}')">${c.dp ? '' : '👤'}</div>
              <div>
                <div style="font-size:12px;"><b style="cursor:pointer;color:#fde047;" onclick="closeProComments();openUserPublicProfile('${esc(c.uid || '')}')">${esc(c.handle || '@User')}</b></div>
                <div style="font-size:12.5px;color:#f3e8ff;">${esc(c.text || '')}</div>
                <div style="display:flex;gap:12px;font-size:10.5px;color:#c4b5fd;margin-top:3px;">
                  <span style="cursor:pointer;color:var(--gold);font-weight:700;" onclick="setProReply('${p.docId}','${c.cid}','${esc(c.handle || '@User')}')">↩️ Reply</span>
                  ${reps.length ? `<span style="cursor:pointer;" onclick="const el=document.getElementById('reps-${c.cid}');if(el) el.style.display=el.style.display==='none'?'block':'none';">View Replies (${reps.length})</span>` : ''}
                </div>
              </div>
            </div>
            <button class="follow-btn" style="padding:2px 8px;font-size:10.5px;background:rgba(255,255,255,0.08);" onclick="toggleProCommLike('${p.docId}','${c.cid}',${liked})">${liked ? '❤️' : '🤍'} ${c.likesCount || 0}</button>
          </div>
          ${repHtml}
        </div>`;
    }).join('') : '<div style="text-align:center;padding:20px;color:#c4b5fd;font-size:12px;">Abhi koi comment nahi hai!</div>';
  });
};

window.closeProComments = function () {
  if (_proCommUnsub) { try { _proCommUnsub(); } catch {} _proCommUnsub = null; }
  _proReplyTarget = null;
  closeModal();
};
window.setProReply = function (postDocId, cid, handle) {
  _proReplyTarget = { postDocId, cid, handle };
  const bar = document.getElementById('pro-reply-bar');
  if (bar) {
    bar.style.display = 'flex';
    bar.innerHTML = `<span>↩️ Replying to <b>${esc(handle)}</b></span><span style="cursor:pointer;" onclick="_proReplyTarget=null;this.parentElement.style.display='none';">✕</span>`;
  }
  document.getElementById('pro-comm-inp')?.focus();
};
window.toggleProCommLike = async function (postDocId, cid, liked) {
  const myUid = auth.currentUser ? auth.currentUser.uid : '';
  if (!myUid) return;
  const ref = doc(db, 'posts', postDocId, 'comments', cid);
  await updateDoc(ref, { likedBy: liked ? arrayRemove(myUid) : arrayUnion(myUid), likesCount: increment(liked ? -1 : 1) }).catch(() => {});
};
window.submitProComment = async function (postDocId, ownerUid) {
  const inp = document.getElementById('pro-comm-inp'), txt = inp ? inp.value.trim() : '';
  const myUid = auth.currentUser ? auth.currentUser.uid : '';
  if (!txt || !myUid) return;
  inp.value = '';
  if (_proReplyTarget && _proReplyTarget.postDocId === postDocId) {
    const t = _proReplyTarget;
    _proReplyTarget = null;
    const bar = document.getElementById('pro-reply-bar'); if (bar) bar.style.display = 'none';
    await updateDoc(doc(db, 'posts', postDocId, 'comments', t.cid), {
      replies: arrayUnion({ uid: myUid, handle: state.profile.handle, text: txt, createdAt: Date.now() })
    }).catch(() => {});
  } else {
    await addDoc(collection(db, 'posts', postDocId, 'comments'), {
      uid: myUid, handle: state.profile.handle,
      dp: (state.profile.dpUrl && state.profile.dpUrl.length < 30000) ? state.profile.dpUrl : '',
      text: txt, likesCount: 0, likedBy: [], replies: [], createdAt: Date.now()
    });
  }
  await updateDoc(doc(db, 'posts', postDocId), { comments: increment(1) }).catch(() => {});
  if (ownerUid && ownerUid !== myUid) {
    await addDoc(collection(db, 'notifications'), {
      toUid: ownerUid, fromUid: myUid, type: 'comment',
      text: `💬 <b>${esc(state.profile.handle)}</b> ne comment kiya: "${esc(txt)}"`,
      unread: true, createdAt: Date.now()
    }).catch(() => {});
  }
};
/* ================= 3. HOME FULLSCREEN, HOME FEED (FOLLOW BTN) & REELS ================= */
function isFollowingUid(uid) {
  const u = (state.usersList || []).find(x => x.id === uid);
  return !!(u && u.youFollow);
}

function renderOverlaysHtml(ov) {
  if (!ov) return '';
  let html = '';
  if (ov.drawDataUrl) {
    html += `<img src="${ov.drawDataUrl}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:contain;pointer-events:none;z-index:2;" />`;
  }
  if (Array.isArray(ov.items)) {
    html += ov.items.map(it => {
      if (it.kind === 'emoji') {
        return `<div style="position:absolute;left:${it.x}%;top:${it.y}%;transform:translate(-50%,-50%) scale(${it.scale || 1});font-size:48px;pointer-events:none;z-index:3;filter:drop-shadow(0 2px 8px rgba(0,0,0,0.65));">${esc(it.value)}</div>`;
      }
      return `<div style="position:absolute;left:${it.x}%;top:${it.y}%;transform:translate(-50%,-50%) scale(${it.scale || 1});color:${esc(it.color || '#ffffff')};font-size:20px;font-weight:900;text-align:center;text-shadow:0 2px 8px rgba(0,0,0,0.85);max-width:85%;pointer-events:none;z-index:3;">${esc(it.value)}</div>`;
    }).join('');
  }
  return html;
}

function buildUnifiedVideoSlideHtml(p, isFullscreenOverlay) {
  const myUid = auth.currentUser ? auth.currentUser.uid : '';
  const key = p.docId || String(p.id);
  const flt = p.filter || 'none';
  const mScale = (p.overlays && p.overlays.mediaScale) ? p.overlays.mediaScale : 1;
  const media = p.type === 'photo'
    ? `<img src="${p.mediaUrl}" style="width:100%;height:100%;object-fit:cover;filter:${flt};transform:scale(${mScale});" />`
    : `<video src="${p.mediaUrl}" loop playsinline style="width:100%;height:100%;object-fit:cover;filter:${flt};transform:scale(${mScale});" onclick="this.muted=!this.muted;showToast(this.muted?'🔇 Muted':'🔊 Sound On')"></video>`;

  const liked = Array.isArray(p.likedBy) && myUid && p.likedBy.includes(myUid);
  const isSaved = savedIds.includes(key);
  const isMe = p.uid === myUid;
  const following = isFollowingUid(p.uid);
  const liveRoom = getLiveRoomForUid(p.uid);
  const bottomPos = isFullscreenOverlay ? '24px' : '82px';

  return `
    <div class="full-post-slide" id="${isFullscreenOverlay ? 'hfs-' : 'rfs-'}${p.id}" data-pid="${p.id}" data-docid="${esc(p.docId || '')}" data-uid="${esc(p.uid || '')}" style="scroll-snap-stop:always;">
      ${media}
      ${renderOverlaysHtml(p.overlays)}
      <div style="position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,0.32) 0%,transparent 22%,transparent 58%,rgba(0,0,0,0.84) 100%);pointer-events:none;z-index:2;"></div>

      <div class="reels-right-rail" style="bottom:${bottomPos};z-index:8;">
        <div class="reels-avatar-live-wrap" onclick="event.stopPropagation();if(getLiveRoomForUid('${esc(p.uid)}')){window.watchAgoraLive('${esc(p.uid)}');}else{openUserPublicProfile('${esc(p.uid)}');}">
          <div class="reels-avatar-circle ${liveRoom ? 'live-dp-ring' : ''}" style="${p.authorDp ? `background-image:url('${p.authorDp}');background-size:cover;background-position:center;` : ''}">${p.authorDp ? '' : '👤'}</div>
          <span class="reels-live-tag" style="display:${liveRoom ? 'inline-block' : 'none'};">LIVE</span>
        </div>

        <button class="reels-action" onclick="event.stopPropagation();window.toggleCloudPostLike('${esc(key)}')"><span style="font-size:24px;">${liked ? '❤️' : '🤍'}</span><span>${esc(p.likes ?? 0)}</span></button>
        <button class="reels-action" onclick="event.stopPropagation();window.openCloudPostComments('${esc(key)}')"><span style="font-size:23px;">💬</span><span>${esc(p.comments ?? 0)}</span></button>
        <button class="reels-action" onclick="event.stopPropagation();window.openCloudPostShare('${esc(key)}')"><span style="font-size:23px;">↗️</span><span>${esc(p.shares ?? 0)}</span></button>
        <button class="reels-action" data-save-key="${esc(key)}" onclick="event.stopPropagation();window.toggleSaveCloudPost('${esc(key)}')"><span class="save-ic" style="font-size:23px;">${isSaved ? '🔖' : '📑'}</span><span class="save-lbl" style="color:${isSaved ? 'var(--gold)' : '#fff'};">${isSaved ? 'Saved' : 'Save'}</span></button>
        <button class="reels-action" onclick="event.stopPropagation();window.openVideoGiftModal({uid:'${esc(p.uid)}',name:'${esc(p.authorName || 'Creator')}',handle:'${esc(p.authorHandle || '@Creator')}',dp:'${esc(p.authorDp || '')}'})"><span style="font-size:23px;">🎁</span><span style="color:var(--gold);">Gift</span></button>
        ${p.type !== 'photo' ? `<button class="reels-action" onclick="event.stopPropagation();const v=this.closest('.full-post-slide').querySelector('video');if(v){v.muted=!v.muted;showToast(v.muted?'🔇 Sound Muted':'🔊 Sound On');}"><span style="font-size:21px;">🎵</span><span>Sound</span></button>` : ''}
        <button class="reels-action" onclick="event.stopPropagation();window.openPostThreeDotMenu('${esc(key)}',true)"><span style="font-size:21px;">⋮</span><span>More</span></button>
        <div class="vinyl-disc" onclick="event.stopPropagation();showToast('🎵 ${esc(p.music || 'Original Sound - Tikki Nova')}')"></div>
      </div>

      <div class="reels-bottom-info" style="bottom:${bottomPos};z-index:8;">
        <div class="reels-creator-inline">
          <div class="mini-avatar" style="width:34px;height:34px;cursor:pointer;${p.authorDp ? `background-image:url('${p.authorDp}');` : ''}" onclick="event.stopPropagation();openUserPublicProfile('${esc(p.uid)}')">${p.authorDp ? '' : '👤'}</div>
          <span style="font-size:15px;font-weight:800;cursor:pointer;" onclick="event.stopPropagation();openUserPublicProfile('${esc(p.uid)}')">${esc(p.authorHandle || p.authorName || '@Creator')}</span>
          <span style="background:#38bdf8;color:#fff;border-radius:50%;width:16px;height:16px;font-size:10px;display:inline-flex;align-items:center;justify-content:center;font-weight:900;">✓</span>
          ${!isMe && p.uid ? `<button class="reels-follow-outline ${following ? 'following' : ''}" data-follow-uid="${esc(p.uid)}" style="${following ? 'background:rgba(147,51,234,0.85);border-color:var(--gold);' : ''}" onclick="event.stopPropagation();window.handleInlineFollowTap('${esc(p.uid)}')">${following ? 'Following ✓' : '+ Follow'}</button>` : ''}
        </div>
        <div class="caption" style="font-size:13px;">${esc(p.caption || '#TikkiNova')}</div>
        <div class="sound-tag">🎵 ${esc(p.music || 'Original Sound - Tikki Nova')}</div>
        <div class="reels-watching-line" style="display:${liveRoom ? 'flex' : 'none'};" onclick="event.stopPropagation();if(getLiveRoomForUid('${esc(p.uid)}')) window.watchAgoraLive('${esc(p.uid)}');">
          <span>👁️ ${liveRoom ? Math.max(1, liveRoom.viewersCount || 1) : 1} watching</span><span style="color:#ef4444;font-size:10px;">●</span><span style="font-weight:800;">LIVE</span>
        </div>
      </div>
    </div>`;
}

window.handleInlineFollowTap = async function (targetUid) {
  if (!targetUid) return;
  if (typeof window.toggleUserFollow === 'function') {
    await window.toggleUserFollow(targetUid);
  }
  const following = isFollowingUid(targetUid);
  document.querySelectorAll(`[data-follow-uid="${targetUid}"]`).forEach(btn => {
    btn.textContent = following ? 'Following ✓' : '+ Follow';
    btn.classList.toggle('following', following);
    if (btn.classList.contains('reels-follow-outline')) {
      btn.style.background = following ? 'rgba(147,51,234,0.85)' : 'rgba(255,255,255,0.12)';
      btn.style.borderColor = following ? 'var(--gold)' : 'rgba(255,255,255,0.65)';
    }
  });
};

window.openHomeFullScreenFeed = function (startId, customList) {
  pauseAllFeedVideos();
  const base = Array.isArray(customList) && customList.length
    ? customList
    : (window._allCloudPosts || []).filter(p => p.mediaUrl && !(state.blockedUsers || []).includes(p.uid) && !hiddenIds.includes(p.docId || String(p.id)));
  if (!base.length) return;

  let ov = document.getElementById('overlay-profile-posts');
  if (!ov) {
    ov = document.createElement('div');
    ov.id = 'overlay-profile-posts';
    ov.className = 'full-posts-overlay';
    document.querySelector('.app-shell').appendChild(ov);
  }
  const slides = base.map(p => buildUnifiedVideoSlideHtml(p, true)).join('');
  ov.innerHTML = `
    <div style="position:absolute;top:12px;left:14px;right:14px;z-index:12;display:flex;justify-content:space-between;align-items:center;">
      <span style="background:rgba(0,0,0,0.6);padding:5px 12px;border-radius:16px;font-size:12.5px;font-weight:800;">Tikki Nova Videos</span>
      <button class="icon-btn" style="background:rgba(0,0,0,0.65);" onclick="closeFullPosts()">✕</button>
    </div>
    <div class="full-posts-scroller" id="full-posts-scroller">${slides}</div>`;
  ov.classList.add('active');

  const scroller = document.getElementById('full-posts-scroller');
  const target = document.getElementById('hfs-' + startId);
  if (target) target.scrollIntoView({ behavior: 'auto' });
  const fv = target ? target.querySelector('video') : null;
  if (fv) { fv.muted = false; fv.play().catch(() => { fv.muted = true; fv.play().catch(() => {}); }); }

  if (window._postObs) { window._postObs.disconnect(); window._postObs = null; }
  if (scroller && window.IntersectionObserver) {
    window._postObs = new IntersectionObserver(entries => {
      entries.forEach(en => {
        const vid = en.target.querySelector('video');
        if (!vid) return;
        if (en.isIntersecting) { vid.muted = false; vid.play().catch(() => { vid.muted = true; vid.play().catch(() => {}); }); }
        else vid.pause();
      });
    }, { root: scroller, threshold: 0.7 });
    ov.querySelectorAll('.full-post-slide').forEach(sl => window._postObs.observe(sl));
  }
};

window.renderCloudHomeAndReels = function () {
  const nb = document.getElementById('next-cloud-reel-btn');
  if (nb) nb.remove();
  syncSavedProfileUI();

  const posts = (window._allCloudPosts || []).filter(p =>
    p.mediaUrl && !(state.blockedUsers || []).includes(p.uid) && !hiddenIds.includes(p.docId || String(p.id))
  );
  if (!posts.length) return;
  const myUid = auth.currentUser ? auth.currentUser.uid : '';

  const homeScreen = document.getElementById('screen-home');
  const staticCard = homeScreen ? homeScreen.querySelector('.feed-card:not(.cloud-home-card)') : null;
  const referBan = homeScreen ? homeScreen.querySelector('.refer-banner') : null;
  if (homeScreen && referBan) {
    if (staticCard) staticCard.style.display = 'none';
    let homeFeed = document.getElementById('home-cloud-feed');
    if (!homeFeed) {
      homeFeed = document.createElement('div');
      homeFeed.id = 'home-cloud-feed';
      homeScreen.insertBefore(homeFeed, referBan);
    }
    homeFeed.innerHTML = posts.map((p, idx) => {
      const key = p.docId || String(p.id);
      const flt = p.filter || 'none';
      const liked = Array.isArray(p.likedBy) && myUid && p.likedBy.includes(myUid);
      const isSaved = savedIds.includes(key);
      const isMe = p.uid === myUid;
      const following = isFollowingUid(p.uid);
      const liveRoom = getLiveRoomForUid(p.uid);

      const media = p.type === 'photo'
        ? `<img src="${p.mediaUrl}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;filter:${flt};cursor:pointer;" onclick="openHomeFullScreenFeed('${p.id}')" />`
        : `<video class="home-feed-vid" src="${p.mediaUrl}" loop muted playsinline style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;filter:${flt};cursor:pointer;" onclick="openHomeFullScreenFeed('${p.id}')"></video>`;

      return `
        <div class="feed-card cloud-home-card" data-uid="${esc(p.uid || '')}">
          ${media}
          ${renderOverlaysHtml(p.overlays)}
          <div style="position:absolute;inset:0;background:linear-gradient(180deg,rgba(12,3,28,0.22) 0%,transparent 30%,transparent 58%,rgba(9,2,20,0.88) 100%);pointer-events:none;z-index:2;"></div>
          <button class="icon-btn" style="position:absolute;top:12px;right:12px;z-index:8;background:rgba(0,0,0,0.55);" onclick="event.stopPropagation();openPostThreeDotMenu('${esc(key)}',false)">⋮</button>
          ${idx === 0 ? `<div class="daily-checkin-card" style="right:54px;z-index:8;" onclick="claimDailyCheckIn()"><span style="font-size:20px;">🎁</span><div><div class="text-top" id="checkin-title">${state.checkedIn ? 'Claimed ✓' : 'Daily Check In ›'}</div><div class="text-sub" id="checkin-sub">${state.checkedIn ? '+50 Coins Added' : 'Get 50 Coins ›'}</div></div></div>` : ''}
          <div class="right-rail" style="z-index:8;">
            <button class="rail-btn" onclick="event.stopPropagation();toggleCloudPostLike('${esc(key)}')"><div class="rail-icon">${liked ? '❤️' : '🤍'}</div><span class="rail-label">${esc(p.likes ?? 0)}</span></button>
            <button class="rail-btn" onclick="event.stopPropagation();openCloudPostComments('${esc(key)}')"><div class="rail-icon">💬</div><span class="rail-label">${esc(p.comments ?? 0)}</span></button>
            <button class="rail-btn" onclick="event.stopPropagation();openCloudPostShare('${esc(key)}')"><div class="rail-icon">↗️</div><span class="rail-label">${esc(p.shares ?? 0)}</span></button>
            <button class="rail-btn" onclick="event.stopPropagation();openVideoGiftModal({uid:'${esc(p.uid)}',name:'${esc(p.authorName || 'Creator')}',handle:'${esc(p.authorHandle || '@Creator')}',dp:'${esc(p.authorDp || '')}'})"><div class="rail-icon" style="border-color:rgba(250,204,21,0.65);background:rgba(147,51,234,0.45);">🎁</div><span class="rail-label" style="color:var(--gold);">Gift</span></button>
            <button class="rail-btn" data-save-key="${esc(key)}" onclick="event.stopPropagation();toggleSaveCloudPost('${esc(key)}')"><div class="rail-icon save-ic">${isSaved ? '🔖' : '📑'}</div><span class="rail-label save-lbl" style="color:${isSaved ? 'var(--gold)' : '#fff'};">${isSaved ? 'Saved' : 'Save'}</span></button>
          </div>
          <div class="feed-bottom-info" style="z-index:8;">
            <div class="creator-row">
              <div style="position:relative;cursor:pointer;" onclick="event.stopPropagation();if(getLiveRoomForUid('${esc(p.uid)}')){window.watchAgoraLive('${esc(p.uid)}');}else{openUserPublicProfile('${esc(p.uid)}');}">
                <div class="mini-avatar ${liveRoom ? 'live-dp-ring' : ''}" style="${p.authorDp ? `background-image:url('${p.authorDp}');` : ''}">${p.authorDp ? '' : '👤'}</div>
                <span class="home-dp-live-tag" style="display:${liveRoom ? 'inline-block' : 'none'};position:absolute;bottom:-5px;left:50%;transform:translateX(-50%);background:#ef4444;color:#fff;font-size:7.5px;font-weight:900;padding:0 4px;border-radius:5px;border:1px solid #fff;">LIVE</span>
              </div>
              <span class="handle" style="cursor:pointer;" onclick="event.stopPropagation();openUserPublicProfile('${esc(p.uid)}')">${esc(p.authorHandle || p.authorName || '@Creator')} <span style="color:#38bdf8;font-size:12px;">✓</span></span>
              ${!isMe && p.uid ? `<button class="follow-btn ${following ? 'following' : ''}" data-follow-uid="${esc(p.uid)}" onclick="event.stopPropagation();window.handleInlineFollowTap('${esc(p.uid)}')">${following ? 'Following' : 'Follow'}</button>` : ''}
            </div>
            <div class="caption">${esc(p.caption || '')}</div>
            <div class="sound-tag">🎵 ${esc(p.music || 'Original Sound - Tikki Nova')}</div>
          </div>
        </div>`;
    }).join('');

    if (window._homeFeedObs) { window._homeFeedObs.disconnect(); window._homeFeedObs = null; }
    if (window.IntersectionObserver) {
      window._homeFeedObs = new IntersectionObserver(entries => {
        entries.forEach(en => {
          const v = en.target.querySelector('video');
          if (!v) return;
          if (en.isIntersecting && homeScreen.classList.contains('active')) v.play().catch(() => {});
          else v.pause();
        });
      }, { root: homeScreen, threshold: 0.55 });
      homeFeed.querySelectorAll('.cloud-home-card').forEach(c => window._homeFeedObs.observe(c));
    }
  }

  const stage = document.getElementById('reels-bg-stage');
  if (stage) {
    ['reels-default-stage', 'reels-user-video', 'reels-user-img'].forEach(id => {
      const el = document.getElementById(id); if (el) el.style.display = 'none';
    });
    const oldRail = stage.querySelector(':scope > .reels-right-rail');
    const oldInfo = stage.querySelector(':scope > .reels-bottom-info');
    if (oldRail) oldRail.style.display = 'none';
    if (oldInfo) oldInfo.style.display = 'none';
    const topOv = stage.querySelector('.reels-top-overlay');
    if (topOv) { topOv.style.position = 'relative'; topOv.style.zIndex = '15'; }

    let feed = document.getElementById('reels-snap-feed');
    if (!feed) {
      feed = document.createElement('div');
      feed.id = 'reels-snap-feed';
      feed.style.cssText = 'position:absolute;inset:0;overflow-y:auto;scroll-snap-type:y mandatory;overscroll-behavior-y:contain;z-index:5;scrollbar-width:none;';
      stage.appendChild(feed);
    }
    feed.innerHTML = posts.map(p => buildUnifiedVideoSlideHtml(p, false)).join('');

    if (window._reelsSnapObs) { window._reelsSnapObs.disconnect(); window._reelsSnapObs = null; }
    if (window.IntersectionObserver) {
      window._reelsSnapObs = new IntersectionObserver(entries => {
        const reelsActive = document.getElementById('screen-reels')?.classList.contains('active');
        const anyOverlay = Array.from(document.querySelectorAll('.overlay-screen, .full-posts-overlay')).some(el => el.classList.contains('active'));
        entries.forEach(en => {
          const v = en.target.querySelector('video');
          if (!v) return;
          if (en.isIntersecting && reelsActive && !anyOverlay) {
            v.muted = false;
            v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
          } else {
            v.pause();
          }
        });
      }, { root: feed, threshold: 0.65 });
      feed.querySelectorAll('.full-post-slide').forEach(sl => window._reelsSnapObs.observe(sl));
    }
  }
};
/* ================= 4. FULL-SCREEN USER PROFILE + FOLLOWERS / FOLLOWING LISTS ================= */
function ensureOverlay(id, zIndex) {
  let ov = document.getElementById(id);
  if (ov) return ov;
  ov = document.createElement('div');
  ov.id = id;
  ov.className = 'overlay-screen';
  ov.style.zIndex = String(zIndex || 60);
  document.querySelector('.app-shell')?.appendChild(ov);
  return ov;
}

window.closeUserPublicProfile = function () {
  document.getElementById('overlay-user-profile')?.classList.remove('active');
};

window.closeFollowListOverlay = function () {
  document.getElementById('overlay-follow-list')?.classList.remove('active');
};

window.openFollowListOverlay = async function (targetUid, mode = 'followers', ownerName = '') {
  if (!targetUid) return;
  pauseAllFeedVideos();
  const ov = ensureOverlay('overlay-follow-list', 64);
  ov.dataset.targetUid = targetUid;
  ov.dataset.mode = mode;

  const renderList = async () => {
    const curMode = ov.dataset.mode || 'followers';
    ov.innerHTML = `
      <div class="top-header">
        <div class="brand-row">
          <button class="icon-btn" onclick="closeFollowListOverlay()">←</button>
          <div class="brand-title" style="font-size:16px;"><span>${esc(ownerName || 'User')}</span></div>
        </div>
      </div>
      <div style="padding:0 14px;">
        <div class="tabs-row">
          <div class="tab-pill ${curMode === 'followers' ? 'active' : ''}" onclick="openFollowListOverlay('${esc(targetUid)}','followers','${esc(ownerName)}')">👤 Followers</div>
          <div class="tab-pill ${curMode === 'following' ? 'active' : ''}" onclick="openFollowListOverlay('${esc(targetUid)}','following','${esc(ownerName)}')">➡️ Following</div>
        </div>
      </div>
      <div id="fl-list-body" class="section-pad" style="flex:1;overflow-y:auto;">
        <div style="text-align:center;padding:28px;color:#c4b5fd;font-size:12px;">Loading list...</div>
      </div>`;
    ov.classList.add('active');

    try {
      const snap = await getDocs(query(
        collection(db, 'follows'),
        where(curMode === 'followers' ? 'toUid' : 'fromUid', '==', targetUid)
      ));
      const uids = [];
      snap.forEach(d => {
        const x = d.data();
        const tid = curMode === 'followers' ? x.fromUid : x.toUid;
        if (tid && !uids.includes(tid)) uids.push(tid);
      });

      const body = document.getElementById('fl-list-body');
      if (!body) return;
      if (!uids.length) {
        body.innerHTML = `<div class="card-box" style="text-align:center;color:#c4b5fd;font-size:12.5px;">Abhi koi ${curMode === 'followers' ? 'Followers' : 'Following'} nahi hai.</div>`;
        return;
      }

      const myUid = auth.currentUser ? auth.currentUser.uid : '';
      const items = await Promise.all(uids.map(async uid => {
        if (uid === myUid) {
          return { uid, name: state.profile.name, handle: state.profile.handle, dpUrl: state.profile.dpUrl || '' };
        }
        const local = (state.usersList || []).find(x => x.id === uid);
        if (local) return { uid, name: local.name, handle: local.handle, dpUrl: local.dpUrl || '' };
        const ps = await getDoc(doc(db, 'publicProfiles', uid)).catch(() => null);
        return (ps && ps.exists()) ? ps.data() : { uid, name: 'Tikki User', handle: '@User', dpUrl: '' };
      }));

      body.innerHTML = items.map(p => {
        const isMe = p.uid === myUid;
        const following = isFollowingUid(p.uid);
        const liveRoom = getLiveRoomForUid(p.uid);
        const av = p.dpUrl ? `background-image:url('${p.dpUrl}');` : '';
        const tapAction = isMe
          ? `closeFollowListOverlay();closeUserPublicProfile();switchTab('profile')`
          : `closeFollowListOverlay();openUserPublicProfile('${esc(p.uid)}')`;
        return `
          <div class="card-box" style="padding:10px 12px;margin-bottom:8px;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
              <div style="display:flex;align-items:center;gap:10px;min-width:0;cursor:pointer;" onclick="${tapAction}">
                <div style="position:relative;flex-shrink:0;">
                  <div class="mini-avatar ${liveRoom ? 'live-dp-ring' : ''}" style="width:42px;height:42px;${av}">${p.dpUrl ? '' : '👤'}</div>
                  ${liveRoom ? '<span style="position:absolute;bottom:-4px;left:50%;transform:translateX(-50%);background:#ef4444;color:#fff;font-size:8px;font-weight:900;padding:0 4px;border-radius:5px;border:1px solid #fff;">LIVE</span>' : ''}
                </div>
                <div style="min-width:0;">
                  <div style="font-size:13.5px;font-weight:800;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(p.name || 'Tikki User')}</div>
                  <div style="font-size:11.5px;color:var(--gold);">${esc(p.handle || '@User')}</div>
                </div>
              </div>
              ${isMe
                ? '<span style="font-size:11px;color:#c4b5fd;font-weight:700;">You</span>'
                : `<button class="follow-btn ${following ? 'following' : ''}" onclick="event.stopPropagation();window.handleInlineFollowTap('${esc(p.uid)}');setTimeout(()=>window._refreshFollowListView&&window._refreshFollowListView(),250)">${following ? 'Following' : '+ Follow'}</button>`
              }
            </div>
          </div>`;
      }).join('');
    } catch {
      const body = document.getElementById('fl-list-body');
      if (body) body.innerHTML = '<div class="card-box" style="text-align:center;color:#fca5a5;">List load error</div>';
    }
  };

  window._refreshFollowListView = renderList;
  await renderList();
};

(function bindMyProfileFollowClicks() {
  const fStat = document.getElementById('prof-followers-stat');
  const gStat = document.getElementById('prof-following-stat');
  if (fStat && fStat.parentElement) {
    fStat.parentElement.style.cursor = 'pointer';
    fStat.parentElement.onclick = () => {
      const uid = auth.currentUser ? auth.currentUser.uid : '';
      if (uid) window.openFollowListOverlay(uid, 'followers', state.profile.name || 'My Profile');
    };
  }
  if (gStat && gStat.parentElement) {
    gStat.parentElement.style.cursor = 'pointer';
    gStat.parentElement.onclick = () => {
      const uid = auth.currentUser ? auth.currentUser.uid : '';
      if (uid) window.openFollowListOverlay(uid, 'following', state.profile.name || 'My Profile');
    };
  }
})();

let _userProfPostFilter = 'all';

window.openUserPublicProfile = async function (uid) {
  if (!uid) return;
  const myUid = auth.currentUser ? auth.currentUser.uid : '';
  if (uid === myUid) {
    closeModal();
    window.closeUserPublicProfile();
    switchTab('profile');
    return;
  }

  pauseAllFeedVideos();
  closeModal();
  _userProfPostFilter = 'all';

  const ov = ensureOverlay('overlay-user-profile', 62);
  ov.dataset.uid = uid;
  ov.innerHTML = `<div class="top-header"><div class="brand-row"><button class="icon-btn" onclick="closeUserPublicProfile()">←</button><div class="brand-title"><span>User</span> <span class="nova">Profile</span></div></div></div><div style="text-align:center;padding:40px;color:#c4b5fd;">Loading Profile...</div>`;
  ov.classList.add('active');

  let u = (state.usersList || []).find(x => x.id === uid);
  let folCount = u ? (u.followersCount || 0) : 0;
  let ingCount = u ? (u.followingCount || 0) : 0;
  if (!u) {
    const ps = await getDoc(doc(db, 'publicProfiles', uid)).catch(() => null);
    const pd = (ps && ps.exists()) ? ps.data() : {};
    u = {
      id: uid,
      name: pd.name || 'Tikki User',
      handle: pd.handle || '@TikkiUser',
      bio: pd.bio || '✨ Creator on Tikki Nova',
      dpUrl: pd.dpUrl || '',
      youFollow: false,
      followsYou: false
    };
  }

  try {
    const [fs1, fs2] = await Promise.all([
      getDocs(query(collection(db, 'follows'), where('toUid', '==', uid))),
      getDocs(query(collection(db, 'follows'), where('fromUid', '==', uid)))
    ]);
    folCount = fs1.size;
    ingCount = fs2.size;
    if (myUid) {
      let yf = false, fy = false;
      fs1.forEach(d => { if (d.data().fromUid === myUid) yf = true; });
      fs2.forEach(d => { if (d.data().toUid === myUid) fy = true; });
      u.youFollow = yf;
      u.followsYou = fy;
    }
  } catch {}

  const renderUserProfileHtml = () => {
    const blocked = typeof isUserBlocked === 'function' && isUserBlocked(uid);
    const mutual = u.youFollow && u.followsYou && !blocked;
    const liveRoom = getLiveRoomForUid(uid);
    const allPosts = (window._allCloudPosts || []).filter(p => p.uid === uid && p.mediaUrl);
    const phCnt = allPosts.filter(p => p.type === 'photo').length;
    const vdCnt = allPosts.filter(p => p.type !== 'photo').length;
    const filteredPosts = _userProfPostFilter === 'all'
      ? allPosts
      : allPosts.filter(p => _userProfPostFilter === 'photo' ? p.type === 'photo' : p.type !== 'photo');

    const dpStyle = u.dpUrl
      ? `background-image:url('${u.dpUrl}');background-size:cover;background-position:center;`
      : 'background:linear-gradient(135deg,#ec4899,#9333ea);';

    ov.innerHTML = `
      <div class="top-header">
        <div class="brand-row">
          <button class="icon-btn" onclick="closeUserPublicProfile()">←</button>
          <div class="brand-title" style="font-size:17px;"><span>${esc(u.handle)}</span></div>
        </div>
        <div style="display:flex;gap:6px;">
          <button class="follow-btn" style="background:#230c4a;border-color:#f59e0b;color:#fde047;" onclick="reportCloudUser && reportCloudUser('${esc(uid)}')">🚩 Report</button>
          <button class="follow-btn" style="background:${blocked ? '#22c55e' : 'rgba(239,68,68,0.22)'};border-color:${blocked ? '#4ade80' : '#ef4444'};color:${blocked ? '#fff' : '#fca5a5'};" onclick="toggleProfileBlock('${esc(uid)}')">${blocked ? '🔓 Unblock' : '🚫 Block'}</button>
        </div>
      </div>

      <div class="section-pad" style="flex:1;overflow-y:auto;text-align:center;padding-bottom:28px;">
        <div id="up-dp-circle" class="${liveRoom ? 'live-dp-ring' : ''}" style="width:90px;height:90px;border-radius:50%;margin:4px auto 10px;border:3px solid var(--gold);display:flex;align-items:center;justify-content:center;font-size:38px;position:relative;cursor:pointer;${dpStyle}" onclick="if(getLiveRoomForUid('${esc(uid)}')){window.watchAgoraLive('${esc(uid)}');}">
          ${u.dpUrl ? '' : '👤'}
          <span id="up-live-pill" style="display:${liveRoom ? 'inline-block' : 'none'};position:absolute;bottom:-6px;left:50%;transform:translateX(-50%);background:#ef4444;color:#fff;font-size:10px;font-weight:900;padding:1px 8px;border-radius:10px;border:1.5px solid #fff;">LIVE</span>
        </div>

        <div style="font-size:19px;font-weight:900;">${esc(u.name)} <span style="color:#38bdf8;">✓</span></div>
        <div style="font-size:12.5px;color:var(--gold);margin-bottom:5px;">${esc(u.handle)}</div>
        <div style="font-size:12.5px;color:#e9d5ff;margin-bottom:12px;padding:0 12px;">${esc(u.bio || '✨ Creator on Tikki Nova')}</div>

        ${liveRoom ? `<button class="gold-btn" style="background:linear-gradient(90deg,#ef4444,#ec4899);color:#fff;margin-bottom:12px;" onclick="window.watchAgoraLive('${esc(uid)}')">🔴 Watch LIVE Now</button>` : ''}

        <div class="card-box" style="display:flex;justify-content:space-around;margin-bottom:12px;">
          <div>
            <div style="font-weight:900;font-size:16px;color:var(--gold);">${allPosts.length}</div>
            <div style="font-size:11px;color:#c4b5fd;">Posts</div>
          </div>
          <div style="cursor:pointer;" onclick="openFollowListOverlay('${esc(uid)}','followers','${esc(u.name)}')">
            <div style="font-weight:900;font-size:16px;">${folCount}</div>
            <div style="font-size:11px;color:#c4b5fd;text-decoration:underline;">Followers</div>
          </div>
          <div style="cursor:pointer;" onclick="openFollowListOverlay('${esc(uid)}','following','${esc(u.name)}')">
            <div style="font-weight:900;font-size:16px;">${ingCount}</div>
            <div style="font-size:11px;color:#c4b5fd;text-decoration:underline;">Following</div>
          </div>
        </div>

        <div style="display:grid;grid-template-columns:${mutual ? '1fr 1fr' : '1fr'};gap:8px;margin-bottom:12px;">
          ${blocked
            ? `<button class="gold-btn" onclick="toggleProfileBlock('${esc(uid)}')">🔓 Unblock Account</button>`
            : `<button class="primary-btn" onclick="toggleUserFollow('${esc(uid)}').then(()=>setTimeout(()=>openUserPublicProfile('${esc(uid)}'),250))">${u.youFollow ? '✓ Following' : (u.followsYou ? '+ Follow Back' : '+ Follow')}</button>`
          }
          ${mutual ? `<button class="gold-btn" onclick="openChatWithUser('${esc(uid)}')">💬 Message</button>` : ''}
        </div>
        ${!mutual && !blocked ? `<div style="font-size:11px;color:#fca5a5;margin-bottom:12px;">🔒 Mutual Follow par Message khulta hai</div>` : ''}

        ${blocked
          ? `<div class="card-box" style="padding:22px;color:#fca5a5;font-size:12.5px;">🚫 Aapne is user ko block kiya hua hai. Posts dekhne ke liye Unblock karein.</div>`
          : `<div class="card-box" style="text-align:left;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                <div style="font-size:13.5px;font-weight:800;">📸 Posts</div>
                <div style="font-size:11px;color:var(--gold);font-weight:700;">${phCnt} Photo${phCnt === 1 ? '' : 's'} • ${vdCnt} Video${vdCnt === 1 ? '' : 's'}</div>
              </div>
              <div class="tabs-row" style="margin:6px 0 8px;">
                <div class="tab-pill ${_userProfPostFilter === 'all' ? 'active' : ''}" onclick="window._setUserProfFilter('all')">All (${allPosts.length})</div>
                <div class="tab-pill ${_userProfPostFilter === 'photo' ? 'active' : ''}" onclick="window._setUserProfFilter('photo')">📸 Photos (${phCnt})</div>
                <div class="tab-pill ${_userProfPostFilter === 'video' ? 'active' : ''}" onclick="window._setUserProfFilter('video')">🎬 Videos (${vdCnt})</div>
              </div>
              <div class="posts-grid">
                ${filteredPosts.length ? filteredPosts.map(p => `
                  <div class="post-tile" onclick="window._openUserPostsFeed('${esc(uid)}','${p.id}')">
                    ${p.type === 'photo'
                      ? `<img src="${p.mediaUrl}" style="filter:${p.filter || 'none'};"/>`
                      : `<video src="${p.mediaUrl}#t=0.2" muted playsinline preload="metadata" style="filter:${p.filter || 'none'};"></video>`}
                    <span class="post-type-badge">${p.type === 'photo' ? '📸' : '🎬'}</span>
                    <span class="post-likes-badge">❤️ ${p.likes || 0}</span>
                  </div>`).join('') : '<div style="grid-column:1/-1;text-align:center;padding:18px;color:#c4b5fd;font-size:12px;">Koi post nahi hai.</div>'}
              </div>
            </div>`
        }
      </div>`;
  };

  window._setUserProfFilter = f => { _userProfPostFilter = f; renderUserProfileHtml(); };
  window._openUserPostsFeed = (targetUid, startPid) => {
    const list = (window._allCloudPosts || []).filter(p => p.uid === targetUid && p.mediaUrl);
    window.openHomeFullScreenFeed(startPid, list);
  };
  window._rerenderActiveUserProfile = renderUserProfileHtml;
  renderUserProfileHtml();
};
window.openUserProfileModal = window.openUserPublicProfile;

window.toggleProfileBlock = function (uid) {
  const blocked = typeof isUserBlocked === 'function' && isUserBlocked(uid);
  if (blocked) {
    state.blockedUsers = (state.blockedUsers || []).filter(x => x !== uid);
    if (typeof saveBlockedUsers === 'function') saveBlockedUsers();
    showToast('✅ User Unblocked!');
  } else {
    if (typeof blockUserById === 'function') blockUserById(uid);
  }
  if (window._rerenderActiveUserProfile) window._rerenderActiveUserProfile();
  if (typeof window.renderCloudHomeAndReels === 'function') window.renderCloudHomeAndReels();
  window.updateInboxUnreadBadge();
};
/* ================= 5. FULL-SCREEN NOTIFICATIONS & CHAT + 1-CLICK BLOCK/UNBLOCK ================= */
window.closeNotificationsOverlay = function () {
  document.getElementById('overlay-notifications')?.classList.remove('active');
};

window.renderNotifications = function () {
  window.updateNotifBadge();
  const box = document.getElementById('full-notif-list-box');
  if (!box) return;
  const list = state.notifications || [];
  if (!list.length) {
    box.innerHTML = '<div class="card-box" style="text-align:center;color:#c4b5fd;font-size:12.5px;margin-top:20px;">Abhi koi notification nahi hai. Jab koi Like, Follow ya Comment karega tab yahan dikhega!</div>';
    return;
  }
  box.innerHTML = list.map(n => `
    <div class="notif-card ${n.unread ? 'unread' : ''}" style="cursor:pointer;" onclick="markOneNotifRead('${esc(n.id)}')">
      <div class="notif-icon">${n.icon || '🔔'}</div>
      <div style="flex:1;">
        <div style="font-size:13px;line-height:1.4;color:#f3e8ff;">${n.text}</div>
        <div style="font-size:11px;color:#a78bfa;margin-top:4px;">${esc(n.time || '')} ${n.unread ? '• <b style="color:var(--gold);">New</b>' : ''}</div>
      </div>
    </div>`).join('');
};

window.openNotificationsTab = function () {
  pauseAllFeedVideos();
  const ov = ensureOverlay('overlay-notifications', 60);
  const unread = (state.notifications || []).filter(n => n.unread).length;
  ov.innerHTML = `
    <div class="top-header">
      <div class="brand-row">
        <button class="icon-btn" onclick="closeNotificationsOverlay()">←</button>
        <div class="brand-title" style="font-size:17px;">🔔 <span>Notifications</span> (<span id="bell-unread-hdr">${unread}</span>)</div>
      </div>
      <button class="follow-btn" style="background:#230c4a;" onclick="markAllNotifsRead()">✓ Mark Read</button>
    </div>
    <div id="full-notif-list-box" class="section-pad" style="flex:1;overflow-y:auto;padding-bottom:24px;"></div>`;
  ov.classList.add('active');
  window.renderNotifications();
};

window.closeFullChatOverlay = function () {
  state.activeChatUserId = null;
  document.getElementById('overlay-dm-chat')?.classList.remove('active');
  window.renderDMUsers();
};

window.openChatWithUser = function (userId) {
  const u = (state.usersList || []).find(x => x.id === userId);
  if (!u || !(u.youFollow && u.followsYou)) {
    showToast('🔒 Message sirf Mutual Follow par khulta hai!');
    return;
  }
  state.activeChatUserId = userId;
  window.markPeerChatRead(userId);
  window.renderChatModal();
};

function formatChatMessageBody(text) {
  const raw = String(text || '');
  if (raw.startsWith('📷 Photo: https://')) {
    const url = raw.slice('📷 Photo: '.length).trim();
    return `<img src="${esc(url)}" style="max-width:200px;border-radius:10px;display:block;cursor:pointer;" onclick="window.open('${esc(url)}','_blank')" />`;
  }
  if (raw.startsWith('🎥 Video: https://')) {
    const url = raw.slice('🎥 Video: '.length).trim();
    return `<video src="${esc(url)}" controls playsinline style="max-width:210px;border-radius:10px;display:block;"></video>`;
  }
  return esc(raw);
}

window.toggleChatBlock = function (uid) {
  const isBlocked = typeof isUserBlocked === 'function' && isUserBlocked(uid);
  if (isBlocked) {
    state.blockedUsers = (state.blockedUsers || []).filter(x => x !== uid);
    if (typeof saveBlockedUsers === 'function') saveBlockedUsers();
    showToast('✅ User Unblocked! Ab aap chat kar sakte hain');
  } else {
    if (!state.blockedUsers) state.blockedUsers = [];
    if (!state.blockedUsers.includes(uid)) state.blockedUsers.push(uid);
    if (typeof saveBlockedUsers === 'function') saveBlockedUsers();
    showToast('🚫 User Blocked! Dubara click karke Unblock kar sakte hain');
  }
  window.renderChatModal();
  window.updateInboxUnreadBadge();
};

window.renderChatModal = function () {
  const u = (state.usersList || []).find(x => x.id === state.activeChatUserId);
  if (!u) return;
  pauseAllFeedVideos();
  window.markPeerChatRead(u.id);

  const ov = ensureOverlay('overlay-dm-chat', 63);
  const blocked = typeof isUserBlocked === 'function' && isUserBlocked(u.id);
  const liveRoom = getLiveRoomForUid(u.id);
  const av = u.dpUrl ? `background-image:url('${u.dpUrl}');` : '';

  const msgsHtml = (u.messages && u.messages.length)
    ? u.messages.map(m => `<div class="ai-bubble ${m.from === 'me' ? 'user' : 'bot'}">${formatChatMessageBody(m.text)}</div>`).join('')
    : '<div style="text-align:center;color:#c4b5fd;font-size:12.5px;margin-top:40px;">Hi bolein! 👋</div>';

  const existingBox = ov.querySelector('#dm-chat-msgs');
  if (ov.classList.contains('active') && existingBox && existingBox.dataset.uid === u.id && existingBox.dataset.blocked === String(blocked)) {
    existingBox.innerHTML = msgsHtml;
    existingBox.scrollTop = existingBox.scrollHeight;
    return;
  }

  ov.innerHTML = `
    <div class="top-header">
      <div class="brand-row" style="min-width:0;flex:1;">
        <button class="icon-btn" onclick="closeFullChatOverlay()">←</button>
        <div style="display:flex;align-items:center;gap:9px;min-width:0;cursor:pointer;" onclick="openUserPublicProfile('${esc(u.id)}')">
          <div class="mini-avatar ${liveRoom ? 'live-dp-ring' : ''}" style="width:36px;height:36px;flex-shrink:0;${av}">${u.dpUrl ? '' : '👤'}</div>
          <div style="min-width:0;">
            <div style="font-size:14.5px;font-weight:800;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(u.handle)}</div>
            <div style="font-size:10.5px;color:${blocked ? '#fca5a5' : '#4ade80'};">${blocked ? '🚫 Blocked' : '✓ Mutual Follow • Live Chat'}</div>
          </div>
        </div>
      </div>
      <div style="display:flex;gap:6px;align-items:center;flex-shrink:0;">
        <button class="follow-btn" id="dm-block-toggle-btn" style="background:${blocked ? '#22c55e' : 'rgba(239,68,68,0.22)'};border-color:${blocked ? '#4ade80' : '#ef4444'};color:${blocked ? '#fff' : '#fca5a5'};font-weight:800;" onclick="toggleChatBlock('${esc(u.id)}')">${blocked ? '🔓 Unblock' : '🚫 Block'}</button>
        <button class="icon-btn" onclick="openChatThreeDot('${esc(u.id)}')">⋮</button>
      </div>
    </div>

    <div class="ai-messages" id="dm-chat-msgs" data-uid="${esc(u.id)}" data-blocked="${String(blocked)}" style="flex:1;height:auto;margin:10px 12px;border-radius:18px;">${msgsHtml}</div>

    ${blocked
      ? `<div style="margin:0 12px 14px;padding:12px;border-radius:14px;background:rgba(239,68,68,0.16);border:1px solid #ef4444;text-align:center;font-size:12px;color:#fca5a5;">
          🚫 Aapne <b>${esc(u.handle)}</b> ko block kiya hua hai. Unblock karne ke liye upar <b>🔓 Unblock</b> dabayein.
        </div>`
      : `<div style="padding:0 12px 14px;">
          <div id="dm-pro-tools" style="display:flex;gap:6px;margin-bottom:8px;overflow-x:auto;scrollbar-width:none;">
            <label class="t-chip" style="cursor:pointer;">📷 Photo<input type="file" accept="image/*" style="display:none;" onchange="sendChatMedia(event,'photo')" /></label>
            <label class="t-chip" style="cursor:pointer;">🎥 Video<input type="file" accept="video/*" style="display:none;" onchange="sendChatMedia(event,'video')" /></label>
            <button class="t-chip" onclick="sendQuickChatEmoji('❤️')">❤️</button>
            <button class="t-chip" onclick="sendQuickChatEmoji('😍')">😍</button>
            <button class="t-chip" onclick="sendQuickChatEmoji('🔥')">🔥</button>
            <button class="t-chip" onclick="openVideoGiftModal({uid:'${esc(u.id)}',name:'${esc(u.name)}',handle:'${esc(u.handle)}',dp:'${esc(u.dpUrl || '')}'})">🎁 Gift</button>
          </div>
          <div class="live-input-row">
            <input class="live-input" id="dm-msg-input" placeholder="Message likhein..." onkeydown="if(event.key==='Enter') sendDirectMessage()" />
            <button class="send-gift-btn" onclick="sendDirectMessage()">Send ➤</button>
          </div>
        </div>`
    }`;
  ov.classList.add('active');
  const box = document.getElementById('dm-chat-msgs');
  if (box) box.scrollTop = box.scrollHeight;
};

window.sendQuickChatEmoji = function (em) {
  const i = document.getElementById('dm-msg-input');
  if (i) { i.value += em; i.focus(); }
};
window.sendChatMedia = async function (e, kind) {
  const f = e.target.files && e.target.files[0];
  const myUid = auth.currentUser ? auth.currentUser.uid : '';
  const uId = state.activeChatUserId;
  if (!f || !myUid || !uId) return;
  showToast('⏳ Media bhej rahe hain...');
  try {
    const url = await uploadMediaCld(f);
    await addDoc(collection(db, 'messages'), {
      fromUid: myUid, toUid: uId, text: `${kind === 'photo' ? '📷 Photo' : '🎥 Video'}: ${url}`, createdAt: Date.now()
    });
    showToast('✅ Sent!');
  } catch { showToast('⚠️ Media send error'); }
};
window.openChatThreeDot = function (uid) {
  const isMuted = mutedChats.includes(uid);
  const blocked = typeof isUserBlocked === 'function' && isUserBlocked(uid);
  document.getElementById('modal-backdrop').style.zIndex = '95';
  document.getElementById('modal-content').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <span style="font-size:15px;font-weight:800;">⋮ Chat Options</span>
      <button class="icon-btn" onclick="closeModal()">✕</button>
    </div>
    <button class="follow-btn" style="width:100%;padding:11px;margin-bottom:8px;background:#230c4a;" onclick="closeModal();openUserPublicProfile('${esc(uid)}')">👤 View Profile</button>
    <button class="follow-btn" style="width:100%;padding:11px;margin-bottom:8px;background:#230c4a;" onclick="if(${isMuted}) mutedChats=mutedChats.filter(x=>x!=='${uid}'); else mutedChats.push('${uid}'); savePref('tn_muted_chats',mutedChats); showToast('🔔 Updated!'); closeModal();">${isMuted ? '🔊 Unmute Chat' : '🔕 Mute Chat'}</button>
    <button class="follow-btn" style="width:100%;padding:11px;margin-bottom:8px;background:#230c4a;" onclick="reportCloudUser && reportCloudUser('${esc(uid)}')">🚩 Report User</button>
    <button class="primary-btn" style="background:${blocked ? '#22c55e' : '#ef4444'};" onclick="closeModal();toggleChatBlock('${esc(uid)}')">${blocked ? '🔓 Unblock User' : '🚫 Block User'}</button>`;
  document.getElementById('modal-backdrop').classList.add('active');
};

/* ================= 6. INBOX PAGE & CREATE (+) ================= */
(function upgradeInboxHeader() {
  const scr = document.getElementById('screen-inbox'); if (!scr) return;
  const hdr = scr.querySelector('.top-header');
  if (hdr && !document.getElementById('inbox-pro-actions')) {
    const act = document.createElement('div');
    act.id = 'inbox-pro-actions';
    act.style.cssText = 'display:flex;gap:6px;';
    act.innerHTML = `<button class="icon-btn" onclick="toggleInboxSearch()">🔍</button>`;
    hdr.appendChild(act);
  }
  const mp = document.getElementById('inbox-messages-panel');
  if (mp && !document.getElementById('inbox-pro-tabs')) {
    const bar = document.createElement('div');
    bar.id = 'inbox-pro-tabs';
    bar.innerHTML = `
      <input class="input-field" id="inbox-search-inp" style="display:none;margin-bottom:8px;" placeholder="🔍 Search messages..." oninput="inboxSearchTerm=this.value.toLowerCase();renderDMUsers()" />
      <div class="tabs-row" style="margin:0 0 10px;">
        <div class="tab-pill active" onclick="setInboxProTab(this,'all')">All</div>
        <div class="tab-pill" onclick="setInboxProTab(this,'primary')">Primary</div>
        <div class="tab-pill" onclick="setInboxProTab(this,'requests')">Requests</div>
        <div class="tab-pill" onclick="setInboxProTab(this,'unread')">Unread</div>
      </div>`;
    mp.insertBefore(bar, mp.firstChild);
  }
})();

window.toggleInboxSearch = function () {
  const el = document.getElementById('inbox-search-inp');
  if (el) { el.style.display = el.style.display === 'none' ? 'block' : 'none'; if (el.style.display === 'block') el.focus(); }
};
window.setInboxProTab = function (el, t) {
  el.parentElement.querySelectorAll('.tab-pill').forEach(x => x.classList.remove('active'));
  el.classList.add('active');
  inboxFilterTab = t;
  window.renderDMUsers();
};

window.renderDMUsers = function () {
  window.updateInboxUnreadBadge();
  const box = document.getElementById('dm-list-box'); if (!box) return;
  let list = (state.usersList || []).filter(u => !(state.blockedUsers || []).includes(u.id));
  if (inboxSearchTerm) list = list.filter(u => (u.handle + ' ' + u.name).toLowerCase().includes(inboxSearchTerm));
  if (inboxFilterTab === 'primary') list = list.filter(u => u.youFollow && u.followsYou);
  else if (inboxFilterTab === 'requests') list = list.filter(u => u.followsYou && !u.youFollow);
  else if (inboxFilterTab === 'unread') list = list.filter(u => getUnreadCountForUser(u) > 0);

  if (!list.length) {
    box.innerHTML = '<div class="card-box" style="text-align:center;color:#c4b5fd;font-size:12px;">Is tab mein abhi koi chat nahi hai.</div>';
    return;
  }
  box.innerHTML = list.map(u => {
    const mutual = u.youFollow && u.followsYou;
    const liveRoom = getLiveRoomForUid(u.id);
    const unread = getUnreadCountForUser(u);
    const lastMsg = u.messages && u.messages.length ? u.messages[u.messages.length - 1].text : (mutual ? 'Say Hi 👋' : 'Follow back to chat');
    const av = u.dpUrl ? `background-image:url('${u.dpUrl}');` : '';
    const unreadBadge = unread > 0
      ? `<span style="background:#ef4444;color:#fff;font-size:10px;font-weight:800;padding:2px 7px;border-radius:10px;margin-right:4px;white-space:nowrap;">${unread} ${unread === 1 ? 'message' : 'messages'}</span>`
      : '';
    const btn = mutual
      ? `<div style="display:flex;align-items:center;gap:4px;">${unreadBadge}<button class="follow-btn" style="background:linear-gradient(90deg,#facc15,#eab308);color:#2e1065;font-weight:800;" onclick="openChatWithUser('${u.id}')">💬 Chat</button></div>`
      : `<button class="follow-btn ${u.youFollow ? 'following' : ''}" onclick="toggleUserFollow('${u.id}')">${u.youFollow ? 'Following' : '+ Follow Back'}</button>`;
    return `
      <div class="card-box" style="padding:11px 12px;margin-bottom:8px;${unread > 0 ? 'border-color:var(--gold);' : ''}">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
          <div style="display:flex;align-items:center;gap:9px;min-width:0;cursor:pointer;" onclick="openUserPublicProfile('${u.id}')">
            <div style="position:relative;flex-shrink:0;" onclick="event.stopPropagation();if(getLiveRoomForUid('${esc(u.id)}')){window.watchAgoraLive('${esc(u.id)}');}else{openUserPublicProfile('${esc(u.id)}');}">
              <div class="mini-avatar ${liveRoom ? 'live-dp-ring' : ''}" style="width:40px;height:40px;${av}">${u.dpUrl ? '' : '👤'}</div>
              ${liveRoom ? '<span style="position:absolute;bottom:-4px;left:50%;transform:translateX(-50%);background:#ef4444;color:#fff;font-size:7.5px;font-weight:900;padding:0 4px;border-radius:5px;border:1px solid #fff;">LIVE</span>' : ''}
            </div>
            <div style="min-width:0;">
              <div style="font-size:13px;font-weight:800;">${esc(u.handle)}</div>
              <div style="font-size:11px;color:${unread > 0 ? '#fde047' : '#c4b5fd'};font-weight:${unread > 0 ? '700' : '400'};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:155px;">${esc(lastMsg)}</div>
            </div>
          </div>
          ${btn}
        </div>
      </div>`;
  }).join('');
};

window.openUploadModal = function () {
  pauseAllFeedVideos();
  document.getElementById('modal-backdrop').style.zIndex = '95';
  document.getElementById('modal-content').innerHTML = `
    <div style="font-size:16px;font-weight:900;margin-bottom:12px;text-align:center;">➕ Create on Tikki Nova</div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px;">
      <div class="pack-card" onclick="closeModal();openVideoStudio(true);"><div style="font-size:24px;">📸</div><div style="font-size:12px;font-weight:800;margin-top:4px;">Create Photo Post</div></div>
      <div class="pack-card" onclick="closeModal();openVideoStudio(true);"><div style="font-size:24px;">🎥</div><div style="font-size:12px;font-weight:800;margin-top:4px;">Upload Video</div></div>
      <div class="pack-card" onclick="closeModal();openVideoStudio(false);"><div style="font-size:24px;">🎬</div><div style="font-size:12px;font-weight:800;margin-top:4px;">Create Reel</div></div>
      <div class="pack-card" onclick="closeModal();openStoryStudio();"><div style="font-size:24px;">📖</div><div style="font-size:12px;font-weight:800;margin-top:4px;">Create Story</div></div>
      <div class="pack-card" style="border-color:#ef4444;" onclick="closeModal();openLiveScreen(true);"><div style="font-size:24px;">🔴</div><div style="font-size:12px;font-weight:800;margin-top:4px;color:#fca5a5;">Go Live</div></div>
      <div class="pack-card" onclick="closeModal();openCreateTextPostModal();"><div style="font-size:24px;">📝</div><div style="font-size:12px;font-weight:800;margin-top:4px;">Create Text Post</div></div>
    </div>
    <button class="primary-btn" onclick="closeModal()">Cancel</button>`;
  document.getElementById('modal-backdrop').classList.add('active');
};

window.openCreateTextPostModal = function () {
  document.getElementById('modal-backdrop').style.zIndex = '95';
  document.getElementById('modal-content').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <span style="font-size:16px;font-weight:800;">📝 Create Text Post</span>
      <button class="icon-btn" onclick="closeModal()">✕</button>
    </div>
    <textarea class="input-field" id="txt-post-body" rows="4" placeholder="Apne vichar, shayari ya status likhein..."></textarea>
    <button class="gold-btn" onclick="publishTextPost()">Post Now ➤</button>`;
  document.getElementById('modal-backdrop').classList.add('active');
};

window.publishTextPost = async function () {
  const u = auth.currentUser;
  const txt = (document.getElementById('txt-post-body')?.value || '').trim();
  if (!u || !txt) { showToast('⚠️ Kuch likhein!'); return; }
  closeModal();
  const c = document.createElement('canvas'); c.width = 720; c.height = 960;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 720, 960);
  g.addColorStop(0, '#3b0764'); g.addColorStop(1, '#db2777');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 720, 960);
  ctx.fillStyle = '#fff'; ctx.font = 'bold 40px sans-serif'; ctx.textAlign = 'center';
  (txt.match(/.{1,26}/g) || [txt]).slice(0, 8).forEach((line, idx) => ctx.fillText(line, 360, 360 + idx * 54));
  try {
    showToast('⏳ Posting Text...');
    const blob = await (await fetch(c.toDataURL('image/jpeg', 0.88))).blob();
    const url = await uploadMediaCld(blob);
    await addDoc(collection(db, 'posts'), {
      id: Date.now(), uid: u.uid, authorName: state.profile.name, authorHandle: state.profile.handle,
      authorDp: state.profile.dpUrl || '', type: 'photo', caption: txt, mediaUrl: url,
      filter: 'none', music: 'Original Sound - Tikki Nova', emoji: '📝',
      likes: 0, likedBy: [], comments: 0, shares: 0, saves: 0, views: 1, createdAt: Date.now()
    });
    showToast('🎉 Text Post Published!');
  } catch { showToast('⚠️ Post error'); }
};
/* ================= 7. FULL-SCREEN REEL & STORY EDITOR (UI & CANVAS) ================= */
const _edBgs = [
  'linear-gradient(155deg,#3b0764,#831843,#1e0536)',
  'linear-gradient(155deg,#0f172a,#1e3a8a,#312e81)',
  'linear-gradient(155deg,#064e3b,#047857,#022c22)',
  'linear-gradient(155deg,#7c2d12,#be123c,#3b0764)',
  'linear-gradient(155deg,#111827,#000000)'
];

function createEditorState(kind) {
  return {
    kind, mediaUrl: '', mediaType: '', filter: 'none',
    music: kind === 'story' ? 'Tikki Nova Beat 🎶' : 'Original Sound - Tikki Nova',
    bgIdx: 0, mediaScale: 1, caption: '', privacy: 'Public',
    trimStart: 0, trimEnd: 0, items: [], selectedId: null,
    drawStrokes: [], drawMode: false, drawColor: '#facc15',
    camFacing: 'user', captureMode: 'video',
    recording: false, recSec: 0, recTimer: null, mediaRecorder: null, chunks: []
  };
}

let _ed = { reel: createEditorState('reel'), story: createEditorState('story') };
function getEd(kind) { return _ed[kind]; }

function stopEditorCamera(kind) {
  const ed = getEd(kind);
  clearInterval(ed.recTimer);
  ed.recording = false;
  const ov = document.getElementById(kind === 'reel' ? 'overlay-video-studio' : 'overlay-story-studio');
  const camV = ov?.querySelector('.ed-cam-video');
  if (camV && camV.srcObject) {
    camV.srcObject.getTracks().forEach(t => t.stop());
    camV.srcObject = null;
  }
  const medV = ov?.querySelector('.ed-media-video');
  if (medV) medV.pause();
}

function buildProEditorDom(kind) {
  const ovId = kind === 'reel' ? 'overlay-video-studio' : 'overlay-story-studio';
  const ov = document.getElementById(ovId);
  if (!ov) return null;
  const isReel = kind === 'reel';
  const titleHtml = isReel ? 'Shoot &amp; <span style="color:#facc15;">Edit</span>' : 'Create <span style="color:#facc15;">Story</span>';
  const postTxt = isReel ? 'Post Now ➤' : 'Post Story ➤';

  ov.innerHTML = `
    <div class="ed-stage" style="position:relative;flex:1;width:100%;height:100%;overflow:hidden;background:${_edBgs[0]};touch-action:none;user-select:none;">
      <video class="ed-cam-video" autoplay muted playsinline style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:none;z-index:1;"></video>
      <video class="ed-media-video" autoplay loop playsinline style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:none;z-index:1;"></video>
      <img class="ed-media-img" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:none;z-index:1;" alt="Preview" />
      <canvas class="ed-draw-canvas" style="position:absolute;inset:0;width:100%;height:100%;z-index:4;pointer-events:none;"></canvas>
      <div class="ed-items-layer" style="position:absolute;inset:0;z-index:6;pointer-events:none;"></div>

      <div class="ed-empty-hint" style="position:absolute;inset:0;z-index:2;display:flex;flex-direction:column;align-items:center;justify-content:center;pointer-events:none;text-align:center;padding:24px;">
        <div style="font-size:56px;margin-bottom:8px;">${isReel ? '🎬' : '✨'}</div>
        <div style="font-size:13.5px;font-weight:800;color:#fde047;">${isReel ? 'Camera se Shoot karein ya Gallery kholein' : 'Photo/Video, Text, Stickers ya Draw add karein'}</div>
      </div>

      <div style="position:absolute;top:0;left:0;right:0;z-index:15;display:flex;align-items:center;justify-content:space-between;padding:12px 14px;background:linear-gradient(180deg,rgba(0,0,0,0.68),transparent);">
        <button class="icon-btn" style="background:rgba(15,5,32,0.72);border:1px solid rgba(255,255,255,0.22);" onclick="window.edClose('${kind}')">✕</button>
        <div style="font-size:16px;font-weight:900;text-shadow:0 2px 6px #000;">${titleHtml}</div>
        <button class="gold-btn" style="width:auto;padding:7px 14px;font-size:12px;border-radius:20px;box-shadow:0 4px 14px rgba(250,204,21,0.35);" onclick="window.edPublish('${kind}')">${postTxt}</button>
      </div>

      <div class="ed-music-pill" style="position:absolute;top:58px;left:14px;z-index:12;background:rgba(0,0,0,0.62);border:1px solid rgba(250,204,21,0.65);padding:4px 10px;border-radius:16px;font-size:11px;font-weight:700;color:#fde047;max-width:65%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">🎵 ${esc(getEd(kind).music)}</div>

      <div class="ed-right-rail" style="position:absolute;right:10px;top:64px;z-index:15;display:flex;flex-direction:column;gap:9px;align-items:center;">
        ${[
          ['Aa', 'Text', `window.edOpenText('${kind}')`],
          ['😊', 'Stickers', `window.edOpenStickers('${kind}')`],
          ['🎵', 'Music', `window.edOpenMusic('${kind}')`],
          ['✨', 'Effects', `window.edOpenEffects('${kind}')`],
          ['〰️', 'Draw', `window.edToggleDraw('${kind}')`],
          ['⬇️', 'Save', `window.edSaveDownload('${kind}')`],
          ['⋯', 'More', `window.edOpenMore('${kind}')`]
        ].map(([ic, lbl, fn]) => `
          <button onclick="${fn}" style="background:none;border:none;color:#fff;display:flex;flex-direction:column;align-items:center;gap:2px;cursor:pointer;">
            <span style="width:40px;height:40px;border-radius:50%;background:rgba(15,5,32,0.72);border:1px solid rgba(255,255,255,0.28);backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;font-size:${ic === 'Aa' ? '14px;font-weight:900' : '17px'};">${ic}</span>
            <span style="font-size:10px;font-weight:700;text-shadow:0 1px 4px #000;">${lbl}</span>
          </button>`).join('')}
      </div>

      <div class="ed-zoom-controls" style="display:none;position:absolute;left:14px;bottom:100px;z-index:16;background:rgba(15,5,32,0.82);border:1px solid rgba(255,255,255,0.25);border-radius:20px;padding:4px 8px;gap:8px;align-items:center;">
        <button class="t-chip" style="padding:3px 9px;" onclick="window.edZoomSelected('${kind}',-0.18)">➖</button>
        <span style="font-size:10.5px;font-weight:800;color:#fde047;">Zoom</span>
        <button class="t-chip" style="padding:3px 9px;" onclick="window.edZoomSelected('${kind}',0.18)">➕</button>
      </div>

      <div class="ed-draw-bar" style="display:none;position:absolute;left:12px;right:12px;bottom:22px;z-index:18;background:rgba(15,5,32,0.92);border:1px solid var(--gold);border-radius:18px;padding:10px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <div style="display:flex;gap:7px;">
            ${['#ffffff', '#facc15', '#ec4899', '#ef4444', '#38bdf8', '#22c55e', '#000000'].map(col => `
              <span onclick="window.edSetDrawColor('${kind}','${col}')" style="width:24px;height:24px;border-radius:50%;background:${col};border:2px solid #fff;cursor:pointer;"></span>`).join('')}
          </div>
          <div style="display:flex;gap:6px;">
            <button class="t-chip" onclick="window.edUndoDraw('${kind}')">↩️ Undo</button>
            <button class="t-chip" onclick="window.edClearDraw('${kind}')">🗑️ Clear</button>
            <button class="gold-btn" style="width:auto;padding:5px 12px;font-size:11px;" onclick="window.edToggleDraw('${kind}',false)">✓ Done</button>
          </div>
        </div>
      </div>

      <div class="ed-shutter-bar" style="position:absolute;left:12px;right:12px;bottom:18px;z-index:14;display:flex;flex-direction:column;align-items:center;gap:8px;">
        <div style="display:flex;gap:8px;">
          <button class="t-chip active" onclick="window.edOpenGalleryPick('${kind}')">📁 Gallery</button>
          ${isReel ? `<button class="t-chip ed-mode-vid active" onclick="window.edSetCaptureMode('${kind}','video')">🎬 Video</button>` : ''}
          ${isReel ? `<button class="t-chip ed-mode-pho" onclick="window.edSetCaptureMode('${kind}','photo')">📸 Photo</button>` : ''}
          ${isReel ? `<button class="t-chip" onclick="window.edFlipCam('${kind}')">🔄 Flip</button>` : ''}
        </div>
        ${isReel ? `<button class="rec-btn ed-rec-btn" onclick="window.edShutter('${kind}')">REC</button>` : ''}
      </div>

      <div class="ed-sub-drawer" style="display:none;position:absolute;left:10px;right:10px;bottom:14px;z-index:20;background:rgba(18,6,38,0.95);border:1.5px solid #a855f7;border-radius:20px;padding:12px;backdrop-filter:blur(10px);"></div>

      <div class="ed-trash-zone" style="display:none;position:absolute;left:18px;right:18px;bottom:16px;height:68px;z-index:22;border-radius:20px;border:2px dashed rgba(244,63,94,0.85);background:rgba(127,29,29,0.55);backdrop-filter:blur(6px);align-items:center;justify-content:center;flex-direction:column;gap:2px;transition:transform 0.15s,background 0.15s;">
        <span style="font-size:22px;">🗑️</span>
        <span style="font-size:11.5px;font-weight:800;color:#fecdd3;">Drag to Delete</span>
      </div>
    </div>`;

  bindEditorTouchInteractions(kind);
  return ov;
}

function redrawEditorCanvas(kind) {
  const ov = document.getElementById(kind === 'reel' ? 'overlay-video-studio' : 'overlay-story-studio');
  const cvs = ov?.querySelector('.ed-draw-canvas');
  const stage = ov?.querySelector('.ed-stage');
  if (!cvs || !stage) return;
  const w = stage.clientWidth || 380, h = stage.clientHeight || 680;
  if (cvs.width !== w || cvs.height !== h) { cvs.width = w; cvs.height = h; }
  const ctx = cvs.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  const ed = getEd(kind);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ed.drawStrokes.forEach(s => {
    if (!s.pts || !s.pts.length) return;
    ctx.strokeStyle = s.color || '#fff';
    ctx.lineWidth = s.size || 5;
    ctx.beginPath();
    s.pts.forEach((p, i) => {
      const px = p.x * w, py = p.y * h;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
  });
}

function renderEditorItems(kind) {
  const ov = document.getElementById(kind === 'reel' ? 'overlay-video-studio' : 'overlay-story-studio');
  const layer = ov?.querySelector('.ed-items-layer');
  const zCtrl = ov?.querySelector('.ed-zoom-controls');
  if (!layer) return;
  const ed = getEd(kind);

  layer.innerHTML = ed.items.map(it => {
    const sel = it.id === ed.selectedId;
    const boxStyle = sel
      ? 'border:1.5px dashed #ffffff;background:rgba(0,0,0,0.22);border-radius:10px;padding:6px 10px;'
      : 'padding:6px 10px;';
    const delBtn = sel
      ? `<span class="ed-item-del" data-id="${it.id}" style="position:absolute;top:-11px;right:-11px;width:22px;height:22px;border-radius:50%;background:#111827;border:1.5px solid #fff;color:#fff;font-size:12px;font-weight:900;display:flex;align-items:center;justify-content:center;cursor:pointer;z-index:5;">✕</span>`
      : '';
    const inner = it.kind === 'emoji'
      ? `<span style="font-size:50px;line-height:1;display:block;">${esc(it.value)}</span>`
      : `<span style="font-size:21px;font-weight:900;color:${esc(it.color || '#fff')};text-shadow:0 2px 8px rgba(0,0,0,0.85);white-space:pre-wrap;display:block;max-width:240px;text-align:center;">${esc(it.value)}</span>`;
    return `
      <div class="ed-drag-item" data-id="${it.id}" style="position:absolute;left:${it.x}%;top:${it.y}%;transform:translate(-50%,-50%) scale(${it.scale || 1});pointer-events:auto;touch-action:none;cursor:grab;${boxStyle}">
        ${delBtn}
        ${inner}
      </div>`;
  }).join('');

  if (zCtrl) zCtrl.style.display = ed.selectedId ? 'flex' : 'none';

  layer.querySelectorAll('.ed-item-del').forEach(btn => {
    btn.addEventListener('touchstart', e => { e.stopPropagation(); }, { passive: true });
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const id = Number(btn.dataset.id);
      ed.items = ed.items.filter(x => x.id !== id);
      if (ed.selectedId === id) ed.selectedId = null;
      renderEditorItems(kind);
    });
  });
}

function updateEditorMediaView(kind) {
  const ov = document.getElementById(kind === 'reel' ? 'overlay-video-studio' : 'overlay-story-studio');
  if (!ov) return;
  const ed = getEd(kind);
  const stage = ov.querySelector('.ed-stage');
  const camV = ov.querySelector('.ed-cam-video');
  const medV = ov.querySelector('.ed-media-video');
  const medI = ov.querySelector('.ed-media-img');
  const hint = ov.querySelector('.ed-empty-hint');
  const shBar = ov.querySelector('.ed-shutter-bar');

  if (stage) stage.style.background = _edBgs[ed.bgIdx % _edBgs.length];

  const hasMedia = !!ed.mediaUrl;
  const hasCam = !!(camV && camV.srcObject && camV.style.display !== 'none');
  if (hint) hint.style.display = (hasMedia || hasCam || ed.items.length || ed.drawStrokes.length) ? 'none' : 'flex';
  if (shBar) shBar.style.display = (!hasMedia && !ed.drawMode) ? 'flex' : 'none';

  if (medV) {
    medV.style.filter = ed.filter || 'none';
    medV.style.transform = `scale(${ed.mediaScale || 1})`;
  }
  if (medI) {
    medI.style.filter = ed.filter || 'none';
    medI.style.transform = `scale(${ed.mediaScale || 1})`;
  }
  if (camV) {
    camV.style.filter = ed.filter || 'none';
    camV.style.transform = ed.camFacing === 'user' ? 'scaleX(-1)' : 'none';
  }
}
/* ================= 8. EDITOR GESTURES (DRAG, PINCH ZOOM, TRASH, TOOLS) ================= */
function bindEditorTouchInteractions(kind) {
  const ov = document.getElementById(kind === 'reel' ? 'overlay-video-studio' : 'overlay-story-studio');
  const stage = ov?.querySelector('.ed-stage');
  const trash = ov?.querySelector('.ed-trash-zone');
  if (!stage || stage.dataset.bound) return;
  stage.dataset.bound = '1';

  let dragItem = null;
  let pinchMode = null;
  let pinchStartDist = 0;
  let pinchStartScale = 1;
  let activeStroke = null;
  const touchDist = (t1, t2) => Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);

  stage.addEventListener('touchstart', e => {
    const ed = getEd(kind);
    const rect = stage.getBoundingClientRect();

    if (ed.drawMode && e.touches.length === 1) {
      const t = e.touches[0];
      activeStroke = {
        color: ed.drawColor, size: 5,
        pts: [{ x: (t.clientX - rect.left) / rect.width, y: (t.clientY - rect.top) / rect.height }]
      };
      ed.drawStrokes.push(activeStroke);
      redrawEditorCanvas(kind);
      return;
    }

    if (e.touches.length === 2) {
      dragItem = null;
      if (trash) trash.style.display = 'none';
      pinchStartDist = touchDist(e.touches[0], e.touches[1]);
      if (ed.selectedId) {
        const it = ed.items.find(x => x.id === ed.selectedId);
        if (it) { pinchMode = 'item'; pinchStartScale = it.scale || 1; return; }
      }
      pinchMode = 'media';
      pinchStartScale = ed.mediaScale || 1;
      return;
    }

    const itemEl = e.target.closest('.ed-drag-item');
    if (itemEl && !e.target.closest('.ed-item-del')) {
      const id = Number(itemEl.dataset.id);
      ed.selectedId = id;
      dragItem = ed.items.find(x => x.id === id) || null;
      renderEditorItems(kind);
      if (trash) trash.style.display = 'flex';
    } else if (!e.target.closest('button') && !e.target.closest('.ed-sub-drawer') && !e.target.closest('.ed-zoom-controls') && !e.target.closest('.ed-shutter-bar')) {
      if (ed.selectedId) { ed.selectedId = null; renderEditorItems(kind); }
    }
  }, { passive: true });

  stage.addEventListener('touchmove', e => {
    const ed = getEd(kind);
    const rect = stage.getBoundingClientRect();

    if (ed.drawMode && activeStroke && e.touches.length === 1) {
      e.preventDefault();
      const t = e.touches[0];
      activeStroke.pts.push({ x: (t.clientX - rect.left) / rect.width, y: (t.clientY - rect.top) / rect.height });
      redrawEditorCanvas(kind);
      return;
    }

    if (pinchMode && e.touches.length === 2 && pinchStartDist > 10) {
      e.preventDefault();
      const ratio = touchDist(e.touches[0], e.touches[1]) / pinchStartDist;
      const nextScale = Math.max(0.45, Math.min(3.5, pinchStartScale * ratio));
      if (pinchMode === 'item' && ed.selectedId) {
        const it = ed.items.find(x => x.id === ed.selectedId);
        if (it) {
          it.scale = Number(nextScale.toFixed(2));
          const el = stage.querySelector(`.ed-drag-item[data-id="${it.id}"]`);
          if (el) el.style.transform = `translate(-50%,-50%) scale(${it.scale})`;
        }
      } else if (pinchMode === 'media') {
        ed.mediaScale = Math.max(1, Math.min(3, Number(nextScale.toFixed(2))));
        updateEditorMediaView(kind);
      }
      return;
    }

    if (dragItem && e.touches.length === 1) {
      e.preventDefault();
      const t = e.touches[0];
      dragItem.x = Math.max(6, Math.min(94, ((t.clientX - rect.left) / rect.width) * 100));
      dragItem.y = Math.max(10, Math.min(92, ((t.clientY - rect.top) / rect.height) * 100));
      const el = stage.querySelector(`.ed-drag-item[data-id="${dragItem.id}"]`);
      if (el) { el.style.left = dragItem.x + '%'; el.style.top = dragItem.y + '%'; }
      if (trash) {
        const tr = trash.getBoundingClientRect();
        const over = t.clientY >= tr.top - 10;
        trash.style.background = over ? 'rgba(239,68,68,0.88)' : 'rgba(127,29,29,0.55)';
        trash.style.transform = over ? 'scale(1.04)' : 'scale(1)';
        dragItem._overTrash = over;
      }
    }
  }, { passive: false });

  const endTouch = () => {
    const ed = getEd(kind);
    activeStroke = null;
    pinchMode = null;
    if (dragItem) {
      if (dragItem._overTrash) {
        ed.items = ed.items.filter(x => x.id !== dragItem.id);
        if (ed.selectedId === dragItem.id) ed.selectedId = null;
        renderEditorItems(kind);
        showToast('🗑️ Deleted!');
      }
      dragItem = null;
    }
    if (trash) {
      trash.style.display = 'none';
      trash.style.background = 'rgba(127,29,29,0.55)';
      trash.style.transform = 'scale(1)';
    }
  };
  stage.addEventListener('touchend', endTouch);
  stage.addEventListener('touchcancel', endTouch);

  stage.addEventListener('mousedown', e => {
    const ed = getEd(kind);
    const itemEl = e.target.closest('.ed-drag-item');
    if (itemEl && !e.target.closest('.ed-item-del')) {
      const id = Number(itemEl.dataset.id);
      ed.selectedId = id;
      dragItem = ed.items.find(x => x.id === id) || null;
      renderEditorItems(kind);
      if (trash) trash.style.display = 'flex';
    }
  });
  window.addEventListener('mousemove', e => {
    if (!dragItem) return;
    const rect = stage.getBoundingClientRect();
    dragItem.x = Math.max(6, Math.min(94, ((e.clientX - rect.left) / rect.width) * 100));
    dragItem.y = Math.max(10, Math.min(92, ((e.clientY - rect.top) / rect.height) * 100));
    const el = stage.querySelector(`.ed-drag-item[data-id="${dragItem.id}"]`);
    if (el) { el.style.left = dragItem.x + '%'; el.style.top = dragItem.y + '%'; }
    if (trash) {
      const tr = trash.getBoundingClientRect();
      const over = e.clientY >= tr.top - 10;
      trash.style.background = over ? 'rgba(239,68,68,0.88)' : 'rgba(127,29,29,0.55)';
      dragItem._overTrash = over;
    }
  });
  window.addEventListener('mouseup', endTouch);
}

window.edZoomSelected = function (kind, delta) {
  const ed = getEd(kind);
  const it = ed.items.find(x => x.id === ed.selectedId);
  if (!it) return;
  it.scale = Math.max(0.45, Math.min(3.5, Number(((it.scale || 1) + delta).toFixed(2))));
  renderEditorItems(kind);
};

function openSubDrawer(kind, html) {
  const ov = document.getElementById(kind === 'reel' ? 'overlay-video-studio' : 'overlay-story-studio');
  const dr = ov?.querySelector('.ed-sub-drawer');
  if (!dr) return;
  dr.innerHTML = html;
  dr.style.display = 'block';
}
window.edCloseDrawer = function (kind) {
  const ov = document.getElementById(kind === 'reel' ? 'overlay-video-studio' : 'overlay-story-studio');
  const dr = ov?.querySelector('.ed-sub-drawer');
  if (dr) dr.style.display = 'none';
};

window.edOpenText = function (kind) {
  getEd(kind).drawMode = false;
  openSubDrawer(kind, `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
      <span style="font-size:13.5px;font-weight:800;">Aa Add Text</span>
      <button class="icon-btn" style="width:28px;height:28px;" onclick="window.edCloseDrawer('${kind}')">✕</button>
    </div>
    <input class="input-field" id="ed-txt-inp-${kind}" placeholder="Screen par likhne ke liye text daalein..." style="margin-bottom:8px;" />
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
      <div style="display:flex;gap:6px;">
        ${['#ffffff', '#facc15', '#ec4899', '#38bdf8', '#4ade80', '#ef4444'].map(c => `
          <span onclick="document.getElementById('ed-txt-inp-${kind}').dataset.col='${c}';this.parentElement.querySelectorAll('span').forEach(s=>s.style.transform='scale(1)');this.style.transform='scale(1.25)';" style="width:22px;height:22px;border-radius:50%;background:${c};border:2px solid #fff;cursor:pointer;"></span>`).join('')}
      </div>
      <button class="gold-btn" style="width:auto;padding:7px 14px;font-size:12px;" onclick="window.edAddTextItem('${kind}')">✓ Add</button>
    </div>`);
  setTimeout(() => document.getElementById(`ed-txt-inp-${kind}`)?.focus(), 80);
};
window.edAddTextItem = function (kind) {
  const inp = document.getElementById(`ed-txt-inp-${kind}`);
  const val = inp ? inp.value.trim() : '';
  if (!val) { showToast('⚠️ Kuch text likhein'); return; }
  const ed = getEd(kind);
  const id = Date.now();
  ed.items.push({ id, kind: 'text', value: val, color: inp.dataset.col || '#ffffff', x: 50, y: 45, scale: 1 });
  ed.selectedId = id;
  window.edCloseDrawer(kind);
  renderEditorItems(kind);
  updateEditorMediaView(kind);
  showToast('👆 Ungli se drag & 2 ungliyon se zoom karein!');
};

window.edOpenStickers = function (kind) {
  getEd(kind).drawMode = false;
  const list = ['😍', '🔥', '👑', '❤️', '💃', '✨', '🎉', '🥳', '🌹', '💎', '🦋', '😎', '🫶', '🎶', '💯', '🤩'];
  openSubDrawer(kind, `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
      <span style="font-size:13.5px;font-weight:800;">😊 Stickers &amp; Emoji</span>
      <button class="icon-btn" style="width:28px;height:28px;" onclick="window.edCloseDrawer('${kind}')">✕</button>
    </div>
    <div style="display:grid;grid-template-columns:repeat(8,1fr);gap:6px;text-align:center;">
      ${list.map(em => `<span style="font-size:26px;cursor:pointer;" onclick="window.edAddSticker('${kind}','${em}')">${em}</span>`).join('')}
    </div>`);
};
window.edAddSticker = function (kind, em) {
  const ed = getEd(kind);
  const id = Date.now();
  ed.items.push({ id, kind: 'emoji', value: em, x: 50, y: 42, scale: 1 });
  ed.selectedId = id;
  window.edCloseDrawer(kind);
  renderEditorItems(kind);
  updateEditorMediaView(kind);
};

window.edOpenMusic = function (kind) {
  const tracks = ['Original Sound - Tikki Nova', 'Tikki Nova Beat 🎶', 'Punjabi Bass Drop 🔊', 'Bollywood Remix 💃', 'Romantic Lo-Fi 💜', 'Desi Hip-Hop 🔥'];
  openSubDrawer(kind, `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
      <span style="font-size:13.5px;font-weight:800;">🎵 Select Music</span>
      <button class="icon-btn" style="width:28px;height:28px;" onclick="window.edCloseDrawer('${kind}')">✕</button>
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:6px;">
      ${tracks.map(t => `<button class="t-chip ${getEd(kind).music === t ? 'active' : ''}" onclick="window.edSetMusic('${kind}','${esc(t)}')">🎵 ${esc(t)}</button>`).join('')}
    </div>`);
};
window.edSetMusic = function (kind, track) {
  getEd(kind).music = track;
  const ov = document.getElementById(kind === 'reel' ? 'overlay-video-studio' : 'overlay-story-studio');
  const pill = ov?.querySelector('.ed-music-pill');
  if (pill) pill.textContent = '🎵 ' + track;
  window.edCloseDrawer(kind);
  showToast('🎵 ' + track);
};

window.edOpenEffects = function (kind) {
  const flts = [['✨ Normal', 'none'], ['💜 Neon', 'saturate(1.85) hue-rotate(25deg)'], ['🌟 Gold', 'sepia(0.5) saturate(1.6)'], ['🎬 B&W', 'grayscale(1) contrast(1.25)'], ['🔥 Warm', 'contrast(1.25) saturate(1.6) brightness(1.05)'], ['❄️ Cool', 'hue-rotate(180deg) saturate(1.3)']];
  openSubDrawer(kind, `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
      <span style="font-size:13.5px;font-weight:800;">✨ Filters &amp; Effects</span>
      <button class="icon-btn" style="width:28px;height:28px;" onclick="window.edCloseDrawer('${kind}')">✕</button>
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:6px;">
      ${flts.map(([n, f]) => `<button class="t-chip ${getEd(kind).filter === f ? 'active' : ''}" onclick="window.edSetFilter('${kind}','${f}')">${n}</button>`).join('')}
    </div>`);
};
window.edSetFilter = function (kind, f) { getEd(kind).filter = f; updateEditorMediaView(kind); window.edCloseDrawer(kind); };

window.edToggleDraw = function (kind, forceVal) {
  const ed = getEd(kind);
  ed.drawMode = typeof forceVal === 'boolean' ? forceVal : !ed.drawMode;
  window.edCloseDrawer(kind);
  const ov = document.getElementById(kind === 'reel' ? 'overlay-video-studio' : 'overlay-story-studio');
  const dBar = ov?.querySelector('.ed-draw-bar');
  const shBar = ov?.querySelector('.ed-shutter-bar');
  if (dBar) dBar.style.display = ed.drawMode ? 'block' : 'none';
  if (shBar && ed.drawMode) shBar.style.display = 'none';
  else updateEditorMediaView(kind);
  if (ed.drawMode) showToast('✏️ Screen par ungli se Draw karein!');
};
window.edSetDrawColor = function (kind, col) { getEd(kind).drawColor = col; showToast('🎨 Brush Color Selected'); };
window.edUndoDraw = function (kind) { getEd(kind).drawStrokes.pop(); redrawEditorCanvas(kind); };
window.edClearDraw = function (kind) { getEd(kind).drawStrokes = []; redrawEditorCanvas(kind); };

window.edOpenGalleryPick = function (kind) {
  openSubDrawer(kind, `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <span style="font-size:14px;font-weight:800;">📁 Phone Gallery se Chunein</span>
      <button class="icon-btn" style="width:28px;height:28px;" onclick="window.edCloseDrawer('${kind}')">✕</button>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
      <label class="pack-card" style="cursor:pointer;">
        <div style="font-size:28px;">🖼️</div>
        <div style="font-size:13px;font-weight:800;margin-top:4px;">Photo</div>
        <input type="file" accept="image/*" style="display:none;" onchange="window.edHandleFile('${kind}',event)" />
      </label>
      <label class="pack-card" style="cursor:pointer;">
        <div style="font-size:28px;">🎬</div>
        <div style="font-size:13px;font-weight:800;margin-top:4px;">Video</div>
        <input type="file" accept="video/*" style="display:none;" onchange="window.edHandleFile('${kind}',event)" />
      </label>
    </div>`);
};

window.edHandleFile = function (kind, e) {
  const f = e.target.files && e.target.files[0];
  if (!f) return;
  window.edCloseDrawer(kind);
  stopEditorCamera(kind);
  const ed = getEd(kind);
  const ov = document.getElementById(kind === 'reel' ? 'overlay-video-studio' : 'overlay-story-studio');
  const camV = ov?.querySelector('.ed-cam-video');
  const medV = ov?.querySelector('.ed-media-video');
  const medI = ov?.querySelector('.ed-media-img');
  if (camV) camV.style.display = 'none';

  const url = URL.createObjectURL(f);
  ed.mediaUrl = url; ed.mediaScale = 1;
  if (f.type.startsWith('video/')) {
    ed.mediaType = 'video';
    if (medI) { medI.style.display = 'none'; medI.src = ''; }
    if (medV) {
      medV.src = url; medV.style.display = 'block';
      medV.onloadedmetadata = () => { ed.trimStart = 0; ed.trimEnd = Math.max(1, Math.floor(medV.duration || 15)); };
      medV.ontimeupdate = () => { if (ed.trimEnd > ed.trimStart && medV.currentTime >= ed.trimEnd) medV.currentTime = ed.trimStart; };
      medV.play().catch(() => {});
    }
    showToast('🎬 Video loaded!');
  } else {
    ed.mediaType = 'image';
    if (medV) { medV.pause(); medV.style.display = 'none'; medV.src = ''; }
    if (medI) { medI.src = url; medI.style.display = 'block'; }
    showToast('📸 Photo loaded! 2 ungliyon se zoom kar sakte hain');
  }
  updateEditorMediaView(kind);
};
/* ================= 9. EDITOR CAMERA, PUBLISH, SETTINGS & REALTIME LISTENERS ================= */
window.edOpenMore = function (kind) {
  const ed = getEd(kind);
  const isReel = kind === 'reel';
  const trimRow = ed.mediaType === 'video'
    ? `<button class="follow-btn" style="width:100%;padding:10px;background:#230c4a;margin-bottom:8px;" onclick="window.edOpenTrim('${kind}')">✂️ Trim Video</button>` : '';
  openSubDrawer(kind, `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <span style="font-size:14px;font-weight:800;">⋯ More Options</span>
      <button class="icon-btn" style="width:28px;height:28px;" onclick="window.edCloseDrawer('${kind}')">✕</button>
    </div>
    <button class="follow-btn" style="width:100%;padding:10px;background:#230c4a;margin-bottom:8px;" onclick="window.edOpenGalleryPick('${kind}')">📁 Phone Gallery (Photo / Video)</button>
    ${isReel ? `<button class="follow-btn" style="width:100%;padding:10px;background:#230c4a;margin-bottom:8px;" onclick="window.edCloseDrawer('${kind}');window.edStartCamera('${kind}')">📷 Open Camera / Re-Shoot</button>` : ''}
    ${trimRow}
    <button class="follow-btn" style="width:100%;padding:10px;background:#230c4a;margin-bottom:8px;" onclick="window.edCycleBg('${kind}')">🎨 Change Background Color</button>
    ${isReel
      ? `<input class="input-field" style="margin-bottom:0;" value="${esc(ed.caption)}" placeholder="📝 Post Caption likhein..." oninput="window._edSetCap('${kind}',this.value)" />`
      : `<button class="follow-btn" style="width:100%;padding:10px;background:#230c4a;" onclick="window.edTogglePrivacy('${kind}')">🔒 Story Privacy: ${esc(ed.privacy)}</button>`
    }`);
};
window._edSetCap = function (kind, v) { getEd(kind).caption = v; };
window.edCycleBg = function (kind) { const ed = getEd(kind); ed.bgIdx = (ed.bgIdx + 1) % _edBgs.length; updateEditorMediaView(kind); };
window.edTogglePrivacy = function (kind) { const ed = getEd(kind); ed.privacy = ed.privacy === 'Public' ? 'Followers' : 'Public'; window.edOpenMore(kind); };

window.edOpenTrim = function (kind) {
  const ed = getEd(kind);
  const ov = document.getElementById(kind === 'reel' ? 'overlay-video-studio' : 'overlay-story-studio');
  const medV = ov?.querySelector('.ed-media-video');
  const dur = (medV && medV.duration && isFinite(medV.duration)) ? Math.max(2, Math.floor(medV.duration)) : 30;
  if (!ed.trimEnd || ed.trimEnd > dur) ed.trimEnd = dur;
  openSubDrawer(kind, `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
      <span style="font-size:13.5px;font-weight:800;">✂️ Trim Video (${ed.trimStart}s – ${ed.trimEnd}s)</span>
      <button class="icon-btn" style="width:28px;height:28px;" onclick="window.edCloseDrawer('${kind}')">✕</button>
    </div>
    <div style="font-size:11.5px;color:#d8b4fe;margin-bottom:6px;">Start: <input type="range" min="0" max="${dur - 1}" value="${ed.trimStart}" style="width:78%;" oninput="window._edTrim('${kind}',this.value,null)" /></div>
    <div style="font-size:11.5px;color:#d8b4fe;">End: &nbsp;<input type="range" min="1" max="${dur}" value="${ed.trimEnd}" style="width:78%;" oninput="window._edTrim('${kind}',null,this.value)" /></div>`);
};
window._edTrim = function (kind, s, e) {
  const ed = getEd(kind);
  if (s !== null) ed.trimStart = Math.min(Number(s), Math.max(0, ed.trimEnd - 1));
  if (e !== null) ed.trimEnd = Math.max(Number(e), ed.trimStart + 1);
  const ov = document.getElementById(kind === 'reel' ? 'overlay-video-studio' : 'overlay-story-studio');
  const medV = ov?.querySelector('.ed-media-video');
  if (medV && s !== null) medV.currentTime = ed.trimStart;
};

window.edStartCamera = async function (kind) {
  const ed = getEd(kind);
  ed.mediaUrl = ''; ed.mediaType = '';
  const ov = document.getElementById(kind === 'reel' ? 'overlay-video-studio' : 'overlay-story-studio');
  const camV = ov?.querySelector('.ed-cam-video');
  const medV = ov?.querySelector('.ed-media-video');
  const medI = ov?.querySelector('.ed-media-img');
  if (medV) { medV.pause(); medV.style.display = 'none'; }
  if (medI) medI.style.display = 'none';
  if (camV && camV.srcObject) { camV.srcObject.getTracks().forEach(t => t.stop()); camV.srcObject = null; }
  try {
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: ed.camFacing }, audio: ed.captureMode === 'video' }); }
    catch { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: ed.camFacing }, audio: false }); }
    if (camV) { camV.srcObject = stream; camV.style.display = 'block'; }
    updateEditorMediaView(kind);
  } catch {
    updateEditorMediaView(kind);
    showToast('⚠️ Camera permission allow karein ya Gallery use karein');
  }
};

window.edFlipCam = function (kind) {
  const ed = getEd(kind);
  if (ed.recording) { showToast('⚠️ Recording rok kar flip karein'); return; }
  ed.camFacing = ed.camFacing === 'user' ? 'environment' : 'user';
  window.edStartCamera(kind);
};

window.edSetCaptureMode = function (kind, mode) {
  const ed = getEd(kind);
  if (ed.recording) return;
  ed.captureMode = mode;
  const ov = document.getElementById('overlay-video-studio');
  ov?.querySelector('.ed-mode-vid')?.classList.toggle('active', mode === 'video');
  ov?.querySelector('.ed-mode-pho')?.classList.toggle('active', mode === 'photo');
  const rb = ov?.querySelector('.ed-rec-btn');
  if (rb) {
    rb.textContent = mode === 'photo' ? '📸' : 'REC';
    rb.style.background = mode === 'photo' ? '#ffffff' : '#ef4444';
    rb.style.color = mode === 'photo' ? '#090214' : '#ffffff';
  }
};

window.edShutter = async function (kind) {
  const ed = getEd(kind);
  const ov = document.getElementById('overlay-video-studio');
  const camV = ov?.querySelector('.ed-cam-video');
  if (!camV || !camV.srcObject || camV.style.display === 'none') { await window.edStartCamera(kind); return; }

  if (ed.captureMode === 'photo') {
    if (!camV.videoWidth) { showToast('⏳ Camera load ho raha hai...'); return; }
    const c = document.createElement('canvas');
    c.width = camV.videoWidth || 720; c.height = camV.videoHeight || 1280;
    const ctx = c.getContext('2d');
    if (ed.camFacing === 'user') { ctx.translate(c.width, 0); ctx.scale(-1, 1); }
    ctx.drawImage(camV, 0, 0, c.width, c.height);
    const url = c.toDataURL('image/jpeg', 0.92);
    stopEditorCamera(kind); camV.style.display = 'none';
    ed.mediaUrl = url; ed.mediaType = 'image';
    const medI = ov.querySelector('.ed-media-img');
    if (medI) { medI.src = url; medI.style.display = 'block'; }
    updateEditorMediaView(kind);
    showToast('📸 Photo Ready! Ab Text/Stickers lagayein');
    return;
  }

  const rb = ov.querySelector('.ed-rec-btn');
  if (!ed.recording) {
    ed.recording = true; ed.recSec = 0;
    if (rb) { rb.classList.add('recording'); rb.textContent = 'STOP'; }
    ed.chunks = [];
    try {
      const mr = new MediaRecorder(camV.srcObject);
      mr.ondataavailable = ev => { if (ev.data.size > 0) ed.chunks.push(ev.data); };
      mr.onstop = () => {
        const url = URL.createObjectURL(new Blob(ed.chunks, { type: 'video/webm' }));
        stopEditorCamera(kind); camV.style.display = 'none';
        ed.mediaUrl = url; ed.mediaType = 'video';
        const medV = ov.querySelector('.ed-media-video');
        if (medV) {
          medV.src = url; medV.style.display = 'block';
          medV.onloadedmetadata = () => { ed.trimStart = 0; ed.trimEnd = Math.max(1, Math.floor(medV.duration || 10)); };
          medV.play().catch(() => {});
        }
        updateEditorMediaView(kind);
        showToast('🎬 Video Recorded! Ab edit karein');
      };
      mr.start(); ed.mediaRecorder = mr;
    } catch {}
    ed.recTimer = setInterval(() => { ed.recSec++; showToast(`🔴 REC ${ed.recSec}s`); }, 1000);
  } else {
    ed.recording = false; clearInterval(ed.recTimer);
    if (rb) { rb.classList.remove('recording'); rb.textContent = 'REC'; }
    if (ed.mediaRecorder && ed.mediaRecorder.state !== 'inactive') ed.mediaRecorder.stop();
  }
};

async function renderCompositePhotoBlob(kind) {
  const ed = getEd(kind);
  const ov = document.getElementById(kind === 'reel' ? 'overlay-video-studio' : 'overlay-story-studio');
  const stage = ov?.querySelector('.ed-stage');
  const W = 720, H = 1280;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, '#3b0764'); grad.addColorStop(0.5, '#831843'); grad.addColorStop(1, '#1e0536');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);

  if (ed.mediaType === 'image' && ed.mediaUrl) {
    await new Promise(res => {
      const img = new Image(); img.crossOrigin = 'anonymous';
      img.onload = () => {
        ctx.save(); ctx.filter = ed.filter || 'none';
        const r = Math.max(W / img.width, H / img.height) * (ed.mediaScale || 1);
        const dw = img.width * r, dh = img.height * r;
        ctx.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);
        ctx.restore(); res();
      };
      img.onerror = () => res();
      img.src = ed.mediaUrl;
    });
  }
  const drawCvs = ov?.querySelector('.ed-draw-canvas');
  if (drawCvs && ed.drawStrokes.length) ctx.drawImage(drawCvs, 0, 0, W, H);

  const ratio = W / (stage?.clientWidth || 380);
  ed.items.forEach(it => {
    ctx.save();
    ctx.translate((it.x / 100) * W, (it.y / 100) * H);
    ctx.scale((it.scale || 1) * ratio, (it.scale || 1) * ratio);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (it.kind === 'emoji') { ctx.font = '50px sans-serif'; ctx.fillText(it.value, 0, 0); }
    else { ctx.font = '900 21px sans-serif'; ctx.shadowColor = 'rgba(0,0,0,0.85)'; ctx.shadowBlur = 8; ctx.fillStyle = it.color || '#ffffff'; ctx.fillText(it.value, 0, 0); }
    ctx.restore();
  });
  return await new Promise(res => c.toBlob(b => res(b), 'image/jpeg', 0.9));
}

window.edSaveDownload = async function (kind) {
  const ed = getEd(kind);
  if (ed.mediaType === 'video' && ed.mediaUrl) {
    const a = document.createElement('a'); a.href = ed.mediaUrl; a.download = `tikki-nova-${Date.now()}.mp4`;
    document.body.appendChild(a); a.click(); a.remove();
    showToast('⬇️ Video Saved to Phone!'); return;
  }
  const blob = await renderCompositePhotoBlob(kind);
  if (!blob) { showToast('⚠️ Save error'); return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `tikki-nova-${Date.now()}.jpg`;
  document.body.appendChild(a); a.click(); a.remove();
  showToast('⬇️ Photo Saved to Phone!');
};

window.edClose = function (kind) {
  stopEditorCamera(kind);
  document.getElementById(kind === 'reel' ? 'overlay-video-studio' : 'overlay-story-studio')?.classList.remove('active');
};
window.closeVideoStudio = () => window.edClose('reel');
window.closeStoryStudio = () => window.edClose('story');

window.openVideoStudio = function (triggerGallery) {
  pauseAllFeedVideos();
  _ed.reel = createEditorState('reel');
  const ov = buildProEditorDom('reel');
  if (ov) ov.classList.add('active');
  redrawEditorCanvas('reel'); renderEditorItems('reel');
  if (triggerGallery) window.edOpenGalleryPick('reel');
  else window.edStartCamera('reel');
};

window.openStoryStudio = function () {
  pauseAllFeedVideos();
  _ed.story = createEditorState('story');
  const ov = buildProEditorDom('story');
  if (ov) ov.classList.add('active');
  redrawEditorCanvas('story'); renderEditorItems('story'); updateEditorMediaView('story');
};

window.edPublish = async function (kind) {
  const u = auth.currentUser;
  if (!u) { showToast('⚠️ Pehle Login karein!'); return; }
  const ed = getEd(kind);
  if (ed.recording) { showToast('⚠️ Pehle REC stop karein!'); return; }
  if (!ed.mediaUrl && !ed.items.length && !ed.drawStrokes.length && !ed.caption) {
    showToast('⚠️ Pehle Photo, Video, Text, Sticker ya Draw add karein!'); return;
  }
  const ov = document.getElementById(kind === 'reel' ? 'overlay-video-studio' : 'overlay-story-studio');
  const postBtn = ov?.querySelector('.gold-btn');
  const origTxt = postBtn ? postBtn.textContent : 'Post';
  if (postBtn) { postBtn.disabled = true; postBtn.textContent = '⏳ Posting...'; }
  showToast('⏳ Cloud par upload ho raha hai...');

  try {
    let cloudUrl = '', finalType = ed.mediaType === 'video' ? 'video' : 'photo', overlaysData = null;
    if (ed.mediaType === 'video' && ed.mediaUrl) {
      cloudUrl = await uploadMediaCld(await (await fetch(ed.mediaUrl)).blob());
      const dCvs = ov?.querySelector('.ed-draw-canvas');
      overlaysData = { items: ed.items, drawDataUrl: (dCvs && ed.drawStrokes.length) ? dCvs.toDataURL('image/png') : '', mediaScale: ed.mediaScale || 1 };
    } else {
      cloudUrl = await uploadMediaCld(await renderCompositePhotoBlob(kind));
      finalType = 'photo';
    }

    const now = Date.now();
    if (kind === 'reel') {
      const cap = (ed.caption || '').trim() || (ed.items.find(x => x.kind === 'text')?.value) || '#TikkiNova';
      await addDoc(collection(db, 'posts'), {
        id: now, uid: u.uid, authorName: state.profile.name, authorHandle: state.profile.handle, authorDp: state.profile.dpUrl || '',
        type: finalType, caption: cap, mediaUrl: cloudUrl, filter: finalType === 'video' ? (ed.filter || 'none') : 'none',
        music: ed.music || 'Original Sound - Tikki Nova', overlays: overlaysData, emoji: finalType === 'photo' ? '📸' : '🎬',
        likes: 0, likedBy: [], comments: 0, shares: 0, saves: 0, views: 1, createdAt: now
      });
      window.edClose('reel'); switchTab('reels'); showToast('🎉 Post Published!');
    } else {
      await addDoc(collection(db, 'stories'), {
        id: now, uid: u.uid, authorName: state.profile.name, authorHandle: state.profile.handle, authorDp: state.profile.dpUrl || '',
        mediaUrl: cloudUrl, mediaType: finalType === 'video' ? 'video' : 'image', filter: finalType === 'video' ? (ed.filter || 'none') : 'none',
        music: ed.music || 'Tikki Nova Beat 🎶', privacy: ed.privacy || 'Public', overlays: overlaysData, emoji: '', text: '',
        createdAt: now, expiresAt: now + 24 * 60 * 60 * 1000
      });
      window.edClose('story'); showToast('🎉 Story Posted (24h)!');
    }
  } catch (err) {
    alert('Upload Error: ' + (err.message || err));
  } finally {
    if (postBtn) { postBtn.disabled = false; postBtn.textContent = origTxt; }
  }
};

function renderStoryWithOverlays(s, idx, total, nextFnName) {
  document.getElementById('story-user-title').textContent = `${s.authorHandle || s.authorName || 'Creator'} (${idx + 1}/${total})`;
  document.getElementById('story-music-viewer').textContent = '🎵 ' + (s.music || 'Tikki Nova Beat');
  const vImg = document.getElementById('story-view-img'), vVid = document.getElementById('story-view-video');
  const vEmoji = document.getElementById('story-view-emoji'), vCap = document.getElementById('story-view-caption');
  const liveBg = document.querySelector('#overlay-story .live-bg');
  if (s.mediaType === 'video' && s.mediaUrl) {
    vImg.style.display = 'none'; vVid.src = s.mediaUrl; vVid.style.filter = s.filter || 'none'; vVid.style.display = 'block';
    vVid.muted = false; vVid.play().catch(() => { vVid.muted = true; vVid.play().catch(() => {}); });
  } else if (s.mediaUrl) {
    vVid.style.display = 'none'; vVid.pause(); vImg.src = s.mediaUrl; vImg.style.filter = s.filter || 'none'; vImg.style.display = 'block';
  } else {
    vImg.style.display = 'none'; vVid.style.display = 'none'; vVid.pause();
  }
  vEmoji.style.display = 'none'; vCap.style.display = 'none';
  let layer = document.getElementById('story-view-custom-layer');
  if (!layer && liveBg) {
    layer = document.createElement('div'); layer.id = 'story-view-custom-layer';
    layer.style.cssText = 'position:absolute;inset:0;z-index:4;pointer-events:none;'; liveBg.appendChild(layer);
  }
  if (layer) {
    const bars = Array.from({ length: total }, (_, i) => `<div style="flex:1;height:3px;border-radius:3px;background:${i <= idx ? 'linear-gradient(90deg,#facc15,#a855f7)' : 'rgba(255,255,255,0.28)'};"></div>`).join('');
    const legacy = `${s.emoji ? `<div style="position:absolute;left:${(s.emojiPos || { x: 50 }).x}%;top:${(s.emojiPos || { y: 38 }).y}%;transform:translate(-50%,-50%);font-size:48px;">${esc(s.emoji)}</div>` : ''}${s.text ? `<div style="position:absolute;left:${(s.textPos || { x: 50 }).x}%;top:${(s.textPos || { y: 62 }).y}%;transform:translate(-50%,-50%);background:rgba(9,2,20,0.68);padding:8px 14px;border-radius:16px;font-size:15px;font-weight:800;text-align:center;max-width:85%;border:1px solid rgba(250,204,21,0.55);color:#fff;">${esc(s.text)}</div>` : ''}`;
    layer.style.display = 'block';
    layer.innerHTML = `<div style="position:absolute;top:10px;left:12px;right:12px;display:flex;gap:4px;">${bars}</div>${renderOverlaysHtml(s.overlays)}${legacy}<div style="position:absolute;top:52%;left:8px;right:8px;display:flex;justify-content:space-between;pointer-events:auto;"><button class="icon-btn" style="background:rgba(0,0,0,0.55);" onclick="${nextFnName}(${idx - 1})">‹</button><button class="icon-btn" style="background:rgba(0,0,0,0.55);" onclick="${nextFnName}(${idx + 1})">›</button></div>${nextFnName === 'showMyStoryAt' ? `<button class="follow-btn" style="position:absolute;top:58px;right:12px;pointer-events:auto;background:linear-gradient(90deg,#9333ea,#c026d3);" onclick="closeStoryScreen();openStoryStudio()">+ Add Story</button>` : ''}`;
  }
}

const _prevMyStory = window.showMyStoryAt;
window.showMyStoryAt = function (idx) {
  const list = state.myStories || [];
  if (!list.length) { if (_prevMyStory) _prevMyStory(idx); return; }
  if (idx < 0) idx = 0; if (idx >= list.length) { closeStoryScreen(); return; }
  renderStoryWithOverlays(list[idx], idx, list.length, 'showMyStoryAt');
};
window.showOtherStoryAt = function (idx) {
  const list = window._viewingOtherStories || [];
  if (idx < 0) idx = 0; if (idx >= list.length) { closeStoryScreen(); return; }
  renderStoryWithOverlays(list[idx], idx, list.length, 'showOtherStoryAt');
};

/* ================= 10. SETTINGS & REALTIME LISTENERS ================= */
(function initUnifiedSettings() {
  const profHdr = document.querySelector('#screen-profile .top-header');
  if (profHdr) {
    const titleEl = profHdr.querySelector('.brand-title');
    profHdr.innerHTML = '';
    if (titleEl) profHdr.appendChild(titleEl);
    const sBtn = document.createElement('button');
    sBtn.id = 'profile-main-settings-btn'; sBtn.className = 'follow-btn';
    sBtn.style.cssText = 'padding:7px 14px;font-size:12px;background:linear-gradient(90deg,#3b1373,#7e22ce);border:1px solid rgba(168,85,247,0.65);';
    sBtn.textContent = '⚙️ Settings'; sBtn.onclick = () => window.openProfileSettingsModal();
    profHdr.appendChild(sBtn);
  }
  document.querySelectorAll('#screen-profile .card-box').forEach(card => {
    if (card.textContent.includes('Account, Safety') || card.textContent.includes('Delete My Account')) card.style.display = 'none';
  });
})();

window.closeUnifiedSettingsPage = () => document.getElementById('overlay-settings-page')?.classList.remove('active');
window.openLogoutConfirmModal = function () {
  const mb = document.getElementById('modal-backdrop'); if (mb) mb.style.zIndex = '95';
  document.getElementById('modal-content').innerHTML = `<div style="text-align:center;margin-bottom:12px;"><div style="font-size:36px;">🚪</div><div style="font-size:16px;font-weight:900;color:#fca5a5;">Logout from Tikki Nova?</div><div style="font-size:12px;color:#d8b4fe;margin-top:6px;">Kya aap sach mein apne account se Logout karna chahte hain?</div></div><div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;"><button class="primary-btn" style="background:#230c4a;" onclick="closeModal()">Cancel</button><button class="primary-btn" style="background:#ef4444;" onclick="closeModal();closeUnifiedSettingsPage();logoutToLogin()">Yes, Logout</button></div>`;
  document.getElementById('modal-backdrop').classList.add('active');
};
window.openProfileSettingsModal = function () {
  const blkCnt = (state.blockedUsers || []).length;
  const ov = ensureOverlay('overlay-settings-page', 48);
  ov.innerHTML = `<div class="top-header"><div class="brand-row"><button class="icon-btn" onclick="closeUnifiedSettingsPage()">←</button><div class="brand-title"><span>Settings &amp;</span> <span class="nova">Privacy</span></div></div></div><div class="section-pad" style="overflow-y:auto;flex:1;padding-bottom:24px;"><button class="follow-btn" style="width:100%;padding:12px;font-size:13px;background:#230c4a;margin-bottom:9px;text-align:left;" onclick="openEditProfileModal()">✏️ Edit Profile, DP &amp; Bio</button><button class="follow-btn" style="width:100%;padding:12px;font-size:13px;background:#230c4a;margin-bottom:9px;text-align:left;" onclick="openRankingModal && openRankingModal()">🏆 Daily &amp; Monthly Ranking</button><button class="follow-btn" style="width:100%;padding:12px;font-size:13px;background:#230c4a;margin-bottom:9px;text-align:left;" onclick="openPrivacySettingsSub()">🔒 Privacy Settings</button><button class="follow-btn" style="width:100%;padding:12px;font-size:13px;background:#230c4a;margin-bottom:9px;text-align:left;" onclick="openNotifSettingsSub()">🔔 Notification Settings</button><button class="follow-btn" style="width:100%;padding:12px;font-size:13px;background:#230c4a;margin-bottom:9px;text-align:left;" onclick="closeUnifiedSettingsPage();openWallet('buy')">💳 Wallet, Coins &amp; KYC</button><button class="follow-btn" style="width:100%;padding:12px;font-size:13px;background:#230c4a;margin-bottom:9px;text-align:left;" onclick="openAiHelpModal()">🤖 Help &amp; AI Support</button><button class="follow-btn" style="width:100%;padding:12px;font-size:13px;background:#230c4a;border-color:#a855f7;margin-bottom:9px;text-align:left;" onclick="openBlockedUsersModal()">🚫 Blocked Users (${blkCnt})</button><button class="follow-btn" style="width:100%;padding:12px;font-size:13px;background:#230c4a;margin-bottom:9px;text-align:left;" onclick="openLegalModal('privacy')">📜 Privacy Policy</button><button class="follow-btn" style="width:100%;padding:12px;font-size:13px;background:#230c4a;margin-bottom:9px;text-align:left;" onclick="openLegalModal('terms')">📄 Terms &amp; Community Rules</button><button class="follow-btn" style="width:100%;padding:12px;font-size:13px;background:rgba(239,68,68,0.2);border-color:#ef4444;color:#fca5a5;margin-bottom:9px;text-align:left;" onclick="openDeleteAccountModal()">🗑️ Delete My Account</button><button class="primary-btn" style="background:#ef4444;margin-top:4px;" onclick="openLogoutConfirmModal()">🚪 Logout</button></div>`;
  ov.classList.add('active');
};
window.openSettingsModal = window.openProfileSettingsModal;
window.openPrivacySettingsSub = function () {
  const mb = document.getElementById('modal-backdrop'); if (mb) mb.style.zIndex = '95';
  document.getElementById('modal-content').innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;"><span style="font-size:15.5px;font-weight:800;">🔒 Privacy Settings</span><button class="icon-btn" onclick="closeModal()">✕</button></div><div class="viewer-row"><span>Private Account</span><button class="follow-btn" onclick="userSettings.privateAccount=!userSettings.privateAccount;savePref('tn_user_settings',userSettings);openPrivacySettingsSub()">${userSettings.privateAccount ? 'ON' : 'OFF'}</button></div><div class="viewer-row"><span>Who Can Message</span><button class="follow-btn" onclick="userSettings.whoMsg=userSettings.whoMsg==='mutual'?'everyone':'mutual';savePref('tn_user_settings',userSettings);openPrivacySettingsSub()">${userSettings.whoMsg === 'mutual' ? 'Mutual Only' : 'Everyone'}</button></div><div class="viewer-row"><span>Who Can View Story</span><button class="follow-btn" onclick="userSettings.whoStory=userSettings.whoStory==='all'?'followers':'all';savePref('tn_user_settings',userSettings);openPrivacySettingsSub()">${userSettings.whoStory === 'all' ? 'Public' : 'Followers'}</button></div>`;
  document.getElementById('modal-backdrop').classList.add('active');
};
window.openNotifSettingsSub = function () {
  const mb = document.getElementById('modal-backdrop'); if (mb) mb.style.zIndex = '95';
  document.getElementById('modal-content').innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;"><span style="font-size:15.5px;font-weight:800;">🔔 Notification Settings</span><button class="icon-btn" onclick="closeModal()">✕</button></div><div class="viewer-row"><span>❤️ Likes Notifications</span><button class="follow-btn" onclick="userSettings.notifLikes=!userSettings.notifLikes;savePref('tn_user_settings',userSettings);openNotifSettingsSub()">${userSettings.notifLikes ? 'ON' : 'OFF'}</button></div><div class="viewer-row"><span>💬 Comments Notifications</span><button class="follow-btn" onclick="userSettings.notifComments=!userSettings.notifComments;savePref('tn_user_settings',userSettings);openNotifSettingsSub()">${userSettings.notifComments ? 'ON' : 'OFF'}</button></div><div class="viewer-row"><span>➕ New Followers Alerts</span><button class="follow-btn" onclick="userSettings.notifFollows=!userSettings.notifFollows;savePref('tn_user_settings',userSettings);openNotifSettingsSub()">${userSettings.notifFollows ? 'ON' : 'OFF'}</button></div><div class="viewer-row"><span>🔴 LIVE Alerts</span><button class="follow-btn" onclick="userSettings.notifLive=!userSettings.notifLive;savePref('tn_user_settings',userSettings);openNotifSettingsSub()">${userSettings.notifLive ? 'ON' : 'OFF'}</button></div>`;
  document.getElementById('modal-backdrop').classList.add('active');
};

let _proLiveUnsub = null, _proMsgUnsub = null;
onAuthStateChanged(auth, user => {
  if (_proLiveUnsub) { try { _proLiveUnsub(); } catch {} _proLiveUnsub = null; }
  if (_proMsgUnsub) { try { _proMsgUnsub(); } catch {} _proMsgUnsub = null; }
  if (!user) return;
  _proLiveUnsub = onSnapshot(collection(db, 'liveRooms'), snap => {
    _liveRoomsMap = {};
    snap.forEach(d => { const r = d.data(); if (r && r.hostUid) _liveRoomsMap[r.hostUid] = r; });
    refreshLiveDpIndicators();
  });
  _proMsgUnsub = onSnapshot(query(collection(db, 'messages'), where('toUid', '==', user.uid)), () => {
    setTimeout(() => {
      if (state.activeChatUserId && document.getElementById('overlay-dm-chat')?.classList.contains('active')) {
        window.markPeerChatRead(state.activeChatUserId);
      } else {
        window.updateInboxUnreadBadge();
      }
    }, 350);
  });
});

if (window._allCloudPosts && window._allCloudPosts.length && typeof window.renderCloudHomeAndReels === 'function') {
  window.renderCloudHomeAndReels();
}
/* ================= FINAL UPDATES: HOME, REELS FULLSCREEN, PULL-REFRESH & UNLIMITED FOLLOW ================= */
(function hideHomeReferBanner() {
  const rb = document.querySelector('#screen-home .refer-banner');
  if (rb) rb.style.display = 'none';
})();

let _myFollowingSet = new Set();
let _proFollowUnsub = null;

onAuthStateChanged(auth, user => {
  if (_proFollowUnsub) { try { _proFollowUnsub(); } catch {} _proFollowUnsub = null; }
  _myFollowingSet = new Set();
  if (!user) return;
  _proFollowUnsub = onSnapshot(query(collection(db, 'follows'), where('fromUid', '==', user.uid)), snap => {
    const next = new Set();
    snap.forEach(d => { const x = d.data(); if (x.toUid) next.add(x.toUid); });
    _myFollowingSet = next;
    document.querySelectorAll('[data-follow-uid]').forEach(btn => {
      const uid = btn.dataset.followUid;
      const f = _myFollowingSet.has(uid);
      btn.textContent = btn.classList.contains('reels-follow-outline') ? (f ? 'Following ✓' : '+ Follow') : (f ? 'Following' : 'Follow');
      btn.classList.toggle('following', f);
      if (btn.classList.contains('reels-follow-outline')) {
        btn.style.background = f ? 'rgba(147,51,234,0.85)' : 'rgba(255,255,255,0.12)';
        btn.style.borderColor = f ? 'var(--gold)' : 'rgba(255,255,255,0.65)';
      }
    });
  });
});

// Unlimited users Follow / Unfollow (even if user is not yet in state.usersList)
window.toggleUserFollow = async function (targetUid) {
  const myUid = auth.currentUser ? auth.currentUser.uid : '';
  if (!myUid || !targetUid || targetUid === myUid) return;
  const fRef = doc(db, 'follows', myUid + '_' + targetUid);
  const currentlyFollowing = _myFollowingSet.has(targetUid);
  try {
    if (currentlyFollowing) {
      _myFollowingSet.delete(targetUid);
      await deleteDoc(fRef);
      showToast('Unfollowed');
    } else {
      _myFollowingSet.add(targetUid);
      await setDoc(fRef, { fromUid: myUid, toUid: targetUid, createdAt: Date.now() });
      await addDoc(collection(db, 'notifications'), {
        toUid: targetUid, fromUid: myUid, type: 'follow',
        text: `➕ <b>${esc(state.profile.handle)}</b> ne aapko follow kiya`,
        unread: true, createdAt: Date.now()
      }).catch(() => {});
      showToast('✓ Following!');
    }
  } catch (e) { showToast('⚠️ Follow error: ' + (e.message || e)); }
};

window.handleInlineFollowTap = async function (targetUid) {
  await window.toggleUserFollow(targetUid);
  const f = _myFollowingSet.has(targetUid);
  document.querySelectorAll(`[data-follow-uid="${targetUid}"]`).forEach(btn => {
    btn.textContent = btn.classList.contains('reels-follow-outline') ? (f ? 'Following ✓' : '+ Follow') : (f ? 'Following' : 'Follow');
    btn.classList.toggle('following', f);
    if (btn.classList.contains('reels-follow-outline')) {
      btn.style.background = f ? 'rgba(147,51,234,0.85)' : 'rgba(255,255,255,0.12)';
      btn.style.borderColor = f ? 'var(--gold)' : 'rgba(255,255,255,0.65)';
    }
  });
};

// Hide Bottom 5 Buttons on Reels & Fullscreen Video + Back to Home
function syncBottomNavVisibility() {
  const nav = document.querySelector('.bottom-nav');
  if (!nav) return;
  const reelsActive = document.getElementById('screen-reels')?.classList.contains('active');
  const fullActive = document.getElementById('overlay-profile-posts')?.classList.contains('active');
  nav.style.display = (reelsActive || fullActive) ? 'none' : 'flex';
}

(function setupReelsNavAndBack() {
  const topOv = document.querySelector('#screen-reels .reels-top-overlay');
  const brandRow = topOv?.querySelector('.brand-row');
  if (brandRow && !document.getElementById('reels-back-home-btn')) {
    const bk = document.createElement('button');
    bk.id = 'reels-back-home-btn';
    bk.className = 'icon-btn';
    bk.style.cssText = 'background:rgba(0,0,0,0.55);margin-right:6px;';
    bk.textContent = '←';
    bk.onclick = () => switchTab('home');
    brandRow.insertBefore(bk, brandRow.firstChild);
  }
  const origSwitch = window.switchTab;
  window.switchTab = function (tab) {
    const res = typeof origSwitch === 'function' ? origSwitch(tab) : undefined;
    syncBottomNavVisibility();
    return res;
  };
  if (window.MutationObserver) {
    const obs = new MutationObserver(syncBottomNavVisibility);
    const rs = document.getElementById('screen-reels');
    if (rs) obs.observe(rs, { attributes: true, attributeFilter: ['class'] });
    const appShell = document.querySelector('.app-shell');
    if (appShell) obs.observe(appShell, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  }
  syncBottomNavVisibility();
})();

// Pull-Down In-App Refresh (Shuffles to a new photo/video on Home & Reels)
(function setupPullDownRefresh() {
  let startY = 0, pulling = false, activeType = '';
  const pill = document.createElement('div');
  pill.id = 'tn-pull-refresh-pill';
  pill.style.cssText = 'position:absolute;top:14px;left:50%;transform:translateX(-50%);z-index:95;background:linear-gradient(90deg,#9333ea,#ec4899);border:1.5px solid #facc15;color:#fff;padding:6px 14px;border-radius:20px;font-size:12px;font-weight:800;display:none;box-shadow:0 4px 16px rgba(0,0,0,0.6);';
  pill.textContent = '🔄 Refreshing...';
  document.querySelector('.app-shell')?.appendChild(pill);

  function triggerFeedRefresh(kind) {
    const arr = window._allCloudPosts;
    if (Array.isArray(arr) && arr.length > 1) {
      const first = arr.shift();
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      arr.push(first);
    }
    if (typeof window.renderCloudHomeAndReels === 'function') window.renderCloudHomeAndReels();
    if (kind === 'home') {
      const hs = document.getElementById('screen-home');
      if (hs) hs.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      const rf = document.getElementById('reels-snap-feed');
      if (rf) rf.scrollTo({ top: 0, behavior: 'auto' });
      const firstVid = rf?.querySelector('.full-post-slide video');
      if (firstVid) { firstVid.muted = false; firstVid.play().catch(() => { firstVid.muted = true; firstVid.play().catch(() => {}); }); }
    }
    showToast('🔄 Refreshed! Naya video/photo chal raha hai');
  }

  document.addEventListener('touchstart', e => {
    if (!e.touches || e.touches.length !== 1) return;
    const anyModalOrOverlay = document.getElementById('modal-backdrop')?.classList.contains('active') ||
      Array.from(document.querySelectorAll('.overlay-screen, .full-posts-overlay')).some(x => x.classList.contains('active'));
    if (anyModalOrOverlay) { pulling = false; return; }
    const hs = document.getElementById('screen-home');
    const rs = document.getElementById('screen-reels');
    const rf = document.getElementById('reels-snap-feed');
    if (hs?.classList.contains('active') && hs.scrollTop <= 2) {
      pulling = true; activeType = 'home'; startY = e.touches[0].clientY;
    } else if (rs?.classList.contains('active') && (!rf || rf.scrollTop <= 2)) {
      pulling = true; activeType = 'reels'; startY = e.touches[0].clientY;
    } else { pulling = false; }
  }, { passive: true });

  document.addEventListener('touchmove', e => {
    if (!pulling || !e.touches || !e.touches[0]) return;
    const dy = e.touches[0].clientY - startY;
    if (dy > 35) {
      pill.style.display = 'block';
      pill.textContent = dy > 80 ? '✨ Release to Refresh' : '⬇️ Pull down to Refresh';
    } else {
      pill.style.display = 'none';
    }
  }, { passive: true });

  document.addEventListener('touchend', e => {
    if (!pulling) return;
    const endY = e.changedTouches && e.changedTouches[0] ? e.changedTouches[0].clientY : startY;
    const dy = endY - startY;
    pulling = false;
    pill.style.display = 'none';
    if (dy > 80) triggerFeedRefresh(activeType);
  }, { passive: true });
})();

function buildUnifiedSlideV2(p, isFullscreenOverlay) {
  const myUid = auth.currentUser ? auth.currentUser.uid : '';
  const key = p.docId || String(p.id);
  const flt = p.filter || 'none';
  const ov = p.overlays || {};
  const mScale = ov.mediaScale || 1;
  const ts = Number(ov.trimStart || 0), te = Number(ov.trimEnd || 0);
  const trimAttr = (te > ts) ? `ontimeupdate="if(this.currentTime<${ts}||this.currentTime>=${te})this.currentTime=${ts};"` : '';
  const media = p.type === 'photo'
    ? `<img src="${p.mediaUrl}" style="width:100%;height:100%;object-fit:cover;filter:${flt};transform:scale(${mScale});" />`
    : `<video src="${p.mediaUrl}" loop playsinline ${trimAttr} style="width:100%;height:100%;object-fit:cover;filter:${flt};transform:scale(${mScale});" onclick="this.muted=!this.muted;showToast(this.muted?'🔇 Muted':'🔊 Sound On')"></video>`;

  const liked = Array.isArray(p.likedBy) && myUid && p.likedBy.includes(myUid);
  const isSaved = savedIds.includes(key);
  const isMe = p.uid === myUid;
  const following = _myFollowingSet.has(p.uid);
  const liveRoom = getLiveRoomForUid(p.uid);

  return `
    <div class="full-post-slide" id="${isFullscreenOverlay ? 'hfs-' : 'rfs-'}${p.id}" data-pid="${p.id}" data-docid="${esc(p.docId || '')}" data-uid="${esc(p.uid || '')}" style="scroll-snap-stop:always;">
      ${media}
      ${renderOverlaysHtml(p.overlays)}
      <div style="position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,0.32) 0%,transparent 22%,transparent 58%,rgba(0,0,0,0.84) 100%);pointer-events:none;z-index:2;"></div>

      <div class="reels-right-rail" style="bottom:22px;z-index:8;">
        <div class="reels-avatar-live-wrap" onclick="event.stopPropagation();if(getLiveRoomForUid('${esc(p.uid)}')){window.watchAgoraLive('${esc(p.uid)}');}else{openUserPublicProfile('${esc(p.uid)}');}">
          <div class="reels-avatar-circle ${liveRoom ? 'live-dp-ring' : ''}" style="${p.authorDp ? `background-image:url('${p.authorDp}');background-size:cover;background-position:center;` : ''}">${p.authorDp ? '' : '👤'}</div>
          <span class="reels-live-tag" style="display:${liveRoom ? 'inline-block' : 'none'};">LIVE</span>
        </div>
        <button class="reels-action" onclick="event.stopPropagation();window.toggleCloudPostLike('${esc(key)}')"><span style="font-size:24px;">${liked ? '❤️' : '🤍'}</span><span>${esc(p.likes ?? 0)}</span></button>
        <button class="reels-action" onclick="event.stopPropagation();window.openCloudPostComments('${esc(key)}')"><span style="font-size:23px;">💬</span><span>${esc(p.comments ?? 0)}</span></button>
        <button class="reels-action" onclick="event.stopPropagation();window.openCloudPostShare('${esc(key)}')"><span style="font-size:23px;">↗️</span><span>${esc(p.shares ?? 0)}</span></button>
        <button class="reels-action" data-save-key="${esc(key)}" onclick="event.stopPropagation();window.toggleSaveCloudPost('${esc(key)}')"><span class="save-ic" style="font-size:23px;">${isSaved ? '🔖' : '📑'}</span><span class="save-lbl" style="color:${isSaved ? 'var(--gold)' : '#fff'};">${isSaved ? 'Saved' : 'Save'}</span></button>
        <button class="reels-action" onclick="event.stopPropagation();window.openVideoGiftModal({uid:'${esc(p.uid)}',name:'${esc(p.authorName || 'Creator')}',handle:'${esc(p.authorHandle || '@Creator')}',dp:'${esc(p.authorDp || '')}'})"><span style="font-size:23px;">🎁</span><span style="color:var(--gold);">Gift</span></button>
        ${p.type !== 'photo' ? `<button class="reels-action" onclick="event.stopPropagation();const v=this.closest('.full-post-slide').querySelector('video');if(v){v.muted=!v.muted;showToast(v.muted?'🔇 Sound Muted':'🔊 Sound On');}"><span style="font-size:21px;">🎵</span><span>Sound</span></button>` : ''}
        <button class="reels-action" onclick="event.stopPropagation();window.openPostThreeDotMenu('${esc(key)}',true)"><span style="font-size:21px;">⋮</span><span>More</span></button>
        <div class="vinyl-disc" onclick="event.stopPropagation();showToast('🎵 ${esc(p.music || 'Original Sound - Tikki Nova')}')"></div>
      </div>

      <div class="reels-bottom-info" style="bottom:22px;z-index:8;">
        <div class="reels-creator-inline">
          <div class="mini-avatar" style="width:34px;height:34px;cursor:pointer;${p.authorDp ? `background-image:url('${p.authorDp}');` : ''}" onclick="event.stopPropagation();openUserPublicProfile('${esc(p.uid)}')">${p.authorDp ? '' : '👤'}</div>
          <span style="font-size:15px;font-weight:800;cursor:pointer;" onclick="event.stopPropagation();openUserPublicProfile('${esc(p.uid)}')">${esc(p.authorHandle || p.authorName || '@Creator')}</span>
          <span style="background:#38bdf8;color:#fff;border-radius:50%;width:16px;height:16px;font-size:10px;display:inline-flex;align-items:center;justify-content:center;font-weight:900;">✓</span>
          ${!isMe && p.uid ? `<button class="reels-follow-outline ${following ? 'following' : ''}" data-follow-uid="${esc(p.uid)}" style="${following ? 'background:rgba(147,51,234,0.85);border-color:var(--gold);' : ''}" onclick="event.stopPropagation();window.handleInlineFollowTap('${esc(p.uid)}')">${following ? 'Following ✓' : '+ Follow'}</button>` : ''}
        </div>
        <div class="caption" style="font-size:13px;">${esc(p.caption || '#TikkiNova')}</div>
        <div class="sound-tag">🎵 ${esc(p.music || 'Original Sound - Tikki Nova')}</div>
        <div class="reels-watching-line" style="display:${liveRoom ? 'flex' : 'none'};" onclick="event.stopPropagation();if(getLiveRoomForUid('${esc(p.uid)}')) window.watchAgoraLive('${esc(p.uid)}');">
          <span>👁️ ${liveRoom ? Math.max(1, liveRoom.viewersCount || 1) : 1} watching</span><span style="color:#ef4444;font-size:10px;">●</span><span style="font-weight:800;">LIVE</span>
        </div>
      </div>
    </div>`;
}
window.openHomeFullScreenFeed = function (startId, customList) {
  pauseAllFeedVideos();
  const base = Array.isArray(customList) && customList.length
    ? customList
    : (window._allCloudPosts || []).filter(p => p.mediaUrl && !(state.blockedUsers || []).includes(p.uid) && !hiddenIds.includes(p.docId || String(p.id)));
  if (!base.length) return;

  let ov = document.getElementById('overlay-profile-posts');
  if (!ov) {
    ov = document.createElement('div');
    ov.id = 'overlay-profile-posts';
    ov.className = 'full-posts-overlay';
    document.querySelector('.app-shell').appendChild(ov);
  }
  const slides = base.map(p => buildUnifiedSlideV2(p, true)).join('');
  ov.innerHTML = `
    <div style="position:absolute;top:12px;left:14px;right:14px;z-index:12;display:flex;justify-content:space-between;align-items:center;">
      <span style="background:rgba(0,0,0,0.6);padding:5px 12px;border-radius:16px;font-size:12.5px;font-weight:800;">Tikki Nova Videos</span>
      <button class="icon-btn" style="background:rgba(0,0,0,0.65);" onclick="closeFullPosts()">✕</button>
    </div>
    <div class="full-posts-scroller" id="full-posts-scroller">${slides}</div>`;
  ov.classList.add('active');
  syncBottomNavVisibility();

  const scroller = document.getElementById('full-posts-scroller');
  const target = document.getElementById('hfs-' + startId);
  if (target) target.scrollIntoView({ behavior: 'auto' });
  const fv = target ? target.querySelector('video') : null;
  if (fv) { fv.muted = false; fv.play().catch(() => { fv.muted = true; fv.play().catch(() => {}); }); }

  if (window._postObs) { window._postObs.disconnect(); window._postObs = null; }
  if (scroller && window.IntersectionObserver) {
    window._postObs = new IntersectionObserver(entries => {
      entries.forEach(en => {
        const vid = en.target.querySelector('video');
        if (!vid) return;
        if (en.isIntersecting) { vid.muted = false; vid.play().catch(() => { vid.muted = true; vid.play().catch(() => {}); }); }
        else vid.pause();
      });
    }, { root: scroller, threshold: 0.7 });
    ov.querySelectorAll('.full-post-slide').forEach(sl => window._postObs.observe(sl));
  }
};

window.renderCloudHomeAndReels = function () {
  const rb = document.querySelector('#screen-home .refer-banner');
  if (rb) rb.style.display = 'none';
  const nb = document.getElementById('next-cloud-reel-btn');
  if (nb) nb.remove();
  syncSavedProfileUI();

  const posts = (window._allCloudPosts || []).filter(p =>
    p.mediaUrl && !(state.blockedUsers || []).includes(p.uid) && !hiddenIds.includes(p.docId || String(p.id))
  );
  if (!posts.length) return;
  const myUid = auth.currentUser ? auth.currentUser.uid : '';

  const homeScreen = document.getElementById('screen-home');
  const staticCard = homeScreen ? homeScreen.querySelector('.feed-card:not(.cloud-home-card)') : null;
  const referBan = homeScreen ? homeScreen.querySelector('.refer-banner') : null;
  if (homeScreen && referBan) {
    if (staticCard) staticCard.style.display = 'none';
    let homeFeed = document.getElementById('home-cloud-feed');
    if (!homeFeed) {
      homeFeed = document.createElement('div');
      homeFeed.id = 'home-cloud-feed';
      homeScreen.insertBefore(homeFeed, referBan);
    }
    homeFeed.innerHTML = posts.map((p, idx) => {
      const key = p.docId || String(p.id);
      const flt = p.filter || 'none';
      const ov = p.overlays || {};
      const ts = Number(ov.trimStart || 0), te = Number(ov.trimEnd || 0);
      const trimAttr = (te > ts) ? `ontimeupdate="if(this.currentTime<${ts}||this.currentTime>=${te})this.currentTime=${ts};"` : '';
      const liked = Array.isArray(p.likedBy) && myUid && p.likedBy.includes(myUid);
      const isSaved = savedIds.includes(key);
      const isMe = p.uid === myUid;
      const following = _myFollowingSet.has(p.uid);
      const liveRoom = getLiveRoomForUid(p.uid);

      const media = p.type === 'photo'
        ? `<img src="${p.mediaUrl}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;filter:${flt};cursor:pointer;" onclick="openHomeFullScreenFeed('${p.id}')" />`
        : `<video class="home-feed-vid" src="${p.mediaUrl}" loop muted playsinline ${trimAttr} style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;filter:${flt};cursor:pointer;" onclick="openHomeFullScreenFeed('${p.id}')"></video>`;

      return `
        <div class="feed-card cloud-home-card" data-uid="${esc(p.uid || '')}">
          ${media}
          ${renderOverlaysHtml(p.overlays)}
          <div style="position:absolute;inset:0;background:linear-gradient(180deg,rgba(12,3,28,0.22) 0%,transparent 30%,transparent 58%,rgba(9,2,20,0.88) 100%);pointer-events:none;z-index:2;"></div>
          <button class="icon-btn" style="position:absolute;top:12px;right:12px;z-index:8;background:rgba(0,0,0,0.55);" onclick="event.stopPropagation();openPostThreeDotMenu('${esc(key)}',false)">⋮</button>
          ${idx === 0 ? `<div class="daily-checkin-card" style="right:54px;z-index:8;" onclick="claimDailyCheckIn()"><span style="font-size:20px;">🎁</span><div><div class="text-top" id="checkin-title">${state.checkedIn ? 'Claimed ✓' : 'Daily Check In ›'}</div><div class="text-sub" id="checkin-sub">${state.checkedIn ? '+50 Coins Added' : 'Get 50 Coins ›'}</div></div></div>` : ''}
          <div class="right-rail" style="z-index:8;">
            <button class="rail-btn" onclick="event.stopPropagation();toggleCloudPostLike('${esc(key)}')"><div class="rail-icon">${liked ? '❤️' : '🤍'}</div><span class="rail-label">${esc(p.likes ?? 0)}</span></button>
            <button class="rail-btn" onclick="event.stopPropagation();openCloudPostComments('${esc(key)}')"><div class="rail-icon">💬</div><span class="rail-label">${esc(p.comments ?? 0)}</span></button>
            <button class="rail-btn" onclick="event.stopPropagation();openCloudPostShare('${esc(key)}')"><div class="rail-icon">↗️</div><span class="rail-label">${esc(p.shares ?? 0)}</span></button>
            <button class="rail-btn" onclick="event.stopPropagation();openVideoGiftModal({uid:'${esc(p.uid)}',name:'${esc(p.authorName || 'Creator')}',handle:'${esc(p.authorHandle || '@Creator')}',dp:'${esc(p.authorDp || '')}'})"><div class="rail-icon" style="border-color:rgba(250,204,21,0.65);background:rgba(147,51,234,0.45);">🎁</div><span class="rail-label" style="color:var(--gold);">Gift</span></button>
            <button class="rail-btn" data-save-key="${esc(key)}" onclick="event.stopPropagation();toggleSaveCloudPost('${esc(key)}')"><div class="rail-icon save-ic">${isSaved ? '🔖' : '📑'}</div><span class="rail-label save-lbl" style="color:${isSaved ? 'var(--gold)' : '#fff'};">${isSaved ? 'Saved' : 'Save'}</span></button>
          </div>
          <div class="feed-bottom-info" style="z-index:8;">
            <div class="creator-row">
              <div style="position:relative;cursor:pointer;" onclick="event.stopPropagation();if(getLiveRoomForUid('${esc(p.uid)}')){window.watchAgoraLive('${esc(p.uid)}');}else{openUserPublicProfile('${esc(p.uid)}');}">
                <div class="mini-avatar ${liveRoom ? 'live-dp-ring' : ''}" style="${p.authorDp ? `background-image:url('${p.authorDp}');` : ''}">${p.authorDp ? '' : '👤'}</div>
                <span class="home-dp-live-tag" style="display:${liveRoom ? 'inline-block' : 'none'};position:absolute;bottom:-5px;left:50%;transform:translateX(-50%);background:#ef4444;color:#fff;font-size:7.5px;font-weight:900;padding:0 4px;border-radius:5px;border:1px solid #fff;">LIVE</span>
              </div>
              <span class="handle" style="cursor:pointer;" onclick="event.stopPropagation();openUserPublicProfile('${esc(p.uid)}')">${esc(p.authorHandle || p.authorName || '@Creator')} <span style="color:#38bdf8;font-size:12px;">✓</span></span>
              ${!isMe && p.uid ? `<button class="follow-btn ${following ? 'following' : ''}" data-follow-uid="${esc(p.uid)}" onclick="event.stopPropagation();window.handleInlineFollowTap('${esc(p.uid)}')">${following ? 'Following' : 'Follow'}</button>` : ''}
            </div>
            <div class="caption">${esc(p.caption || '')}</div>
            <div class="sound-tag">🎵 ${esc(p.music || 'Original Sound - Tikki Nova')}</div>
          </div>
        </div>`;
    }).join('');

    if (window._homeFeedObs) { window._homeFeedObs.disconnect(); window._homeFeedObs = null; }
    if (window.IntersectionObserver) {
      window._homeFeedObs = new IntersectionObserver(entries => {
        entries.forEach(en => {
          const v = en.target.querySelector('video');
          if (!v) return;
          if (en.isIntersecting && homeScreen.classList.contains('active')) v.play().catch(() => {});
          else v.pause();
        });
      }, { root: homeScreen, threshold: 0.55 });
      homeFeed.querySelectorAll('.cloud-home-card').forEach(c => window._homeFeedObs.observe(c));
    }
  }

  const stage = document.getElementById('reels-bg-stage');
  if (stage) {
    ['reels-default-stage', 'reels-user-video', 'reels-user-img'].forEach(id => {
      const el = document.getElementById(id); if (el) el.style.display = 'none';
    });
    const oldRail = stage.querySelector(':scope > .reels-right-rail');
    const oldInfo = stage.querySelector(':scope > .reels-bottom-info');
    if (oldRail) oldRail.style.display = 'none';
    if (oldInfo) oldInfo.style.display = 'none';
    const topOv = stage.querySelector('.reels-top-overlay');
    if (topOv) { topOv.style.position = 'relative'; topOv.style.zIndex = '15'; }

    let feed = document.getElementById('reels-snap-feed');
    if (!feed) {
      feed = document.createElement('div');
      feed.id = 'reels-snap-feed';
      feed.style.cssText = 'position:absolute;inset:0;overflow-y:auto;scroll-snap-type:y mandatory;overscroll-behavior-y:contain;z-index:5;scrollbar-width:none;';
      stage.appendChild(feed);
    }
    feed.innerHTML = posts.map(p => buildUnifiedSlideV2(p, false)).join('');

    if (window._reelsSnapObs) { window._reelsSnapObs.disconnect(); window._reelsSnapObs = null; }
    if (window.IntersectionObserver) {
      window._reelsSnapObs = new IntersectionObserver(entries => {
        const reelsActive = document.getElementById('screen-reels')?.classList.contains('active');
        const anyOverlay = Array.from(document.querySelectorAll('.overlay-screen, .full-posts-overlay')).some(el => el.classList.contains('active'));
        entries.forEach(en => {
          const v = en.target.querySelector('video');
          if (!v) return;
          if (en.isIntersecting && reelsActive && !anyOverlay) {
            v.muted = false; v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
          } else v.pause();
        });
      }, { root: feed, threshold: 0.65 });
      feed.querySelectorAll('.full-post-slide').forEach(sl => window._reelsSnapObs.observe(sl));
    }
  }
  syncBottomNavVisibility();
};

/* ================= EDITOR V2: SMOOTH DRAG + CUT (NO TRASH BOX), DELETE MEDIA, 1-LINE TRIM, NEXT -> CAPTION PAGE ================= */
function bindEditorTouchV2(kind) {
  const ov = document.getElementById(kind === 'reel' ? 'overlay-video-studio' : 'overlay-story-studio');
  const stage = ov?.querySelector('.ed-stage');
  if (!stage || stage.dataset.boundV2) return;
  stage.dataset.boundV2 = '1';

  let dragItem = null, pinchMode = null, pinchStartDist = 0, pinchStartScale = 1, activeStroke = null;
  const touchDist = (t1, t2) => Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);

  stage.addEventListener('touchstart', e => {
    const ed = getEd(kind);
    const rect = stage.getBoundingClientRect();
    if (ed.drawMode && e.touches.length === 1) {
      const t = e.touches[0];
      activeStroke = { color: ed.drawColor, size: 5, pts: [{ x: (t.clientX - rect.left) / rect.width, y: (t.clientY - rect.top) / rect.height }] };
      ed.drawStrokes.push(activeStroke); redrawEditorCanvas(kind); return;
    }
    if (e.touches.length === 2) {
      dragItem = null;
      pinchStartDist = touchDist(e.touches[0], e.touches[1]);
      const it = ed.selectedId ? ed.items.find(x => x.id === ed.selectedId) : null;
      if (it) { pinchMode = 'item'; pinchStartScale = it.scale || 1; }
      else { pinchMode = 'media'; pinchStartScale = ed.mediaScale || 1; }
      return;
    }
    const itemEl = e.target.closest('.ed-drag-item');
    if (itemEl && !e.target.closest('.ed-item-del')) {
      const id = Number(itemEl.dataset.id);
      ed.selectedId = id;
      dragItem = ed.items.find(x => x.id === id) || null;
      renderEditorItems(kind);
    } else if (!e.target.closest('button') && !e.target.closest('.ed-sub-drawer') && !e.target.closest('.ed-zoom-controls') && !e.target.closest('.ed-shutter-bar')) {
      if (ed.selectedId) { ed.selectedId = null; renderEditorItems(kind); }
    }
  }, { passive: true });

  stage.addEventListener('touchmove', e => {
    const ed = getEd(kind);
    const rect = stage.getBoundingClientRect();
    if (ed.drawMode && activeStroke && e.touches.length === 1) {
      e.preventDefault();
      const t = e.touches[0];
      activeStroke.pts.push({ x: (t.clientX - rect.left) / rect.width, y: (t.clientY - rect.top) / rect.height });
      redrawEditorCanvas(kind); return;
    }
    if (pinchMode && e.touches.length === 2 && pinchStartDist > 10) {
      e.preventDefault();
      const nextScale = Math.max(0.45, Math.min(3.5, pinchStartScale * (touchDist(e.touches[0], e.touches[1]) / pinchStartDist)));
      if (pinchMode === 'item' && ed.selectedId) {
        const it = ed.items.find(x => x.id === ed.selectedId);
        if (it) { it.scale = Number(nextScale.toFixed(2)); const el = stage.querySelector(`.ed-drag-item[data-id="${it.id}"]`); if (el) el.style.transform = `translate(-50%,-50%) scale(${it.scale})`; }
      } else if (pinchMode === 'media') {
        ed.mediaScale = Math.max(1, Math.min(3, Number(nextScale.toFixed(2))));
        updateEditorMediaView(kind);
      }
      return;
    }
    if (dragItem && e.touches.length === 1) {
      e.preventDefault();
      const t = e.touches[0];
      dragItem.x = Math.max(2, Math.min(98, ((t.clientX - rect.left) / rect.width) * 100));
      dragItem.y = Math.max(4, Math.min(96, ((t.clientY - rect.top) / rect.height) * 100));
      const el = stage.querySelector(`.ed-drag-item[data-id="${dragItem.id}"]`);
      if (el) { el.style.left = dragItem.x + '%'; el.style.top = dragItem.y + '%'; }
    }
  }, { passive: false });

  const stopDrag = () => { activeStroke = null; pinchMode = null; dragItem = null; };
  stage.addEventListener('touchend', stopDrag);
  stage.addEventListener('touchcancel', stopDrag);
}

function buildProEditorDomV2(kind) {
  const ovId = kind === 'reel' ? 'overlay-video-studio' : 'overlay-story-studio';
  const ov = document.getElementById(ovId);
  if (!ov) return null;
  const isReel = kind === 'reel';
  const titleHtml = isReel ? 'Shoot &amp; <span style="color:#facc15;">Edit</span>' : 'Create <span style="color:#facc15;">Story</span>';
  const topActionTxt = isReel ? 'Next ➤' : 'Post Story ➤';
  const topActionFn = isReel ? `window.openReelCaptionPage()` : `window.edPublish('story')`;

  ov.innerHTML = `
    <div class="ed-stage" style="position:relative;flex:1;width:100%;height:100%;overflow:hidden;background:${_edBgs[0]};touch-action:none;user-select:none;">
      <video class="ed-cam-video" autoplay muted playsinline style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:none;z-index:1;"></video>
      <video class="ed-media-video" autoplay loop playsinline style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:none;z-index:1;"></video>
      <img class="ed-media-img" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:none;z-index:1;" alt="Preview" />
      <canvas class="ed-draw-canvas" style="position:absolute;inset:0;width:100%;height:100%;z-index:4;pointer-events:none;"></canvas>
      <div class="ed-items-layer" style="position:absolute;inset:0;z-index:6;pointer-events:none;"></div>

      <div class="ed-empty-hint" style="position:absolute;inset:0;z-index:2;display:flex;flex-direction:column;align-items:center;justify-content:center;pointer-events:none;text-align:center;padding:24px;">
        <div style="font-size:56px;margin-bottom:8px;">${isReel ? '🎬' : '✨'}</div>
        <div style="font-size:13.5px;font-weight:800;color:#fde047;">${isReel ? 'Camera se Shoot karein ya Gallery kholein' : 'Photo/Video, Text, Stickers ya Draw add karein'}</div>
      </div>

      <div style="position:absolute;top:0;left:0;right:0;z-index:15;display:flex;align-items:center;justify-content:space-between;padding:12px 14px;background:linear-gradient(180deg,rgba(0,0,0,0.68),transparent);">
        <button class="icon-btn" style="background:rgba(15,5,32,0.72);border:1px solid rgba(255,255,255,0.22);" onclick="window.edClose('${kind}')">✕</button>
        <div style="font-size:16px;font-weight:900;text-shadow:0 2px 6px #000;">${titleHtml}</div>
        <button class="gold-btn" style="width:auto;padding:7px 14px;font-size:12px;border-radius:20px;box-shadow:0 4px 14px rgba(250,204,21,0.35);" onclick="${topActionFn}">${topActionTxt}</button>
      </div>

      <div class="ed-music-pill" style="position:absolute;top:58px;left:14px;z-index:12;background:rgba(0,0,0,0.62);border:1px solid rgba(250,204,21,0.65);padding:4px 10px;border-radius:16px;font-size:11px;font-weight:700;color:#fde047;max-width:65%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">🎵 ${esc(getEd(kind).music)}</div>

      <div class="ed-right-rail" style="position:absolute;right:10px;top:64px;z-index:15;display:flex;flex-direction:column;gap:9px;align-items:center;">
        ${[
          ['Aa', 'Text', `window.edOpenText('${kind}')`],
          ['😊', 'Stickers', `window.edOpenStickers('${kind}')`],
          ['🎵', 'Music', `window.edOpenMusic('${kind}')`],
          ['✨', 'Effects', `window.edOpenEffects('${kind}')`],
          ['〰️', 'Draw', `window.edToggleDraw('${kind}')`],
          ['⬇️', 'Save', `window.edSaveDownload('${kind}')`],
          ['⋯', 'More', `window.edOpenMore('${kind}')`]
        ].map(([ic, lbl, fn]) => `
          <button onclick="${fn}" style="background:none;border:none;color:#fff;display:flex;flex-direction:column;align-items:center;gap:2px;cursor:pointer;">
            <span style="width:40px;height:40px;border-radius:50%;background:rgba(15,5,32,0.72);border:1px solid rgba(255,255,255,0.28);backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;font-size:${ic === 'Aa' ? '14px;font-weight:900' : '17px'};">${ic}</span>
            <span style="font-size:10px;font-weight:700;text-shadow:0 1px 4px #000;">${lbl}</span>
          </button>`).join('')}
      </div>

      <div class="ed-zoom-controls" style="display:none;position:absolute;left:14px;bottom:22px;z-index:16;background:rgba(15,5,32,0.85);border:1px solid rgba(255,255,255,0.28);border-radius:20px;padding:4px 8px;gap:8px;align-items:center;">
        <button class="t-chip" style="padding:3px 9px;" onclick="window.edZoomSelected('${kind}',-0.18)">➖</button>
        <span style="font-size:10.5px;font-weight:800;color:#fde047;">Zoom</span>
        <button class="t-chip" style="padding:3px 9px;" onclick="window.edZoomSelected('${kind}',0.18)">➕</button>
      </div>

      <div class="ed-draw-bar" style="display:none;position:absolute;left:12px;right:12px;bottom:22px;z-index:18;background:rgba(15,5,32,0.92);border:1px solid var(--gold);border-radius:18px;padding:10px;">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <div style="display:flex;gap:6px;">
            ${['#ffffff', '#facc15', '#ec4899', '#ef4444', '#38bdf8', '#22c55e', '#000000'].map(col => `
              <span onclick="window.edSetDrawColor('${kind}','${col}')" style="width:22px;height:22px;border-radius:50%;background:${col};border:2px solid #fff;cursor:pointer;"></span>`).join('')}
          </div>
          <div style="display:flex;gap:5px;">
            <button class="t-chip" onclick="window.edUndoDraw('${kind}')">↩️</button>
            <button class="t-chip" onclick="window.edClearDraw('${kind}')">🗑️</button>
            <button class="gold-btn" style="width:auto;padding:5px 12px;font-size:11px;" onclick="window.edToggleDraw('${kind}',false)">✓ Done</button>
          </div>
        </div>
      </div>

      <div class="ed-shutter-bar" style="position:absolute;left:12px;right:12px;bottom:18px;z-index:14;display:flex;flex-direction:column;align-items:center;gap:8px;">
        <div style="display:flex;gap:8px;">
          <button class="t-chip active" onclick="window.edOpenGalleryPick('${kind}')">📁 Gallery</button>
          ${isReel ? `<button class="t-chip ed-mode-vid active" onclick="window.edSetCaptureMode('${kind}','video')">🎬 Video</button>` : ''}
          ${isReel ? `<button class="t-chip ed-mode-pho" onclick="window.edSetCaptureMode('${kind}','photo')">📸 Photo</button>` : ''}
          ${isReel ? `<button class="t-chip" onclick="window.edFlipCam('${kind}')">🔄 Flip</button>` : ''}
        </div>
        ${isReel ? `<button class="rec-btn ed-rec-btn" onclick="window.edShutter('${kind}')">REC</button>` : ''}
      </div>

      <div class="ed-sub-drawer" style="display:none;position:absolute;left:10px;right:10px;bottom:14px;z-index:20;background:rgba(18,6,38,0.95);border:1.5px solid #a855f7;border-radius:20px;padding:12px;backdrop-filter:blur(10px);"></div>
    </div>`;
  bindEditorTouchV2(kind);
  return ov;
}

window.openVideoStudio = function (triggerGallery) {
  pauseAllFeedVideos();
  _ed.reel = createEditorState('reel');
  const ov = buildProEditorDomV2('reel');
  if (ov) ov.classList.add('active');
  redrawEditorCanvas('reel'); renderEditorItems('reel');
  if (triggerGallery) window.edOpenGalleryPick('reel');
  else window.edStartCamera('reel');
};

window.openStoryStudio = function () {
  pauseAllFeedVideos();
  _ed.story = createEditorState('story');
  const ov = buildProEditorDomV2('story');
  if (ov) ov.classList.add('active');
  redrawEditorCanvas('story'); renderEditorItems('story'); updateEditorMediaView('story');
};

window.edDeleteCurrentMedia = function (kind) {
  const ed = getEd(kind);
  stopEditorCamera(kind);
  ed.mediaUrl = ''; ed.mediaType = ''; ed.mediaScale = 1; ed.trimStart = 0; ed.trimEnd = 0;
  const ov = document.getElementById(kind === 'reel' ? 'overlay-video-studio' : 'overlay-story-studio');
  const medV = ov?.querySelector('.ed-media-video'); if (medV) { medV.pause(); medV.src = ''; medV.style.display = 'none'; }
  const medI = ov?.querySelector('.ed-media-img'); if (medI) { medI.src = ''; medI.style.display = 'none'; }
  window.edCloseDrawer(kind);
  updateEditorMediaView(kind);
  showToast('🗑️ Photo/Video hata diya gaya! Ab naya chunein');
};

window.edOpenMore = function (kind) {
  const ed = getEd(kind);
  const isReel = kind === 'reel';
  const trimRow = ed.mediaType === 'video'
    ? `<button class="follow-btn" style="width:100%;padding:10px;background:#230c4a;margin-bottom:8px;" onclick="window.edOpenTrim('${kind}')">✂️ Trim Video (Time Cut)</button>` : '';
  const delRow = ed.mediaUrl
    ? `<button class="follow-btn" style="width:100%;padding:10px;background:rgba(239,68,68,0.22);border-color:#ef4444;color:#fca5a5;margin-bottom:8px;" onclick="window.edDeleteCurrentMedia('${kind}')">🗑️ Delete Photo / Video</button>` : '';
  openSubDrawer(kind, `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <span style="font-size:14px;font-weight:800;">⋯ More Options</span>
      <button class="icon-btn" style="width:28px;height:28px;" onclick="window.edCloseDrawer('${kind}')">✕</button>
    </div>
    <button class="follow-btn" style="width:100%;padding:10px;background:#230c4a;margin-bottom:8px;" onclick="window.edOpenGalleryPick('${kind}')">📁 Phone Gallery (Photo / Video)</button>
    ${isReel ? `<button class="follow-btn" style="width:100%;padding:10px;background:#230c4a;margin-bottom:8px;" onclick="window.edCloseDrawer('${kind}');window.edStartCamera('${kind}')">📷 Open Camera / Re-Shoot</button>` : ''}
    ${trimRow}
    ${delRow}
    <button class="follow-btn" style="width:100%;padding:10px;background:#230c4a;${isReel ? 'margin-bottom:0;' : 'margin-bottom:8px;'}" onclick="window.edCycleBg('${kind}')">🎨 Change Background Color</button>
    ${!isReel ? `<button class="follow-btn" style="width:100%;padding:10px;background:#230c4a;" onclick="window.edTogglePrivacy('${kind}')">🔒 Story Privacy: ${esc(ed.privacy)}</button>` : ''}`);
};

// Single-Line Dual-Handle Trim Bar
window.edOpenTrim = function (kind) {
  const ed = getEd(kind);
  const ov = document.getElementById(kind === 'reel' ? 'overlay-video-studio' : 'overlay-story-studio');
  const medV = ov?.querySelector('.ed-media-video');
  const dur = (medV && medV.duration && isFinite(medV.duration)) ? Math.max(2, Math.floor(medV.duration)) : 30;
  if (!ed.trimEnd || ed.trimEnd > dur) ed.trimEnd = dur;
  const sPct = (ed.trimStart / dur) * 100, ePct = (ed.trimEnd / dur) * 100;

  openSubDrawer(kind, `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <span style="font-size:13.5px;font-weight:800;">✂️ Video Time Cut: <b id="ed-trim-readout" style="color:var(--gold);">${ed.trimStart}s – ${ed.trimEnd}s</b></span>
      <button class="gold-btn" style="width:auto;padding:5px 12px;font-size:11.5px;" onclick="window.edCloseDrawer('${kind}');showToast('✂️ Video Time Cut Saved!')">✓ Save</button>
    </div>
    <div id="ed-dual-track" style="position:relative;height:34px;margin:8px 6px 4px;display:flex;align-items:center;touch-action:none;">
      <div style="position:absolute;left:0;right:0;height:8px;border-radius:6px;background:#2e1065;border:1px solid rgba(168,85,247,0.45);"></div>
      <div id="ed-dual-fill" style="position:absolute;left:${sPct}%;width:${Math.max(4, ePct - sPct)}%;height:8px;border-radius:6px;background:linear-gradient(90deg,#facc15,#ec4899);"></div>
      <div id="ed-thumb-start" style="position:absolute;left:${sPct}%;transform:translateX(-50%);width:24px;height:24px;border-radius:50%;background:#facc15;border:2.5px solid #fff;box-shadow:0 2px 8px #000;cursor:grab;"></div>
      <div id="ed-thumb-end" style="position:absolute;left:${ePct}%;transform:translateX(-50%);width:24px;height:24px;border-radius:50%;background:#ec4899;border:2.5px solid #fff;box-shadow:0 2px 8px #000;cursor:grab;"></div>
    </div>
    <div style="display:flex;justify-content:space-between;font-size:10.5px;color:#c4b5fd;margin-top:2px;"><span>0s (Start)</span><span>${dur}s (End)</span></div>`);

  const track = document.getElementById('ed-dual-track');
  const tStart = document.getElementById('ed-thumb-start');
  const tEnd = document.getElementById('ed-thumb-end');
  const fill = document.getElementById('ed-dual-fill');
  const lbl = document.getElementById('ed-trim-readout');
  let activeThumb = null;

  const moveThumb = clientX => {
    if (!activeThumb || !track) return;
    const r = track.getBoundingClientRect();
    const sec = Math.round(Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * dur);
    if (activeThumb === 'start') ed.trimStart = Math.min(sec, ed.trimEnd - 1);
    else ed.trimEnd = Math.max(sec, ed.trimStart + 1);
    const sp = (ed.trimStart / dur) * 100, ep = (ed.trimEnd / dur) * 100;
    if (tStart) tStart.style.left = sp + '%';
    if (tEnd) tEnd.style.left = ep + '%';
    if (fill) { fill.style.left = sp + '%'; fill.style.width = Math.max(2, ep - sp) + '%'; }
    if (lbl) lbl.textContent = `${ed.trimStart}s – ${ed.trimEnd}s`;
    if (medV && activeThumb === 'start') medV.currentTime = ed.trimStart;
  };
  tStart?.addEventListener('touchstart', () => { activeThumb = 'start'; }, { passive: true });
  tEnd?.addEventListener('touchstart', () => { activeThumb = 'end'; }, { passive: true });
  tStart?.addEventListener('mousedown', () => { activeThumb = 'start'; });
  tEnd?.addEventListener('mousedown', () => { activeThumb = 'end'; });
  track?.addEventListener('touchmove', e => { if (activeThumb && e.touches[0]) { e.preventDefault(); moveThumb(e.touches[0].clientX); } }, { passive: false });
  track?.addEventListener('touchend', () => { activeThumb = null; });
  window.addEventListener('mousemove', e => { if (activeThumb) moveThumb(e.clientX); });
  window.addEventListener('mouseup', () => { activeThumb = null; });
};

// Separate Caption & Post Page for Shoot & Edit ("Next ➤" -> Caption Page -> "Post Now")
window.openReelCaptionPage = function () {
  const ed = getEd('reel');
  if (ed.recording) { showToast('⚠️ Pehle REC stop karein!'); return; }
  if (!ed.mediaUrl && !ed.items.length && !ed.drawStrokes.length) {
    showToast('⚠️ Pehle Photo, Video, Text, Sticker ya Draw add karein!'); return;
  }
  const ov = ensureOverlay('overlay-reel-caption', 52);
  const preview = ed.mediaType === 'video' && ed.mediaUrl
    ? `<video src="${ed.mediaUrl}" muted loop autoplay playsinline style="width:110px;height:150px;object-fit:cover;border-radius:14px;border:1.5px solid var(--gold);filter:${ed.filter || 'none'};"></video>`
    : (ed.mediaUrl
        ? `<img src="${ed.mediaUrl}" style="width:110px;height:150px;object-fit:cover;border-radius:14px;border:1.5px solid var(--gold);filter:${ed.filter || 'none'};" />`
        : `<div style="width:110px;height:150px;border-radius:14px;border:1.5px solid var(--gold);background:linear-gradient(145deg,#3b0764,#831843);display:flex;align-items:center;justify-content:center;font-size:40px;">✨</div>`);

  ov.innerHTML = `
    <div class="top-header">
      <div class="brand-row">
        <button class="icon-btn" onclick="document.getElementById('overlay-reel-caption')?.classList.remove('active')">←</button>
        <div class="brand-title"><span>New</span> <span class="nova">Post</span></div>
      </div>
    </div>
    <div class="section-pad" style="flex:1;overflow-y:auto;">
      <div class="card-box" style="display:flex;gap:12px;align-items:flex-start;">
        ${preview}
        <div style="flex:1;">
          <div style="font-size:12px;font-weight:800;color:var(--gold);margin-bottom:6px;">📝 Write Caption</div>
          <textarea class="input-field" id="reel-final-caption" rows="5" style="margin-bottom:0;" placeholder="Apna caption aur #hashtags likhein...">${esc(ed.caption || '')}</textarea>
        </div>
      </div>
      <div class="card-box" style="font-size:12px;color:#d8b4fe;">🎵 <b>Music:</b> ${esc(ed.music)}</div>
      <button class="gold-btn" id="reel-final-post-btn" style="font-size:15px;padding:14px;" onclick="window.confirmFinalReelPost()">🚀 Post Now</button>
    </div>`;
  ov.classList.add('active');
  setTimeout(() => document.getElementById('reel-final-caption')?.focus(), 100);
};

window.confirmFinalReelPost = async function () {
  const ed = getEd('reel');
  ed.caption = (document.getElementById('reel-final-caption')?.value || '').trim();
  const btn = document.getElementById('reel-final-post-btn');
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Posting...'; }
  await window.edPublish('reel');
  document.getElementById('overlay-reel-caption')?.classList.remove('active');
  if (btn) { btn.disabled = false; btn.textContent = '🚀 Post Now'; }
};

// Save trimStart & trimEnd in published Video overlays
window.edPublish = async function (kind) {
  const u = auth.currentUser;
  if (!u) { showToast('⚠️ Pehle Login karein!'); return; }
  const ed = getEd(kind);
  if (ed.recording) { showToast('⚠️ Pehle REC stop karein!'); return; }
  if (!ed.mediaUrl && !ed.items.length && !ed.drawStrokes.length && !ed.caption) {
    showToast('⚠️ Pehle Photo, Video, Text, Sticker ya Draw add karein!'); return;
  }
  const ov = document.getElementById(kind === 'reel' ? 'overlay-video-studio' : 'overlay-story-studio');
  const postBtn = ov?.querySelector('.gold-btn');
  const origTxt = postBtn ? postBtn.textContent : 'Post';
  if (postBtn) { postBtn.disabled = true; postBtn.textContent = '⏳ Posting...'; }
  showToast('⏳ Cloud par upload ho raha hai...');

  try {
    let cloudUrl = '', finalType = ed.mediaType === 'video' ? 'video' : 'photo', overlaysData = null;
    if (ed.mediaType === 'video' && ed.mediaUrl) {
      cloudUrl = await uploadMediaCld(await (await fetch(ed.mediaUrl)).blob());
      const dCvs = ov?.querySelector('.ed-draw-canvas');
      overlaysData = {
        items: ed.items,
        drawDataUrl: (dCvs && ed.drawStrokes.length) ? dCvs.toDataURL('image/png') : '',
        mediaScale: ed.mediaScale || 1,
        trimStart: ed.trimStart || 0,
        trimEnd: ed.trimEnd || 0
      };
    } else {
      cloudUrl = await uploadMediaCld(await renderCompositePhotoBlob(kind));
      finalType = 'photo';
    }

    const now = Date.now();
    if (kind === 'reel') {
      const cap = (ed.caption || '').trim() || (ed.items.find(x => x.kind === 'text')?.value) || '#TikkiNova';
      await addDoc(collection(db, 'posts'), {
        id: now, uid: u.uid, authorName: state.profile.name, authorHandle: state.profile.handle, authorDp: state.profile.dpUrl || '',
        type: finalType, caption: cap, mediaUrl: cloudUrl, filter: finalType === 'video' ? (ed.filter || 'none') : 'none',
        music: ed.music || 'Original Sound - Tikki Nova', overlays: overlaysData, emoji: finalType === 'photo' ? '📸' : '🎬',
        likes: 0, likedBy: [], comments: 0, shares: 0, saves: 0, views: 1, createdAt: now
      });
      window.edClose('reel'); switchTab('reels'); showToast('🎉 Post Published!');
    } else {
      await addDoc(collection(db, 'stories'), {
        id: now, uid: u.uid, authorName: state.profile.name, authorHandle: state.profile.handle, authorDp: state.profile.dpUrl || '',
        mediaUrl: cloudUrl, mediaType: finalType === 'video' ? 'video' : 'image', filter: finalType === 'video' ? (ed.filter || 'none') : 'none',
        music: ed.music || 'Tikki Nova Beat 🎶', privacy: ed.privacy || 'Public', overlays: overlaysData, emoji: '', text: '',
        createdAt: now, expiresAt: now + 24 * 60 * 60 * 1000
      });
      window.edClose('story'); showToast('🎉 Story Posted (24h)!');
    }
  } catch (err) {
    alert('Upload Error: ' + (err.message || err));
  } finally {
    if (postBtn) { postBtn.disabled = false; postBtn.textContent = origTxt; }
  }
};

if (window._allCloudPosts && window._allCloudPosts.length && typeof window.renderCloudHomeAndReels === 'function') {
  window.renderCloudHomeAndReels();
}
/* ================= FIX PATCH: COMMENTS, EFFECTS OK, SMOOTH DRAG & PINCH ZOOM (NO ZOOM BTN) ================= */
const _commFallbackMap = {};

function renderCommentsListHtml(rows, postDocId, isFallback) {
  const box = document.getElementById('pro-comm-list');
  if (!box) return;
  const myUid = auth.currentUser ? auth.currentUser.uid : '';
  if (!rows.length) {
    box.innerHTML = '<div style="text-align:center;padding:20px;color:#c4b5fd;font-size:12px;">Abhi koi comment nahi hai! Pehla comment karein 👇</div>';
    return;
  }
  box.innerHTML = rows.map(c => {
    const cid = c.cid || c.id || '';
    const liked = Array.isArray(c.likedBy) && myUid && c.likedBy.includes(myUid);
    const reps = Array.isArray(c.replies) ? c.replies : [];
    const repHtml = reps.length
      ? `<div id="reps-${esc(cid)}" style="display:none;margin-left:20px;margin-top:6px;padding-left:8px;border-left:2px solid rgba(168,85,247,0.4);">${reps.map(r => `<div style="font-size:11.5px;margin-bottom:4px;"><b style="cursor:pointer;color:#fde047;" onclick="closeProComments();openUserPublicProfile('${esc(r.uid || '')}')">${esc(r.handle)}</b>: ${esc(r.text)}</div>`).join('')}</div>`
      : '';
    return `
      <div style="padding:8px 0;border-bottom:1px solid rgba(168,85,247,0.16);">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
          <div style="display:flex;gap:8px;align-items:flex-start;">
            <div class="mini-avatar" style="width:28px;height:28px;cursor:pointer;${c.dp ? `background-image:url('${c.dp}');` : ''}" onclick="closeProComments();openUserPublicProfile('${esc(c.uid || '')}')">${c.dp ? '' : '👤'}</div>
            <div>
              <div style="font-size:12px;"><b style="cursor:pointer;color:#fde047;" onclick="closeProComments();openUserPublicProfile('${esc(c.uid || '')}')">${esc(c.handle || '@User')}</b></div>
              <div style="font-size:12.5px;color:#f3e8ff;">${esc(c.text || '')}</div>
              <div style="display:flex;gap:12px;font-size:10.5px;color:#c4b5fd;margin-top:3px;">
                <span style="cursor:pointer;color:var(--gold);font-weight:700;" onclick="setProReply('${esc(postDocId)}','${esc(cid)}','${esc(c.handle || '@User')}')">↩️ Reply</span>
                ${reps.length ? `<span style="cursor:pointer;" onclick="const el=document.getElementById('reps-${esc(cid)}');if(el) el.style.display=el.style.display==='none'?'block':'none';">View Replies (${reps.length})</span>` : ''}
              </div>
            </div>
          </div>
          <button class="follow-btn" style="padding:2px 8px;font-size:10.5px;background:rgba(255,255,255,0.08);" onclick="toggleProCommLike('${esc(postDocId)}','${esc(cid)}',${liked},${!!isFallback})">${liked ? '❤️' : '🤍'} ${c.likesCount || 0}</button>
        </div>
        ${repHtml}
      </div>`;
  }).join('');
}

window.openCloudPostComments = function (docId) {
  const p = (window._allCloudPosts || []).find(x => x.docId === docId || String(x.id) === String(docId));
  if (!p || !p.docId) { showToast('⚠️ Post ID nahi mili'); return; }
  _proReplyTarget = null;
  if (_proCommUnsub) { try { _proCommUnsub(); } catch {} _proCommUnsub = null; }
  document.getElementById('modal-backdrop').style.zIndex = '95';
  document.getElementById('modal-content').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
      <span style="font-size:15px;font-weight:800;">💬 Comments</span>
      <button class="icon-btn" onclick="closeProComments()">✕</button>
    </div>
    <div id="pro-comm-list" style="max-height:250px;overflow-y:auto;margin-bottom:8px;">Loading...</div>
    <div id="pro-reply-bar" style="display:none;background:#230c4a;padding:5px 10px;border-radius:10px;font-size:11px;color:#fde047;margin-bottom:6px;justify-content:space-between;"></div>
    <div class="live-input-row">
      <input class="live-input" id="pro-comm-inp" placeholder="Write a comment..." onkeydown="if(event.key==='Enter') submitProComment('${esc(p.docId)}','${esc(p.uid || '')}')" />
      <button class="send-gift-btn" onclick="submitProComment('${esc(p.docId)}','${esc(p.uid || '')}')">Send</button>
    </div>`;
  document.getElementById('modal-backdrop').classList.add('active');

  const attachPostDocFallback = () => {
    _commFallbackMap[p.docId] = true;
    if (_proCommUnsub) { try { _proCommUnsub(); } catch {} }
    _proCommUnsub = onSnapshot(doc(db, 'posts', p.docId), snap => {
      const d = snap.exists() ? snap.data() : {};
      const list = Array.isArray(d.commentList) ? d.commentList : [];
      list.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      renderCommentsListHtml(list, p.docId, true);
    }, () => renderCommentsListHtml([], p.docId, true));
  };

  if (_commFallbackMap[p.docId]) { attachPostDocFallback(); return; }

  let resolved = false;
  setTimeout(() => { if (!resolved && document.getElementById('pro-comm-list')?.textContent === 'Loading...') attachPostDocFallback(); }, 3500);

  _proCommUnsub = onSnapshot(collection(db, 'posts', p.docId, 'comments'), snap => {
    resolved = true;
    const rows = [];
    snap.forEach(d => rows.push({ cid: d.id, ...d.data() }));
    const postInline = Array.isArray(p.commentList) ? p.commentList : [];
    const merged = rows.length ? rows : postInline;
    merged.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    renderCommentsListHtml(merged, p.docId, !rows.length && !!postInline.length);
  }, () => { resolved = true; attachPostDocFallback(); });
};

window.toggleProCommLike = async function (postDocId, cid, liked, isFallback) {
  const myUid = auth.currentUser ? auth.currentUser.uid : '';
  if (!myUid || !cid) return;
  if (!isFallback && !_commFallbackMap[postDocId]) {
    try {
      await updateDoc(doc(db, 'posts', postDocId, 'comments', cid), {
        likedBy: liked ? arrayRemove(myUid) : arrayUnion(myUid),
        likesCount: increment(liked ? -1 : 1)
      });
      return;
    } catch {}
  }
  const snap = await getDoc(doc(db, 'posts', postDocId)).catch(() => null);
  if (!snap || !snap.exists()) return;
  const list = Array.isArray(snap.data().commentList) ? [...snap.data().commentList] : [];
  const item = list.find(x => (x.cid || x.id) === cid);
  if (!item) return;
  const lb = Array.isArray(item.likedBy) ? [...item.likedBy] : [];
  if (liked) { item.likedBy = lb.filter(x => x !== myUid); item.likesCount = Math.max(0, (item.likesCount || 0) - 1); }
  else { if (!lb.includes(myUid)) lb.push(myUid); item.likedBy = lb; item.likesCount = (item.likesCount || 0) + 1; }
  await updateDoc(doc(db, 'posts', postDocId), { commentList: list }).catch(() => {});
};

window.submitProComment = async function (postDocId, ownerUid) {
  const inp = document.getElementById('pro-comm-inp'), txt = inp ? inp.value.trim() : '';
  const myUid = auth.currentUser ? auth.currentUser.uid : '';
  if (!txt || !myUid) return;
  inp.value = '';
  const dpSmall = (state.profile.dpUrl && state.profile.dpUrl.length < 30000) ? state.profile.dpUrl : '';

  const saveToPostArray = async () => {
    const snap = await getDoc(doc(db, 'posts', postDocId)).catch(() => null);
    const list = (snap && snap.exists() && Array.isArray(snap.data().commentList)) ? [...snap.data().commentList] : [];
    if (_proReplyTarget && _proReplyTarget.postDocId === postDocId) {
      const target = list.find(x => (x.cid || x.id) === _proReplyTarget.cid);
      if (target) {
        if (!Array.isArray(target.replies)) target.replies = [];
        target.replies.push({ uid: myUid, handle: state.profile.handle, text: txt, createdAt: Date.now() });
      }
      _proReplyTarget = null;
      const bar = document.getElementById('pro-reply-bar'); if (bar) bar.style.display = 'none';
    } else {
      list.push({ cid: 'c_' + Date.now(), uid: myUid, handle: state.profile.handle, dp: dpSmall, text: txt, likesCount: 0, likedBy: [], replies: [], createdAt: Date.now() });
    }
    await updateDoc(doc(db, 'posts', postDocId), { commentList: list, comments: increment(1) }).catch(() => {});
  };

  if (_commFallbackMap[postDocId]) {
    await saveToPostArray();
  } else {
    try {
      if (_proReplyTarget && _proReplyTarget.postDocId === postDocId) {
        const t = _proReplyTarget; _proReplyTarget = null;
        const bar = document.getElementById('pro-reply-bar'); if (bar) bar.style.display = 'none';
        await updateDoc(doc(db, 'posts', postDocId, 'comments', t.cid), {
          replies: arrayUnion({ uid: myUid, handle: state.profile.handle, text: txt, createdAt: Date.now() })
        });
      } else {
        await addDoc(collection(db, 'posts', postDocId, 'comments'), {
          uid: myUid, handle: state.profile.handle, dp: dpSmall, text: txt, likesCount: 0, likedBy: [], replies: [], createdAt: Date.now()
        });
      }
      await updateDoc(doc(db, 'posts', postDocId), { comments: increment(1) }).catch(() => {});
    } catch {
      _commFallbackMap[postDocId] = true;
      await saveToPostArray();
    }
  }

  if (ownerUid && ownerUid !== myUid) {
    await addDoc(collection(db, 'notifications'), {
      toUid: ownerUid, fromUid: myUid, postDocId, type: 'comment',
      text: `💬 <b>${esc(state.profile.handle)}</b> ne comment kiya: "${esc(txt)}"`,
      unread: true, createdAt: Date.now()
    }).catch(() => {});
  }
};

// Fix 2: Filters & Effects Drawer Stays Open Until OK or X
window.edOpenEffects = function (kind) {
  const flts = [['✨ Normal', 'none'], ['💜 Neon', 'saturate(1.85) hue-rotate(25deg)'], ['🌟 Gold', 'sepia(0.5) saturate(1.6)'], ['🎬 B&W', 'grayscale(1) contrast(1.25)'], ['🔥 Warm', 'contrast(1.25) saturate(1.6) brightness(1.05)'], ['❄️ Cool', 'hue-rotate(180deg) saturate(1.3)']];
  openSubDrawer(kind, `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <span style="font-size:13.5px;font-weight:800;">✨ Filters &amp; Effects</span>
      <div style="display:flex;gap:6px;align-items:center;">
        <button class="gold-btn" style="width:auto;padding:4px 12px;font-size:11.5px;" onclick="window.edCloseDrawer('${kind}')">✓ OK</button>
        <button class="icon-btn" style="width:28px;height:28px;" onclick="window.edCloseDrawer('${kind}')">✕</button>
      </div>
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:6px;" id="ed-flt-chips-${kind}">
      ${flts.map(([n, f]) => `<button class="t-chip ${getEd(kind).filter === f ? 'active' : ''}" data-flt="${f}" onclick="window.edSetFilter('${kind}','${f}',this)">${n}</button>`).join('')}
    </div>`);
};
window.edSetFilter = function (kind, f, el) {
  getEd(kind).filter = f;
  updateEditorMediaView(kind);
  const box = document.getElementById(`ed-flt-chips-${kind}`);
  if (box) box.querySelectorAll('.t-chip').forEach(c => c.classList.toggle('active', c === el || c.dataset.flt === f));
};

// Fix 3: Smooth Drag Without Destroying Touched DOM + 2-Finger Pinch Zoom + No "- Zoom +" Button
function syncEditorSelectionDom(kind) {
  const ov = document.getElementById(kind === 'reel' ? 'overlay-video-studio' : 'overlay-story-studio');
  const layer = ov?.querySelector('.ed-items-layer');
  if (!layer) return;
  const ed = getEd(kind);
  layer.querySelectorAll('.ed-drag-item').forEach(el => {
    const id = Number(el.dataset.id);
    const sel = id === ed.selectedId;
    el.style.border = sel ? '1.5px dashed #ffffff' : 'none';
    el.style.background = sel ? 'rgba(0,0,0,0.22)' : 'transparent';
    el.style.borderRadius = sel ? '10px' : '0';
    let del = el.querySelector('.ed-item-del');
    if (sel && !del) {
      del = document.createElement('span');
      del.className = 'ed-item-del';
      del.dataset.id = String(id);
      del.style.cssText = 'position:absolute;top:-11px;right:-11px;width:22px;height:22px;border-radius:50%;background:#111827;border:1.5px solid #fff;color:#fff;font-size:12px;font-weight:900;display:flex;align-items:center;justify-content:center;cursor:pointer;z-index:5;';
      del.textContent = '✕';
      del.addEventListener('click', ev => {
        ev.stopPropagation();
        ed.items = ed.items.filter(x => x.id !== id);
        if (ed.selectedId === id) ed.selectedId = null;
        renderEditorItems(kind);
      });
      el.appendChild(del);
    } else if (!sel && del) {
      del.remove();
    }
  });
}

function bindEditorTouchV3(kind) {
  const ov = document.getElementById(kind === 'reel' ? 'overlay-video-studio' : 'overlay-story-studio');
  const stage = ov?.querySelector('.ed-stage');
  if (!stage || stage.dataset.boundV3) return;
  stage.dataset.boundV3 = '1';

  let dragItem = null, dragEl = null, pinchMode = null, pinchStartDist = 0, pinchStartScale = 1, activeStroke = null;
  const touchDist = (t1, t2) => Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);

  stage.addEventListener('touchstart', e => {
    const ed = getEd(kind);
    const rect = stage.getBoundingClientRect();
    if (ed.drawMode && e.touches.length === 1) {
      const t = e.touches[0];
      activeStroke = { color: ed.drawColor, size: 5, pts: [{ x: (t.clientX - rect.left) / rect.width, y: (t.clientY - rect.top) / rect.height }] };
      ed.drawStrokes.push(activeStroke); redrawEditorCanvas(kind); return;
    }
    if (e.touches.length === 2) {
      dragItem = null; dragEl = null;
      pinchStartDist = touchDist(e.touches[0], e.touches[1]);
      const hitItem = e.target.closest('.ed-drag-item');
      if (hitItem && !ed.selectedId) {
        ed.selectedId = Number(hitItem.dataset.id);
        syncEditorSelectionDom(kind);
      }
      const it = ed.selectedId ? ed.items.find(x => x.id === ed.selectedId) : null;
      if (it) { pinchMode = 'item'; pinchStartScale = it.scale || 1; }
      else { pinchMode = 'media'; pinchStartScale = ed.mediaScale || 1; }
      return;
    }
    const delBtn = e.target.closest('.ed-item-del');
    if (delBtn) {
      const id = Number(delBtn.dataset.id);
      ed.items = ed.items.filter(x => x.id !== id);
      if (ed.selectedId === id) ed.selectedId = null;
      renderEditorItems(kind);
      return;
    }
    const itemEl = e.target.closest('.ed-drag-item');
    if (itemEl) {
      const id = Number(itemEl.dataset.id);
      ed.selectedId = id;
      dragItem = ed.items.find(x => x.id === id) || null;
      dragEl = itemEl;
      syncEditorSelectionDom(kind);
    } else if (!e.target.closest('button') && !e.target.closest('.ed-sub-drawer') && !e.target.closest('.ed-shutter-bar')) {
      if (ed.selectedId) { ed.selectedId = null; syncEditorSelectionDom(kind); }
    }
  }, { passive: true });

  stage.addEventListener('touchmove', e => {
    const ed = getEd(kind);
    const rect = stage.getBoundingClientRect();
    if (ed.drawMode && activeStroke && e.touches.length === 1) {
      e.preventDefault();
      const t = e.touches[0];
      activeStroke.pts.push({ x: (t.clientX - rect.left) / rect.width, y: (t.clientY - rect.top) / rect.height });
      redrawEditorCanvas(kind); return;
    }
    if (pinchMode && e.touches.length === 2 && pinchStartDist > 8) {
      e.preventDefault();
      const nextScale = Math.max(0.35, Math.min(4.0, pinchStartScale * (touchDist(e.touches[0], e.touches[1]) / pinchStartDist)));
      if (pinchMode === 'item' && ed.selectedId) {
        const it = ed.items.find(x => x.id === ed.selectedId);
        if (it) {
          it.scale = Number(nextScale.toFixed(2));
          const el = stage.querySelector(`.ed-drag-item[data-id="${it.id}"]`);
          if (el) el.style.transform = `translate(-50%,-50%) scale(${it.scale})`;
        }
      } else if (pinchMode === 'media') {
        ed.mediaScale = Math.max(1, Math.min(3, Number(nextScale.toFixed(2))));
        updateEditorMediaView(kind);
      }
      return;
    }
    if (dragItem && dragEl && e.touches.length === 1) {
      e.preventDefault();
      const t = e.touches[0];
      dragItem.x = Math.max(3, Math.min(97, ((t.clientX - rect.left) / rect.width) * 100));
      dragItem.y = Math.max(5, Math.min(95, ((t.clientY - rect.top) / rect.height) * 100));
      dragEl.style.left = dragItem.x + '%';
      dragEl.style.top = dragItem.y + '%';
    }
  }, { passive: false });

  const stop = () => { activeStroke = null; pinchMode = null; dragItem = null; dragEl = null; };
  stage.addEventListener('touchend', stop);
  stage.addEventListener('touchcancel', stop);
}

window.openVideoStudio = function (triggerGallery) {
  pauseAllFeedVideos();
  _ed.reel = createEditorState('reel');
  const ov = buildProEditorDomV2('reel');
  if (ov) {
    ov.querySelector('.ed-zoom-controls')?.remove();
    ov.querySelector('.ed-stage').dataset.boundV2 = '1';
    bindEditorTouchV3('reel');
    ov.classList.add('active');
  }
  redrawEditorCanvas('reel'); renderEditorItems('reel');
  if (triggerGallery) window.edOpenGalleryPick('reel');
  else window.edStartCamera('reel');
};

window.openStoryStudio = function () {
  pauseAllFeedVideos();
  _ed.story = createEditorState('story');
  const ov = buildProEditorDomV2('story');
  if (ov) {
    ov.querySelector('.ed-zoom-controls')?.remove();
    ov.querySelector('.ed-stage').dataset.boundV2 = '1';
    bindEditorTouchV3('story');
    ov.classList.add('active');
  }
  redrawEditorCanvas('story'); renderEditorItems('story'); updateEditorMediaView('story');
};
/* ================= FIX 4: STORY VIEWER (OWN VS OTHER), STORY DELETE, MUTUAL SHARE, LIKE/COMMENT & RICH NOTIFICATIONS ================= */
const _richNotifMeta = {};

function findCloudStoryByDocId(docId) {
  return (window._allCloudStories || []).find(x => x.docId === docId) ||
    (state.myStories || []).find(x => x.docId === docId) || null;
}

function renderStoryWithOverlaysV3(s, idx, total, nextFnName) {
  const myUid = auth.currentUser ? auth.currentUser.uid : '';
  const isOwn = !!(s.uid && s.uid === myUid) || nextFnName === 'showMyStoryAt';

  // Clean up header & hide static duplicate progress bar
  const closeBtn = document.querySelector('#overlay-story button[onclick="closeStoryScreen()"]');
  const hdrWrap = closeBtn?.closest('div[style*="z-index:5"]');
  if (hdrWrap) {
    hdrWrap.style.background = 'linear-gradient(180deg,rgba(0,0,0,0.78),rgba(0,0,0,0.22) 80%,transparent)';
    hdrWrap.style.margin = '-12px -12px 0';
    hdrWrap.style.padding = '22px 12px 10px';
    hdrWrap.style.zIndex = '16';
    const staticBar = hdrWrap.querySelector('div[style*="rgba(255,255,255,0.25)"]');
    if (staticBar) staticBar.style.display = 'none';
    const avBox = hdrWrap.querySelector('.mini-avatar');
    if (avBox) {
      if (s.authorDp) { avBox.style.backgroundImage = `url('${s.authorDp}')`; avBox.textContent = ''; }
      else { avBox.style.backgroundImage = ''; avBox.textContent = '👤'; }
      avBox.style.cursor = 'pointer';
      avBox.onclick = () => { if (!isOwn && s.uid) { closeStoryScreen(); openUserPublicProfile(s.uid); } };
    }
  }

  const titleEl = document.getElementById('story-user-title');
  if (titleEl) {
    titleEl.textContent = `${s.authorHandle || s.authorName || 'Creator'} (${idx + 1}/${total})`;
    titleEl.style.textShadow = '0 1px 4px #000';
    titleEl.style.cursor = 'pointer';
    titleEl.onclick = () => { if (!isOwn && s.uid) { closeStoryScreen(); openUserPublicProfile(s.uid); } };
  }
  const musEl = document.getElementById('story-music-viewer');
  if (musEl) { musEl.textContent = '🎵 ' + (s.music || 'Tikki Nova Beat'); musEl.style.textShadow = '0 1px 4px #000'; }

  const vImg = document.getElementById('story-view-img'), vVid = document.getElementById('story-view-video');
  const vEmoji = document.getElementById('story-view-emoji'), vCap = document.getElementById('story-view-caption');
  const liveBg = document.querySelector('#overlay-story .live-bg');

  if (s.mediaType === 'video' && s.mediaUrl) {
    vImg.style.display = 'none';
    vVid.src = s.mediaUrl;
    vVid.style.filter = s.filter || 'none';
    const ts = Number(s.overlays?.trimStart || 0), te = Number(s.overlays?.trimEnd || 0);
    vVid.ontimeupdate = (te > ts) ? () => { if (vVid.currentTime < ts || vVid.currentTime >= te) vVid.currentTime = ts; } : null;
    vVid.style.display = 'block';
    vVid.muted = false; vVid.play().catch(() => { vVid.muted = true; vVid.play().catch(() => {}); });
  } else if (s.mediaUrl) {
    vVid.style.display = 'none'; vVid.pause();
    vImg.src = s.mediaUrl; vImg.style.filter = s.filter || 'none'; vImg.style.display = 'block';
  } else {
    vImg.style.display = 'none'; vVid.style.display = 'none'; vVid.pause();
  }
  vEmoji.style.display = 'none'; vCap.style.display = 'none';

  let layer = document.getElementById('story-view-custom-layer');
  if (!layer && liveBg) {
    layer = document.createElement('div');
    layer.id = 'story-view-custom-layer';
    layer.style.cssText = 'position:absolute;inset:0;z-index:4;pointer-events:none;';
    liveBg.appendChild(layer);
  }
  if (layer) {
    const bars = Array.from({ length: total }, (_, i) => `<div style="flex:1;height:3px;border-radius:3px;background:${i <= idx ? 'linear-gradient(90deg,#facc15,#a855f7)' : 'rgba(255,255,255,0.32)'};"></div>`).join('');
    const legacy = `${s.emoji ? `<div style="position:absolute;left:${(s.emojiPos || { x: 50 }).x}%;top:${(s.emojiPos || { y: 38 }).y}%;transform:translate(-50%,-50%);font-size:48px;">${esc(s.emoji)}</div>` : ''}${s.text ? `<div style="position:absolute;left:${(s.textPos || { x: 50 }).x}%;top:${(s.textPos || { y: 62 }).y}%;transform:translate(-50%,-50%);background:rgba(9,2,20,0.68);padding:8px 14px;border-radius:16px;font-size:15px;font-weight:800;text-align:center;max-width:85%;border:1px solid rgba(250,204,21,0.55);color:#fff;">${esc(s.text)}</div>` : ''}`;
    layer.style.display = 'block';
    layer.innerHTML = `
      <div style="position:absolute;top:8px;left:12px;right:12px;display:flex;gap:4px;z-index:17;">${bars}</div>
      ${renderOverlaysHtml(s.overlays)}${legacy}
      <div style="position:absolute;top:52%;left:8px;right:8px;display:flex;justify-content:space-between;pointer-events:auto;">
        <button class="icon-btn" style="background:rgba(0,0,0,0.55);" onclick="${nextFnName}(${idx - 1})">‹</button>
        <button class="icon-btn" style="background:rgba(0,0,0,0.55);" onclick="${nextFnName}(${idx + 1})">›</button>
      </div>
      ${isOwn ? `<button class="follow-btn" style="position:absolute;top:70px;right:12px;pointer-events:auto;background:linear-gradient(90deg,#9333ea,#c026d3);z-index:17;" onclick="closeStoryScreen();openStoryStudio()">+ Add Story</button>` : ''}`;
  }

  // Bottom bar: Own Story vs Other User Story
  const botWrap = document.getElementById('story-views-drawer')?.previousElementSibling?.lastElementChild;
  if (botWrap) {
    const viewCnt = Array.isArray(s.viewers) ? s.viewers.length : 0;
    const likedBy = Array.isArray(s.likedBy) ? s.likedBy : [];
    const liked = !!(myUid && likedBy.includes(myUid));
    const commCnt = Array.isArray(s.commentList) ? s.commentList.length : 0;
    const sDocId = esc(s.docId || '');

    if (isOwn) {
      botWrap.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <button class="follow-btn" style="padding:9px 14px;font-size:12px;" onclick="openViewsDrawer()">👁️ ${viewCnt} View${viewCnt === 1 ? '' : 's'}</button>
          <div style="display:flex;gap:8px;align-items:center;">
            <button class="follow-btn" style="padding:9px 14px;font-size:12px;background:linear-gradient(90deg,#9333ea,#c026d3);" onclick="openMutualStoryShareModal('${sDocId}')">↗️ Share</button>
            <button class="icon-btn" style="background:rgba(15,5,32,0.78);border-color:rgba(255,255,255,0.28);" onclick="openOwnStoryMenu('${sDocId}')">⋮</button>
          </div>
        </div>`;
    } else {
      botWrap.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;">
          <div style="display:flex;gap:8px;align-items:center;">
            <button class="follow-btn" id="st-like-btn-${sDocId}" style="padding:8px 13px;background:${liked ? 'rgba(236,72,153,0.45)' : 'rgba(15,5,32,0.75)'};border-color:${liked ? '#ec4899' : 'rgba(255,255,255,0.25)'};" onclick="toggleStoryLike('${sDocId}')">${liked ? '❤️' : '🤍'} ${likedBy.length}</button>
            <button class="follow-btn" id="st-comm-btn-${sDocId}" style="padding:8px 13px;background:rgba(15,5,32,0.75);" onclick="openStoryCommentsModal('${sDocId}')">💬 ${commCnt}</button>
          </div>
          <button class="send-gift-btn" onclick="openVideoGiftModal({uid:'${esc(s.uid || '')}',name:'${esc(s.authorName || 'Creator')}',handle:'${esc(s.authorHandle || '@Creator')}',dp:'${esc(s.authorDp || '')}'})">🎁 Gift</button>
        </div>
        <div class="live-input-row">
          <input class="live-input" id="story-reply-inp" placeholder="Story par comment karein..." onkeydown="if(event.key==='Enter') submitStoryComment('${sDocId}')" />
          <button class="icon-btn" onclick="submitStoryComment('${sDocId}')">➤</button>
        </div>`;
    }
  }
}

window.showMyStoryAt = function (idx) {
  const list = state.myStories || [];
  if (!list.length) { closeStoryScreen(); return; }
  if (idx < 0) idx = 0; if (idx >= list.length) { closeStoryScreen(); return; }
  renderStoryWithOverlaysV3(list[idx], idx, list.length, 'showMyStoryAt');
};
window.showOtherStoryAt = function (idx) {
  const list = window._viewingOtherStories || [];
  if (idx < 0) idx = 0; if (idx >= list.length) { closeStoryScreen(); return; }
  renderStoryWithOverlaysV3(list[idx], idx, list.length, 'showOtherStoryAt');
};

window.openOwnStoryMenu = function (docId) {
  document.getElementById('modal-backdrop').style.zIndex = '96';
  document.getElementById('modal-content').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <span style="font-size:15px;font-weight:800;">⋮ Story Options</span>
      <button class="icon-btn" onclick="closeModal()">✕</button>
    </div>
    <button class="follow-btn" style="width:100%;padding:11px;font-size:13px;background:#230c4a;margin-bottom:8px;" onclick="closeModal();openMutualStoryShareModal('${esc(docId)}')">↗️ Share to Mutual Friends</button>
    <button class="primary-btn" style="background:#ef4444;" onclick="deleteOwnStory('${esc(docId)}')">🗑️ Delete Story</button>`;
  document.getElementById('modal-backdrop').classList.add('active');
};

window.deleteOwnStory = async function (docId) {
  closeModal();
  if (!docId) return;
  try {
    await deleteDoc(doc(db, 'stories', docId));
    state.myStories = (state.myStories || []).filter(x => x.docId !== docId);
    closeStoryScreen();
    showToast('🗑️ Story delete ho gayi!');
  } catch {
    showToast('⚠️ Delete error');
  }
};

window.openMutualStoryShareModal = function (docId) {
  const s = findCloudStoryByDocId(docId);
  const mutuals = (state.usersList || []).filter(u => u.youFollow && u.followsYou && !(typeof isUserBlocked === 'function' && isUserBlocked(u.id)));
  document.getElementById('modal-backdrop').style.zIndex = '96';
  const rows = mutuals.length ? mutuals.map(u => {
    const av = u.dpUrl ? `background-image:url('${u.dpUrl}');` : '';
    return `
      <div class="viewer-row">
        <div style="display:flex;align-items:center;gap:10px;">
          <div class="mini-avatar" style="${av}">${u.dpUrl ? '' : '👤'}</div>
          <div><b>${esc(u.handle)}</b><div style="font-size:11px;color:#4ade80;">✓ Mutual Follow</div></div>
        </div>
        <button class="follow-btn" style="background:linear-gradient(90deg,#facc15,#eab308);color:#2e1065;font-weight:800;" onclick="sendStoryToMutualFriend('${esc(u.id)}','${esc(u.handle)}','${esc(s?.mediaUrl || '')}')">Send ➤</button>
      </div>`;
  }).join('') : '<div style="text-align:center;padding:24px;color:#c4b5fd;font-size:12px;">Abhi koi Mutual Follow friend nahi hai. Jab dono ek-dusre ko Follow Back karenge tab yahan dikhenge!</div>';
  document.getElementById('modal-content').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <span style="font-size:15.5px;font-weight:800;">↗️ Share Story (Mutual Friends)</span>
      <button class="icon-btn" onclick="closeModal()">✕</button>
    </div>
    <div style="max-height:280px;overflow-y:auto;">${rows}</div>`;
  document.getElementById('modal-backdrop').classList.add('active');
};

window.sendStoryToMutualFriend = async function (toUid, toHandle, mediaUrl) {
  const myUid = auth.currentUser ? auth.currentUser.uid : '';
  if (!myUid || !toUid) return;
  closeModal();
  const txt = mediaUrl ? `📖 Shared Story: ${mediaUrl}` : `📖 ${state.profile.handle} ne apni Story share ki!`;
  await addDoc(collection(db, 'messages'), { fromUid: myUid, toUid, text: txt, createdAt: Date.now() }).catch(() => {});
  showToast(`📤 ${toHandle} ko Story bhej di gayi!`);
};

window.toggleStoryLike = async function (docId) {
  const myUid = auth.currentUser ? auth.currentUser.uid : '';
  const s = findCloudStoryByDocId(docId);
  if (!myUid || !s || !docId) return;
  const lb = Array.isArray(s.likedBy) ? [...s.likedBy] : [];
  const already = lb.includes(myUid);
  if (already) s.likedBy = lb.filter(x => x !== myUid);
  else { lb.push(myUid); s.likedBy = lb; }

  const btn = document.getElementById('st-like-btn-' + docId);
  if (btn) {
    btn.innerHTML = `${!already ? '❤️' : '🤍'} ${s.likedBy.length}`;
    btn.style.background = !already ? 'rgba(236,72,153,0.45)' : 'rgba(15,5,32,0.75)';
    btn.style.borderColor = !already ? '#ec4899' : 'rgba(255,255,255,0.25)';
  }
  try {
    await updateDoc(doc(db, 'stories', docId), { likedBy: already ? arrayRemove(myUid) : arrayUnion(myUid) });
    if (!already && s.uid && s.uid !== myUid) {
      await addDoc(collection(db, 'notifications'), {
        toUid: s.uid, fromUid: myUid, storyDocId: docId, storyAuthorUid: s.uid, type: 'like',
        text: `❤️ <b>${esc(state.profile.handle)}</b> ne aapki story like ki`,
        unread: true, createdAt: Date.now()
      });
    }
  } catch {}
};

let _storyCommUnsub = null;
let _storyReplyTarget = null;

window.submitStoryComment = async function (docId) {
  const inp = document.getElementById('story-reply-inp') || document.getElementById('st-modal-comm-inp');
  const txt = inp ? inp.value.trim() : '';
  const myUid = auth.currentUser ? auth.currentUser.uid : '';
  if (!txt || !myUid || !docId) return;
  inp.value = '';
  const dpSmall = (state.profile.dpUrl && state.profile.dpUrl.length < 30000) ? state.profile.dpUrl : '';
  const snap = await getDoc(doc(db, 'stories', docId)).catch(() => null);
  if (!snap || !snap.exists()) return;
  const sData = snap.data();
  const list = Array.isArray(sData.commentList) ? [...sData.commentList] : [];

  if (_storyReplyTarget && _storyReplyTarget.docId === docId) {
    const tgt = list.find(c => c.id === _storyReplyTarget.cid);
    if (tgt) {
      if (!Array.isArray(tgt.replies)) tgt.replies = [];
      tgt.replies.push({ uid: myUid, handle: state.profile.handle, text: txt, createdAt: Date.now() });
    }
    _storyReplyTarget = null;
    const rb = document.getElementById('st-reply-bar'); if (rb) rb.style.display = 'none';
  } else {
    list.push({ id: 'sc_' + Date.now(), uid: myUid, handle: state.profile.handle, dp: dpSmall, text: txt, likedBy: [], likesCount: 0, replies: [], createdAt: Date.now() });
  }
  await updateDoc(doc(db, 'stories', docId), { commentList: list }).catch(() => {});
  const cBtn = document.getElementById('st-comm-btn-' + docId);
  if (cBtn) cBtn.textContent = `💬 ${list.length}`;

  if (sData.uid && sData.uid !== myUid) {
    await addDoc(collection(db, 'notifications'), {
      toUid: sData.uid, fromUid: myUid, storyDocId: docId, storyAuthorUid: sData.uid, type: 'comment',
      text: `💬 <b>${esc(state.profile.handle)}</b> ne aapki story par comment kiya: "${esc(txt)}"`,
      unread: true, createdAt: Date.now()
    }).catch(() => {});
  }
  showToast('💬 Story comment sent!');
};

window.toggleStoryCommentLike = async function (docId, cid) {
  const myUid = auth.currentUser ? auth.currentUser.uid : '';
  if (!myUid || !docId || !cid) return;
  const snap = await getDoc(doc(db, 'stories', docId)).catch(() => null);
  if (!snap || !snap.exists()) return;
  const list = Array.isArray(snap.data().commentList) ? [...snap.data().commentList] : [];
  const item = list.find(x => x.id === cid);
  if (!item) return;
  const lb = Array.isArray(item.likedBy) ? [...item.likedBy] : [];
  const already = lb.includes(myUid);
  item.likedBy = already ? lb.filter(x => x !== myUid) : [...lb, myUid];
  item.likesCount = item.likedBy.length;
  await updateDoc(doc(db, 'stories', docId), { commentList: list }).catch(() => {});
};

window.openStoryCommentsModal = function (docId) {
  if (!docId) return;
  _storyReplyTarget = null;
  if (_storyCommUnsub) { try { _storyCommUnsub(); } catch {} _storyCommUnsub = null; }
  document.getElementById('modal-backdrop').style.zIndex = '96';
  document.getElementById('modal-content').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
      <span style="font-size:15px;font-weight:800;">💬 Story Comments</span>
      <button class="icon-btn" onclick="closeStoryCommentsModal()">✕</button>
    </div>
    <div id="st-comm-list-box" style="max-height:250px;overflow-y:auto;margin-bottom:8px;">Loading...</div>
    <div id="st-reply-bar" style="display:none;background:#230c4a;padding:5px 10px;border-radius:10px;font-size:11px;color:#fde047;margin-bottom:6px;justify-content:space-between;"></div>
    <div class="live-input-row">
      <input class="live-input" id="st-modal-comm-inp" placeholder="Comment ya Reply likhein..." onkeydown="if(event.key==='Enter') submitStoryComment('${esc(docId)}')" />
      <button class="send-gift-btn" onclick="submitStoryComment('${esc(docId)}')">Send</button>
    </div>`;
  document.getElementById('modal-backdrop').classList.add('active');

  const myUid = auth.currentUser ? auth.currentUser.uid : '';
  _storyCommUnsub = onSnapshot(doc(db, 'stories', docId), snap => {
    const box = document.getElementById('st-comm-list-box'); if (!box) return;
    const rows = (snap.exists() && Array.isArray(snap.data().commentList)) ? snap.data().commentList : [];
    box.innerHTML = rows.length ? rows.map(c => {
      const liked = Array.isArray(c.likedBy) && myUid && c.likedBy.includes(myUid);
      const reps = Array.isArray(c.replies) ? c.replies : [];
      const repHtml = reps.length ? `<div style="margin-left:20px;margin-top:6px;padding-left:8px;border-left:2px solid rgba(168,85,247,0.4);">${reps.map(r => `<div style="font-size:11.5px;margin-bottom:3px;"><b style="cursor:pointer;color:#fde047;" onclick="closeStoryCommentsModal();closeStoryScreen();openUserPublicProfile('${esc(r.uid || '')}')">${esc(r.handle)}</b>: ${esc(r.text)}</div>`).join('')}</div>` : '';
      return `
        <div style="padding:8px 0;border-bottom:1px solid rgba(168,85,247,0.16);">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
            <div style="display:flex;gap:8px;align-items:flex-start;">
              <div class="mini-avatar" style="width:28px;height:28px;cursor:pointer;${c.dp ? `background-image:url('${c.dp}');` : ''}" onclick="closeStoryCommentsModal();closeStoryScreen();openUserPublicProfile('${esc(c.uid || '')}')">${c.dp ? '' : '👤'}</div>
              <div>
                <div style="font-size:12px;"><b style="cursor:pointer;color:#fde047;" onclick="closeStoryCommentsModal();closeStoryScreen();openUserPublicProfile('${esc(c.uid || '')}')">${esc(c.handle || '@User')}</b></div>
                <div style="font-size:12.5px;color:#f3e8ff;">${esc(c.text || '')}</div>
                <div style="font-size:10.5px;color:var(--gold);font-weight:700;margin-top:3px;cursor:pointer;" onclick="window._setStoryReply('${esc(docId)}','${esc(c.id)}','${esc(c.handle)}')">↩️ Reply</div>
              </div>
            </div>
            <button class="follow-btn" style="padding:2px 8px;font-size:10.5px;background:rgba(255,255,255,0.08);" onclick="toggleStoryCommentLike('${esc(docId)}','${esc(c.id)}')">${liked ? '❤️' : '🤍'} ${c.likesCount || 0}</button>
          </div>
          ${repHtml}
        </div>`;
    }).join('') : '<div style="text-align:center;padding:20px;color:#c4b5fd;font-size:12px;">Abhi koi comment nahi hai!</div>';
  });
};
window.closeStoryCommentsModal = function () {
  if (_storyCommUnsub) { try { _storyCommUnsub(); } catch {} _storyCommUnsub = null; }
  _storyReplyTarget = null;
  closeModal();
};
window._setStoryReply = function (docId, cid, handle) {
  _storyReplyTarget = { docId, cid, handle };
  const bar = document.getElementById('st-reply-bar');
  if (bar) { bar.style.display = 'flex'; bar.innerHTML = `<span>↩️ Replying to <b>${esc(handle)}</b></span><span style="cursor:pointer;" onclick="_storyReplyTarget=null;this.parentElement.style.display='none';">✕</span>`; }
  document.getElementById('st-modal-comm-inp')?.focus();
};

// Upgrade Notifications with Profile Open + Comment Like / Reply Buttons
onAuthStateChanged(auth, user => {
  if (!user) return;
  onSnapshot(query(collection(db, 'notifications'), where('toUid', '==', user.uid)), snap => {
    snap.forEach(d => {
      const x = d.data();
      _richNotifMeta[d.id] = { fromUid: x.fromUid || '', postDocId: x.postDocId || '', storyDocId: x.storyDocId || '', type: x.type || '' };
    });
    if (document.getElementById('overlay-notifications')?.classList.contains('active')) window.renderNotifications();
  });
});

window.renderNotifications = function () {
  window.updateNotifBadge();
  const box = document.getElementById('full-notif-list-box');
  if (!box) return;
  const list = state.notifications || [];
  if (!list.length) {
    box.innerHTML = '<div class="card-box" style="text-align:center;color:#c4b5fd;font-size:12.5px;margin-top:20px;">Abhi koi notification nahi hai.</div>';
    return;
  }
  box.innerHTML = list.map(n => {
    const meta = _richNotifMeta[n.id] || {};
    const profBtn = meta.fromUid
      ? `<button class="follow-btn" style="padding:3px 9px;font-size:10.5px;background:#230c4a;" onclick="event.stopPropagation();markOneNotifRead('${esc(n.id)}');closeNotificationsOverlay();openUserPublicProfile('${esc(meta.fromUid)}')">👤 Profile</button>` : '';
    const replyBtn = meta.storyDocId
      ? `<button class="follow-btn" style="padding:3px 9px;font-size:10.5px;background:linear-gradient(90deg,#9333ea,#c026d3);" onclick="event.stopPropagation();markOneNotifRead('${esc(n.id)}');openStoryCommentsModal('${esc(meta.storyDocId)}')">💬 Like / Reply</button>`
      : (meta.postDocId ? `<button class="follow-btn" style="padding:3px 9px;font-size:10.5px;background:linear-gradient(90deg,#9333ea,#c026d3);" onclick="event.stopPropagation();markOneNotifRead('${esc(n.id)}');openCloudPostComments('${esc(meta.postDocId)}')">💬 Like / Reply</button>` : '');
    return `
      <div class="notif-card ${n.unread ? 'unread' : ''}" style="cursor:pointer;" onclick="markOneNotifRead('${esc(n.id)}');${meta.fromUid ? `closeNotificationsOverlay();openUserPublicProfile('${esc(meta.fromUid)}')` : ''}">
        <div class="notif-icon">${n.icon || '🔔'}</div>
        <div style="flex:1;">
          <div style="font-size:13px;line-height:1.4;color:#f3e8ff;">${n.text}</div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:6px;flex-wrap:wrap;">
            <span style="font-size:11px;color:#a78bfa;">${esc(n.time || '')} ${n.unread ? '• <b style="color:var(--gold);">New</b>' : ''}</span>
            <div style="display:flex;gap:5px;">${profBtn}${replyBtn}</div>
          </div>
        </div>
      </div>`;
  }).join('');
};
/* ================= STEP 1 FIX: STORY OWNER VS VIEWER UI & PERMISSIONS ================= */
(() => {
  let _activeStoryForPerm = null;

  function findStoryDoc(docId) {
    return (window._allCloudStories || []).find(x => x.docId === docId) ||
      (state.myStories || []).find(x => x.docId === docId) || null;
  }

  function renderCleanStoryViewer(s, idx, total, nextFnName) {
    const myUid = auth.currentUser ? auth.currentUser.uid : '';
    const isOwn = Boolean((s.uid && myUid && s.uid === myUid) || nextFnName === 'showMyStoryAt');
    _activeStoryForPerm = s;

    const liveBg = document.querySelector('#overlay-story .live-bg');
    if (!liveBg) return;

    let botWrap = document.getElementById('story-bottom-bar');
    if (!botWrap) {
      const kids = Array.from(liveBg.children).filter(el =>
        el.id !== 'story-view-img' &&
        el.id !== 'story-view-video' &&
        el.id !== 'story-view-custom-layer'
      );
      botWrap = kids[kids.length - 1] || null;
      if (botWrap) botWrap.id = 'story-bottom-bar';
    }
    if (botWrap) {
      botWrap.style.position = 'relative';
      botWrap.style.zIndex = '18';
    }

    if (!isOwn && s.docId && myUid) {
      const viewers = Array.isArray(s.viewers) ? s.viewers : [];
      if (!viewers.some(v => v.uid === myUid)) {
        const entry = {
          uid: myUid,
          name: state.profile.name || 'User',
          handle: state.profile.handle || '@TikkiUser',
          dpUrl: (state.profile.dpUrl && state.profile.dpUrl.length < 35000) ? state.profile.dpUrl : '',
          at: Date.now()
        };
        viewers.push(entry);
        s.viewers = viewers;
        updateDoc(doc(db, 'stories', s.docId), { viewers: arrayUnion(entry) }).catch(() => {});
      }
    }

    const closeBtn = document.querySelector('#overlay-story button[onclick="closeStoryScreen()"]');
    const hdrWrap = closeBtn?.closest('div[style*="z-index:5"]') || liveBg.children[2];
    if (hdrWrap) {
      hdrWrap.style.background = 'linear-gradient(180deg,rgba(0,0,0,0.82),rgba(0,0,0,0.28) 80%,transparent)';
      hdrWrap.style.margin = '-12px -12px 0';
      hdrWrap.style.padding = '22px 12px 10px';
      hdrWrap.style.zIndex = '18';

      const staticBar = hdrWrap.querySelector('div[style*="rgba(255,255,255,0.25)"]');
      if (staticBar) staticBar.style.display = 'none';

      const dpUrl = isOwn ? (state.profile.dpUrl || s.authorDp || '') : (s.authorDp || '');
      const avBox = hdrWrap.querySelector('.mini-avatar');
      if (avBox) {
        if (dpUrl) {
          avBox.style.backgroundImage = `url('${dpUrl}')`;
          avBox.textContent = '';
        } else {
          avBox.style.backgroundImage = '';
          avBox.textContent = '👤';
        }
        avBox.style.cursor = isOwn ? 'default' : 'pointer';
        avBox.onclick = () => { if (!isOwn && s.uid) { closeStoryScreen(); openUserPublicProfile(s.uid); } };
      }

      const btnParent = closeBtn?.parentElement;
      let threeDotBtn = document.getElementById('story-owner-3dot-btn');
      if (!threeDotBtn && btnParent) {
        threeDotBtn = document.createElement('button');
        threeDotBtn.id = 'story-owner-3dot-btn';
        threeDotBtn.className = 'icon-btn';
        threeDotBtn.style.cssText = 'background:rgba(15,5,32,0.75);border:1px solid rgba(255,255,255,0.28);font-size:18px;font-weight:900;';
        threeDotBtn.textContent = '⋮';
        btnParent.appendChild(threeDotBtn);
      }

      if (isOwn) {
        if (closeBtn) closeBtn.style.display = 'none';
        if (threeDotBtn) {
          threeDotBtn.style.display = 'flex';
          threeDotBtn.onclick = () => window.openOwnStoryMenu(s.docId || '');
        }
      } else {
        if (closeBtn) closeBtn.style.display = 'flex';
        if (threeDotBtn) threeDotBtn.style.display = 'none';
      }
    }

    const titleEl = document.getElementById('story-user-title');
    if (titleEl) {
      titleEl.textContent = isOwn
        ? (total > 1 ? `My Story (${idx + 1}/${total})` : 'My Story')
        : `${s.authorName || s.authorHandle || 'Creator'}${total > 1 ? ` (${idx + 1}/${total})` : ''}`;
      titleEl.style.textShadow = '0 1px 4px #000';
      titleEl.style.cursor = isOwn ? 'default' : 'pointer';
      titleEl.onclick = () => { if (!isOwn && s.uid) { closeStoryScreen(); openUserPublicProfile(s.uid); } };
    }

    const subEl = document.getElementById('story-music-viewer');
    if (subEl) {
      subEl.textContent = isOwn
        ? (state.profile.handle || s.authorHandle || '@MyID')
        : `${s.authorHandle ? s.authorHandle + ' • ' : ''}🎵 ${s.music || 'Tikki Nova Beat'}`;
      subEl.style.textShadow = '0 1px 4px #000';
    }

    const vImg = document.getElementById('story-view-img');
    const vVid = document.getElementById('story-view-video');
    const vEmoji = document.getElementById('story-view-emoji');
    const vCap = document.getElementById('story-view-caption');

    if (s.mediaType === 'video' && s.mediaUrl) {
      vImg.style.display = 'none';
      vVid.src = s.mediaUrl;
      vVid.style.filter = s.filter || 'none';
      const ts = Number(s.overlays?.trimStart || 0), te = Number(s.overlays?.trimEnd || 0);
      vVid.ontimeupdate = (te > ts) ? () => { if (vVid.currentTime < ts || vVid.currentTime >= te) vVid.currentTime = ts; } : null;
      vVid.style.display = 'block';
      vVid.muted = false;
      vVid.play().catch(() => { vVid.muted = true; vVid.play().catch(() => {}); });
    } else if (s.mediaUrl) {
      vVid.style.display = 'none';
      vVid.pause();
      vImg.src = s.mediaUrl;
      vImg.style.filter = s.filter || 'none';
      vImg.style.display = 'block';
    } else {
      vImg.style.display = 'none';
      vVid.style.display = 'none';
      vVid.pause();
    }
    if (vEmoji) vEmoji.style.display = 'none';
    if (vCap) vCap.style.display = 'none';

    let layer = document.getElementById('story-view-custom-layer');
    if (!layer) {
      layer = document.createElement('div');
      layer.id = 'story-view-custom-layer';
      layer.style.cssText = 'position:absolute;inset:0;z-index:4;pointer-events:none;';
      liveBg.appendChild(layer);
    }

    const bars = Array.from({ length: total }, (_, i) =>
      `<div style="flex:1;height:3px;border-radius:3px;background:${i <= idx ? 'linear-gradient(90deg,#facc15,#a855f7)' : 'rgba(255,255,255,0.32)'};"></div>`
    ).join('');
    const legacy = `${s.emoji ? `<div style="position:absolute;left:${(s.emojiPos || { x: 50 }).x}%;top:${(s.emojiPos || { y: 38 }).y}%;transform:translate(-50%,-50%);font-size:48px;">${esc(s.emoji)}</div>` : ''}${s.text ? `<div style="position:absolute;left:${(s.textPos || { x: 50 }).x}%;top:${(s.textPos || { y: 62 }).y}%;transform:translate(-50%,-50%);background:rgba(9,2,20,0.68);padding:8px 14px;border-radius:16px;font-size:15px;font-weight:800;text-align:center;max-width:85%;border:1px solid rgba(250,204,21,0.55);color:#fff;">${esc(s.text)}</div>` : ''}`;

    layer.style.display = 'block';
    layer.innerHTML = `
      <div style="position:absolute;top:8px;left:12px;right:12px;display:flex;gap:4px;z-index:19;">${bars}</div>
      ${renderOverlaysHtml(s.overlays)}${legacy}
      <div style="position:absolute;top:52%;left:8px;right:8px;display:flex;justify-content:space-between;pointer-events:auto;">
        <button class="icon-btn" style="background:rgba(0,0,0,0.55);" onclick="${nextFnName}(${idx - 1})">‹</button>
        <button class="icon-btn" style="background:rgba(0,0,0,0.55);" onclick="${nextFnName}(${idx + 1})">›</button>
      </div>`;

    if (botWrap) {
      const viewCnt = Array.isArray(s.viewers) ? s.viewers.length : 0;
      const likedBy = Array.isArray(s.likedBy) ? s.likedBy : [];
      const liked = Boolean(myUid && likedBy.includes(myUid));
      const commCnt = Array.isArray(s.commentList) ? s.commentList.length : 0;
      const sDocId = esc(s.docId || '');

      if (isOwn) {
        botWrap.innerHTML = `
          <div style="display:flex;justify-content:flex-start;align-items:center;">
            <button class="follow-btn" style="padding:9px 16px;font-size:12.5px;background:rgba(15,5,32,0.82);border:1px solid rgba(168,85,247,0.55);" onclick="openViewsDrawer()">👁️ ${viewCnt} View${viewCnt === 1 ? '' : 's'}</button>
          </div>`;
      } else {
        botWrap.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;">
            <div style="display:flex;gap:8px;align-items:center;">
              <button class="follow-btn" id="st-like-btn-${sDocId}" style="padding:8px 13px;background:${liked ? 'rgba(236,72,153,0.45)' : 'rgba(15,5,32,0.78)'};border-color:${liked ? '#ec4899' : 'rgba(255,255,255,0.28)'};" onclick="toggleStoryLike('${sDocId}')">${liked ? '❤️' : '🤍'} ${likedBy.length}</button>
              <button class="follow-btn" id="st-comm-btn-${sDocId}" style="padding:8px 13px;background:rgba(15,5,32,0.78);" onclick="openStoryCommentsModal('${sDocId}')">💬 ${commCnt}</button>
            </div>
            <button class="send-gift-btn" onclick="openVideoGiftModal({uid:'${esc(s.uid || '')}',name:'${esc(s.authorName || 'Creator')}',handle:'${esc(s.authorHandle || '@Creator')}',dp:'${esc(s.authorDp || '')}',storyDocId:'${sDocId}'})">🎁 Gift</button>
          </div>
          <div class="live-input-row">
            <input class="live-input" id="story-reply-inp" placeholder="Story par comment karein..." onkeydown="if(event.key==='Enter') submitStoryComment('${sDocId}')" />
            <button class="icon-btn" onclick="submitStoryComment('${sDocId}')">➤</button>
          </div>`;
      }
    }
  }

  const storyOv = document.getElementById('overlay-story');
  if (storyOv && !storyOv.dataset.swipeCloseBound) {
    storyOv.dataset.swipeCloseBound = '1';
    let sy = 0;
    storyOv.addEventListener('touchstart', e => {
      if (e.touches && e.touches[0]) sy = e.touches[0].clientY;
    }, { passive: true });
    storyOv.addEventListener('touchend', e => {
      if (!e.changedTouches || !e.changedTouches[0]) return;
      if (e.changedTouches[0].clientY - sy > 110 && !document.getElementById('story-views-drawer')?.classList.contains('active')) {
        closeStoryScreen();
      }
    }, { passive: true });
  }

  window.showMyStoryAt = function (idx) {
    const list = state.myStories || [];
    if (!list.length) { closeStoryScreen(); return; }
    if (idx < 0) idx = 0;
    if (idx >= list.length) { closeStoryScreen(); return; }
    renderCleanStoryViewer(list[idx], idx, list.length, 'showMyStoryAt');
  };

  window.showOtherStoryAt = function (idx) {
    const list = window._viewingOtherStories || [];
    if (!list.length) { closeStoryScreen(); return; }
    if (idx < 0) idx = 0;
    if (idx >= list.length) { closeStoryScreen(); return; }
    renderCleanStoryViewer(list[idx], idx, list.length, 'showOtherStoryAt');
  };

  window.openOwnStoryMenu = function (docId) {
    const myUid = auth.currentUser ? auth.currentUser.uid : '';
    const s = findStoryDoc(docId);
    if (!myUid || !s || s.uid !== myUid) {
      showToast('🚫 Sirf Story Owner yeh menu khol sakta hai!');
      return;
    }
    document.getElementById('modal-backdrop').style.zIndex = '96';
    document.getElementById('modal-content').innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
        <span style="font-size:15px;font-weight:800;">⋮ My Story Options</span>
        <button class="icon-btn" onclick="closeModal()">✕</button>
      </div>
      <button class="primary-btn" style="background:#ef4444;margin-bottom:8px;" onclick="deleteOwnStory('${esc(docId)}')">🗑️ Delete My Story</button>
      <button class="follow-btn" style="width:100%;padding:11px;font-size:13px;background:#230c4a;" onclick="closeModal();closeStoryScreen()">✕ Close Story</button>`;
    document.getElementById('modal-backdrop').classList.add('active');
  };

  window.deleteOwnStory = async function (docId) {
    closeModal();
    const myUid = auth.currentUser ? auth.currentUser.uid : '';
    const s = findStoryDoc(docId);
    if (!docId || !myUid || !s || s.uid !== myUid) {
      showToast('🚫 Sirf Story Owner apni story delete kar sakta hai!');
      return;
    }
    try {
      await deleteDoc(doc(db, 'stories', docId));
      state.myStories = (state.myStories || []).filter(x => x.docId !== docId);
      closeStoryScreen();
      showToast('🗑️ Story delete ho gayi!');
    } catch {
      showToast('⚠️ Delete karne ki permission nahi hai');
    }
  };

  window.openViewsDrawer = function () {
    const myUid = auth.currentUser ? auth.currentUser.uid : '';
    const s = _activeStoryForPerm;
    if (!s || !myUid || s.uid !== myUid) {
      showToast('🚫 Story Views sirf Story Owner dekh sakta hai!');
      return;
    }
    const viewers = Array.isArray(s.viewers) ? s.viewers : [];
    const cnt = viewers.length;
    const title = document.getElementById('story-drawer-title');
    if (title) title.textContent = `👁️ Story Views (${cnt})`;
    const tView = document.getElementById('tab-viewers');
    if (tView) tView.textContent = `Viewers (${cnt})`;
    const tReact = document.getElementById('tab-reactions');
    if (tReact) tReact.textContent = `Likes (${Array.isArray(s.likedBy) ? s.likedBy.length : 0})`;

    const listBox = document.getElementById('story-viewers-list');
    if (listBox) {
      listBox.innerHTML = cnt
        ? viewers.slice().reverse().map(v => {
            const av = v.dpUrl ? `background-image:url('${v.dpUrl}');` : '';
            const tm = v.at ? new Date(v.at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '';
            return `<div class="viewer-row"><div style="display:flex;gap:10px;align-items:center;cursor:pointer;" onclick="closeViewsDrawer();closeStoryScreen();openUserPublicProfile('${esc(v.uid)}')"><div class="mini-avatar" style="${av}">${v.dpUrl ? '' : '👤'}</div><div><b>${esc(v.handle || v.name || 'User')}</b><div style="font-size:11px;color:#c4b5fd;">Viewed ${tm}</div></div></div></div>`;
          }).join('')
        : '<div style="text-align:center;padding:24px;color:#c4b5fd;font-size:12px;">Abhi kisi ne aapki story nahi dekhi hai.</div>';
    }
    document.getElementById('story-views-drawer')?.classList.add('active');
  };

  const _origToggleStoryLike = window.toggleStoryLike;
  window.toggleStoryLike = async function (docId) {
    const myUid = auth.currentUser ? auth.currentUser.uid : '';
    const s = findStoryDoc(docId);
    if (!s || !myUid || s.uid === myUid) {
      showToast('⚠️ Sirf Story Viewer hi story like kar sakta hai!');
      return;
    }
    return _origToggleStoryLike ? _origToggleStoryLike(docId) : undefined;
  };

  const _origSubmitStoryComment = window.submitStoryComment;
  window.submitStoryComment = async function (docId) {
    const myUid = auth.currentUser ? auth.currentUser.uid : '';
    const s = findStoryDoc(docId);
    if (!s || !myUid) return;
    const directInp = document.getElementById('story-reply-inp');
    const isDirectStoryInput = Boolean(directInp && (document.activeElement === directInp || directInp.value.trim()));
    if (s.uid === myUid && isDirectStoryInput) {
      showToast('⚠️ Owner apni story par comment nahi kar sakta!');
      return;
    }
    return _origSubmitStoryComment ? _origSubmitStoryComment(docId) : undefined;
  };
})();
/* ================= STEP 2: STORY NOTIFICATIONS, INLINE REPLY, PROFILE & FOLLOW BACK ================= */
(() => {
  const _step2NotifMeta = {};
  const _profilesMap = {};
  let _myFollowingSetS2 = new Set();
  let _followersOfMeSetS2 = new Set();
  let _openInlineReplyId = null;
  let _lastSelectedGiftId = 'heart';
  let _s2Unsubs = [];

  function findStoryByDocIdS2(docId) {
    return (window._allCloudStories || []).find(x => x.docId === docId) ||
      (state.myStories || []).find(x => x.docId === docId) || null;
  }

  function getNotifIcon(type) {
    if (type === 'like') return '❤️';
    if (type === 'comment') return '💬';
    if (type === 'gift') return '🎁';
    if (type === 'reply') return '↩️';
    return '➕';
  }

  function resolveUserDisplay(uid, meta) {
    const prof = _profilesMap[uid] || {};
    const local = (state.usersList || []).find(x => x.id === uid) || {};
    return {
      handle: (meta && meta.fromHandle) || prof.handle || local.handle || '',
      name: (meta && meta.fromName) || prof.name || local.name || 'User',
      dp: (meta && meta.fromDp) || prof.dpUrl || local.dpUrl || ''
    };
  }

  // 1. Story Like Notification (with DP & User ID)
  window.toggleStoryLike = async function (docId) {
    const myUid = auth.currentUser ? auth.currentUser.uid : '';
    const s = findStoryByDocIdS2(docId);
    if (!myUid || !s || !docId) return;
    if (s.uid === myUid) {
      showToast('⚠️ Sirf Story Viewer hi story like kar sakta hai!');
      return;
    }

    const lb = Array.isArray(s.likedBy) ? [...s.likedBy] : [];
    const already = lb.includes(myUid);
    if (already) s.likedBy = lb.filter(x => x !== myUid);
    else { lb.push(myUid); s.likedBy = lb; }

    const btn = document.getElementById('st-like-btn-' + docId);
    if (btn) {
      btn.innerHTML = `${!already ? '❤️' : '🤍'} ${s.likedBy.length}`;
      btn.style.background = !already ? 'rgba(236,72,153,0.45)' : 'rgba(15,5,32,0.78)';
      btn.style.borderColor = !already ? '#ec4899' : 'rgba(255,255,255,0.28)';
    }

    const dpSmall = (state.profile.dpUrl && state.profile.dpUrl.length < 30000) ? state.profile.dpUrl : '';
    try {
      await updateDoc(doc(db, 'stories', docId), { likedBy: already ? arrayRemove(myUid) : arrayUnion(myUid) });
      if (!already && s.uid && s.uid !== myUid) {
        await addDoc(collection(db, 'notifications'), {
          toUid: s.uid,
          fromUid: myUid,
          fromHandle: state.profile.handle || '@User',
          fromName: state.profile.name || 'User',
          fromDp: dpSmall,
          storyDocId: docId,
          storyAuthorUid: s.uid,
          type: 'like',
          text: `❤️ <b>${esc(state.profile.handle || '@User')}</b> ne aapki story like ki`,
          unread: true,
          createdAt: Date.now()
        });
      }
    } catch {}
  };

  // 2. Story Comment & Reply Notification (Both Directions)
  window.submitStoryComment = async function (docId) {
    const myUid = auth.currentUser ? auth.currentUser.uid : '';
    const s = findStoryByDocIdS2(docId);
    if (!myUid || !docId) return;

    const directInp = document.getElementById('story-reply-inp');
    const modalInp = document.getElementById('st-modal-comm-inp');
    const isDirect = Boolean(directInp && (document.activeElement === directInp || directInp.value.trim()));
    if (s && s.uid === myUid && isDirect) {
      showToast('⚠️ Owner apni story par comment nahi kar sakta!');
      return;
    }

    const inp = (modalInp && modalInp.value.trim()) ? modalInp : directInp;
    const txt = inp ? inp.value.trim() : '';
    if (!txt) return;
    inp.value = '';

    const dpSmall = (state.profile.dpUrl && state.profile.dpUrl.length < 30000) ? state.profile.dpUrl : '';
    const snap = await getDoc(doc(db, 'stories', docId)).catch(() => null);
    if (!snap || !snap.exists()) return;
    const sData = snap.data();
    const list = Array.isArray(sData.commentList) ? [...sData.commentList] : [];

    let commentId = 'sc_' + Date.now();
    let replyToUid = '';

    if (_storyReplyTarget && _storyReplyTarget.docId === docId) {
      const tgt = list.find(c => c.id === _storyReplyTarget.cid);
      if (tgt) {
        if (!Array.isArray(tgt.replies)) tgt.replies = [];
        tgt.replies.push({ uid: myUid, handle: state.profile.handle, text: txt, createdAt: Date.now() });
        commentId = tgt.id;
        replyToUid = tgt.uid || '';
      }
      _storyReplyTarget = null;
      const rb = document.getElementById('st-reply-bar');
      if (rb) rb.style.display = 'none';
    } else {
      list.push({
        id: commentId, uid: myUid, handle: state.profile.handle, dp: dpSmall,
        text: txt, likedBy: [], likesCount: 0, replies: [], createdAt: Date.now()
      });
    }

    await updateDoc(doc(db, 'stories', docId), { commentList: list }).catch(() => {});
    const cBtn = document.getElementById('st-comm-btn-' + docId);
    if (cBtn) cBtn.textContent = `💬 ${list.length}`;

    if (replyToUid && replyToUid !== myUid) {
      await addDoc(collection(db, 'notifications'), {
        toUid: replyToUid,
        fromUid: myUid,
        fromHandle: state.profile.handle || '@User',
        fromName: state.profile.name || 'User',
        fromDp: dpSmall,
        storyDocId: docId,
        storyAuthorUid: sData.uid || '',
        commentId,
        type: 'reply',
        text: `↩️ <b>${esc(state.profile.handle || '@User')}</b> ne aapke story comment par reply kiya: "${esc(txt)}"`,
        unread: true,
        createdAt: Date.now()
      }).catch(() => {});
    } else if (sData.uid && sData.uid !== myUid) {
      await addDoc(collection(db, 'notifications'), {
        toUid: sData.uid,
        fromUid: myUid,
        fromHandle: state.profile.handle || '@User',
        fromName: state.profile.name || 'User',
        fromDp: dpSmall,
        storyDocId: docId,
        storyAuthorUid: sData.uid,
        commentId,
        commentText: txt,
        type: 'comment',
        text: `💬 <b>${esc(state.profile.handle || '@User')}</b> ne aapki story par comment kiya: "${esc(txt)}"`,
        unread: true,
        createdAt: Date.now()
      }).catch(() => {});
    }
    showToast('💬 Sent!');
  };

  // 3. Story Gift Permission + Real-Time Gift Notification
  const _origSelectStoreGift = window.selectStoreGift;
  window.selectStoreGift = function (gid, contextType) {
    _lastSelectedGiftId = gid;
    return _origSelectStoreGift ? _origSelectStoreGift(gid, contextType) : undefined;
  };

  const _origOpenVideoGiftModal = window.openVideoGiftModal;
  window.openVideoGiftModal = function (target) {
    const myUid = auth.currentUser ? auth.currentUser.uid : '';
    if (target && target.storyDocId && target.uid === myUid) {
      showToast('⚠️ Sirf Story Viewer hi Gift bhej sakta hai!');
      return;
    }
    window._activeStoryGiftTarget = (target && target.storyDocId) ? target : null;
    return _origOpenVideoGiftModal ? _origOpenVideoGiftModal(target) : undefined;
  };

  const _origConfirmSendStoreGift = window.confirmSendStoreGift;
  window.confirmSendStoreGift = async function (contextType) {
    const u = auth.currentUser;
    const beforeCoins = Number(state.coins || 0);
    const storyTarget = contextType === 'video' ? window._activeStoryGiftTarget : null;
    const gObj = (window.TIKKI_GIFTS || []).find(x => x.id === _lastSelectedGiftId) || (window.TIKKI_GIFTS || [])[0];

    const res = _origConfirmSendStoreGift ? await _origConfirmSendStoreGift(contextType) : undefined;

    if (u && storyTarget && storyTarget.storyDocId && storyTarget.uid && storyTarget.uid !== u.uid && gObj && state.coins < beforeCoins) {
      const dpSmall = (state.profile.dpUrl && state.profile.dpUrl.length < 30000) ? state.profile.dpUrl : '';
      addDoc(collection(db, 'notifications'), {
        toUid: storyTarget.uid,
        fromUid: u.uid,
        fromHandle: state.profile.handle || '@User',
        fromName: state.profile.name || 'User',
        fromDp: dpSmall,
        storyDocId: storyTarget.storyDocId,
        storyAuthorUid: storyTarget.uid,
        type: 'gift',
        giftId: gObj.id,
        giftName: gObj.name,
        giftEmoji: gObj.emoji,
        coins: gObj.cost,
        text: `🎁 <b>${esc(state.profile.handle || '@User')}</b> ne aapki story par ${gObj.emoji} <b>${esc(gObj.name)}</b> (🪙 ${Number(gObj.cost).toLocaleString('en-IN')}) Gift bheja!`,
        unread: true,
        createdAt: Date.now()
      }).catch(() => {});
      window._activeStoryGiftTarget = null;
    }
    return res;
  };

  // 4. Notification se Direct Inline Reply
  window.toggleNotifInlineReply = function (notifId) {
    _openInlineReplyId = (_openInlineReplyId === notifId) ? null : notifId;
    window.renderNotifications();
    if (_openInlineReplyId) {
      setTimeout(() => document.getElementById('notif-reply-inp-' + notifId)?.focus(), 60);
    }
  };

  window.sendNotifInlineReply = async function (notifId) {
    const inp = document.getElementById('notif-reply-inp-' + notifId);
    const txt = inp ? inp.value.trim() : '';
    const myUid = auth.currentUser ? auth.currentUser.uid : '';
    const meta = _step2NotifMeta[notifId] || {};
    if (!txt || !myUid) return;

    const dpSmall = (state.profile.dpUrl && state.profile.dpUrl.length < 30000) ? state.profile.dpUrl : '';

    if (meta.storyDocId) {
      const snap = await getDoc(doc(db, 'stories', meta.storyDocId)).catch(() => null);
      if (snap && snap.exists()) {
        const list = Array.isArray(snap.data().commentList) ? [...snap.data().commentList] : [];
        let tgt = meta.commentId ? list.find(c => c.id === meta.commentId) : null;
        if (!tgt && meta.fromUid) {
          tgt = list.slice().reverse().find(c => c.uid === meta.fromUid) || null;
        }
        if (tgt) {
          if (!Array.isArray(tgt.replies)) tgt.replies = [];
          tgt.replies.push({ uid: myUid, handle: state.profile.handle, text: txt, createdAt: Date.now() });
        } else {
          const uDisp = resolveUserDisplay(meta.fromUid, meta);
          list.push({
            id: 'sc_' + Date.now(), uid: myUid, handle: state.profile.handle, dp: dpSmall,
            text: `${uDisp.handle ? uDisp.handle + ' ' : ''}${txt}`,
            likedBy: [], likesCount: 0, replies: [], createdAt: Date.now()
          });
        }
        await updateDoc(doc(db, 'stories', meta.storyDocId), { commentList: list }).catch(() => {});
      }

      if (meta.fromUid && meta.fromUid !== myUid) {
        await addDoc(collection(db, 'notifications'), {
          toUid: meta.fromUid,
          fromUid: myUid,
          fromHandle: state.profile.handle || '@User',
          fromName: state.profile.name || 'User',
          fromDp: dpSmall,
          storyDocId: meta.storyDocId,
          commentId: meta.commentId || '',
          type: 'reply',
          text: `↩️ <b>${esc(state.profile.handle || '@User')}</b> ne aapke comment par reply kiya: "${esc(txt)}"`,
          unread: true,
          createdAt: Date.now()
        }).catch(() => {});
      }
    }

    _openInlineReplyId = null;
    if (typeof markOneNotifRead === 'function') markOneNotifRead(notifId);
    window.renderNotifications();
    showToast('↩️ Reply bhej diya gaya!');
  };

  window.notifFollowAction = async function (targetUid) {
    if (!targetUid) return;
    if (typeof window.toggleUserFollow === 'function') {
      await window.toggleUserFollow(targetUid);
    }
    window.renderNotifications();
  };

  // 5. Upgraded Notifications Renderer (DP, User ID, Profile Open, Follow Back -> Following, Direct Reply, Gift Details)
  window.renderNotifications = function () {
    if (typeof window.updateNotifBadge === 'function') window.updateNotifBadge();
    const box = document.getElementById('full-notif-list-box');
    if (!box) return;
    const list = state.notifications || [];
    const myUid = auth.currentUser ? auth.currentUser.uid : '';

    if (!list.length) {
      box.innerHTML = '<div class="card-box" style="text-align:center;color:#c4b5fd;font-size:12.5px;margin-top:20px;">Abhi koi notification nahi hai. Jab koi aapki Story par Like, Comment ya Gift bhejega toh yahan turant dikhega!</div>';
      return;
    }

    box.innerHTML = list.map(n => {
      const meta = _step2NotifMeta[n.id] || {};
      const fromUid = meta.fromUid || '';
      const uInfo = resolveUserDisplay(fromUid, meta);
      const icon = getNotifIcon(n.type || meta.type);

      const dpHtml = fromUid
        ? `<div style="position:relative;flex-shrink:0;cursor:pointer;" onclick="event.stopPropagation();markOneNotifRead('${esc(n.id)}');closeNotificationsOverlay();openUserPublicProfile('${esc(fromUid)}')">
            <div class="mini-avatar" style="width:42px;height:42px;${uInfo.dp ? `background-image:url('${uInfo.dp}');` : ''}">${uInfo.dp ? '' : '👤'}</div>
            <span style="position:absolute;bottom:-3px;right:-3px;width:18px;height:18px;border-radius:50%;background:#14072b;border:1.5px solid #a855f7;display:flex;align-items:center;justify-content:center;font-size:10px;">${icon}</span>
           </div>`
        : `<div class="notif-icon">${icon}</div>`;

      const userIdTag = (fromUid && uInfo.handle)
        ? `<span style="color:var(--gold);font-weight:800;font-size:12px;cursor:pointer;" onclick="event.stopPropagation();markOneNotifRead('${esc(n.id)}');closeNotificationsOverlay();openUserPublicProfile('${esc(fromUid)}')">${esc(uInfo.handle)}</span>`
        : '';

      let followBtnHtml = '';
      if (fromUid && myUid && fromUid !== myUid) {
        const iFollow = _myFollowingSetS2.has(fromUid);
        const followsMe = _followersOfMeSetS2.has(fromUid);
        if (iFollow) {
          followBtnHtml = `<button class="follow-btn following" style="padding:4px 10px;font-size:10.5px;" onclick="event.stopPropagation();notifFollowAction('${esc(fromUid)}')">Following ✓</button>`;
        } else if (followsMe) {
          followBtnHtml = `<button class="follow-btn" style="padding:4px 10px;font-size:10.5px;background:linear-gradient(90deg,#facc15,#eab308);color:#2e1065;font-weight:800;" onclick="event.stopPropagation();notifFollowAction('${esc(fromUid)}')">+ Follow Back</button>`;
        } else {
          followBtnHtml = `<button class="follow-btn" style="padding:4px 10px;font-size:10.5px;" onclick="event.stopPropagation();notifFollowAction('${esc(fromUid)}')">+ Follow</button>`;
        }
      }

      let replyBtnHtml = '';
      if ((meta.type === 'comment' || n.type === 'comment') && meta.storyDocId) {
        replyBtnHtml = `<button class="follow-btn" style="padding:4px 10px;font-size:10.5px;background:linear-gradient(90deg,#9333ea,#c026d3);" onclick="event.stopPropagation();toggleNotifInlineReply('${esc(n.id)}')">↩️ Reply</button>`;
      } else if (meta.postDocId) {
        replyBtnHtml = `<button class="follow-btn" style="padding:4px 10px;font-size:10.5px;background:linear-gradient(90deg,#9333ea,#c026d3);" onclick="event.stopPropagation();markOneNotifRead('${esc(n.id)}');openCloudPostComments('${esc(meta.postDocId)}')">💬 Reply</button>`;
      }

      const inlineReplyBox = (_openInlineReplyId === n.id)
        ? `<div class="live-input-row" style="margin-top:8px;" onclick="event.stopPropagation()">
            <input class="live-input" id="notif-reply-inp-${esc(n.id)}" style="padding:7px 11px;font-size:12px;" placeholder="${esc(uInfo.handle || 'User')} ko reply likhein..." onkeydown="if(event.key==='Enter') sendNotifInlineReply('${esc(n.id)}')" />
            <button class="send-gift-btn" style="padding:7px 12px;font-size:11.5px;" onclick="sendNotifInlineReply('${esc(n.id)}')">Send ➤</button>
           </div>`
        : '';

      const cardTap = fromUid
        ? `markOneNotifRead('${esc(n.id)}');closeNotificationsOverlay();openUserPublicProfile('${esc(fromUid)}')`
        : `markOneNotifRead('${esc(n.id)}')`;

      return `
        <div class="notif-card ${n.unread ? 'unread' : ''}" style="cursor:pointer;flex-direction:column;gap:0;" onclick="${cardTap}">
          <div style="display:flex;align-items:flex-start;gap:10px;width:100%;">
            ${dpHtml}
            <div style="flex:1;min-width:0;">
              ${userIdTag ? `<div style="margin-bottom:2px;">${userIdTag}</div>` : ''}
              <div style="font-size:12.5px;line-height:1.4;color:#f3e8ff;">${n.text}</div>
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:7px;flex-wrap:wrap;">
                <span style="font-size:10.5px;color:#a78bfa;">${esc(n.time || '')} ${n.unread ? '• <b style="color:var(--gold);">New</b>' : ''}</span>
                <div style="display:flex;gap:5px;align-items:center;">${replyBtnHtml}${followBtnHtml}</div>
              </div>
            </div>
          </div>
          ${inlineReplyBox}
        </div>`;
    }).join('');
  };

  // 6. Real-Time Firestore Listeners (Notifications, Profiles, Follow / Follow Back)
  onAuthStateChanged(auth, user => {
    _s2Unsubs.forEach(fn => { try { fn(); } catch {} });
    _s2Unsubs = [];
    _myFollowingSetS2 = new Set();
    _followersOfMeSetS2 = new Set();
    if (!user) return;

    _s2Unsubs.push(onSnapshot(collection(db, 'publicProfiles'), snap => {
      snap.forEach(d => {
        const p = d.data();
        if (p && p.uid) _profilesMap[p.uid] = p;
      });
      if (document.getElementById('overlay-notifications')?.classList.contains('active')) {
        window.renderNotifications();
      }
    }));

    _s2Unsubs.push(onSnapshot(query(collection(db, 'follows'), where('fromUid', '==', user.uid)), snap => {
      const next = new Set();
      snap.forEach(d => { const x = d.data(); if (x.toUid) next.add(x.toUid); });
      _myFollowingSetS2 = next;
      if (document.getElementById('overlay-notifications')?.classList.contains('active')) {
        window.renderNotifications();
      }
    }));

    _s2Unsubs.push(onSnapshot(query(collection(db, 'follows'), where('toUid', '==', user.uid)), snap => {
      const next = new Set();
      snap.forEach(d => { const x = d.data(); if (x.fromUid) next.add(x.fromUid); });
      _followersOfMeSetS2 = next;
      if (document.getElementById('overlay-notifications')?.classList.contains('active')) {
        window.renderNotifications();
      }
    }));

    _s2Unsubs.push(onSnapshot(query(collection(db, 'notifications'), where('toUid', '==', user.uid)), snap => {
      const rows = [];
      snap.forEach(d => {
        const nd = d.data();
        _step2NotifMeta[d.id] = {
          fromUid: nd.fromUid || '',
          fromHandle: nd.fromHandle || '',
          fromName: nd.fromName || '',
          fromDp: nd.fromDp || '',
          postDocId: nd.postDocId || '',
          storyDocId: nd.storyDocId || '',
          commentId: nd.commentId || '',
          commentText: nd.commentText || '',
          giftName: nd.giftName || '',
          giftEmoji: nd.giftEmoji || '',
          coins: nd.coins || 0,
          type: nd.type || ''
        };
        const tm = nd.createdAt
          ? new Date(nd.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
          : '';
        rows.push({
          id: d.id,
          type: nd.type,
          icon: getNotifIcon(nd.type),
          text: nd.text || '',
          time: tm,
          unread: !!nd.unread,
          createdAt: nd.createdAt || 0
        });
      });
      rows.sort((a, b) => b.createdAt - a.createdAt);
      state.notifications = rows;
      window.renderNotifications();
    }));
  });
})();
/* ================= STEP 3: CLEAN STORY/POST NOTIF TEXT + PROFILE DP FIX ================= */
(() => {
  const _s3NotifMeta = {};
  const _s3Profiles = {};
  const _s3UserFetchTried = new Set();
  let _s3MyFollowing = new Set();
  let _s3FollowersOfMe = new Set();
  let _s3OpenInlineId = null;
  let _s3Unsubs = [];

  function findStoryS3(docId) {
    return (window._allCloudStories || []).find(x => x.docId === docId) ||
      (state.myStories || []).find(x => x.docId === docId) || null;
  }

  function getNotifIconS3(type) {
    if (type === 'like') return '❤️';
    if (type === 'comment') return '💬';
    if (type === 'gift') return '🎁';
    if (type === 'reply') return '↩️';
    return '➕';
  }

  function resolveUserS3(uid, meta) {
    const prof = _s3Profiles[uid] || {};
    const local = (state.usersList || []).find(x => x.id === uid) || {};
    const dp = (meta && meta.fromDp) || prof.dpUrl || local.dpUrl || '';
    const handle = (meta && meta.fromHandle) || prof.handle || local.handle || '';
    const name = (meta && meta.fromName) || prof.name || local.name || 'User';

    if (uid && !dp && !_s3UserFetchTried.has(uid)) {
      _s3UserFetchTried.add(uid);
      getDoc(doc(db, 'users', uid)).then(snap => {
        if (snap && snap.exists()) {
          const p = snap.data()?.profile || {};
          if (p.dpUrl || p.handle || p.name) {
            _s3Profiles[uid] = {
              ...(_s3Profiles[uid] || {}),
              dpUrl: p.dpUrl || _s3Profiles[uid]?.dpUrl || '',
              handle: p.handle || _s3Profiles[uid]?.handle || '',
              name: p.name || _s3Profiles[uid]?.name || ''
            };
            if (document.getElementById('overlay-notifications')?.classList.contains('active')) {
              window.renderNotifications();
            }
          }
        }
      }).catch(() => {});
    }
    return { dp, handle, name };
  }

  function formatCleanNotifText(rawText, type, meta) {
    const txt = String(rawText || '');
    if (txt.includes('liked your story') || txt.includes('commented on your story') ||
        txt.includes('liked your post') || txt.includes('commented on your post') ||
        txt.includes('replied on your story comment') || txt.includes('started following you') ||
        txt.includes('gift on your story')) {
      return txt;
    }
    const qMatch = txt.match(/:\s*(&quot;|")([\s\S]*)(&quot;|")$/);
    const quoted = qMatch ? `: "${qMatch[2]}"` : '';
    if (txt.includes('ne aapki story like ki')) return '❤️ liked your story';
    if (txt.includes('ne aapki story par comment kiya')) return '💬 commented on your story' + quoted;
    if (txt.includes('ne aapka post like kiya')) return '❤️ liked your post';
    if (txt.includes('ne comment kiya')) return '💬 commented on your post' + quoted;
    if (txt.includes('ne aapko follow kiya')) return '➕ started following you';
    if (txt.includes('ne aapke') && txt.includes('reply kiya')) return '↩️ replied on your comment' + quoted;
    if (type === 'gift' && meta?.giftName) {
      return `🎁 sent ${meta.giftEmoji || '🎁'} <b>${esc(meta.giftName)}</b> gift on your story`;
    }
    return txt;
  }

  // 1. Story Like -> "liked your story"
  window.toggleStoryLike = async function (docId) {
    const myUid = auth.currentUser ? auth.currentUser.uid : '';
    const s = findStoryS3(docId);
    if (!myUid || !s || !docId) return;
    if (s.uid === myUid) {
      showToast('⚠️ Sirf Story Viewer hi story like kar sakta hai!');
      return;
    }
    const lb = Array.isArray(s.likedBy) ? [...s.likedBy] : [];
    const already = lb.includes(myUid);
    if (already) s.likedBy = lb.filter(x => x !== myUid);
    else { lb.push(myUid); s.likedBy = lb; }

    const btn = document.getElementById('st-like-btn-' + docId);
    if (btn) {
      btn.innerHTML = `${!already ? '❤️' : '🤍'} ${s.likedBy.length}`;
      btn.style.background = !already ? 'rgba(236,72,153,0.45)' : 'rgba(15,5,32,0.78)';
      btn.style.borderColor = !already ? '#ec4899' : 'rgba(255,255,255,0.28)';
    }

    const dpSmall = (state.profile.dpUrl && state.profile.dpUrl.length < 30000) ? state.profile.dpUrl : '';
    try {
      await updateDoc(doc(db, 'stories', docId), { likedBy: already ? arrayRemove(myUid) : arrayUnion(myUid) });
      if (!already && s.uid && s.uid !== myUid) {
        await addDoc(collection(db, 'notifications'), {
          toUid: s.uid,
          fromUid: myUid,
          fromHandle: state.profile.handle || '@User',
          fromName: state.profile.name || 'User',
          fromDp: dpSmall,
          storyDocId: docId,
          storyAuthorUid: s.uid,
          type: 'like',
          text: '❤️ liked your story',
          unread: true,
          createdAt: Date.now()
        });
      }
    } catch {}
  };

  // 2. Story Comment -> "commented on your story"
  window.submitStoryComment = async function (docId) {
    const myUid = auth.currentUser ? auth.currentUser.uid : '';
    const s = findStoryS3(docId);
    if (!myUid || !docId) return;

    const directInp = document.getElementById('story-reply-inp');
    const modalInp = document.getElementById('st-modal-comm-inp');
    const isDirect = Boolean(directInp && (document.activeElement === directInp || directInp.value.trim()));
    if (s && s.uid === myUid && isDirect) {
      showToast('⚠️ Owner apni story par comment nahi kar sakta!');
      return;
    }

    const inp = (modalInp && modalInp.value.trim()) ? modalInp : directInp;
    const txt = inp ? inp.value.trim() : '';
    if (!txt) return;
    inp.value = '';

    const dpSmall = (state.profile.dpUrl && state.profile.dpUrl.length < 30000) ? state.profile.dpUrl : '';
    const snap = await getDoc(doc(db, 'stories', docId)).catch(() => null);
    if (!snap || !snap.exists()) return;
    const sData = snap.data();
    const list = Array.isArray(sData.commentList) ? [...sData.commentList] : [];

    let commentId = 'sc_' + Date.now();
    let replyToUid = '';

    if (_storyReplyTarget && _storyReplyTarget.docId === docId) {
      const tgt = list.find(c => c.id === _storyReplyTarget.cid);
      if (tgt) {
        if (!Array.isArray(tgt.replies)) tgt.replies = [];
        tgt.replies.push({ uid: myUid, handle: state.profile.handle, text: txt, createdAt: Date.now() });
        commentId = tgt.id;
        replyToUid = tgt.uid || '';
      }
      _storyReplyTarget = null;
      const rb = document.getElementById('st-reply-bar');
      if (rb) rb.style.display = 'none';
    } else {
      list.push({
        id: commentId, uid: myUid, handle: state.profile.handle, dp: dpSmall,
        text: txt, likedBy: [], likesCount: 0, replies: [], createdAt: Date.now()
      });
    }

    await updateDoc(doc(db, 'stories', docId), { commentList: list }).catch(() => {});
    const cBtn = document.getElementById('st-comm-btn-' + docId);
    if (cBtn) cBtn.textContent = `💬 ${list.length}`;

    if (replyToUid && replyToUid !== myUid) {
      await addDoc(collection(db, 'notifications'), {
        toUid: replyToUid, fromUid: myUid,
        fromHandle: state.profile.handle || '@User', fromName: state.profile.name || 'User', fromDp: dpSmall,
        storyDocId: docId, storyAuthorUid: sData.uid || '', commentId,
        type: 'reply',
        text: `↩️ replied on your story comment: "${esc(txt)}"`,
        unread: true, createdAt: Date.now()
      }).catch(() => {});
    } else if (sData.uid && sData.uid !== myUid) {
      await addDoc(collection(db, 'notifications'), {
        toUid: sData.uid, fromUid: myUid,
        fromHandle: state.profile.handle || '@User', fromName: state.profile.name || 'User', fromDp: dpSmall,
        storyDocId: docId, storyAuthorUid: sData.uid, commentId, commentText: txt,
        type: 'comment',
        text: `💬 commented on your story: "${esc(txt)}"`,
        unread: true, createdAt: Date.now()
      }).catch(() => {});
    }
    showToast('💬 Sent!');
  };

  // 3. Post Like -> "liked your post" (with DP & User ID)
  window.toggleCloudPostLike = async function (docId) {
    const myUid = auth.currentUser ? auth.currentUser.uid : '';
    const p = (window._allCloudPosts || []).find(x => x.docId === docId || String(x.id) === String(docId));
    if (!myUid || !p || !p.docId) return;
    const likedBy = Array.isArray(p.likedBy) ? p.likedBy : [];
    const already = likedBy.includes(myUid);
    const dpSmall = (state.profile.dpUrl && state.profile.dpUrl.length < 30000) ? state.profile.dpUrl : '';
    try {
      if (already) {
        await updateDoc(doc(db, 'posts', p.docId), { likedBy: arrayRemove(myUid), likes: increment(-1) });
      } else {
        await updateDoc(doc(db, 'posts', p.docId), { likedBy: arrayUnion(myUid), likes: increment(1) });
        if (p.uid && p.uid !== myUid) {
          await addDoc(collection(db, 'notifications'), {
            toUid: p.uid, fromUid: myUid,
            fromHandle: state.profile.handle || '@User', fromName: state.profile.name || 'User', fromDp: dpSmall,
            postDocId: p.docId, type: 'like',
            text: '❤️ liked your post',
            unread: true, createdAt: Date.now()
          });
        }
      }
    } catch { showToast('⚠️ Like error'); }
  };

  // 4. Post Comment -> "commented on your post" (with DP & User ID)
  window.submitProComment = async function (postDocId, ownerUid) {
    const inp = document.getElementById('pro-comm-inp'), txt = inp ? inp.value.trim() : '';
    const myUid = auth.currentUser ? auth.currentUser.uid : '';
    if (!txt || !myUid) return;
    inp.value = '';
    const dpSmall = (state.profile.dpUrl && state.profile.dpUrl.length < 30000) ? state.profile.dpUrl : '';

    const saveToPostArray = async () => {
      const snap = await getDoc(doc(db, 'posts', postDocId)).catch(() => null);
      const list = (snap && snap.exists() && Array.isArray(snap.data().commentList)) ? [...snap.data().commentList] : [];
      if (_proReplyTarget && _proReplyTarget.postDocId === postDocId) {
        const target = list.find(x => (x.cid || x.id) === _proReplyTarget.cid);
        if (target) {
          if (!Array.isArray(target.replies)) target.replies = [];
          target.replies.push({ uid: myUid, handle: state.profile.handle, text: txt, createdAt: Date.now() });
        }
        _proReplyTarget = null;
        const bar = document.getElementById('pro-reply-bar'); if (bar) bar.style.display = 'none';
      } else {
        list.push({ cid: 'c_' + Date.now(), uid: myUid, handle: state.profile.handle, dp: dpSmall, text: txt, likesCount: 0, likedBy: [], replies: [], createdAt: Date.now() });
      }
      await updateDoc(doc(db, 'posts', postDocId), { commentList: list, comments: increment(1) }).catch(() => {});
    };

    if (_commFallbackMap[postDocId]) {
      await saveToPostArray();
    } else {
      try {
        if (_proReplyTarget && _proReplyTarget.postDocId === postDocId) {
          const t = _proReplyTarget; _proReplyTarget = null;
          const bar = document.getElementById('pro-reply-bar'); if (bar) bar.style.display = 'none';
          await updateDoc(doc(db, 'posts', postDocId, 'comments', t.cid), {
            replies: arrayUnion({ uid: myUid, handle: state.profile.handle, text: txt, createdAt: Date.now() })
          });
        } else {
          await addDoc(collection(db, 'posts', postDocId, 'comments'), {
            uid: myUid, handle: state.profile.handle, dp: dpSmall, text: txt, likesCount: 0, likedBy: [], replies: [], createdAt: Date.now()
          });
        }
        await updateDoc(doc(db, 'posts', postDocId), { comments: increment(1) }).catch(() => {});
      } catch {
        _commFallbackMap[postDocId] = true;
        await saveToPostArray();
      }
    }

    if (ownerUid && ownerUid !== myUid) {
      await addDoc(collection(db, 'notifications'), {
        toUid: ownerUid, fromUid: myUid,
        fromHandle: state.profile.handle || '@User', fromName: state.profile.name || 'User', fromDp: dpSmall,
        postDocId, type: 'comment',
        text: `💬 commented on your post: "${esc(txt)}"`,
        unread: true, createdAt: Date.now()
      }).catch(() => {});
    }
  };

  // 5. Follow -> "started following you" (with DP & User ID)
  window.toggleUserFollow = async function (targetUid) {
    const myUid = auth.currentUser ? auth.currentUser.uid : '';
    if (!myUid || !targetUid || targetUid === myUid) return;
    const fRef = doc(db, 'follows', myUid + '_' + targetUid);
    const currentlyFollowing = _s3MyFollowing.has(targetUid);
    const dpSmall = (state.profile.dpUrl && state.profile.dpUrl.length < 30000) ? state.profile.dpUrl : '';
    try {
      if (currentlyFollowing) {
        _s3MyFollowing.delete(targetUid);
        if (typeof _myFollowingSet !== 'undefined') _myFollowingSet.delete(targetUid);
        await deleteDoc(fRef);
        showToast('Unfollowed');
      } else {
        _s3MyFollowing.add(targetUid);
        if (typeof _myFollowingSet !== 'undefined') _myFollowingSet.add(targetUid);
        await setDoc(fRef, { fromUid: myUid, toUid: targetUid, createdAt: Date.now() });
        await addDoc(collection(db, 'notifications'), {
          toUid: targetUid, fromUid: myUid,
          fromHandle: state.profile.handle || '@User', fromName: state.profile.name || 'User', fromDp: dpSmall,
          type: 'follow',
          text: '➕ started following you',
          unread: true, createdAt: Date.now()
        }).catch(() => {});
        showToast('✓ Following!');
      }
    } catch (e) { showToast('⚠️ Follow error: ' + (e.message || e)); }
  };

  window.toggleNotifInlineReply = function (notifId) {
    _s3OpenInlineId = (_s3OpenInlineId === notifId) ? null : notifId;
    window.renderNotifications();
    if (_s3OpenInlineId) setTimeout(() => document.getElementById('notif-reply-inp-' + notifId)?.focus(), 60);
  };

  window.sendNotifInlineReply = async function (notifId) {
    const inp = document.getElementById('notif-reply-inp-' + notifId);
    const txt = inp ? inp.value.trim() : '';
    const myUid = auth.currentUser ? auth.currentUser.uid : '';
    const meta = _s3NotifMeta[notifId] || {};
    if (!txt || !myUid) return;

    const dpSmall = (state.profile.dpUrl && state.profile.dpUrl.length < 30000) ? state.profile.dpUrl : '';
    if (meta.storyDocId) {
      const snap = await getDoc(doc(db, 'stories', meta.storyDocId)).catch(() => null);
      if (snap && snap.exists()) {
        const list = Array.isArray(snap.data().commentList) ? [...snap.data().commentList] : [];
        let tgt = meta.commentId ? list.find(c => c.id === meta.commentId) : null;
        if (!tgt && meta.fromUid) tgt = list.slice().reverse().find(c => c.uid === meta.fromUid) || null;
        if (tgt) {
          if (!Array.isArray(tgt.replies)) tgt.replies = [];
          tgt.replies.push({ uid: myUid, handle: state.profile.handle, text: txt, createdAt: Date.now() });
        } else {
          const uDisp = resolveUserS3(meta.fromUid, meta);
          list.push({ id: 'sc_' + Date.now(), uid: myUid, handle: state.profile.handle, dp: dpSmall, text: `${uDisp.handle ? uDisp.handle + ' ' : ''}${txt}`, likedBy: [], likesCount: 0, replies: [], createdAt: Date.now() });
        }
        await updateDoc(doc(db, 'stories', meta.storyDocId), { commentList: list }).catch(() => {});
      }

      if (meta.fromUid && meta.fromUid !== myUid) {
        await addDoc(collection(db, 'notifications'), {
          toUid: meta.fromUid, fromUid: myUid,
          fromHandle: state.profile.handle || '@User', fromName: state.profile.name || 'User', fromDp: dpSmall,
          storyDocId: meta.storyDocId, commentId: meta.commentId || '', type: 'reply',
          text: `↩️ replied on your story comment: "${esc(txt)}"`,
          unread: true, createdAt: Date.now()
        }).catch(() => {});
      }
    }

    _s3OpenInlineId = null;
    if (typeof markOneNotifRead === 'function') markOneNotifRead(notifId);
    window.renderNotifications();
    showToast('↩️ Reply bhej diya gaya!');
  };

  window.notifFollowAction = async function (targetUid) {
    if (!targetUid) return;
    await window.toggleUserFollow(targetUid);
    window.renderNotifications();
  };

  // 6. Clean Notification Renderer with Real Profile DP <img>
  window.renderNotifications = function () {
    if (typeof window.updateNotifBadge === 'function') window.updateNotifBadge();
    const box = document.getElementById('full-notif-list-box');
    if (!box) return;
    const list = state.notifications || [];
    const myUid = auth.currentUser ? auth.currentUser.uid : '';

    if (!list.length) {
      box.innerHTML = '<div class="card-box" style="text-align:center;color:#c4b5fd;font-size:12.5px;margin-top:20px;">Abhi koi notification nahi hai.</div>';
      return;
    }

    box.innerHTML = list.map(n => {
      const meta = _s3NotifMeta[n.id] || {};
      const fromUid = meta.fromUid || '';
      const uInfo = resolveUserS3(fromUid, meta);
      const nType = n.type || meta.type;
      const icon = getNotifIconS3(nType);
      const cleanMsg = formatCleanNotifText(n.text, nType, meta);

      const avatarInner = uInfo.dp
        ? `<img src="${esc(uInfo.dp)}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;display:block;" onerror="this.style.display='none';this.nextElementSibling.style.display='flex';" /><span style="display:none;width:100%;height:100%;align-items:center;justify-content:center;">👤</span>`
        : `<span>👤</span>`;

      const dpHtml = fromUid
        ? `<div style="position:relative;flex-shrink:0;cursor:pointer;" onclick="event.stopPropagation();markOneNotifRead('${esc(n.id)}');closeNotificationsOverlay();openUserPublicProfile('${esc(fromUid)}')">
            <div class="mini-avatar" style="width:44px;height:44px;overflow:hidden;padding:0;">${avatarInner}</div>
            <span style="position:absolute;bottom:-3px;right:-3px;width:19px;height:19px;border-radius:50%;background:#14072b;border:1.5px solid #a855f7;display:flex;align-items:center;justify-content:center;font-size:10.5px;">${icon}</span>
           </div>`
        : `<div class="notif-icon">${icon}</div>`;

      const userIdTag = (fromUid && uInfo.handle)
        ? `<span style="color:var(--gold);font-weight:800;font-size:12.5px;cursor:pointer;" onclick="event.stopPropagation();markOneNotifRead('${esc(n.id)}');closeNotificationsOverlay();openUserPublicProfile('${esc(fromUid)}')">${esc(uInfo.handle)}</span>`
        : '';

      let followBtnHtml = '';
      if (fromUid && myUid && fromUid !== myUid) {
        const iFollow = _s3MyFollowing.has(fromUid);
        const followsMe = _s3FollowersOfMe.has(fromUid);
        if (iFollow) {
          followBtnHtml = `<button class="follow-btn following" style="padding:4px 10px;font-size:10.5px;" onclick="event.stopPropagation();notifFollowAction('${esc(fromUid)}')">Following ✓</button>`;
        } else if (followsMe) {
          followBtnHtml = `<button class="follow-btn" style="padding:4px 10px;font-size:10.5px;background:linear-gradient(90deg,#facc15,#eab308);color:#2e1065;font-weight:800;" onclick="event.stopPropagation();notifFollowAction('${esc(fromUid)}')">+ Follow Back</button>`;
        } else {
          followBtnHtml = `<button class="follow-btn" style="padding:4px 10px;font-size:10.5px;" onclick="event.stopPropagation();notifFollowAction('${esc(fromUid)}')">+ Follow</button>`;
        }
      }

      let replyBtnHtml = '';
      if (nType === 'comment' && meta.storyDocId) {
        replyBtnHtml = `<button class="follow-btn" style="padding:4px 10px;font-size:10.5px;background:linear-gradient(90deg,#9333ea,#c026d3);" onclick="event.stopPropagation();toggleNotifInlineReply('${esc(n.id)}')">↩️ Reply</button>`;
      } else if (meta.postDocId) {
        replyBtnHtml = `<button class="follow-btn" style="padding:4px 10px;font-size:10.5px;background:linear-gradient(90deg,#9333ea,#c026d3);" onclick="event.stopPropagation();markOneNotifRead('${esc(n.id)}');openCloudPostComments('${esc(meta.postDocId)}')">💬 Reply</button>`;
      }

      const inlineReplyBox = (_s3OpenInlineId === n.id)
        ? `<div class="live-input-row" style="margin-top:8px;" onclick="event.stopPropagation()">
            <input class="live-input" id="notif-reply-inp-${esc(n.id)}" style="padding:7px 11px;font-size:12px;" placeholder="${esc(uInfo.handle || 'User')} ko reply likhein..." onkeydown="if(event.key==='Enter') sendNotifInlineReply('${esc(n.id)}')" />
            <button class="send-gift-btn" style="padding:7px 12px;font-size:11.5px;" onclick="sendNotifInlineReply('${esc(n.id)}')">Send ➤</button>
           </div>`
        : '';

      const cardTap = fromUid
        ? `markOneNotifRead('${esc(n.id)}');closeNotificationsOverlay();openUserPublicProfile('${esc(fromUid)}')`
        : `markOneNotifRead('${esc(n.id)}')`;

      return `
        <div class="notif-card ${n.unread ? 'unread' : ''}" style="cursor:pointer;flex-direction:column;gap:0;" onclick="${cardTap}">
          <div style="display:flex;align-items:flex-start;gap:10px;width:100%;">
            ${dpHtml}
            <div style="flex:1;min-width:0;">
              ${userIdTag ? `<div style="margin-bottom:2px;">${userIdTag}</div>` : ''}
              <div style="font-size:12.5px;line-height:1.4;color:#f3e8ff;">${cleanMsg}</div>
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:7px;flex-wrap:wrap;">
                <span style="font-size:10.5px;color:#a78bfa;">${esc(n.time || '')} ${n.unread ? '• <b style="color:var(--gold);">New</b>' : ''}</span>
                <div style="display:flex;gap:5px;align-items:center;">${replyBtnHtml}${followBtnHtml}</div>
              </div>
            </div>
          </div>
          ${inlineReplyBox}
        </div>`;
    }).join('');
  };

  onAuthStateChanged(auth, user => {
    _s3Unsubs.forEach(fn => { try { fn(); } catch {} });
    _s3Unsubs = [];
    _s3MyFollowing = new Set();
    _s3FollowersOfMe = new Set();
    if (!user) return;

    _s3Unsubs.push(onSnapshot(collection(db, 'publicProfiles'), snap => {
      snap.forEach(d => {
        const p = d.data();
        if (p && p.uid) _s3Profiles[p.uid] = p;
      });
      if (document.getElementById('overlay-notifications')?.classList.contains('active')) {
        window.renderNotifications();
      }
    }));

    _s3Unsubs.push(onSnapshot(query(collection(db, 'follows'), where('fromUid', '==', user.uid)), snap => {
      const next = new Set();
      snap.forEach(d => { const x = d.data(); if (x.toUid) next.add(x.toUid); });
      _s3MyFollowing = next;
      if (document.getElementById('overlay-notifications')?.classList.contains('active')) window.renderNotifications();
    }));

    _s3Unsubs.push(onSnapshot(query(collection(db, 'follows'), where('toUid', '==', user.uid)), snap => {
      const next = new Set();
      snap.forEach(d => { const x = d.data(); if (x.fromUid) next.add(x.fromUid); });
      _s3FollowersOfMe = next;
      if (document.getElementById('overlay-notifications')?.classList.contains('active')) window.renderNotifications();
    }));

    _s3Unsubs.push(onSnapshot(query(collection(db, 'notifications'), where('toUid', '==', user.uid)), snap => {
      const rows = [];
      snap.forEach(d => {
        const nd = d.data();
        _s3NotifMeta[d.id] = {
          fromUid: nd.fromUid || '',
          fromHandle: nd.fromHandle || '',
          fromName: nd.fromName || '',
          fromDp: nd.fromDp || '',
          postDocId: nd.postDocId || '',
          storyDocId: nd.storyDocId || '',
          commentId: nd.commentId || '',
          commentText: nd.commentText || '',
          giftName: nd.giftName || '',
          giftEmoji: nd.giftEmoji || '',
          coins: nd.coins || 0,
          type: nd.type || ''
        };
        const tm = nd.createdAt
          ? new Date(nd.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
          : '';
        rows.push({
          id: d.id,
          type: nd.type,
          icon: getNotifIconS3(nd.type),
          text: nd.text || '',
          time: tm,
          unread: !!nd.unread,
          createdAt: nd.createdAt || 0
        });
      });
      rows.sort((a, b) => b.createdAt - a.createdAt);
      state.notifications = rows;
      window.renderNotifications();
    }));
  });
})();
/* ================= STEP 4: REELS CLEANUP, CHAT DELETE/CLEAR, COMMENT LONG-PRESS DELETE, REFER & DIAMOND VISIBILITY ================= */
(() => {
  /* ---------- 1 & 2. REELS TOP BAR: REMOVE BACK ARROW (←) & COIN PILL ---------- */
  function cleanReelsTopBar() {
    const backBtn = document.getElementById('reels-back-home-btn');
    if (backBtn) backBtn.remove();
    const reelsCoin = document.querySelector('#screen-reels .reels-top-overlay .coin-pill');
    if (reelsCoin) reelsCoin.style.display = 'none';
  }
  cleanReelsTopBar();
  setTimeout(cleanReelsTopBar, 300);

  /* ---------- 3 & 4. CHAT LONG-PRESS SELECT/DELETE & 3-DOT CLEAR ALL CHAT ---------- */
  let _s4SentDocs = [];
  let _s4RecvDocs = [];
  let _chatSelectMode = false;
  let _chatSelectedKeys = new Set();
  let _chatClearedMap = {};
  let _chatHiddenKeys = new Set();
  let _s4ChatUnsubs = [];

  function loadChatDeletePrefs(uid) {
    try { _chatClearedMap = JSON.parse(localStorage.getItem('tn_chat_cleared_' + uid) || '{}') || {}; } catch { _chatClearedMap = {}; }
    try { _chatHiddenKeys = new Set(JSON.parse(localStorage.getItem('tn_chat_hidden_' + uid) || '[]')); } catch { _chatHiddenKeys = new Set(); }
  }

  function saveChatDeletePrefs(uid) {
    try { localStorage.setItem('tn_chat_cleared_' + uid, JSON.stringify(_chatClearedMap)); } catch {}
    try { localStorage.setItem('tn_chat_hidden_' + uid, JSON.stringify(Array.from(_chatHiddenKeys))); } catch {}
    if (uid) {
      updateDoc(doc(db, 'users', uid), {
        chatClearedMap: _chatClearedMap,
        chatHiddenKeys: Array.from(_chatHiddenKeys).slice(-250)
      }).catch(() => {});
    }
  }

  function getMsgFallbackKey(m) {
    return `${m.fromUid || m.from || ''}_${m.toUid || ''}_${m.createdAt || 0}_${String(m.text || '').slice(0, 24)}`;
  }

  function getFilteredChatMessages(peerUid, fallbackMsgs) {
    const myUid = auth.currentUser ? auth.currentUser.uid : '';
    const clearedAt = Number(_chatClearedMap[peerUid] || 0);
    const docsAll = [..._s4SentDocs, ..._s4RecvDocs].filter(m =>
      (m.fromUid === myUid && m.toUid === peerUid) || (m.fromUid === peerUid && m.toUid === myUid)
    );

    const list = docsAll.length
      ? docsAll.map(m => ({
          docId: m.docId,
          from: m.fromUid === myUid ? 'me' : 'them',
          fromUid: m.fromUid,
          toUid: m.toUid,
          text: m.text || '',
          createdAt: m.createdAt || 0,
          mkey: m.docId || getMsgFallbackKey(m)
        }))
      : (fallbackMsgs || []).map((m, idx) => ({
          docId: m.docId || '',
          from: m.from,
          text: m.text || '',
          createdAt: m.createdAt || 0,
          mkey: m.docId || `${m.from}_${m.createdAt || idx}_${String(m.text || '').slice(0, 20)}`
        }));

    return list
      .filter(m => (m.createdAt || 0) > clearedAt && !_chatHiddenKeys.has(m.mkey) && !(m.docId && _chatHiddenKeys.has(m.docId)))
      .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  }

  function formatChatBodyS4(text) {
    const raw = String(text || '');
    if (raw.startsWith('📷 Photo: https://')) {
      const url = raw.slice('📷 Photo: '.length).trim();
      return `<img src="${esc(url)}" style="max-width:200px;border-radius:10px;display:block;cursor:pointer;" onclick="if(!window._s4InChatSel)window.open('${esc(url)}','_blank')" />`;
    }
    if (raw.startsWith('🎥 Video: https://')) {
      const url = raw.slice('🎥 Video: '.length).trim();
      return `<video src="${esc(url)}" controls playsinline style="max-width:210px;border-radius:10px;display:block;"></video>`;
    }
    return esc(raw);
  }

  const _origRenderDMUsersS4 = window.renderDMUsers;
  window.renderDMUsers = function () {
    (state.usersList || []).forEach(u => {
      if (u && u.id) u.messages = getFilteredChatMessages(u.id, u.messages);
    });
    return _origRenderDMUsersS4 ? _origRenderDMUsersS4() : undefined;
  };

  window.exitChatSelectMode = function () {
    _chatSelectMode = false;
    _chatSelectedKeys.clear();
    window.renderChatModal();
  };

  window.toggleSelectAllChatMsgs = function () {
    const u = (state.usersList || []).find(x => x.id === state.activeChatUserId);
    if (!u) return;
    const msgs = getFilteredChatMessages(u.id, u.messages);
    if (_chatSelectedKeys.size === msgs.length) _chatSelectedKeys.clear();
    else msgs.forEach(m => _chatSelectedKeys.add(m.mkey));
    window.renderChatModal();
  };

  window.deleteSelectedChatMsgs = async function () {
    const myUid = auth.currentUser ? auth.currentUser.uid : '';
    const u = (state.usersList || []).find(x => x.id === state.activeChatUserId);
    if (!myUid || !u || !_chatSelectedKeys.size) return;

    const msgs = getFilteredChatMessages(u.id, u.messages);
    const toDelete = msgs.filter(m => _chatSelectedKeys.has(m.mkey));
    toDelete.forEach(m => {
      _chatHiddenKeys.add(m.mkey);
      if (m.docId) _chatHiddenKeys.add(m.docId);
      if (m.docId && m.from === 'me') {
        deleteDoc(doc(db, 'messages', m.docId)).catch(() => {});
      }
    });
    saveChatDeletePrefs(myUid);
    _chatSelectMode = false;
    _chatSelectedKeys.clear();
    window.renderChatModal();
    showToast(`🗑️ ${toDelete.length} message${toDelete.length === 1 ? '' : 's'} deleted!`);
  };

  window.confirmClearAllChat = function (uid) {
    document.getElementById('modal-backdrop').style.zIndex = '96';
    document.getElementById('modal-content').innerHTML = `
      <div style="text-align:center;margin-bottom:12px;">
        <div style="font-size:34px;">🗑️</div>
        <div style="font-size:16px;font-weight:900;color:#fca5a5;">Clear All Chat?</div>
        <div style="font-size:12px;color:#d8b4fe;margin-top:5px;">Is chat ke saare messages hamesha ke liye clear ho jayenge.</div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
        <button class="primary-btn" style="background:#230c4a;" onclick="closeModal()">Cancel</button>
        <button class="primary-btn" style="background:#ef4444;" onclick="executeClearAllChat('${esc(uid)}')">Clear All</button>
      </div>`;
    document.getElementById('modal-backdrop').classList.add('active');
  };

  window.executeClearAllChat = async function (peerUid) {
    closeModal();
    const myUid = auth.currentUser ? auth.currentUser.uid : '';
    if (!myUid || !peerUid) return;
    _chatClearedMap[peerUid] = Date.now();
    _chatSelectMode = false;
    _chatSelectedKeys.clear();
    saveChatDeletePrefs(myUid);

    _s4SentDocs.filter(m => m.fromUid === myUid && m.toUid === peerUid).forEach(m => {
      if (m.docId) deleteDoc(doc(db, 'messages', m.docId)).catch(() => {});
    });

    const u = (state.usersList || []).find(x => x.id === peerUid);
    if (u) u.messages = [];
    window.renderChatModal();
    showToast('🗑️ All chat cleared!');
  };

  window.openChatThreeDot = function (uid) {
    const isMuted = (typeof mutedChats !== 'undefined') ? mutedChats.includes(uid) : false;
    const blocked = typeof isUserBlocked === 'function' && isUserBlocked(uid);
    document.getElementById('modal-backdrop').style.zIndex = '95';
    document.getElementById('modal-content').innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
        <span style="font-size:15px;font-weight:800;">⋮ Chat Options</span>
        <button class="icon-btn" onclick="closeModal()">✕</button>
      </div>
      <button class="follow-btn" style="width:100%;padding:11px;margin-bottom:8px;background:#230c4a;" onclick="closeModal();openUserPublicProfile('${esc(uid)}')">👤 View Profile</button>
      <button class="follow-btn" style="width:100%;padding:11px;margin-bottom:8px;background:rgba(239,68,68,0.18);border-color:#f87171;color:#fca5a5;" onclick="closeModal();confirmClearAllChat('${esc(uid)}')">🗑️ Clear All Chat</button>
      <button class="follow-btn" style="width:100%;padding:11px;margin-bottom:8px;background:#230c4a;" onclick="if(typeof mutedChats!=='undefined'){if(${isMuted}) mutedChats=mutedChats.filter(x=>x!=='${uid}'); else mutedChats.push('${uid}'); try{localStorage.setItem('tn_muted_chats',JSON.stringify(mutedChats));}catch{}} showToast('🔔 Updated!'); closeModal();">${isMuted ? '🔊 Unmute Chat' : '🔕 Mute Chat'}</button>
      <button class="follow-btn" style="width:100%;padding:11px;margin-bottom:8px;background:#230c4a;" onclick="reportCloudUser && reportCloudUser('${esc(uid)}')">🚩 Report User</button>
      <button class="primary-btn" style="background:${blocked ? '#22c55e' : '#ef4444'};" onclick="closeModal();toggleChatBlock('${esc(uid)}')">${blocked ? '🔓 Unblock User' : '🚫 Block User'}</button>`;
    document.getElementById('modal-backdrop').classList.add('active');
  };

  window.closeFullChatOverlay = function () {
    _chatSelectMode = false;
    _chatSelectedKeys.clear();
    state.activeChatUserId = null;
    document.getElementById('overlay-dm-chat')?.classList.remove('active');
    window.renderDMUsers();
  };

  window.renderChatModal = function () {
    const u = (state.usersList || []).find(x => x.id === state.activeChatUserId);
    if (!u) return;
    if (typeof pauseAllFeedVideos === 'function') pauseAllFeedVideos();
    if (typeof window.markPeerChatRead === 'function') window.markPeerChatRead(u.id);
    window._s4InChatSel = _chatSelectMode;

    let ov = document.getElementById('overlay-dm-chat');
    if (!ov) {
      ov = document.createElement('div');
      ov.id = 'overlay-dm-chat';
      ov.className = 'overlay-screen';
      ov.style.zIndex = '63';
      document.querySelector('.app-shell')?.appendChild(ov);
    }

    const blocked = typeof isUserBlocked === 'function' && isUserBlocked(u.id);
    const liveRoom = typeof getLiveRoomForUid === 'function' ? getLiveRoomForUid(u.id) : null;
    const av = u.dpUrl ? `background-image:url('${u.dpUrl}');` : '';
    const msgs = getFilteredChatMessages(u.id, u.messages);

    const msgsHtml = msgs.length
      ? msgs.map(m => {
          const isSel = _chatSelectedKeys.has(m.mkey);
          const selStyle = isSel ? 'outline:2px solid #facc15;box-shadow:0 0 12px rgba(250,204,21,0.45);' : '';
          const checkBadge = _chatSelectMode
            ? `<span style="margin-right:6px;font-size:12px;">${isSel ? '☑️' : '⬜'}</span>`
            : '';
          return `<div class="ai-bubble ${m.from === 'me' ? 'user' : 'bot'} s4-chat-msg" data-mkey="${esc(m.mkey)}" style="user-select:none;-webkit-user-select:none;cursor:pointer;${selStyle}">${checkBadge}${formatChatBodyS4(m.text)}</div>`;
        }).join('')
      : '<div style="text-align:center;color:#c4b5fd;font-size:12.5px;margin-top:40px;">Hi bolein! 👋</div>';

    const headerHtml = _chatSelectMode
      ? `<div class="top-header" style="background:#240a4d;border-bottom:1px solid var(--gold);">
          <div class="brand-row">
            <button class="icon-btn" onclick="exitChatSelectMode()">✕</button>
            <div style="font-size:15px;font-weight:900;color:var(--gold);">${_chatSelectedKeys.size} Selected</div>
          </div>
          <div style="display:flex;gap:6px;align-items:center;">
            <button class="follow-btn" style="background:#3b1373;" onclick="toggleSelectAllChatMsgs()">All</button>
            <button class="follow-btn" style="background:#ef4444;border-color:#fca5a5;" onclick="deleteSelectedChatMsgs()">🗑️ Delete</button>
          </div>
        </div>`
      : `<div class="top-header">
          <div class="brand-row" style="min-width:0;flex:1;">
            <button class="icon-btn" onclick="closeFullChatOverlay()">←</button>
            <div style="display:flex;align-items:center;gap:9px;min-width:0;cursor:pointer;" onclick="openUserPublicProfile('${esc(u.id)}')">
              <div class="mini-avatar ${liveRoom ? 'live-dp-ring' : ''}" style="width:36px;height:36px;flex-shrink:0;${av}">${u.dpUrl ? '' : '👤'}</div>
              <div style="min-width:0;">
                <div style="font-size:14.5px;font-weight:800;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(u.handle)}</div>
                <div style="font-size:10.5px;color:${blocked ? '#fca5a5' : '#4ade80'};">${blocked ? '🚫 Blocked' : '✓ Mutual Follow • Live Chat'}</div>
              </div>
            </div>
          </div>
          <div style="display:flex;gap:6px;align-items:center;flex-shrink:0;">
            <button class="follow-btn" id="dm-block-toggle-btn" style="background:${blocked ? '#22c55e' : 'rgba(239,68,68,0.22)'};border-color:${blocked ? '#4ade80' : '#ef4444'};color:${blocked ? '#fff' : '#fca5a5'};font-weight:800;" onclick="toggleChatBlock('${esc(u.id)}')">${blocked ? '🔓 Unblock' : '🚫 Block'}</button>
            <button class="icon-btn" onclick="openChatThreeDot('${esc(u.id)}')">⋮</button>
          </div>
        </div>`;

    const existingBox = ov.querySelector('#dm-chat-msgs');
    const prevScrollBottom = existingBox ? (existingBox.scrollHeight - existingBox.scrollTop - existingBox.clientHeight < 60) : true;

    ov.innerHTML = `
      ${headerHtml}
      <div class="ai-messages" id="dm-chat-msgs" data-uid="${esc(u.id)}" data-blocked="${String(blocked)}" style="flex:1;height:auto;margin:10px 12px;border-radius:18px;">${msgsHtml}</div>
      ${blocked
        ? `<div style="margin:0 12px 14px;padding:12px;border-radius:14px;background:rgba(239,68,68,0.16);border:1px solid #ef4444;text-align:center;font-size:12px;color:#fca5a5;">
            🚫 Aapne <b>${esc(u.handle)}</b> ko block kiya hua hai. Unblock karne ke liye upar <b>🔓 Unblock</b> dabayein.
          </div>`
        : `<div style="padding:0 12px 14px;">
            <div id="dm-pro-tools" style="display:flex;gap:6px;margin-bottom:8px;overflow-x:auto;scrollbar-width:none;">
              <label class="t-chip" style="cursor:pointer;">📷 Photo<input type="file" accept="image/*" style="display:none;" onchange="sendChatMedia(event,'photo')" /></label>
              <label class="t-chip" style="cursor:pointer;">🎥 Video<input type="file" accept="video/*" style="display:none;" onchange="sendChatMedia(event,'video')" /></label>
              <button class="t-chip" onclick="sendQuickChatEmoji('❤️')">❤️</button>
              <button class="t-chip" onclick="sendQuickChatEmoji('😍')">😍</button>
              <button class="t-chip" onclick="sendQuickChatEmoji('🔥')">🔥</button>
              <button class="t-chip" onclick="openVideoGiftModal({uid:'${esc(u.id)}',name:'${esc(u.name)}',handle:'${esc(u.handle)}',dp:'${esc(u.dpUrl || '')}'})">🎁 Gift</button>
            </div>
            <div class="live-input-row">
              <input class="live-input" id="dm-msg-input" placeholder="Message likhein..." onkeydown="if(event.key==='Enter') sendDirectMessage()" />
              <button class="send-gift-btn" onclick="sendDirectMessage()">Send ➤</button>
            </div>
          </div>`
      }`;
    ov.classList.add('active');

    const box = document.getElementById('dm-chat-msgs');
    if (box) {
      if (prevScrollBottom && !_chatSelectMode) box.scrollTop = box.scrollHeight;
      let lpTimer = null, sx = 0, sy = 0, lpFired = false;

      const clearLp = () => { if (lpTimer) { clearTimeout(lpTimer); lpTimer = null; } };
      box.addEventListener('touchstart', e => {
        const bubble = e.target.closest('.s4-chat-msg');
        if (!bubble || !e.touches[0]) return;
        sx = e.touches[0].clientX; sy = e.touches[0].clientY; lpFired = false;
        const mkey = bubble.dataset.mkey;
        lpTimer = setTimeout(() => {
          lpFired = true;
          _chatSelectMode = true;
          _chatSelectedKeys.add(mkey);
          if (navigator.vibrate) try { navigator.vibrate(25); } catch {}
          window.renderChatModal();
        }, 450);
      }, { passive: true });
      box.addEventListener('touchmove', e => {
        if (!lpTimer || !e.touches[0]) return;
        if (Math.abs(e.touches[0].clientX - sx) > 8 || Math.abs(e.touches[0].clientY - sy) > 8) clearLp();
      }, { passive: true });
      box.addEventListener('touchend', clearLp);
      box.addEventListener('touchcancel', clearLp);
      box.addEventListener('mousedown', e => {
        const bubble = e.target.closest('.s4-chat-msg');
        if (!bubble) return;
        lpFired = false;
        const mkey = bubble.dataset.mkey;
        lpTimer = setTimeout(() => {
          lpFired = true;
          _chatSelectMode = true;
          _chatSelectedKeys.add(mkey);
          window.renderChatModal();
        }, 480);
      });
      box.addEventListener('mouseup', clearLp);
      box.addEventListener('mouseleave', clearLp);
      box.addEventListener('click', e => {
        if (lpFired) { lpFired = false; return; }
        const bubble = e.target.closest('.s4-chat-msg');
        if (!bubble || !_chatSelectMode) return;
        const mkey = bubble.dataset.mkey;
        if (_chatSelectedKeys.has(mkey)) _chatSelectedKeys.delete(mkey);
        else _chatSelectedKeys.add(mkey);
        if (_chatSelectedKeys.size === 0) _chatSelectMode = false;
        window.renderChatModal();
      });
    }
  };

  /* ---------- 5. MY PROFILE -> POST COMMENTS LONG-PRESS DELETE + FIX "undefined:" ---------- */
  let _activeCommPostObj = null;
  let _pendingDelComment = null;

  function findPostAnyS4(docIdOrPid) {
    return (window._allCloudPosts || []).find(x => x.docId === docIdOrPid || String(x.id) === String(docIdOrPid)) ||
      (state.userPosts || []).find(x => x.docId === docIdOrPid || String(x.id) === String(docIdOrPid)) || null;
  }

  window.openPostComments = function (pid) {
    const p = findPostAnyS4(pid);
    if (!p) { showToast('⚠️ Post nahi mila'); return; }
    if (p.docId) {
      window.openCloudPostComments(p.docId);
    } else {
      window.openCloudPostComments(String(p.id));
    }
  };

  function renderProCommentsS4(rows, postObj, isFallback) {
    const box = document.getElementById('pro-comm-list');
    if (!box) return;
    const myUid = auth.currentUser ? auth.currentUser.uid : '';
    const isPostOwner = Boolean((postObj.uid && myUid && postObj.uid === myUid) || state.userPosts.some(x => x.docId === postObj.docId || String(x.id) === String(postObj.id)));

    if (!rows.length) {
      box.innerHTML = '<div style="text-align:center;padding:20px;color:#c4b5fd;font-size:12px;">Abhi koi comment nahi hai! Pehla comment karein 👇</div>';
      return;
    }

    box.innerHTML = rows.map(c => {
      const cid = c.cid || c.id || '';
      const cName = c.handle || c.user || '@User';
      const liked = Array.isArray(c.likedBy) && myUid && c.likedBy.includes(myUid);
      const canDelComment = isPostOwner || (c.uid && myUid && c.uid === myUid);
      const reps = Array.isArray(c.replies) ? c.replies : [];

      const repHtml = reps.length
        ? `<div id="reps-${esc(cid)}" style="display:none;margin-left:20px;margin-top:6px;padding-left:8px;border-left:2px solid rgba(168,85,247,0.4);">${reps.map((r, rIdx) => {
            const rName = r.handle || r.user || '@User';
            const canDelRep = isPostOwner || (r.uid && myUid && r.uid === myUid);
            return `<div class="s4-comm-row" data-cid="${esc(cid)}" data-ridx="${rIdx}" data-candel="${canDelRep ? '1' : '0'}" style="font-size:11.5px;margin-bottom:4px;padding:3px 4px;border-radius:6px;user-select:none;-webkit-user-select:none;"><b style="cursor:pointer;color:#fde047;" onclick="closeProComments();openUserPublicProfile('${esc(r.uid || '')}')">${esc(rName)}</b>: ${esc(r.text)}</div>`;
          }).join('')}</div>`
        : '';

      return `
        <div class="s4-comm-row" data-cid="${esc(cid)}" data-ridx="-1" data-candel="${canDelComment ? '1' : '0'}" style="padding:8px 4px;border-bottom:1px solid rgba(168,85,247,0.16);user-select:none;-webkit-user-select:none;border-radius:8px;">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
            <div style="display:flex;gap:8px;align-items:flex-start;">
              <div class="mini-avatar" style="width:28px;height:28px;cursor:pointer;${c.dp ? `background-image:url('${c.dp}');` : ''}" onclick="closeProComments();openUserPublicProfile('${esc(c.uid || '')}')">${c.dp ? '' : '👤'}</div>
              <div>
                <div style="font-size:12px;"><b style="cursor:pointer;color:#fde047;" onclick="closeProComments();openUserPublicProfile('${esc(c.uid || '')}')">${esc(cName)}</b></div>
                <div style="font-size:12.5px;color:#f3e8ff;">${esc(c.text || '')}</div>
                <div style="display:flex;gap:12px;font-size:10.5px;color:#c4b5fd;margin-top:3px;">
                  <span style="cursor:pointer;color:var(--gold);font-weight:700;" onclick="setProReply('${esc(postObj.docId || postObj.id)}','${esc(cid)}','${esc(cName)}')">↩️ Reply</span>
                  ${reps.length ? `<span style="cursor:pointer;" onclick="const el=document.getElementById('reps-${esc(cid)}');if(el) el.style.display=el.style.display==='none'?'block':'none';">View Replies (${reps.length})</span>` : ''}
                </div>
              </div>
            </div>
            <button class="follow-btn" style="padding:2px 8px;font-size:10.5px;background:rgba(255,255,255,0.08);" onclick="toggleProCommLike('${esc(postObj.docId || postObj.id)}','${esc(cid)}',${liked},${!!isFallback})">${liked ? '❤️' : '🤍'} ${c.likesCount || 0}</button>
          </div>
          ${repHtml}
        </div>`;
    }).join('');

    let cTimer = null, csx = 0, csy = 0;
    const clearC = () => { if (cTimer) { clearTimeout(cTimer); cTimer = null; } };
    box.ontouchstart = e => {
      const row = e.target.closest('.s4-comm-row');
      if (!row || row.dataset.candel !== '1' || !e.touches[0]) return;
      csx = e.touches[0].clientX; csy = e.touches[0].clientY;
      cTimer = setTimeout(() => {
        if (navigator.vibrate) try { navigator.vibrate(25); } catch {}
        showDeleteCommentConfirmBar(row.dataset.cid, Number(row.dataset.ridx), isFallback);
      }, 450);
    };
    box.ontouchmove = e => {
      if (!cTimer || !e.touches[0]) return;
      if (Math.abs(e.touches[0].clientX - csx) > 8 || Math.abs(e.touches[0].clientY - csy) > 8) clearC();
    };
    box.ontouchend = clearC;
    box.ontouchcancel = clearC;
    box.onmousedown = e => {
      const row = e.target.closest('.s4-comm-row');
      if (!row || row.dataset.candel !== '1') return;
      cTimer = setTimeout(() => {
        showDeleteCommentConfirmBar(row.dataset.cid, Number(row.dataset.ridx), isFallback);
      }, 480);
    };
    box.onmouseup = clearC;
    box.onmouseleave = clearC;
  }

  function showDeleteCommentConfirmBar(cid, rIdx, isFallback) {
    _pendingDelComment = { cid, rIdx, isFallback };
    const bar = document.getElementById('s4-comm-del-bar');
    if (!bar) return;
    bar.style.display = 'flex';
    bar.innerHTML = `
      <span style="font-size:12px;font-weight:800;color:#fca5a5;">🗑️ ${rIdx >= 0 ? 'Reply' : 'Comment'} delete karein?</span>
      <div style="display:flex;gap:6px;">
        <button class="follow-btn" style="padding:4px 10px;background:#230c4a;" onclick="document.getElementById('s4-comm-del-bar').style.display='none'">Cancel</button>
        <button class="follow-btn" style="padding:4px 10px;background:#ef4444;border-color:#fca5a5;" onclick="confirmDeletePostCommentS4()">Delete</button>
      </div>`;
  }

  window.confirmDeletePostCommentS4 = async function () {
    const p = _activeCommPostObj;
    const tgt = _pendingDelComment;
    const bar = document.getElementById('s4-comm-del-bar');
    if (bar) bar.style.display = 'none';
    if (!p || !tgt) return;
    _pendingDelComment = null;

    if (!p.docId) {
      if (Array.isArray(p.commentList)) {
        if (tgt.rIdx >= 0) {
          const c = p.commentList.find(x => (x.cid || x.id) === tgt.cid);
          if (c && Array.isArray(c.replies)) c.replies.splice(tgt.rIdx, 1);
        } else {
          p.commentList = p.commentList.filter(x => (x.cid || x.id) !== tgt.cid);
          p.comments = Math.max(0, (p.comments || 1) - 1);
        }
      }
      renderProCommentsS4(p.commentList || [], p, true);
      showToast('🗑️ Comment deleted!');
      return;
    }

    try {
      if (tgt.rIdx >= 0) {
        if (!tgt.isFallback && !_commFallbackMap[p.docId]) {
          const cRef = doc(db, 'posts', p.docId, 'comments', tgt.cid);
          const cSnap = await getDoc(cRef).catch(() => null);
          if (cSnap && cSnap.exists()) {
            const reps = Array.isArray(cSnap.data().replies) ? [...cSnap.data().replies] : [];
            reps.splice(tgt.rIdx, 1);
            await updateDoc(cRef, { replies: reps });
            showToast('🗑️ Reply deleted!');
            return;
          }
        }
        const pSnap = await getDoc(doc(db, 'posts', p.docId)).catch(() => null);
        if (pSnap && pSnap.exists()) {
          const list = Array.isArray(pSnap.data().commentList) ? [...pSnap.data().commentList] : [];
          const c = list.find(x => (x.cid || x.id) === tgt.cid);
          if (c && Array.isArray(c.replies)) {
            c.replies.splice(tgt.rIdx, 1);
            await updateDoc(doc(db, 'posts', p.docId), { commentList: list });
          }
        }
        showToast('🗑️ Reply deleted!');
      } else {
        if (!tgt.isFallback && !_commFallbackMap[p.docId]) {
          await deleteDoc(doc(db, 'posts', p.docId, 'comments', tgt.cid)).catch(() => {});
        }
        const pSnap = await getDoc(doc(db, 'posts', p.docId)).catch(() => null);
        if (pSnap && pSnap.exists()) {
          const pd = pSnap.data();
          const newList = Array.isArray(pd.commentList)
            ? pd.commentList.filter(x => (x.cid || x.id) !== tgt.cid)
            : [];
          const newCnt = Math.max(0, Number(pd.comments || 1) - 1);
          await updateDoc(doc(db, 'posts', p.docId), { commentList: newList, comments: newCnt }).catch(() => {});
          p.comments = newCnt;
          const fpc = document.getElementById('fpc-' + p.id);
          if (fpc) fpc.textContent = newCnt;
        }
        showToast('🗑️ Comment deleted!');
      }
    } catch {
      showToast('⚠️ Comment delete karne mein error aaya');
    }
  };

  let _s4CommUnsub = null;
  window.openCloudPostComments = function (docId) {
    const p = findPostAnyS4(docId);
    if (!p) { showToast('⚠️ Post nahi mila'); return; }
    _activeCommPostObj = p;
    _proReplyTarget = null;
    if (_s4CommUnsub) { try { _s4CommUnsub(); } catch {} _s4CommUnsub = null; }

    document.getElementById('modal-backdrop').style.zIndex = '95';
    document.getElementById('modal-content').innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
        <span style="font-size:15px;font-weight:800;">💬 Comments</span>
        <button class="icon-btn" onclick="closeProComments()">✕</button>
      </div>
      <div id="s4-comm-del-bar" style="display:none;justify-content:space-between;align-items:center;background:rgba(127,29,29,0.55);border:1px solid #ef4444;padding:7px 10px;border-radius:12px;margin-bottom:8px;"></div>
      <div id="pro-comm-list" style="max-height:250px;overflow-y:auto;margin-bottom:8px;">Loading...</div>
      <div id="pro-reply-bar" style="display:none;background:#230c4a;padding:5px 10px;border-radius:10px;font-size:11px;color:#fde047;margin-bottom:6px;justify-content:space-between;"></div>
      <div class="live-input-row">
        <input class="live-input" id="pro-comm-inp" placeholder="Write a comment..." onkeydown="if(event.key==='Enter') submitProComment('${esc(p.docId || p.id)}','${esc(p.uid || '')}')" />
        <button class="send-gift-btn" onclick="submitProComment('${esc(p.docId || p.id)}','${esc(p.uid || '')}')">Send</button>
      </div>`;
    document.getElementById('modal-backdrop').classList.add('active');

    if (!p.docId) {
      renderProCommentsS4(Array.isArray(p.commentList) ? p.commentList : [], p, true);
      return;
    }

    const attachFallback = () => {
      _commFallbackMap[p.docId] = true;
      if (_s4CommUnsub) { try { _s4CommUnsub(); } catch {} }
      _s4CommUnsub = onSnapshot(doc(db, 'posts', p.docId), snap => {
        const d = snap.exists() ? snap.data() : {};
        const list = Array.isArray(d.commentList) ? [...d.commentList] : [];
        list.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
        renderProCommentsS4(list, p, true);
      }, () => renderProCommentsS4([], p, true));
    };

    if (_commFallbackMap[p.docId]) { attachFallback(); return; }
    let resolved = false;
    setTimeout(() => { if (!resolved && document.getElementById('pro-comm-list')?.textContent === 'Loading...') attachFallback(); }, 3500);

    _s4CommUnsub = onSnapshot(collection(db, 'posts', p.docId, 'comments'), snap => {
      resolved = true;
      const rows = [];
      snap.forEach(d => rows.push({ cid: d.id, ...d.data() }));
      const postInline = Array.isArray(p.commentList) ? p.commentList : [];
      const merged = rows.length ? rows : postInline;
      merged.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      renderProCommentsS4(merged, p, !rows.length && !!postInline.length);
    }, () => { resolved = true; attachFallback(); });
  };

  window.closeProComments = function () {
    if (_s4CommUnsub) { try { _s4CommUnsub(); } catch {} _s4CommUnsub = null; }
    _proReplyTarget = null;
    _pendingDelComment = null;
    closeModal();
  };

  /* ---------- 6. REFER & EARN (SIRF 100 COINS) + DIAMOND PRICE SIRF WITHDRAW PAR ---------- */
  window.openReferModal = function () {
    const refCode = 'TN-' + (state.profile.handle.replace('@', '').slice(0, 6).toUpperCase() || 'NOVA100');
    document.getElementById('modal-content').innerHTML = `
      <div style="text-align:center; margin-bottom:12px;">
        <div style="font-size:34px;">👑</div>
        <div style="font-size:17px; font-weight:900; color:var(--gold);">Refer & Earn Coins</div>
        <div style="font-size:12.5px; color:#d8b4fe; margin-top:4px;">Har referral par aapko <b style="color:var(--gold);">+100 Coins</b> milenge!</div>
      </div>
      <div class="card-box" style="display:flex; justify-content:space-between; align-items:center; padding:10px 12px;">
        <div><div style="font-size:10.5px; color:#c4b5fd;">Your Referral Code</div><div style="font-size:16px; font-weight:900; color:var(--gold); letter-spacing:1px;">${esc(refCode)}</div></div>
        <button class="follow-btn" onclick="copyText('${esc(refCode)}', '📋 Referral Code Copied!')">Copy Code</button>
      </div>
      <div style="font-size:12px; color:#e9d5ff; margin-bottom:10px; text-align:center;">Total Referrals: <b style="color:#4ade80;">${state.referralsCount || 0}</b> • Earned: <b style="color:var(--gold);">🪙 ${(state.referralsCount || 0) * 100}</b></div>
      <div class="share-grid" style="grid-template-columns:repeat(3,1fr);">
        <div class="share-item" onclick="claimReferReward('WhatsApp')"><div class="share-icon-box" style="background:#25D366;"><svg width="24" height="24" viewBox="0 0 24 24" fill="#fff"><path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91C21.95 6.45 17.5 2 12.04 2zm5.79 14.12c-.24.68-1.41 1.3-1.95 1.38-.52.08-1.18.11-1.91-.12-.44-.14-1.01-.33-1.74-.64-3.06-1.32-5.06-4.41-5.21-4.61-.15-.2-1.24-1.65-1.24-3.15s.78-2.24 1.06-2.54c.28-.3.61-.38.81-.38h.59c.19 0 .44-.07.69.52.24.59.84 2.04.91 2.19.08.15.13.33.03.53-.1.2-.15.33-.3.5-.15.18-.32.4-.46.54-.15.15-.31.32-.13.63.18.3.79 1.3 1.7 2.11 1.17 1.04 2.15 1.37 2.46 1.52.3.15.48.13.66-.08.18-.2.76-.88.96-1.18.2-.3.4-.25.68-.15.28.1 1.76.83 2.06.98.3.15.5.23.58.35.08.13.08.73-.16 1.41z"/></svg></div><span class="share-label">WhatsApp</span></div>
        <div class="share-item" onclick="claimReferReward('Facebook')"><div class="share-icon-box" style="background:#1877F2;"><svg width="24" height="24" viewBox="0 0 24 24" fill="#fff"><path d="M15.12 5.32H17V2.14A26.11 26.11 0 0 0 14.26 2c-2.72 0-4.58 1.66-4.58 4.7v2.62H6.61v3.56h3.07V22h3.68v-9.12h3.06l.46-3.56h-3.52V7.05c0-1.05.28-1.73 1.76-1.73z"/></svg></div><span class="share-label">Facebook</span></div>
        <div class="share-item" onclick="claimReferReward('Link')"><div class="share-icon-box" style="background:#7e22ce;"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg></div><span class="share-label">Copy Link</span></div>
      </div>
      <button class="gold-btn" onclick="claimReferReward('Invite')">🎁 Share & Claim +100 Referral Coins</button>`;
    document.getElementById('modal-backdrop').classList.add('active');
  };

  // Wallet mein pehle se Diamond ka ₹ price chhupayein (sirf Withdraw area mein dikhega)
  (function hideEarlyDiamondPrice() {
    const wInr = document.getElementById('wallet-inr-val');
    if (wInr) {
      wInr.style.display = 'none';
      const lbl = wInr.previousElementSibling?.previousElementSibling;
      if (lbl && lbl.textContent.includes('Earned Diamonds')) lbl.textContent = 'Earned Diamonds';
    }
    const convCard = document.getElementById('convert-coins-inp')?.closest('.card-box');
    if (convCard) {
      const desc = convCard.querySelector('div[style*="color:#d8b4fe"]');
      if (desc) desc.innerHTML = '100 Coins ke <b>2 Diamonds</b> milte hain.';
    }
    const refSub = document.querySelector('#screen-home .refer-sub');
    if (refSub) refSub.textContent = 'Invite Friends & Get +100 Coins';
  })();

  window.updateConvertPreview = function () {
    const c = parseInt(document.getElementById('convert-coins-inp')?.value || '0', 10);
    const sets = Math.floor(Math.max(0, c) / 100), d = sets * 2;
    const txt = document.getElementById('convert-preview-txt');
    if (txt) txt.textContent = `${sets * 100} Coins = ${d} Diamonds`;
  };
  window.updateConvertPreview();

  const _origConvertFn = window.convertCoinsToDiamonds;
  window.convertCoinsToDiamonds = function () {
    const inp = parseInt(document.getElementById('convert-coins-inp')?.value || '0', 10);
    if (isNaN(inp) || inp < 100) { showToast('⚠️ Kam se kam 100 Coins daalein (100 🪙 = 2 💎)'); return; }
    const sets = Math.floor(inp / 100);
    const diamondsToAdd = sets * 2;
    const coinsNeeded = sets * 100;
    if (state.coins < coinsNeeded) { showToast('⚠️ Itne Coins wallet mein nahi hain!'); return; }
    state.coins -= coinsNeeded;
    state.diamonds += diamondsToAdd;
    updateAllCoinsUI();
    if (window.saveUserWalletToCloud) window.saveUserWalletToCloud();
    showToast(`💎 ${coinsNeeded} Coins → +${diamondsToAdd} Diamonds!`);
  };

  /* ---------- REALTIME MESSAGES LISTENER FOR LONG-PRESS DELETE & CLEAR ---------- */
  onAuthStateChanged(auth, user => {
    _s4ChatUnsubs.forEach(fn => { try { fn(); } catch {} });
    _s4ChatUnsubs = [];
    _s4SentDocs = [];
    _s4RecvDocs = [];
    if (!user) return;

    loadChatDeletePrefs(user.uid);
    getDoc(doc(db, 'users', user.uid)).then(snap => {
      if (snap && snap.exists()) {
        const d = snap.data();
        if (d.chatClearedMap) _chatClearedMap = { ...d.chatClearedMap, ..._chatClearedMap };
        if (Array.isArray(d.chatHiddenKeys)) d.chatHiddenKeys.forEach(k => _chatHiddenKeys.add(k));
        if (document.getElementById('overlay-dm-chat')?.classList.contains('active')) window.renderChatModal();
        if (document.getElementById('screen-inbox')?.classList.contains('active')) window.renderDMUsers();
      }
    }).catch(() => {});

    _s4ChatUnsubs.push(onSnapshot(query(collection(db, 'messages'), where('fromUid', '==', user.uid)), snap => {
      _s4SentDocs = [];
      snap.forEach(d => _s4SentDocs.push({ docId: d.id, ...d.data() }));
      if (document.getElementById('overlay-dm-chat')?.classList.contains('active') && !_chatSelectMode) window.renderChatModal();
      if (document.getElementById('screen-inbox')?.classList.contains('active')) window.renderDMUsers();
    }));

    _s4ChatUnsubs.push(onSnapshot(query(collection(db, 'messages'), where('toUid', '==', user.uid)), snap => {
      _s4RecvDocs = [];
      snap.forEach(d => _s4RecvDocs.push({ docId: d.id, ...d.data() }));
      if (document.getElementById('overlay-dm-chat')?.classList.contains('active') && !_chatSelectMode) window.renderChatModal();
      if (document.getElementById('screen-inbox')?.classList.contains('active')) window.renderDMUsers();
    }));
  });
})();
/* ================= STEP 5: BACKGROUND REEL UPLOAD WITH LIVE % PROGRESS & 6 QUALITY OPTIONS ================= */
(() => {
  const QUALITY_PRESETS = [
    { key: '144p',  label: '144p – Very Low Quality', dim: 256,  q: 'q_auto:low',  bps: 220000 },
    { key: '240p',  label: '240p – Low Quality',      dim: 426,  q: 'q_auto:low',  bps: 420000 },
    { key: '360p',  label: '360p – Normal Quality',   dim: 640,  q: 'q_auto:eco',  bps: 750000 },
    { key: '480p',  label: '480p – SD Quality',       dim: 854,  q: 'q_auto:good', bps: 1200000 },
    { key: '720p',  label: '720p – HD Quality',       dim: 1280, q: 'q_auto:good', bps: 2400000 },
    { key: '1080p', label: '1080p – Full HD Quality', dim: 1920, q: 'q_auto:best', bps: 4500000 }
  ];

  let _selectedQualityKey = localStorage.getItem('tn_upload_quality') || '720p';

  function getQualityObj(key) {
    return QUALITY_PRESETS.find(x => x.key === key) || QUALITY_PRESETS[4];
  }

  function showUploadProgressPill(thumbUrl, isVideo, qualityKey) {
    const shell = document.querySelector('.app-shell') || document.body;
    let pill = document.getElementById('tn-bg-upload-pill');
    if (pill) pill.remove();

    pill = document.createElement('div');
    pill.id = 'tn-bg-upload-pill';
    pill.style.cssText = 'position:absolute;top:58px;left:12px;right:12px;z-index:92;background:rgba(15,5,32,0.94);border:1.5px solid #facc15;border-radius:16px;padding:8px 10px;display:flex;align-items:center;gap:10px;box-shadow:0 8px 24px rgba(0,0,0,0.72);backdrop-filter:blur(8px);pointer-events:none;';

    const thumbHtml = thumbUrl
      ? (isVideo
          ? `<video src="${thumbUrl}#t=0.1" muted playsinline preload="metadata" style="width:36px;height:46px;object-fit:cover;border-radius:8px;border:1px solid rgba(255,255,255,0.28);flex-shrink:0;"></video>`
          : `<img src="${thumbUrl}" style="width:36px;height:46px;object-fit:cover;border-radius:8px;border:1px solid rgba(255,255,255,0.28);flex-shrink:0;" />`)
      : `<div style="width:36px;height:46px;border-radius:8px;background:linear-gradient(135deg,#9333ea,#ec4899);display:flex;align-items:center;justify-content:center;font-size:18px;flex-shrink:0;">${isVideo ? '🎬' : '📸'}</div>`;

    pill.innerHTML = `
      ${thumbHtml}
      <div style="flex:1;min-width:0;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;">
          <span id="tn-up-status-txt" style="font-size:12px;font-weight:800;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">⏳ Uploading (${esc(qualityKey)})...</span>
          <span id="tn-up-pct-txt" style="font-size:12.5px;font-weight:900;color:#facc15;margin-left:8px;">0%</span>
        </div>
        <div style="height:6px;border-radius:6px;background:rgba(255,255,255,0.16);overflow:hidden;">
          <div id="tn-up-bar-fill" style="width:0%;height:100%;border-radius:6px;background:linear-gradient(90deg,#facc15,#ec4899,#a855f7);transition:width 0.2s ease;"></div>
        </div>
      </div>`;
    shell.appendChild(pill);
  }

  function updateUploadProgressPill(pct, statusText, isDone, isError) {
    const pTxt = document.getElementById('tn-up-pct-txt');
    const sTxt = document.getElementById('tn-up-status-txt');
    const fill = document.getElementById('tn-up-bar-fill');
    const pill = document.getElementById('tn-bg-upload-pill');
    const safePct = Math.max(0, Math.min(100, Math.round(pct)));
    if (pTxt) {
      pTxt.textContent = isError ? 'Failed' : `${safePct}%`;
      pTxt.style.color = isError ? '#fca5a5' : (isDone ? '#4ade80' : '#facc15');
    }
    if (sTxt && statusText) sTxt.textContent = statusText;
    if (fill) {
      fill.style.width = safePct + '%';
      if (isError) fill.style.background = '#ef4444';
      else if (isDone) fill.style.background = '#22c55e';
    }
    if (pill && (isDone || isError)) {
      setTimeout(() => { try { pill.remove(); } catch {} }, isDone ? 2400 : 3500);
    }
  }

  function uploadMediaWithProgressXHR(fileOrBlob, onProgress) {
    return new Promise((resolve, reject) => {
      const fd = new FormData();
      fd.append('file', fileOrBlob);
      fd.append('upload_preset', CLD_PRESET);

      const xhr = new XMLHttpRequest();
      xhr.open('POST', `https://api.cloudinary.com/v1_1/${CLD_CLOUD}/auto/upload`, true);
      xhr.upload.onprogress = e => {
        if (e.lengthComputable && e.total > 0 && typeof onProgress === 'function') {
          onProgress(Math.round((e.loaded / e.total) * 100));
        }
      };
      xhr.onload = () => {
        try {
          const data = JSON.parse(xhr.responseText || '{}');
          if (xhr.status >= 200 && xhr.status < 300 && data.secure_url) {
            resolve(data.secure_url);
          } else {
            reject(new Error((data.error && data.error.message) || 'Upload failed'));
          }
        } catch {
          reject(new Error('Invalid server response'));
        }
      };
      xhr.onerror = () => reject(new Error('Network error during upload'));
      xhr.send(fd);
    });
  }

  function buildCloudinaryQualityUrl(rawUrl, qualityObj, isVideo) {
    if (!rawUrl || !rawUrl.includes('/upload/')) return rawUrl;
    const tf = isVideo
      ? `w_${qualityObj.dim},h_${qualityObj.dim},c_limit,${qualityObj.q},vc_auto,f_mp4`
      : `w_${qualityObj.dim},h_${qualityObj.dim},c_limit,${qualityObj.q},f_auto`;
    return rawUrl.replace('/upload/', `/upload/${tf}/`);
  }

  async function renderCompositePhotoByQuality(snapshotEd, drawDataUrl, stageW, qualityObj) {
    const W = qualityObj.key === '144p' ? 144
      : qualityObj.key === '240p' ? 240
      : qualityObj.key === '360p' ? 360
      : qualityObj.key === '480p' ? 480
      : qualityObj.key === '1080p' ? 1080 : 720;
    const H = Math.round((W * 16) / 9);
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, '#3b0764'); grad.addColorStop(0.5, '#831843'); grad.addColorStop(1, '#1e0536');
    ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);

    if (snapshotEd.mediaType === 'image' && snapshotEd.mediaUrl) {
      await new Promise(res => {
        const img = new Image(); img.crossOrigin = 'anonymous';
        img.onload = () => {
          ctx.save(); ctx.filter = snapshotEd.filter || 'none';
          const r = Math.max(W / img.width, H / img.height) * (snapshotEd.mediaScale || 1);
          const dw = img.width * r, dh = img.height * r;
          ctx.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);
          ctx.restore(); res();
        };
        img.onerror = () => res();
        img.src = snapshotEd.mediaUrl;
      });
    }
    if (drawDataUrl) {
      await new Promise(res => {
        const dImg = new Image();
        dImg.onload = () => { ctx.drawImage(dImg, 0, 0, W, H); res(); };
        dImg.onerror = () => res();
        dImg.src = drawDataUrl;
      });
    }
    const ratio = W / (stageW || 380);
    (snapshotEd.items || []).forEach(it => {
      ctx.save();
      ctx.translate((it.x / 100) * W, (it.y / 100) * H);
      ctx.scale((it.scale || 1) * ratio, (it.scale || 1) * ratio);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      if (it.kind === 'emoji') { ctx.font = '50px sans-serif'; ctx.fillText(it.value, 0, 0); }
      else { ctx.font = '900 21px sans-serif'; ctx.shadowColor = 'rgba(0,0,0,0.85)'; ctx.shadowBlur = 8; ctx.fillStyle = it.color || '#ffffff'; ctx.fillText(it.value, 0, 0); }
      ctx.restore();
    });
    const jpgQ = qualityObj.key === '144p' || qualityObj.key === '240p' ? 0.72 : (qualityObj.key === '1080p' ? 0.93 : 0.85);
    return await new Promise(res => c.toBlob(b => res(b), 'image/jpeg', jpgQ));
  }

  function playVisibleReelImmediately() {
    setTimeout(() => {
      const feed = document.getElementById('reels-snap-feed');
      if (feed) {
        const idx = Math.round(feed.scrollTop / (feed.clientHeight || 1));
        const slides = feed.querySelectorAll('.full-post-slide');
        slides.forEach((sl, i) => {
          const v = sl.querySelector('video');
          if (!v) return;
          if (i === idx) {
            v.muted = false;
            v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
          } else {
            v.pause();
          }
        });
      }
    }, 90);
  }

  // Smooth preloading for current + next reel on swipe
  const _origRenderReelsS5 = window.renderCloudHomeAndReels;
  window.renderCloudHomeAndReels = function () {
    const r = _origRenderReelsS5 ? _origRenderReelsS5() : undefined;
    const feed = document.getElementById('reels-snap-feed');
    if (feed) {
      feed.querySelectorAll('video').forEach((v, idx) => {
        v.setAttribute('playsinline', '');
        v.setAttribute('preload', idx < 2 ? 'auto' : 'metadata');
      });
    }
    return r;
  };

  window.setSelectedUploadQualityS5 = function (qKey) {
    _selectedQualityKey = qKey;
    try { localStorage.setItem('tn_upload_quality', qKey); } catch {}
  };

  // New Post Page with 6 Video Upload Quality Options
  window.openReelCaptionPage = function () {
    const ed = getEd('reel');
    if (ed.recording) { showToast('⚠️ Pehle REC stop karein!'); return; }
    if (!ed.mediaUrl && !ed.items.length && !ed.drawStrokes.length) {
      showToast('⚠️ Pehle Photo, Video, Text, Sticker ya Draw add karein!'); return;
    }

    const ov = ensureOverlay('overlay-reel-caption', 52);
    const preview = ed.mediaType === 'video' && ed.mediaUrl
      ? `<video src="${ed.mediaUrl}" muted loop autoplay playsinline style="width:110px;height:150px;object-fit:cover;border-radius:14px;border:1.5px solid var(--gold);filter:${ed.filter || 'none'};"></video>`
      : (ed.mediaUrl
          ? `<img src="${ed.mediaUrl}" style="width:110px;height:150px;object-fit:cover;border-radius:14px;border:1.5px solid var(--gold);filter:${ed.filter || 'none'};" />`
          : `<div style="width:110px;height:150px;border-radius:14px;border:1.5px solid var(--gold);background:linear-gradient(145deg,#3b0764,#831843);display:flex;align-items:center;justify-content:center;font-size:40px;">✨</div>`);

    const qualityOptionsHtml = QUALITY_PRESETS.map((q, i) =>
      `<option value="${q.key}" ${_selectedQualityKey === q.key ? 'selected' : ''}>${i + 1}. ${q.label}</option>`
    ).join('');

    ov.innerHTML = `
      <div class="top-header">
        <div class="brand-row">
          <button class="icon-btn" onclick="document.getElementById('overlay-reel-caption')?.classList.remove('active')">←</button>
          <div class="brand-title"><span>New</span> <span class="nova">Post</span></div>
        </div>
      </div>
      <div class="section-pad" style="flex:1;overflow-y:auto;">
        <div class="card-box" style="display:flex;gap:12px;align-items:flex-start;">
          ${preview}
          <div style="flex:1;">
            <div style="font-size:12px;font-weight:800;color:var(--gold);margin-bottom:6px;">📝 Write Caption</div>
            <textarea class="input-field" id="reel-final-caption" rows="5" style="margin-bottom:0;" placeholder="Apna caption aur #hashtags likhein...">${esc(ed.caption || '')}</textarea>
          </div>
        </div>

        <div class="card-box">
          <div style="font-size:12px;font-weight:800;color:var(--gold);margin-bottom:6px;">🎞️ Video Upload Quality</div>
          <select class="input-field" id="reel-upload-quality-sel" style="margin-bottom:6px;font-weight:700;" onchange="window.setSelectedUploadQualityS5(this.value)">
            ${qualityOptionsHtml}
          </select>
          <div style="font-size:11px;color:#c4b5fd;">⚡ Fast upload + smooth playback ke liye quality chunein (720p HD recommended)</div>
        </div>

        <div class="card-box" style="font-size:12px;color:#d8b4fe;">🎵 <b>Music:</b> ${esc(ed.music)}</div>
        <button class="gold-btn" id="reel-final-post-btn" style="font-size:15px;padding:14px;" onclick="window.confirmFinalReelPost()">🚀 Post Now</button>
      </div>`;
    ov.classList.add('active');
  };

  window.confirmFinalReelPost = async function () {
    const u = auth.currentUser;
    if (!u) { showToast('⚠️ Pehle Login karein!'); return; }

    const ed = getEd('reel');
    if (ed.recording) { showToast('⚠️ Pehle REC stop karein!'); return; }

    const qSel = document.getElementById('reel-upload-quality-sel');
    if (qSel && qSel.value) window.setSelectedUploadQualityS5(qSel.value);
    const qualityObj = getQualityObj(_selectedQualityKey);

    const captionVal = (document.getElementById('reel-final-caption')?.value || '').trim();
    const ovEditor = document.getElementById('overlay-video-studio');
    const stageW = ovEditor?.querySelector('.ed-stage')?.clientWidth || 380;
    const drawCanvas = ovEditor?.querySelector('.ed-draw-canvas');
    const drawDataUrl = (drawCanvas && ed.drawStrokes.length) ? drawCanvas.toDataURL('image/png') : '';

    // Snapshot editor state before closing so background upload has everything
    const snap = {
      mediaUrl: ed.mediaUrl || '',
      mediaType: ed.mediaType || '',
      filter: ed.filter || 'none',
      music: ed.music || 'Original Sound - Tikki Nova',
      mediaScale: ed.mediaScale || 1,
      trimStart: ed.trimStart || 0,
      trimEnd: ed.trimEnd || 0,
      items: ed.items ? ed.items.map(x => ({ ...x })) : [],
      drawCount: ed.drawStrokes ? ed.drawStrokes.length : 0,
      caption: captionVal
    };

    if (!snap.mediaUrl && !snap.items.length && !snap.drawCount && !snap.caption) {
      showToast('⚠️ Pehle Photo, Video, Text, Sticker ya Draw add karein!');
      return;
    }

    const isVid = snap.mediaType === 'video' && !!snap.mediaUrl;

    // 1. Turant Reels page par jayein aur doosri Reels chalne dein
    document.getElementById('overlay-reel-caption')?.classList.remove('active');
    window.edClose('reel');
    switchTab('reels');
    playVisibleReelImmediately();

    // 2. Reels ke upar Thumbnail + Live % Progress Bar dikhayein
    showUploadProgressPill(snap.mediaUrl, isVid, qualityObj.key);
    updateUploadProgressPill(5, `⏳ Preparing (${qualityObj.key})...`);

    // 3. Background mein Upload + Progress % chalayein
    try {
      let fileBlob = null;
      if (isVid) {
        fileBlob = await (await fetch(snap.mediaUrl)).blob();
      } else {
        fileBlob = await renderCompositePhotoByQuality(snap, drawDataUrl, stageW, qualityObj);
      }

      const rawUrl = await uploadMediaWithProgressXHR(fileBlob, pct => {
        // 5% se 90% tak real upload progress
        const scaled = Math.max(5, Math.min(90, Math.round(5 + pct * 0.85)));
        updateUploadProgressPill(scaled, `⬆️ Uploading (${qualityObj.key})...`);
      });

      updateUploadProgressPill(94, `⚡ Optimizing ${qualityObj.key}...`);

      let finalUrl = buildCloudinaryQualityUrl(rawUrl, qualityObj, isVid);
      if (finalUrl !== rawUrl) {
        try {
          const check = await fetch(finalUrl, { method: 'HEAD' });
          if (!check.ok) finalUrl = rawUrl;
        } catch {
          finalUrl = rawUrl;
        }
      }

      updateUploadProgressPill(98, '💾 Saving Post...');

      const overlaysData = isVid ? {
        items: snap.items,
        drawDataUrl,
        mediaScale: snap.mediaScale,
        trimStart: snap.trimStart,
        trimEnd: snap.trimEnd
      } : null;

      const now = Date.now();
      const cap = snap.caption || (snap.items.find(x => x.kind === 'text')?.value) || '#TikkiNova';

      await addDoc(collection(db, 'posts'), {
        id: now,
        uid: u.uid,
        authorName: state.profile.name,
        authorHandle: state.profile.handle,
        authorDp: state.profile.dpUrl || '',
        type: isVid ? 'video' : 'photo',
        quality: qualityObj.key,
        caption: cap,
        mediaUrl: finalUrl,
        rawMediaUrl: rawUrl,
        filter: isVid ? snap.filter : 'none',
        music: snap.music,
        overlays: overlaysData,
        emoji: isVid ? '🎬' : '📸',
        likes: 0, likedBy: [], comments: 0, shares: 0, saves: 0, views: 1,
        createdAt: now
      });

      updateUploadProgressPill(100, `✅ Posted (${qualityObj.key})!`, true, false);
      showToast(`🎉 Post Published (${qualityObj.key})!`);
    } catch (err) {
      updateUploadProgressPill(100, '❌ Upload failed', false, true);
      showToast('⚠️ Upload Error: ' + (err.message || err));
    }
  };
})();
/* ================= STEP 6: STORY VIEWS REAL-TIME FIX + CLEAN CHAT '+' MEDIA MENU ================= */
(() => {
  let _s6ActiveStory = null;
  let _s6StoryUnsub = null;
  let _s6DrawerTab = 'viewers';
  const _s6ProfCache = {};

  function findStoryS6(docId) {
    return (window._allCloudStories || []).find(x => x.docId === docId) ||
      (state.myStories || []).find(x => x.docId === docId) || null;
  }

  function renderDrawerRows(sObj) {
    const isLikes = _s6DrawerTab === 'reactions';
    const viewers = Array.isArray(sObj?.viewers) ? sObj.viewers : [];
    const likedBy = Array.isArray(sObj?.likedBy) ? sObj.likedBy : [];

    const title = document.getElementById('story-drawer-title');
    if (title) title.textContent = `👁️ Story Views (${viewers.length})`;
    const tView = document.getElementById('tab-viewers');
    if (tView) {
      tView.textContent = `Viewers (${viewers.length})`;
      tView.classList.toggle('active', !isLikes);
    }
    const tReact = document.getElementById('tab-reactions');
    if (tReact) {
      tReact.textContent = `Likes (${likedBy.length})`;
      tReact.classList.toggle('active', isLikes);
    }

    const listBox = document.getElementById('story-viewers-list');
    if (!listBox) return;

    if (!isLikes) {
      if (!viewers.length) {
        listBox.innerHTML = '<div style="text-align:center;padding:24px;color:#c4b5fd;font-size:12px;">Abhi kisi ne aapki story nahi dekhi hai.</div>';
        return;
      }
      listBox.innerHTML = viewers.slice().reverse().map(v => {
        const local = (state.usersList || []).find(u => u.id === v.uid) || _s6ProfCache[v.uid] || {};
        const dp = v.dpUrl || local.dpUrl || '';
        const handle = v.handle || local.handle || v.name || 'User';
        const tm = v.at ? new Date(v.at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '';
        const avHtml = dp
          ? `<img src="${esc(dp)}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;" onerror="this.style.display='none';this.nextElementSibling.style.display='flex';" /><span style="display:none;width:100%;height:100%;align-items:center;justify-content:center;">👤</span>`
          : `<span>👤</span>`;
        return `
          <div class="viewer-row">
            <div style="display:flex;gap:10px;align-items:center;cursor:pointer;" onclick="closeViewsDrawer();closeStoryScreen();openUserPublicProfile('${esc(v.uid)}')">
              <div class="mini-avatar" style="overflow:hidden;padding:0;">${avHtml}</div>
              <div>
                <b>${esc(handle)}</b>
                <div style="font-size:11px;color:#c4b5fd;">Viewed ${tm}</div>
              </div>
            </div>
          </div>`;
      }).join('');
    } else {
      if (!likedBy.length) {
        listBox.innerHTML = '<div style="text-align:center;padding:24px;color:#c4b5fd;font-size:12px;">Abhi kisi ne story like nahi ki hai.</div>';
        return;
      }
      listBox.innerHTML = likedBy.slice().reverse().map(uid => {
        const vMatch = viewers.find(v => v.uid === uid) || {};
        const local = (state.usersList || []).find(u => u.id === uid) || _s6ProfCache[uid] || {};
        const dp = vMatch.dpUrl || local.dpUrl || '';
        const handle = vMatch.handle || local.handle || vMatch.name || local.name || 'User';
        const avHtml = dp
          ? `<img src="${esc(dp)}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;" onerror="this.style.display='none';this.nextElementSibling.style.display='flex';" /><span style="display:none;width:100%;height:100%;align-items:center;justify-content:center;">👤</span>`
          : `<span>👤</span>`;
        return `
          <div class="viewer-row">
            <div style="display:flex;gap:10px;align-items:center;cursor:pointer;" onclick="closeViewsDrawer();closeStoryScreen();openUserPublicProfile('${esc(uid)}')">
              <div class="mini-avatar" style="overflow:hidden;padding:0;">${avHtml}</div>
              <div>
                <b>${esc(handle)}</b>
                <div style="font-size:11px;color:#f472b6;">❤️ Liked your story</div>
              </div>
            </div>
          </div>`;
      }).join('');
    }
  }

  async function ensureRecordStoryViewS6(s) {
    const myUid = auth.currentUser ? auth.currentUser.uid : '';
    if (!myUid || !s || !s.docId || s.uid === myUid) return;
    const viewers = Array.isArray(s.viewers) ? s.viewers : [];
    if (viewers.some(v => v.uid === myUid)) return;

    const rawDp = state.profile.dpUrl || auth.currentUser?.photoURL || '';
    const entry = {
      uid: myUid,
      name: state.profile.name || 'User',
      handle: state.profile.handle || '@TikkiUser',
      dpUrl: rawDp.length < 35000 ? rawDp : '',
      at: Date.now()
    };
    try {
      await updateDoc(doc(db, 'stories', s.docId), { viewers: arrayUnion(entry) });
    } catch (err) {
      // Fallback agar field array initialize na ho
      try {
        const snap = await getDoc(doc(db, 'stories', s.docId));
        if (snap && snap.exists()) {
          const cur = Array.isArray(snap.data().viewers) ? [...snap.data().viewers] : [];
          if (!cur.some(v => v.uid === myUid)) {
            cur.push(entry);
            await updateDoc(doc(db, 'stories', s.docId), { viewers: cur });
          }
        }
      } catch (e2) {
        console.log('Story view write error:', err, e2);
      }
    }
  }

  function startOwnStoryLiveSync(s) {
    if (_s6StoryUnsub) { try { _s6StoryUnsub(); } catch {} _s6StoryUnsub = null; }
    if (!s || !s.docId) return;
    _s6StoryUnsub = onSnapshot(doc(db, 'stories', s.docId), snap => {
      if (!snap.exists()) return;
      const fresh = { ...snap.data(), docId: snap.id };
      _s6ActiveStory = fresh;
      const viewCnt = Array.isArray(fresh.viewers) ? fresh.viewers.length : 0;
      const btn = document.querySelector('#story-bottom-bar button[onclick="openViewsDrawer()"]');
      if (btn) btn.textContent = `👁️ ${viewCnt} View${viewCnt === 1 ? '' : 's'}`;
      if (document.getElementById('story-views-drawer')?.classList.contains('active')) {
        renderDrawerRows(fresh);
      }
    });
  }

  const _origShowMyStoryS6 = window.showMyStoryAt;
  window.showMyStoryAt = function (idx) {
    const list = state.myStories || [];
    const s = list[idx];
    if (s) {
      _s6ActiveStory = s.docId ? (findStoryS6(s.docId) || s) : s;
      startOwnStoryLiveSync(_s6ActiveStory);
    }
    return _origShowMyStoryS6 ? _origShowMyStoryS6(idx) : undefined;
  };

  const _origShowOtherStoryS6 = window.showOtherStoryAt;
  window.showOtherStoryAt = function (idx) {
    if (_s6StoryUnsub) { try { _s6StoryUnsub(); } catch {} _s6StoryUnsub = null; }
    const list = window._viewingOtherStories || [];
    const s = list[idx];
    if (s) {
      _s6ActiveStory = s;
      ensureRecordStoryViewS6(s);
    }
    return _origShowOtherStoryS6 ? _origShowOtherStoryS6(idx) : undefined;
  };

  const _origCloseStoryS6 = window.closeStoryScreen;
  window.closeStoryScreen = function () {
    if (_s6StoryUnsub) { try { _s6StoryUnsub(); } catch {} _s6StoryUnsub = null; }
    _s6ActiveStory = null;
    return _origCloseStoryS6 ? _origCloseStoryS6() : undefined;
  };

  window.switchStoryTab = function (t) {
    _s6DrawerTab = t === 'reactions' ? 'reactions' : 'viewers';
    if (_s6ActiveStory) renderDrawerRows(_s6ActiveStory);
  };

  window.openViewsDrawer = async function () {
    const myUid = auth.currentUser ? auth.currentUser.uid : '';
    const s = _s6ActiveStory;
    if (!s || !myUid || s.uid !== myUid) {
      showToast('🚫 Story Views sirf Story Owner dekh sakta hai!');
      return;
    }
    _s6DrawerTab = 'viewers';
    document.getElementById('story-views-drawer')?.classList.add('active');
    renderDrawerRows(s);

    if (s.docId) {
      try {
        const snap = await getDoc(doc(db, 'stories', s.docId));
        if (snap && snap.exists()) {
          _s6ActiveStory = { ...snap.data(), docId: snap.id };
          const missingUids = [];
          (_s6ActiveStory.viewers || []).forEach(v => { if (v.uid && !v.dpUrl && !_s6ProfCache[v.uid]) missingUids.push(v.uid); });
          (_s6ActiveStory.likedBy || []).forEach(uid => { if (uid && !_s6ProfCache[uid]) missingUids.push(uid); });
          await Promise.all([...new Set(missingUids)].slice(0, 20).map(async uid => {
            const ps = await getDoc(doc(db, 'publicProfiles', uid)).catch(() => null);
            if (ps && ps.exists()) _s6ProfCache[uid] = ps.data();
          }));
          renderDrawerRows(_s6ActiveStory);
        }
      } catch {}
    }
  };

  /* ---------- 2. CLEAN CHAT INPUT: REMOVE EMOJI/GIFT BAR & ADD '+' PHOTO/VIDEO POPUP ---------- */
  window.toggleDmPlusMenu = function (e) {
    if (e) e.stopPropagation();
    const menu = document.getElementById('dm-plus-menu');
    if (menu) menu.style.display = menu.style.display === 'flex' ? 'none' : 'flex';
  };

  const _origRenderChatS6 = window.renderChatModal;
  window.renderChatModal = function () {
    const res = _origRenderChatS6 ? _origRenderChatS6() : undefined;
    const ov = document.getElementById('overlay-dm-chat');
    if (!ov) return res;

    // Purani Photo/Video/Emoji/Gift wali line hatayein
    const oldBar = ov.querySelector('#dm-pro-tools');
    if (oldBar) oldBar.remove();

    const inpRow = ov.querySelector('.live-input-row');
    const msgInp = ov.querySelector('#dm-msg-input');
    if (inpRow && msgInp && !ov.querySelector('#dm-plus-btn')) {
      const parentWrap = inpRow.parentElement;
      if (parentWrap) parentWrap.style.position = 'relative';

      const menu = document.createElement('div');
      menu.id = 'dm-plus-menu';
      menu.style.cssText = 'display:none;position:absolute;bottom:62px;left:12px;z-index:20;background:rgba(20,7,43,0.97);border:1.5px solid #a855f7;border-radius:16px;padding:8px;gap:10px;box-shadow:0 8px 24px rgba(0,0,0,0.75);backdrop-filter:blur(8px);';
      menu.innerHTML = `
        <label style="display:flex;flex-direction:column;align-items:center;gap:4px;padding:8px 12px;border-radius:12px;background:#1e0a42;border:1px solid rgba(168,85,247,0.4);cursor:pointer;" onclick="event.stopPropagation()">
          <span style="font-size:20px;">📷</span>
          <span style="font-size:10.5px;font-weight:800;color:#f3e8ff;">Photo</span>
          <input type="file" accept="image/*" style="display:none;" onchange="document.getElementById('dm-plus-menu').style.display='none';sendChatMedia(event,'photo')" />
        </label>
        <label style="display:flex;flex-direction:column;align-items:center;gap:4px;padding:8px 12px;border-radius:12px;background:#1e0a42;border:1px solid rgba(168,85,247,0.4);cursor:pointer;" onclick="event.stopPropagation()">
          <span style="font-size:20px;">🎥</span>
          <span style="font-size:10.5px;font-weight:800;color:#f3e8ff;">Video</span>
          <input type="file" accept="video/*" style="display:none;" onchange="document.getElementById('dm-plus-menu').style.display='none';sendChatMedia(event,'video')" />
        </label>`;
      parentWrap?.appendChild(menu);

      const plusBtn = document.createElement('button');
      plusBtn.id = 'dm-plus-btn';
      plusBtn.type = 'button';
      plusBtn.className = 'icon-btn';
      plusBtn.style.cssText = 'width:38px;height:38px;font-size:20px;font-weight:900;background:linear-gradient(135deg,#9333ea,#7e22ce);border:1px solid rgba(250,204,21,0.55);flex-shrink:0;';
      plusBtn.textContent = '+';
      plusBtn.onclick = e => window.toggleDmPlusMenu(e);
      inpRow.insertBefore(plusBtn, msgInp);

      if (!ov.dataset.plusCloseBound) {
        ov.dataset.plusCloseBound = '1';
        ov.addEventListener('click', ev => {
          if (!ev.target.closest('#dm-plus-menu') && !ev.target.closest('#dm-plus-btn')) {
            const m = document.getElementById('dm-plus-menu');
            if (m) m.style.display = 'none';
          }
        });
      }
    }
    return res;
  };
})();
/* ================= STEP 7: 13 COIN PACKS + BUY NOW -> PHONEPE / GPAY / PAYTM / UPI PAYMENT FLOW ================= */
(() => {
  const COIN_PACKS_13 = [
    { price: 10,   coins: 100,    tag: '' },
    { price: 49,   coins: 500,    tag: 'HOT' },
    { price: 99,   coins: 1050,   tag: '' },
    { price: 399,  coins: 4350,   tag: '' },
    { price: 599,  coins: 6590,   tag: '' },
    { price: 799,  coins: 9190,   tag: '' },
    { price: 999,  coins: 11990,  tag: '' },
    { price: 1199, coins: 14990,  tag: '' },
    { price: 1499, coins: 19490,  tag: '' },
    { price: 1999, coins: 26990,  tag: '' },
    { price: 2999, coins: 41990,  tag: '' },
    { price: 5999, coins: 86990,  tag: 'BEST' },
    { price: 9999, coins: 149990, tag: 'MEGA' }
  ];

  function setupBuyCoinsGrid13() {
    const buyPanel = document.getElementById('wallet-buy-panel');
    if (!buyPanel) return;

    const packGrid = buyPanel.querySelector('.pack-grid');
    if (packGrid) {
      packGrid.innerHTML = COIN_PACKS_13.map((p, idx) => {
        const isSel = state.selectedPack ? (state.selectedPack.coins === p.coins && state.selectedPack.price === p.price) : (idx === 1);
        const badge = p.tag ? `<span style="color:#4ade80;font-size:10px;font-weight:800;margin-left:3px;">${p.tag}</span>` : '';
        return `
          <div class="pack-card ${isSel ? 'selected' : ''}" onclick="selectPack(this, ${p.coins}, ${p.price})">
            <div style="font-size:17px;font-weight:800;color:var(--gold);">🪙 ${p.coins.toLocaleString('en-IN')}</div>
            <div style="font-size:13px;font-weight:700;margin-top:2px;">₹${p.price.toLocaleString('en-IN')}${badge}</div>
          </div>`;
      }).join('');
    }

    // Main screen se purani inline UPI app list chhupayein (ab Buy Now par khulegi)
    const upiGrid = buyPanel.querySelector('.upi-brand-grid');
    if (upiGrid) {
      upiGrid.style.display = 'none';
      if (upiGrid.previousElementSibling) upiGrid.previousElementSibling.style.display = 'none';
    }

    const buyBtn = document.getElementById('buy-upi-btn');
    if (buyBtn) {
      const sel = state.selectedPack || COIN_PACKS_13[1];
      buyBtn.textContent = `🛒 Buy Now • 🪙 ${Number(sel.coins).toLocaleString('en-IN')} (₹${Number(sel.price).toLocaleString('en-IN')})`;
      buyBtn.onclick = () => window.openWalletBuyNowPaymentModal();
    }
  }

  window.selectPack = function (el, c, p) {
    document.querySelectorAll('#wallet-buy-panel .pack-card').forEach(x => x.classList.remove('selected'));
    if (el) el.classList.add('selected');
    state.selectedPack = { coins: c, price: p };
    const buyBtn = document.getElementById('buy-upi-btn');
    if (buyBtn) {
      buyBtn.textContent = `🛒 Buy Now • 🪙 ${Number(c).toLocaleString('en-IN')} (₹${Number(p).toLocaleString('en-IN')})`;
    }
  };

  window.openWalletBuyNowPaymentModal = function () {
    const pack = state.selectedPack || { coins: 500, price: 49 };
    document.getElementById('modal-backdrop').style.zIndex = '96';
    document.getElementById('modal-content').innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
        <div>
          <div style="font-size:16px;font-weight:900;color:#fff;">💳 Select UPI Payment App</div>
          <div style="font-size:12px;color:var(--gold);font-weight:800;">🪙 ${Number(pack.coins).toLocaleString('en-IN')} Coins • ₹${Number(pack.price).toLocaleString('en-IN')}</div>
        </div>
        <button class="icon-btn" onclick="closeModal()">✕</button>
      </div>

      <div class="upi-brand-grid" style="margin-top:8px;">
        <div class="upi-brand-card" style="padding:12px;" onclick="payWithUpiApp('PhonePe')">
          <svg width="34" height="34" viewBox="0 0 40 40">
            <circle cx="20" cy="20" r="19" fill="#5f259f"/>
            <text x="20" y="27" text-anchor="middle" font-size="22" font-weight="900" fill="#ffffff">पे</text>
          </svg>
          <div><div class="upi-brand-name">PhonePe</div><div class="upi-brand-sub">Open PhonePe App</div></div>
        </div>

        <div class="upi-brand-card" style="padding:12px;" onclick="payWithUpiApp('Google Pay')">
          <div style="width:34px;height:34px;border-radius:50%;background:#fff;display:flex;align-items:center;justify-content:center;flex-shrink:0;">
            <svg width="22" height="22" viewBox="0 0 24 24"><path fill="#EA4335" d="M12 5c1.6 0 3 .6 4.1 1.6l3.1-3.1C17.3 1.7 14.8 1 12 1 7.4 1 3.5 3.6 1.6 7.4l3.7 2.8C6.2 7.2 8.9 5 12 5z"/><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5c-.3 1.5-1.1 2.8-2.4 3.6l3.7 2.9c2.2-2 3.7-5 3.7-8.7z"/><path fill="#FBBC05" d="M5.3 14.8c-.2-.8-.4-1.6-.4-2.5s.1-1.7.4-2.5L1.6 7C.6 9 0 11.2 0 13.5s.6 4.5 1.6 6.5l3.7-2.9z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-3l-3.7-2.9c-1.1.7-2.5 1.2-4.3 1.2-3.1 0-5.8-2.1-6.7-5l-3.7 2.9C3.5 21.4 7.4 24 12 24z"/></svg>
          </div>
          <div><div class="upi-brand-name">Google Pay</div><div class="upi-brand-sub">Open GPay App</div></div>
        </div>

        <div class="upi-brand-card" style="padding:12px;" onclick="payWithUpiApp('Paytm')">
          <div style="width:34px;height:34px;border-radius:8px;background:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:2px;flex-shrink:0;">
            <span style="font-size:9px;font-weight:900;color:#002970;line-height:1;">pay</span>
            <span style="font-size:9px;font-weight:900;color:#00baf2;line-height:1;">tm</span>
          </div>
          <div><div class="upi-brand-name">Paytm</div><div class="upi-brand-sub">Open Paytm App</div></div>
        </div>

        <div class="upi-brand-card" style="padding:12px;" onclick="payWithUpiApp('UPI')">
          <div style="width:34px;height:34px;border-radius:8px;background:#fff;display:flex;align-items:center;justify-content:center;flex-shrink:0;">
            <svg width="24" height="20" viewBox="0 0 24 20"><polygon points="3,2 13,10 3,18" fill="#f37021"/><polygon points="9,2 19,10 9,18" fill="#008c45"/></svg>
          </div>
          <div><div class="upi-brand-name">Any UPI</div><div class="upi-brand-sub">BHIM / UPI App</div></div>
        </div>
      </div>
      <div style="font-size:11px;color:#c4b5fd;text-align:center;">🔒 Kisi bhi app par click karein — payment app khulega aur payment ke turant baad Coins add ho jayenge</div>`;
    document.getElementById('modal-backdrop').classList.add('active');
  };

  window.payWithUpiApp = async function (appName) {
    state.upiApp = appName || 'UPI';
    closeModal();
    if (typeof window.Razorpay === 'undefined') {
      showToast('⚠️ Payment system load ho raha hai, 2 sec baad try karein');
      return;
    }

    const pack = state.selectedPack || { coins: 500, price: 49 };
    const buyBtn = document.getElementById('buy-upi-btn');
    const origText = buyBtn ? buyBtn.textContent : '';
    if (buyBtn) { buyBtn.disabled = true; buyBtn.textContent = `⏳ Opening ${appName}...`; }
    showToast(`⏳ Opening ${appName} UPI...`);

    try {
      const orderRes = await fetch('/api/create-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ coins: pack.coins, price: pack.price })
      });
      const data = await orderRes.json();
      if (!orderRes.ok || !data.orderId || !data.keyId) {
        throw new Error(data.error || 'Order create failed');
      }

      const options = {
        key: data.keyId,
        amount: data.amount,
        currency: data.currency || 'INR',
        name: 'Tikki Nova',
        description: `${data.coins || pack.coins} Nova Coins`,
        order_id: data.orderId,
        prefill: {
          name: state.profile.name || 'Tikki User',
          method: 'upi'
        },
        config: {
          display: {
            blocks: {
              upi_apps: {
                name: `Pay ₹${pack.price} via ${appName}`,
                instruments: [{ method: 'upi', flows: ['intent', 'qr', 'collect'] }]
              }
            },
            sequence: ['block.upi_apps'],
            preferences: { show_default_blocks: false }
          }
        },
        theme: { color: '#9333ea' },
        handler: async function (response) {
          try {
            showToast('⏳ Verifying payment...');
            const vRes = await fetch('/api/verify-payment', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature
              })
            });
            const vData = await vRes.json();
            if (!vRes.ok || !vData.success) {
              throw new Error(vData.error || 'Signature verification failed');
            }
            const addedCoins = Number(data.coins || pack.coins);
            const paidInr = Number(data.amount ? data.amount / 100 : pack.price);
            state.coins += addedCoins;
            updateAllCoinsUI();
            if (window.saveUserWalletToCloud) window.saveUserWalletToCloud();
            if (window.saveCoinPurchaseToCloud) window.saveCoinPurchaseToCloud(addedCoins, paidInr, response.razorpay_payment_id);
            showToast(`✅ Payment Verified! +${addedCoins.toLocaleString('en-IN')} Coins Added`);
          } catch (vErr) {
            alert('Verify Error: ' + (vErr.message || vErr));
          }
        },
        modal: {
          ondismiss: function () {
            if (buyBtn) { buyBtn.disabled = false; buyBtn.textContent = origText; }
          }
        }
      };

      const rzp = new window.Razorpay(options);
      rzp.on('payment.failed', function (resp) {
        alert('Payment Failed: ' + ((resp.error && resp.error.description) || 'Try again'));
      });
      rzp.open();
    } catch (err) {
      alert('Payment Error: ' + (err.message || err));
    } finally {
      if (buyBtn) { buyBtn.disabled = false; buyBtn.textContent = origText; }
    }
  };

  setupBuyCoinsGrid13();
})();
/* ================= STEP 8: HYBRID WITHDRAWAL (OPTION A FULL DETAILS + OPTION B AUTO RAZORPAYX) ================= */
(() => {
  function readCurrentPayoutInputs() {
    const method = state.withdrawMethod === 'bank' ? 'bank' : 'upi';
    if (method === 'upi') {
      return {
        method: 'upi',
        upiId: (document.getElementById('wd-upi-id')?.value || '').trim()
      };
    }
    let bank = document.getElementById('wd-bank-name')?.value || '';
    if (bank === 'OTHER') bank = (document.getElementById('wd-bank-other')?.value || '').trim();
    return {
      method: 'bank',
      bankName: bank,
      accName: (document.getElementById('wd-acc-name')?.value || '').trim(),
      accNumber: (document.getElementById('wd-acc-no')?.value || '').trim(),
      ifsc: (document.getElementById('wd-ifsc')?.value || '').trim().toUpperCase()
    };
  }

  const _origReqSavePayout = window.requestSavePayoutOtp;
  window.requestSavePayoutOtp = function (...args) {
    state.kyc.pendingDetails = readCurrentPayoutInputs();
    return _origReqSavePayout ? _origReqSavePayout.apply(this, args) : undefined;
  };

  const _origConfSavePayout = window.confirmSavePayoutOtp;
  window.confirmSavePayoutOtp = async function (...args) {
    const res = _origConfSavePayout ? await _origConfSavePayout.apply(this, args) : undefined;
    if (state.kyc.payoutSaved && state.kyc.pendingDetails) {
      state.kyc.payoutDetails = state.kyc.pendingDetails;
      try { localStorage.setItem('tn_payout_details_' + (auth.currentUser?.uid || ''), JSON.stringify(state.kyc.payoutDetails)); } catch {}
      if (auth.currentUser) {
        updateDoc(doc(db, 'users', auth.currentUser.uid), {
          'kyc.payoutDetails': state.kyc.payoutDetails
        }).catch(() => {});
      }
    }
    return res;
  };

  function getSavedPayoutDetails(uid) {
    if (state.kyc.payoutDetails) return state.kyc.payoutDetails;
    try {
      const raw = JSON.parse(localStorage.getItem('tn_payout_details_' + uid) || 'null');
      if (raw) { state.kyc.payoutDetails = raw; return raw; }
    } catch {}
    return null;
  }

  window.processWithdraw = async function () {
    const u = auth.currentUser;
    if (!u) { showToast('⚠️ Pehle Login karein!'); return; }
    if (!state.kyc.verified || !state.kyc.payoutSaved) {
      showToast('⚠️ Pehle KYC aur Bank/UPI verify karein!');
      return;
    }

    const dAmt = parseInt(document.getElementById('wd-diamonds-amt')?.value || '0', 10);
    if (isNaN(dAmt) || dAmt < 500) {
      showToast('⚠️ Minimum 500 Diamonds se withdrawal shuru hota hai!');
      return;
    }
    if (dAmt > state.diamonds) {
      showToast('⚠️ Diamonds kam hain! Pehle Coins convert karein');
      return;
    }

    const details = getSavedPayoutDetails(u.uid);
    if (!details || (details.method === 'upi' && !details.upiId) || (details.method === 'bank' && !details.accNumber)) {
      showToast('⚠️ Poora Bank/UPI save karne ke liye ek baar 🔒 Change dabakar verify karein');
      return;
    }

    const rate = typeof DIAMOND_RATE_INR !== 'undefined' ? DIAMOND_RATE_INR : 1.5;
    const inr = dAmt * rate;
    const wdBtn = document.querySelector('#withdraw-action-area .primary-btn');
    const origBtnTxt = wdBtn ? wdBtn.textContent : '💸 Withdraw Diamonds Now';
    if (wdBtn) { wdBtn.disabled = true; wdBtn.textContent = '⏳ Processing Payout...'; }

    try {
      let mode = 'manual';
      let status = 'pending';
      let payoutId = '';
      let autoNote = '';

      // Option B: Backend Auto Payout (/api/payout) try karein
      try {
        const idToken = await u.getIdToken();
        const apiRes = await fetch('/api/payout', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer ' + idToken
          },
          body: JSON.stringify({
            diamonds: dAmt,
            payoutLabel: state.kyc.payoutLabel,
            payoutDetails: details,
            kyc: { name: state.kyc.name, pan: state.kyc.pan, mobile: state.kyc.mobile }
          })
        });
        if (apiRes.ok) {
          const resData = await apiRes.json();
          if (resData.mode === 'auto') {
            mode = 'auto';
            status = resData.status || 'processing';
            payoutId = resData.payoutId || '';
          } else {
            autoNote = resData.note || '';
          }
        }
      } catch {}

      // Local balance update + Option A Firestore Record (Full Bank/UPI details ke saath)
      state.diamonds -= dAmt;
      updateAllCoinsUI();
      if (mode === 'manual' && window.saveUserWalletToCloud) {
        await window.saveUserWalletToCloud();
      }

      await addDoc(collection(db, 'withdrawals'), {
        uid: u.uid,
        handle: state.profile.handle || '@User',
        diamonds: dAmt,
        inrAmount: inr,
        payoutLabel: state.kyc.payoutLabel,
        payoutDetails: details,
        kycName: state.kyc.name || '',
        kycPan: state.kyc.pan || '',
        kycMobile: state.kyc.mobile || '',
        mode,
        status,
        payoutId,
        note: autoNote,
        createdAt: Date.now()
      });

      const histBox = document.getElementById('wd-history');
      if (histBox) {
        const tag = status === 'paid' ? 'Paid ✓' : (status === 'processing' ? 'Auto Processing ⚡' : 'Pending ⏳');
        const col = status === 'paid' || status === 'processing' ? '#4ade80' : '#fde047';
        histBox.innerHTML += `<div style="display:flex;justify-content:space-between;font-size:12px;color:#d8b4fe;margin-top:6px;"><span>${esc(state.kyc.payoutLabel)}</span><span style="color:${col};font-weight:700;">${dAmt} 💎 (₹${formatInr(inr)}) • ${tag}</span></div>`;
      }

      showToast(mode === 'auto'
        ? `⚡ ₹${formatInr(inr)} Auto Payout shuru ho gaya!`
        : `💸 ₹${formatInr(inr)} Withdrawal Request Saved! (Admin Payout Pending)`
      );
    } catch (err) {
      alert('Withdraw Error: ' + (err.message || err));
    } finally {
      if (wdBtn) { wdBtn.disabled = false; wdBtn.textContent = origBtnTxt; }
    }
  };
})();