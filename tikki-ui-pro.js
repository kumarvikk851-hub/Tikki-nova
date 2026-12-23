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
  if (!uid) return false;
  const u = (state.usersList || []).find(x => x.id === uid);
  if (u) return !!u.youFollow;
  return !!(window._myFollowsSet && window._myFollowsSet.has(uid));
}

function getLiveDpForPost(p) {
  if (!p) return '';
  const pub = (window._publicProfilesMap && p.uid) ? window._publicProfilesMap[p.uid] : null;
  if (pub && pub.dpUrl) return pub.dpUrl;
  const u = (state.usersList || []).find(x => x.id === p.uid);
  if (u && u.dpUrl) return u.dpUrl;
  return p.authorDp || '';
}

function getLiveHandleForPost(p) {
  if (!p) return '@Creator';
  const pub = (window._publicProfilesMap && p.uid) ? window._publicProfilesMap[p.uid] : null;
  return (pub && pub.handle) || p.authorHandle || p.authorName || '@Creator';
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
  const following = isFollowingUid(p.uid);
  const liveRoom = getLiveRoomForUid(p.uid);
  const dpUrl = getLiveDpForPost(p);
  const handleTxt = getLiveHandleForPost(p);
  const bottomPos = '24px';

  return `
    <div class="full-post-slide" id="${isFullscreenOverlay ? 'hfs-' : 'rfs-'}${p.id}" data-pid="${p.id}" data-docid="${esc(p.docId || '')}" data-uid="${esc(p.uid || '')}" style="scroll-snap-stop:always;">
      ${media}
      ${renderOverlaysHtml(p.overlays)}
      <div style="position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,0.32) 0%,transparent 22%,transparent 58%,rgba(0,0,0,0.84) 100%);pointer-events:none;z-index:2;"></div>

      <div class="reels-right-rail" style="bottom:${bottomPos};z-index:8;">
        <div class="reels-avatar-live-wrap" onclick="event.stopPropagation();if(getLiveRoomForUid('${esc(p.uid)}')){window.watchAgoraLive('${esc(p.uid)}');}else{openUserPublicProfile('${esc(p.uid)}');}">
          <div class="reels-avatar-circle ${liveRoom ? 'live-dp-ring' : ''}" style="${dpUrl ? `background-image:url('${dpUrl}');background-size:cover;background-position:center;` : ''}">${dpUrl ? '' : '👤'}</div>
          <span class="reels-live-tag" style="display:${liveRoom ? 'inline-block' : 'none'};">LIVE</span>
        </div>

        <button class="reels-action" onclick="event.stopPropagation();window.toggleCloudPostLike('${esc(key)}')"><span style="font-size:24px;">${liked ? '❤️' : '🤍'}</span><span>${esc(p.likes ?? 0)}</span></button>
        <button class="reels-action" onclick="event.stopPropagation();window.openCloudPostComments('${esc(key)}')"><span style="font-size:23px;">💬</span><span>${esc(p.comments ?? 0)}</span></button>
        <button class="reels-action" onclick="event.stopPropagation();window.openCloudPostShare('${esc(key)}')"><span style="font-size:23px;">↗️</span><span>${esc(p.shares ?? 0)}</span></button>
        <button class="reels-action" data-save-key="${esc(key)}" onclick="event.stopPropagation();window.toggleSaveCloudPost('${esc(key)}')"><span class="save-ic" style="font-size:23px;">${isSaved ? '🔖' : '📑'}</span><span class="save-lbl" style="color:${isSaved ? 'var(--gold)' : '#fff'};">${isSaved ? 'Saved' : 'Save'}</span></button>
        <button class="reels-action" onclick="event.stopPropagation();window.openVideoGiftModal({uid:'${esc(p.uid)}',name:'${esc(p.authorName || 'Creator')}',handle:'${esc(handleTxt)}',dp:'${esc(dpUrl)}'})"><span style="font-size:23px;">🎁</span><span style="color:var(--gold);">Gift</span></button>
        ${p.type !== 'photo' ? `<button class="reels-action" onclick="event.stopPropagation();const v=this.closest('.full-post-slide').querySelector('video');if(v){v.muted=!v.muted;showToast(v.muted?'🔇 Sound Muted':'🔊 Sound On');}"><span style="font-size:21px;">🎵</span><span>Sound</span></button>` : ''}
        <button class="reels-action" onclick="event.stopPropagation();window.openPostThreeDotMenu('${esc(key)}',true)"><span style="font-size:21px;">⋮</span><span>More</span></button>
        <div class="vinyl-disc" onclick="event.stopPropagation();showToast('🎵 ${esc(p.music || 'Original Sound - Tikki Nova')}')"></div>
      </div>

      <div class="reels-bottom-info" style="bottom:${bottomPos};z-index:8;">
        <div class="reels-creator-inline">
          <div class="mini-avatar" style="width:34px;height:34px;cursor:pointer;${dpUrl ? `background-image:url('${dpUrl}');background-size:cover;background-position:center;` : ''}" onclick="event.stopPropagation();openUserPublicProfile('${esc(p.uid)}')">${dpUrl ? '' : '👤'}</div>
          <span style="font-size:15px;font-weight:800;cursor:pointer;" onclick="event.stopPropagation();openUserPublicProfile('${esc(p.uid)}')">${esc(handleTxt)}</span>
          <span style="background:#38bdf8;color:#fff;border-radius:50%;width:16px;height:16px;font-size:10px;display:inline-flex;align-items:center;justify-content:center;font-weight:900;">✓</span>
          <button class="reels-follow-outline ${following ? 'following' : ''}" data-follow-uid="${esc(p.uid || '')}" style="background:${following ? 'rgba(255,255,255,0.2)' : 'linear-gradient(90deg,#9333ea,#7e22ce)'};border-color:${following ? 'var(--gold)' : 'rgba(255,255,255,0.45)'};border-radius:14px;padding:4px 12px;" onclick="event.stopPropagation();window.handleInlineFollowTap('${esc(p.uid || '')}')">${following ? 'Following ✓' : '+ Follow'}</button>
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
  const myUid = auth.currentUser ? auth.currentUser.uid : '';
  if (!targetUid) return;
  if (targetUid === myUid) {
    showToast('✨ Yeh aapki apni ID hai!');
    return;
  }
  if (typeof window.toggleUserFollow === 'function') {
    await window.toggleUserFollow(targetUid);
  }
  const following = isFollowingUid(targetUid);
  document.querySelectorAll(`[data-follow-uid="${targetUid}"]`).forEach(btn => {
    btn.textContent = following ? 'Following ✓' : '+ Follow';
    btn.classList.toggle('following', following);
    if (btn.classList.contains('reels-follow-outline')) {
      btn.style.background = following ? 'rgba(255,255,255,0.2)' : 'linear-gradient(90deg,#9333ea,#7e22ce)';
      btn.style.borderColor = following ? 'var(--gold)' : 'rgba(255,255,255,0.45)';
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
  if (homeScreen) {
    if (staticCard) staticCard.style.display = 'none';
    let homeFeed = document.getElementById('home-cloud-feed');
    if (!homeFeed) {
      homeFeed = document.createElement('div');
      homeFeed.id = 'home-cloud-feed';
      homeScreen.appendChild(homeFeed);
    }
    homeFeed.innerHTML = posts.map((p, idx) => {
      const key = p.docId || String(p.id);
      const flt = p.filter || 'none';
      const liked = Array.isArray(p.likedBy) && myUid && p.likedBy.includes(myUid);
      const isSaved = savedIds.includes(key);
      const following = isFollowingUid(p.uid);
      const liveRoom = getLiveRoomForUid(p.uid);
      const dpUrl = getLiveDpForPost(p);
      const handleTxt = getLiveHandleForPost(p);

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
            <button class="rail-btn" onclick="event.stopPropagation();openVideoGiftModal({uid:'${esc(p.uid)}',name:'${esc(p.authorName || 'Creator')}',handle:'${esc(handleTxt)}',dp:'${esc(dpUrl)}'})"><div class="rail-icon" style="border-color:rgba(250,204,21,0.65);background:rgba(147,51,234,0.45);">🎁</div><span class="rail-label" style="color:var(--gold);">Gift</span></button>
            <button class="rail-btn" data-save-key="${esc(key)}" onclick="event.stopPropagation();toggleSaveCloudPost('${esc(key)}')"><div class="rail-icon save-ic">${isSaved ? '🔖' : '📑'}</div><span class="rail-label save-lbl" style="color:${isSaved ? 'var(--gold)' : '#fff'};">${isSaved ? 'Saved' : 'Save'}</span></button>
          </div>
          <div class="feed-bottom-info" style="z-index:8;">
            <div class="creator-row">
              <div style="position:relative;cursor:pointer;" onclick="event.stopPropagation();if(getLiveRoomForUid('${esc(p.uid)}')){window.watchAgoraLive('${esc(p.uid)}');}else{openUserPublicProfile('${esc(p.uid)}');}">
                <div class="mini-avatar ${liveRoom ? 'live-dp-ring' : ''}" style="${dpUrl ? `background-image:url('${dpUrl}');background-size:cover;background-position:center;` : ''}">${dpUrl ? '' : '👤'}</div>
                <span class="home-dp-live-tag" style="display:${liveRoom ? 'inline-block' : 'none'};position:absolute;bottom:-5px;left:50%;transform:translateX(-50%);background:#ef4444;color:#fff;font-size:7.5px;font-weight:900;padding:0 4px;border-radius:5px;border:1px solid #fff;">LIVE</span>
              </div>
              <span class="handle" style="cursor:pointer;" onclick="event.stopPropagation();openUserPublicProfile('${esc(p.uid)}')">${esc(handleTxt)} <span style="color:#38bdf8;font-size:12px;">✓</span></span>
              <button class="follow-btn ${following ? 'following' : ''}" data-follow-uid="${esc(p.uid || '')}" onclick="event.stopPropagation();window.handleInlineFollowTap('${esc(p.uid || '')}')">${following ? 'Following ✓' : '+ Follow'}</button>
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
    kind, mediaUrl: '', mediaType: '', filter: 'none', arEffect: 'none',
    music: kind === 'story' ? 'Tikki Nova Beat 🎶' : 'Original Sound - Tikki Nova',
    bgIdx: 0, mediaScale: 1, caption: '', captionConfirmed: false, privacy: 'Public',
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
  if (typeof window._stopArLoop === 'function') window._stopArLoop(kind);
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
  const topActionBtn = isReel
    ? `<button class="gold-btn" style="width:auto;padding:7px 16px;font-size:12.5px;border-radius:20px;box-shadow:0 4px 14px rgba(250,204,21,0.35);" onclick="window.edOpenCaptionPage()">Next ➤</button>`
    : `<button class="gold-btn" style="width:auto;padding:7px 14px;font-size:12px;border-radius:20px;box-shadow:0 4px 14px rgba(250,204,21,0.35);" onclick="window.edPublish('story')">Post Story ➤</button>`;

  ov.innerHTML = `
    <div class="ed-stage" style="position:relative;flex:1;width:100%;height:100%;overflow:hidden;background:${_edBgs[0]};touch-action:none;user-select:none;">
      <video class="ed-cam-video" autoplay muted playsinline style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:none;z-index:1;"></video>
      <video class="ed-media-video" autoplay loop playsinline style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:none;z-index:1;"></video>
      <img class="ed-media-img" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:none;z-index:1;" alt="Preview" />
      <canvas class="ed-ar-canvas" style="position:absolute;inset:0;width:100%;height:100%;z-index:3;pointer-events:none;"></canvas>
      <canvas class="ed-draw-canvas" style="position:absolute;inset:0;width:100%;height:100%;z-index:4;pointer-events:none;"></canvas>
      <div class="ed-items-layer" style="position:absolute;inset:0;z-index:6;pointer-events:none;"></div>

      <div class="ed-empty-hint" style="position:absolute;inset:0;z-index:2;display:flex;flex-direction:column;align-items:center;justify-content:center;pointer-events:none;text-align:center;padding:24px;">
        <div style="font-size:56px;margin-bottom:8px;">${isReel ? '🎬' : '✨'}</div>
        <div style="font-size:13.5px;font-weight:800;color:#fde047;">${isReel ? 'Camera se Shoot karein ya Gallery kholein' : 'Photo/Video, Text, Stickers ya Draw add karein'}</div>
      </div>

      <div style="position:absolute;top:0;left:0;right:0;z-index:15;display:flex;align-items:center;justify-content:space-between;padding:12px 14px;background:linear-gradient(180deg,rgba(0,0,0,0.68),transparent);">
        <button class="icon-btn" style="background:rgba(15,5,32,0.72);border:1px solid rgba(255,255,255,0.22);" onclick="window.edClose('${kind}')">✕</button>
        <div style="font-size:16px;font-weight:900;text-shadow:0 2px 6px #000;">${titleHtml}</div>
        ${topActionBtn}
      </div>

      <div class="ed-music-pill" style="position:absolute;top:58px;left:14px;z-index:12;background:rgba(0,0,0,0.62);border:1px solid rgba(250,204,21,0.65);padding:4px 10px;border-radius:16px;font-size:11px;font-weight:700;color:#fde047;max-width:65%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">🎵 ${esc(getEd(kind).music)}</div>

      <div class="ed-right-rail" style="position:absolute;right:10px;top:60px;z-index:15;display:flex;flex-direction:column;gap:7px;align-items:center;max-height:calc(100% - 170px);overflow-y:auto;scrollbar-width:none;">
        ${[
          ['Aa', 'Text', `window.edOpenText('${kind}')`],
          ['😊', 'Stickers', `window.edOpenStickers('${kind}')`],
          ['🎵', 'Music', `window.edOpenMusic('${kind}')`],
          ['🎨', 'Filters', `window.edOpenFilters('${kind}')`],
          ['🎭', 'Effects', `window.edOpenEffects('${kind}')`],
          ['〰️', 'Draw', `window.edToggleDraw('${kind}')`],
          ['⬇️', 'Save', `window.edSaveDownload('${kind}')`],
          ['⋯', 'More', `window.edOpenMore('${kind}')`]
        ].map(([ic, lbl, fn]) => `
          <button onclick="${fn}" style="background:none;border:none;color:#fff;display:flex;flex-direction:column;align-items:center;gap:2px;cursor:pointer;flex-shrink:0;">
            <span style="width:38px;height:38px;border-radius:50%;background:rgba(15,5,32,0.72);border:1px solid rgba(255,255,255,0.28);backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;font-size:${ic === 'Aa' ? '13px;font-weight:900' : '16px'};">${ic}</span>
            <span style="font-size:9.5px;font-weight:700;text-shadow:0 1px 4px #000;">${lbl}</span>
          </button>`).join('')}
      </div>

      <div class="ed-zoom-controls" style="display:none;position:absolute;left:14px;bottom:104px;z-index:16;background:rgba(15,5,32,0.82);border:1px solid rgba(255,255,255,0.25);border-radius:20px;padding:4px 8px;gap:8px;align-items:center;">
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
        <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;">
          <button class="t-chip active" onclick="window.edOpenGalleryPick('${kind}')">📁 Gallery</button>
          ${isReel ? `<button class="t-chip ed-mode-vid active" onclick="window.edSetCaptureMode('${kind}','video')">🎬 Video</button>` : ''}
          ${isReel ? `<button class="t-chip ed-mode-pho" onclick="window.edSetCaptureMode('${kind}','photo')">📸 Photo</button>` : ''}
          ${isReel ? `<button class="t-chip" onclick="window.edFlipCam('${kind}')">🔄 Flip</button>` : ''}
        </div>
        ${isReel ? `<button class="rec-btn ed-rec-btn" onclick="window.edShutter('${kind}')">REC</button>` : ''}
      </div>

      <div class="ed-sub-drawer" style="display:none;position:absolute;left:10px;right:10px;bottom:14px;z-index:20;background:rgba(18,6,38,0.95);border:1.5px solid #a855f7;border-radius:20px;padding:12px;backdrop-filter:blur(10px);max-height:55%;overflow-y:auto;"></div>

      <div class="ed-trash-zone" style="display:none;position:absolute;left:18px;right:18px;bottom:16px;height:74px;z-index:25;border-radius:20px;border:2px dashed rgba(244,63,94,0.9);background:rgba(127,29,29,0.62);backdrop-filter:blur(6px);align-items:center;justify-content:center;flex-direction:column;gap:2px;transition:transform 0.15s,background 0.15s;">
        <span style="font-size:24px;">🗑️</span>
        <span style="font-size:12px;font-weight:800;color:#fecdd3;">Drag to Delete</span>
      </div>

      ${isReel ? `
      <div class="ed-caption-page" style="display:none;position:absolute;inset:0;z-index:30;background:linear-gradient(180deg,#1a0638,#090214);flex-direction:column;padding:16px;overflow-y:auto;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;">
          <button class="icon-btn" onclick="window.edCloseCaptionPage()">←</button>
          <div style="font-size:16px;font-weight:900;">Add <span style="color:#facc15;">Caption</span></div>
          <div style="width:34px;"></div>
        </div>
        <div class="card-box" style="padding:14px;margin-bottom:14px;">
          <div style="font-size:12px;font-weight:800;color:var(--gold);margin-bottom:8px;">📝 Apna Caption Likhein (@tikki.nova#❤ Fixed Hai)</div>
          <div style="background:#0d031f;border:1.5px solid rgba(168,85,247,0.55);border-radius:14px;padding:10px 12px;">
            <div style="display:inline-flex;align-items:center;gap:4px;background:linear-gradient(90deg,#9333ea,#ec4899);color:#fff;font-size:13px;font-weight:900;padding:4px 10px;border-radius:10px;margin-bottom:8px;user-select:none;">🔒 @tikki.nova#❤</div>
            <textarea class="input-field" id="ed-cap-user-inp" rows="3" style="margin-bottom:0;border:none;padding:4px 0;background:transparent;font-size:14px;" placeholder="Yahan apna caption likhein..."></textarea>
          </div>
          <button class="primary-btn" id="ed-cap-ok-btn" style="margin-top:12px;" onclick="window.edConfirmCaptionOk()">✓ OK</button>
        </div>
        <div id="ed-cap-ready-box" style="display:none;" class="card-box">
          <div style="font-size:11.5px;color:#4ade80;font-weight:800;margin-bottom:6px;">✓ Caption Ready to Post:</div>
          <div id="ed-cap-full-preview" style="font-size:14px;color:#fff;font-weight:700;line-height:1.4;margin-bottom:14px;word-break:break-word;"></div>
          <button class="gold-btn" id="ed-cap-post-btn" style="font-size:14.5px;padding:13px;" onclick="window.edPublish('reel')">🚀 Post Now ➤</button>
        </div>
      </div>` : ''}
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
/* ================= 8. EDITOR GESTURES (DRAG, PINCH ZOOM, TRASH, 10 FILTERS & 14 AR EFFECTS) ================= */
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
    } else if (!e.target.closest('button') && !e.target.closest('.ed-sub-drawer') && !e.target.closest('.ed-zoom-controls') && !e.target.closest('.ed-shutter-bar') && !e.target.closest('.ed-caption-page')) {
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
      dragItem.x = Math.max(4, Math.min(96, ((t.clientX - rect.left) / rect.width) * 100));
      dragItem.y = Math.max(6, Math.min(94, ((t.clientY - rect.top) / rect.height) * 100));
      const el = stage.querySelector(`.ed-drag-item[data-id="${dragItem.id}"]`);
      if (el) { el.style.left = dragItem.x + '%'; el.style.top = dragItem.y + '%'; }
      if (trash) {
        const tr = trash.getBoundingClientRect();
        const over = t.clientY >= tr.top - 24;
        trash.style.background = over ? 'rgba(239,68,68,0.92)' : 'rgba(127,29,29,0.62)';
        trash.style.transform = over ? 'scale(1.05)' : 'scale(1)';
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
      trash.style.background = 'rgba(127,29,29,0.62)';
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
    dragItem.x = Math.max(4, Math.min(96, ((e.clientX - rect.left) / rect.width) * 100));
    dragItem.y = Math.max(6, Math.min(94, ((e.clientY - rect.top) / rect.height) * 100));
    const el = stage.querySelector(`.ed-drag-item[data-id="${dragItem.id}"]`);
    if (el) { el.style.left = dragItem.x + '%'; el.style.top = dragItem.y + '%'; }
    if (trash) {
      const tr = trash.getBoundingClientRect();
      const over = e.clientY >= tr.top - 24;
      trash.style.background = over ? 'rgba(239,68,68,0.92)' : 'rgba(127,29,29,0.62)';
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
  showToast('👆 Ungli se drag & Drag-to-Delete box mein daal sakte hain!');
};

window.edOpenStickers = function (kind) {
  getEd(kind).drawMode = false;
  const list = ['😍', '🔥', '👑', '❤️', '💃', '✨', '🎉', '🥳', '🌹', '💎', '🦋', '😎', '🫶', '🎶', '💯', '🤩', '🐶', '🐱', '🐰', '😇', '😈', '🤡', '💋', '🌈'];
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

window.edOpenFilters = function (kind) {
  const flts = [
    ['✨ Normal', 'none'],
    ['💜 Neon Pop', 'saturate(1.85) hue-rotate(25deg) contrast(1.1)'],
    ['🌟 Golden Hour', 'sepia(0.5) saturate(1.6) brightness(1.05)'],
    ['🎬 Classic B&W', 'grayscale(1) contrast(1.25)'],
    ['🔥 Warm Sunset', 'contrast(1.25) saturate(1.65) brightness(1.06) sepia(0.2)'],
    ['❄️ Cool Ice', 'hue-rotate(180deg) saturate(1.3) brightness(1.04)'],
    ['🌸 Soft Pink', 'hue-rotate(320deg) saturate(1.5) brightness(1.08)'],
    ['🎞️ Vintage Retro', 'sepia(0.75) contrast(1.15) brightness(0.95)'],
    ['💎 Crystal HD', 'contrast(1.35) saturate(1.35) brightness(1.06)'],
    ['🌙 Cyber Night', 'hue-rotate(225deg) saturate(1.9) contrast(1.2)']
  ];
  openSubDrawer(kind, `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
      <span style="font-size:13.5px;font-weight:800;">🎨 10 Pro Filters</span>
      <button class="icon-btn" style="width:28px;height:28px;" onclick="window.edCloseDrawer('${kind}')">✕</button>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
      ${flts.map(([n, f]) => `<button class="t-chip ${getEd(kind).filter === f ? 'active' : ''}" style="justify-content:center;padding:8px;" onclick="window.edSetFilter('${kind}','${f}')">${n}</button>`).join('')}
    </div>`);
};
window.edSetFilter = function (kind, f) { getEd(kind).filter = f; updateEditorMediaView(kind); window.edCloseDrawer(kind); showToast('🎨 Filter Applied!'); };

window.edOpenEffects = function (kind) {
  const effs = [
    ['❌ None', 'none'],
    ['👑 Crown', 'crown'],
    ['😍 Heart Eyes', 'heart_eyes'],
    ['🐶 Funny Dog', 'dog'],
    ['🐱 Cute Cat', 'cat'],
    ['🐰 Bunny Ears', 'bunny'],
    ['😎 Cool Shades', 'shades'],
    ['😈 Devil Horns', 'devil'],
    ['😇 Angel Halo', 'halo'],
    ['🤡 Funny Clown', 'clown'],
    ['🤩 Star Eyes', 'star_eyes'],
    ['💕 Blush Hearts', 'blush_hearts'],
    ['🥳 Party Hat', 'party_hat'],
    ['🔥 Fire Aura', 'fire'],
    ['✨ Sparkles', 'sparkles']
  ];
  openSubDrawer(kind, `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
      <span style="font-size:13.5px;font-weight:800;">🎭 Face &amp; Funny Camera Effects</span>
      <button class="icon-btn" style="width:28px;height:28px;" onclick="window.edCloseDrawer('${kind}')">✕</button>
    </div>
    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;">
      ${effs.map(([n, id]) => `<button class="t-chip ${getEd(kind).arEffect === id ? 'active' : ''}" style="justify-content:center;padding:8px 4px;font-size:10.5px;" onclick="window.edSetArEffect('${kind}','${id}')">${n}</button>`).join('')}
    </div>`);
};
window.edSetArEffect = function (kind, eff) {
  getEd(kind).arEffect = eff;
  window.edCloseDrawer(kind);
  if (typeof window._startArLoop === 'function') window._startArLoop(kind);
  showToast(eff === 'none' ? 'Effect Removed' : '🎭 Face Effect Active!');
};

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
  if (ed.arEffect && ed.arEffect !== 'none' && typeof window._startArLoop === 'function') window._startArLoop(kind);
};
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
/* ================= 9. EDITOR CAMERA, SINGLE-LINE TRIM, CAPTION PAGE, AR EFFECTS & PUBLISH ================= */
window.edDeleteMedia = function (kind) {
  const ed = getEd(kind);
  stopEditorCamera(kind);
  ed.mediaUrl = '';
  ed.mediaType = '';
  ed.trimStart = 0;
  ed.trimEnd = 0;
  ed.mediaScale = 1;
  const ov = document.getElementById(kind === 'reel' ? 'overlay-video-studio' : 'overlay-story-studio');
  const medV = ov?.querySelector('.ed-media-video');
  const medI = ov?.querySelector('.ed-media-img');
  const camV = ov?.querySelector('.ed-cam-video');
  if (medV) { medV.pause(); medV.src = ''; medV.style.display = 'none'; }
  if (medI) { medI.src = ''; medI.style.display = 'none'; }
  if (camV) { camV.style.display = 'none'; }
  window.edCloseDrawer(kind);
  updateEditorMediaView(kind);
  if (kind === 'reel') window.edStartCamera('reel');
  showToast('🗑️ Photo/Video Deleted! Naya shoot ya gallery se chunein');
};

window.edOpenMore = function (kind) {
  const ed = getEd(kind);
  const isReel = kind === 'reel';
  const trimRow = ed.mediaType === 'video'
    ? `<button class="follow-btn" style="width:100%;padding:10px;background:#230c4a;margin-bottom:8px;" onclick="window.edOpenTrim('${kind}')">✂️ Trim Video (Time Cut)</button>` : '';
  const delRow = ed.mediaUrl
    ? `<button class="follow-btn" style="width:100%;padding:10px;background:rgba(239,68,68,0.22);border-color:#ef4444;color:#fca5a5;margin-bottom:8px;" onclick="window.edDeleteMedia('${kind}')">🗑️ Delete Photo / Video</button>` : '';
  openSubDrawer(kind, `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <span style="font-size:14px;font-weight:800;">⋯ More Options</span>
      <button class="icon-btn" style="width:28px;height:28px;" onclick="window.edCloseDrawer('${kind}')">✕</button>
    </div>
    <button class="follow-btn" style="width:100%;padding:10px;background:#230c4a;margin-bottom:8px;" onclick="window.edOpenGalleryPick('${kind}')">📁 Phone Gallery (Photo / Video)</button>
    ${isReel ? `<button class="follow-btn" style="width:100%;padding:10px;background:#230c4a;margin-bottom:8px;" onclick="window.edCloseDrawer('${kind}');window.edStartCamera('${kind}')">📷 Open Camera / Re-Shoot</button>` : ''}
    ${trimRow}
    ${delRow}
    ${isReel
      ? `<button class="follow-btn" style="width:100%;padding:10px;background:#230c4a;margin-bottom:0;" onclick="window.edCycleBg('${kind}')">🎨 Change Background Color</button>`
      : `<button class="follow-btn" style="width:100%;padding:10px;background:#230c4a;margin-bottom:0;" onclick="window.edTogglePrivacy('${kind}')">🔒 Story Privacy: ${esc(ed.privacy)}</button>`
    }`);
};
window.edCycleBg = function (kind) { const ed = getEd(kind); ed.bgIdx = (ed.bgIdx + 1) % _edBgs.length; updateEditorMediaView(kind); };
window.edTogglePrivacy = function (kind) { const ed = getEd(kind); ed.privacy = ed.privacy === 'Public' ? 'Followers' : 'Public'; window.edOpenMore(kind); };

window.edOpenTrim = function (kind) {
  const ed = getEd(kind);
  const ov = document.getElementById(kind === 'reel' ? 'overlay-video-studio' : 'overlay-story-studio');
  const medV = ov?.querySelector('.ed-media-video');
  const dur = (medV && medV.duration && isFinite(medV.duration)) ? Math.max(2, Math.floor(medV.duration)) : 30;
  if (!ed.trimEnd || ed.trimEnd > dur) ed.trimEnd = dur;
  if (ed.trimStart >= ed.trimEnd) ed.trimStart = Math.max(0, ed.trimEnd - 1);

  openSubDrawer(kind, `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <span style="font-size:13.5px;font-weight:800;">✂️ Trim Video (<span id="ed-trim-lbl-${kind}">${ed.trimStart}s – ${ed.trimEnd}s</span>)</span>
      <button class="icon-btn" style="width:28px;height:28px;" onclick="window.edCloseDrawer('${kind}')">✕</button>
    </div>
    <div style="font-size:11px;color:#d8b4fe;margin-bottom:10px;">Aage aur piche se ungli se khiskakar video chhota-bada karein:</div>
    <div id="ed-trim-track-${kind}" style="position:relative;height:36px;display:flex;align-items:center;touch-action:none;user-select:none;padding:0 10px;">
      <div style="position:relative;width:100%;height:8px;background:rgba(255,255,255,0.22);border-radius:8px;">
        <div id="ed-trim-fill-${kind}" style="position:absolute;top:0;bottom:0;background:linear-gradient(90deg,#a855f7,#facc15);border-radius:8px;"></div>
        <div id="ed-trim-hL-${kind}" style="position:absolute;top:50%;width:24px;height:24px;border-radius:50%;background:#ffffff;border:3px solid #9333ea;transform:translate(-50%,-50%);box-shadow:0 2px 8px #000;cursor:grab;"></div>
        <div id="ed-trim-hR-${kind}" style="position:absolute;top:50%;width:24px;height:24px;border-radius:50%;background:#facc15;border:3px solid #9333ea;transform:translate(-50%,-50%);box-shadow:0 2px 8px #000;cursor:grab;"></div>
      </div>
    </div>
    <div style="display:flex;justify-content:space-between;font-size:11px;color:#c4b5fd;margin-top:4px;">
      <span>0s</span><span>${dur}s</span>
    </div>`);

  const track = document.getElementById(`ed-trim-track-${kind}`);
  const fill = document.getElementById(`ed-trim-fill-${kind}`);
  const hL = document.getElementById(`ed-trim-hL-${kind}`);
  const hR = document.getElementById(`ed-trim-hR-${kind}`);
  const lbl = document.getElementById(`ed-trim-lbl-${kind}`);

  const paintTrim = () => {
    const pL = (ed.trimStart / dur) * 100;
    const pR = (ed.trimEnd / dur) * 100;
    if (hL) hL.style.left = pL + '%';
    if (hR) hR.style.left = pR + '%';
    if (fill) { fill.style.left = pL + '%'; fill.style.width = Math.max(2, pR - pL) + '%'; }
    if (lbl) lbl.textContent = `${ed.trimStart}s – ${ed.trimEnd}s`;
  };
  paintTrim();

  let activeHandle = null;
  const moveHandle = clientX => {
    if (!activeHandle || !track) return;
    const r = track.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - r.left) / (r.width || 1)));
    const sec = Math.round(ratio * dur);
    if (activeHandle === 'L') {
      ed.trimStart = Math.min(sec, ed.trimEnd - 1);
      if (medV) medV.currentTime = ed.trimStart;
    } else {
      ed.trimEnd = Math.max(sec, ed.trimStart + 1);
    }
    paintTrim();
  };

  if (track) {
    track.addEventListener('touchstart', e => {
      const t = e.touches && e.touches[0]; if (!t) return;
      const r = track.getBoundingClientRect();
      const tapSec = ((t.clientX - r.left) / (r.width || 1)) * dur;
      activeHandle = Math.abs(tapSec - ed.trimStart) <= Math.abs(tapSec - ed.trimEnd) ? 'L' : 'R';
      moveHandle(t.clientX);
    }, { passive: true });
    track.addEventListener('touchmove', e => {
      const t = e.touches && e.touches[0]; if (!t || !activeHandle) return;
      e.preventDefault(); moveHandle(t.clientX);
    }, { passive: false });
    track.addEventListener('touchend', () => { activeHandle = null; });
    track.addEventListener('mousedown', e => {
      const r = track.getBoundingClientRect();
      const tapSec = ((e.clientX - r.left) / (r.width || 1)) * dur;
      activeHandle = Math.abs(tapSec - ed.trimStart) <= Math.abs(tapSec - ed.trimEnd) ? 'L' : 'R';
      moveHandle(e.clientX);
    });
    window.addEventListener('mousemove', e => { if (activeHandle) moveHandle(e.clientX); });
    window.addEventListener('mouseup', () => { activeHandle = null; });
  }
};

/* ---------- FACE AR & FUNNY CAMERA EFFECTS ENGINE ---------- */
let _faceLmPromise = null;
let _faceLmInst = null;
let _arRaf = { reel: null, story: null };
let _arCompRaf = { reel: null, story: null };

async function ensureFaceLandmarker() {
  if (_faceLmInst) return _faceLmInst;
  if (!_faceLmPromise) {
    _faceLmPromise = (async () => {
      try {
        const vision = await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs');
        const fileset = await vision.FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm');
        _faceLmInst = await vision.FaceLandmarker.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
            delegate: 'GPU'
          },
          runningMode: 'IMAGE',
          numFaces: 1
        });
        return _faceLmInst;
      } catch {
        return null;
      }
    })();
  }
  return _faceLmPromise;
}

function drawArOverlayOnCtx(ctx, W, H, eff, lm, mirror, tNow) {
  if (!eff || eff === 'none') return;
  const pt = idx => {
    if (!lm || !lm[idx]) return null;
    return { x: (mirror ? (1 - lm[idx].x) : lm[idx].x) * W, y: lm[idx].y * H };
  };
  const topHead = pt(10) || { x: W * 0.5, y: H * 0.30 };
  const lEye = pt(159) || { x: W * 0.42, y: H * 0.42 };
  const rEye = pt(386) || { x: W * 0.58, y: H * 0.42 };
  const nose = pt(1) || { x: W * 0.5, y: H * 0.49 };
  const lCheek = pt(50) || { x: W * 0.36, y: H * 0.51 };
  const rCheek = pt(280) || { x: W * 0.64, y: H * 0.51 };
  const lSide = pt(234) || { x: W * 0.30, y: H * 0.44 };
  const rSide = pt(454) || { x: W * 0.70, y: H * 0.44 };

  const faceW = Math.max(W * 0.24, Math.hypot(rSide.x - lSide.x, rSide.y - lSide.y));
  const angle = Math.atan2(rEye.y - lEye.y, rEye.x - lEye.x);
  const pulse = 1 + Math.sin(tNow * 0.008) * 0.08;

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const drawRotated = (cx, cy, fn) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    fn();
    ctx.restore();
  };

  if (eff === 'crown') {
    drawRotated(topHead.x, topHead.y - faceW * 0.28, () => {
      ctx.font = `${Math.round(faceW * 0.52 * pulse)}px sans-serif`;
      ctx.fillText('👑', 0, 0);
    });
  } else if (eff === 'heart_eyes') {
    const sz = Math.round(faceW * 0.24 * pulse);
    ctx.font = `${sz}px sans-serif`;
    ctx.fillText('❤️', lEye.x, lEye.y);
    ctx.fillText('❤️', rEye.x, rEye.y);
    for (let i = 0; i < 4; i++) {
      const fy = ((tNow * 0.08 + i * 70) % (H * 0.4));
      ctx.font = `${Math.round(faceW * 0.14)}px sans-serif`;
      ctx.fillText('💕', W * (0.2 + i * 0.2), topHead.y - fy * 0.4);
    }
  } else if (eff === 'star_eyes') {
    const sz = Math.round(faceW * 0.26 * pulse);
    ctx.font = `${sz}px sans-serif`;
    ctx.fillText('🤩', lEye.x, lEye.y);
    ctx.fillText('⭐', rEye.x, rEye.y);
  } else if (eff === 'dog') {
    drawRotated(lSide.x, topHead.y + faceW * 0.08, () => {
      ctx.fillStyle = '#78350f'; ctx.beginPath(); ctx.ellipse(-faceW * 0.05, faceW * 0.12, faceW * 0.14, faceW * 0.28, 0.35, 0, Math.PI * 2); ctx.fill();
    });
    drawRotated(rSide.x, topHead.y + faceW * 0.08, () => {
      ctx.fillStyle = '#78350f'; ctx.beginPath(); ctx.ellipse(faceW * 0.05, faceW * 0.12, faceW * 0.14, faceW * 0.28, -0.35, 0, Math.PI * 2); ctx.fill();
    });
    ctx.font = `${Math.round(faceW * 0.22)}px sans-serif`;
    ctx.fillText('🐶', nose.x, nose.y - faceW * 0.02);
    ctx.font = `${Math.round(faceW * 0.18 * pulse)}px sans-serif`;
    ctx.fillText('👅', nose.x, nose.y + faceW * 0.26);
  } else if (eff === 'cat') {
    drawRotated(topHead.x, topHead.y, () => {
      ctx.font = `${Math.round(faceW * 0.30)}px sans-serif`;
      ctx.fillText('🐱', 0, -faceW * 0.26);
    });
    ctx.fillStyle = '#f472b6';
    ctx.beginPath(); ctx.arc(nose.x, nose.y, faceW * 0.06, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.5;
    [-1, 1].forEach(dir => {
      for (let k = -1; k <= 1; k++) {
        ctx.beginPath();
        ctx.moveTo(nose.x + dir * faceW * 0.12, nose.y + k * faceW * 0.04);
        ctx.lineTo(nose.x + dir * faceW * 0.38, nose.y + k * faceW * 0.10);
        ctx.stroke();
      }
    });
  } else if (eff === 'bunny') {
    drawRotated(topHead.x, topHead.y - faceW * 0.32, () => {
      ctx.font = `${Math.round(faceW * 0.48)}px sans-serif`;
      ctx.fillText('🐰', 0, 0);
    });
    ctx.fillStyle = 'rgba(244,114,182,0.55)';
    ctx.beginPath(); ctx.arc(lCheek.x, lCheek.y, faceW * 0.09, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(rCheek.x, rCheek.y, faceW * 0.09, 0, Math.PI * 2); ctx.fill();
  } else if (eff === 'shades') {
    const midX = (lEye.x + rEye.x) / 2, midY = (lEye.y + rEye.y) / 2;
    drawRotated(midX, midY, () => {
      ctx.font = `${Math.round(faceW * 0.65)}px sans-serif`;
      ctx.fillText('🕶️', 0, 0);
    });
  } else if (eff === 'devil') {
    drawRotated(topHead.x, topHead.y - faceW * 0.22, () => {
      ctx.font = `${Math.round(faceW * 0.46)}px sans-serif`;
      ctx.fillText('😈', 0, 0);
    });
  } else if (eff === 'halo') {
    drawRotated(topHead.x, topHead.y - faceW * 0.32, () => {
      ctx.strokeStyle = '#fde047'; ctx.lineWidth = Math.max(4, faceW * 0.045);
      ctx.shadowColor = '#facc15'; ctx.shadowBlur = 14;
      ctx.beginPath(); ctx.ellipse(0, 0, faceW * 0.32, faceW * 0.09, 0, 0, Math.PI * 2); ctx.stroke();
    });
  } else if (eff === 'clown') {
    ctx.fillStyle = '#ef4444';
    ctx.beginPath(); ctx.arc(nose.x, nose.y, faceW * 0.11 * pulse, 0, Math.PI * 2); ctx.fill();
    ctx.font = `${Math.round(faceW * 0.24)}px sans-serif`;
    ctx.fillText('🤡', topHead.x, topHead.y - faceW * 0.24);
  } else if (eff === 'blush_hearts') {
    ctx.fillStyle = 'rgba(244,114,182,0.45)';
    ctx.beginPath(); ctx.arc(lCheek.x, lCheek.y, faceW * 0.11, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(rCheek.x, rCheek.y, faceW * 0.11, 0, Math.PI * 2); ctx.fill();
    ctx.font = `${Math.round(faceW * 0.20 * pulse)}px sans-serif`;
    ctx.fillText('💖', lCheek.x, lCheek.y - faceW * 0.08);
    ctx.fillText('💖', rCheek.x, rCheek.y - faceW * 0.08);
  } else if (eff === 'party_hat') {
    drawRotated(topHead.x, topHead.y - faceW * 0.34, () => {
      ctx.font = `${Math.round(faceW * 0.48)}px sans-serif`;
      ctx.fillText('🥳', 0, 0);
    });
  } else if (eff === 'fire') {
    for (let i = 0; i < 7; i++) {
      const fx = W * (0.1 + i * 0.13);
      const fy = H * 0.85 - ((tNow * 0.12 + i * 60) % (H * 0.35));
      ctx.font = `${Math.round(28 + (i % 3) * 8)}px sans-serif`;
      ctx.fillText('🔥', fx, fy);
    }
  } else if (eff === 'sparkles') {
    const ic = ['✨', '🌟', '💫', '✨', '⭐', '💎'];
    for (let i = 0; i < 10; i++) {
      const sx = W * ((0.12 + (i * 0.19) % 0.8));
      const sy = H * (0.18 + ((i * 0.13 + Math.sin(tNow * 0.002 + i) * 0.05) % 0.65));
      ctx.font = `${Math.round(20 + Math.sin(tNow * 0.006 + i) * 8)}px sans-serif`;
      ctx.fillText(ic[i % ic.length], sx, sy);
    }
  }
  ctx.restore();
}

window._stopArLoop = function (kind) {
  if (_arRaf[kind]) { cancelAnimationFrame(_arRaf[kind]); _arRaf[kind] = null; }
  if (_arCompRaf[kind]) { cancelAnimationFrame(_arCompRaf[kind]); _arCompRaf[kind] = null; }
  const ov = document.getElementById(kind === 'reel' ? 'overlay-video-studio' : 'overlay-story-studio');
  const cvs = ov?.querySelector('.ed-ar-canvas');
  if (cvs) { const ctx = cvs.getContext('2d'); ctx && ctx.clearRect(0, 0, cvs.width, cvs.height); }
};

window._startArLoop = function (kind) {
  if (_arRaf[kind]) { cancelAnimationFrame(_arRaf[kind]); _arRaf[kind] = null; }
  const ed = getEd(kind);
  const ov = document.getElementById(kind === 'reel' ? 'overlay-video-studio' : 'overlay-story-studio');
  const cvs = ov?.querySelector('.ed-ar-canvas');
  const stage = ov?.querySelector('.ed-stage');
  if (!cvs || !stage) return;
  if (!ed.arEffect || ed.arEffect === 'none') {
    const ctx = cvs.getContext('2d'); ctx && ctx.clearRect(0, 0, cvs.width, cvs.height);
    return;
  }

  ensureFaceLandmarker();
  let lastLm = null, lastDetect = 0;

  const tick = tNow => {
    if (!ov.classList.contains('active') || !ed.arEffect || ed.arEffect === 'none') {
      window._stopArLoop(kind); return;
    }
    const w = stage.clientWidth || 380, h = stage.clientHeight || 680;
    if (cvs.width !== w || cvs.height !== h) { cvs.width = w; cvs.height = h; }
    const ctx = cvs.getContext('2d');
    ctx.clearRect(0, 0, w, h);

    const camV = ov.querySelector('.ed-cam-video');
    const medV = ov.querySelector('.ed-media-video');
    const medI = ov.querySelector('.ed-media-img');
    const srcEl = (camV && camV.style.display !== 'none' && camV.videoWidth) ? camV
      : (medV && medV.style.display !== 'none' && medV.videoWidth) ? medV
      : (medI && medI.style.display !== 'none' && medI.naturalWidth) ? medI : null;
    const isMirror = !!(camV && srcEl === camV && ed.camFacing === 'user');

    if (_faceLmInst && srcEl && tNow - lastDetect > 90) {
      lastDetect = tNow;
      try {
        const res = _faceLmInst.detect(srcEl);
        lastLm = (res && res.faceLandmarks && res.faceLandmarks[0]) ? res.faceLandmarks[0] : null;
      } catch {}
    }

    drawArOverlayOnCtx(ctx, w, h, ed.arEffect, lastLm, isMirror, tNow);
    _arRaf[kind] = requestAnimationFrame(tick);
  };
  _arRaf[kind] = requestAnimationFrame(tick);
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
    if (ed.arEffect && ed.arEffect !== 'none') window._startArLoop(kind);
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
    ctx.save();
    ctx.filter = ed.filter || 'none';
    if (ed.camFacing === 'user') { ctx.translate(c.width, 0); ctx.scale(-1, 1); }
    ctx.drawImage(camV, 0, 0, c.width, c.height);
    ctx.restore();
    const arCvs = ov.querySelector('.ed-ar-canvas');
    if (arCvs && ed.arEffect && ed.arEffect !== 'none') {
      ctx.drawImage(arCvs, 0, 0, c.width, c.height);
    }
    const url = c.toDataURL('image/jpeg', 0.92);
    stopEditorCamera(kind); camV.style.display = 'none';
    ed.mediaUrl = url; ed.mediaType = 'image';
    ed.filter = 'none'; ed.arEffect = 'none';
    const medI = ov.querySelector('.ed-media-img');
    if (medI) { medI.src = url; medI.style.display = 'block'; }
    updateEditorMediaView(kind);
    showToast('📸 Photo Ready! Ab Next ➤ ya Edit karein');
    return;
  }

  const rb = ov.querySelector('.ed-rec-btn');
  if (!ed.recording) {
    ed.recording = true; ed.recSec = 0;
    if (rb) { rb.classList.add('recording'); rb.textContent = 'STOP'; }
    ed.chunks = [];
    try {
      let recStream = camV.srcObject;
      if ((ed.arEffect && ed.arEffect !== 'none') || (ed.filter && ed.filter !== 'none')) {
        const compCvs = document.createElement('canvas');
        compCvs.width = camV.videoWidth || 540;
        compCvs.height = camV.videoHeight || 960;
        const cCtx = compCvs.getContext('2d');
        const arCvs = ov.querySelector('.ed-ar-canvas');
        const drawComp = () => {
          if (!ed.recording) return;
          cCtx.save();
          cCtx.filter = ed.filter || 'none';
          if (ed.camFacing === 'user') { cCtx.translate(compCvs.width, 0); cCtx.scale(-1, 1); }
          cCtx.drawImage(camV, 0, 0, compCvs.width, compCvs.height);
          cCtx.restore();
          if (arCvs && ed.arEffect && ed.arEffect !== 'none') cCtx.drawImage(arCvs, 0, 0, compCvs.width, compCvs.height);
          _arCompRaf[kind] = requestAnimationFrame(drawComp);
        };
        drawComp();
        const vStream = compCvs.captureStream(25);
        const aTracks = camV.srcObject.getAudioTracks();
        recStream = new MediaStream([...vStream.getVideoTracks(), ...aTracks]);
        ed._bakedRec = true;
      } else {
        ed._bakedRec = false;
      }

      const mr = new MediaRecorder(recStream);
      mr.ondataavailable = ev => { if (ev.data.size > 0) ed.chunks.push(ev.data); };
      mr.onstop = () => {
        const url = URL.createObjectURL(new Blob(ed.chunks, { type: 'video/webm' }));
        stopEditorCamera(kind); camV.style.display = 'none';
        ed.mediaUrl = url; ed.mediaType = 'video';
        if (ed._bakedRec) { ed.filter = 'none'; ed.arEffect = 'none'; }
        const medV = ov.querySelector('.ed-media-video');
        if (medV) {
          medV.src = url; medV.style.display = 'block';
          medV.onloadedmetadata = () => { ed.trimStart = 0; ed.trimEnd = Math.max(1, Math.floor(medV.duration || 10)); };
          medV.ontimeupdate = () => { if (ed.trimEnd > ed.trimStart && medV.currentTime >= ed.trimEnd) medV.currentTime = ed.trimStart; };
          medV.play().catch(() => {});
        }
        updateEditorMediaView(kind);
        showToast('🎬 Video Recorded! Edit karein ya Next ➤ dabayein');
      };
      mr.start(); ed.mediaRecorder = mr;
    } catch {}
    ed.recTimer = setInterval(() => { ed.recSec++; showToast(`🔴 REC ${ed.recSec}s`); }, 1000);
  } else {
    ed.recording = false; clearInterval(ed.recTimer);
    if (_arCompRaf[kind]) { cancelAnimationFrame(_arCompRaf[kind]); _arCompRaf[kind] = null; }
    if (rb) { rb.classList.remove('recording'); rb.textContent = 'REC'; }
    if (ed.mediaRecorder && ed.mediaRecorder.state !== 'inactive') ed.mediaRecorder.stop();
  }
};

/* ---------- SHOOT & EDIT: NEXT -> CAPTION PAGE (@tikki.nova#❤) ---------- */
window.edOpenCaptionPage = function () {
  const ed = getEd('reel');
  if (ed.recording) { showToast('⚠️ Pehle REC stop karein!'); return; }
  if (!ed.mediaUrl && !ed.items.length && !ed.drawStrokes.length) {
    showToast('⚠️ Pehle Video ya Photo shoot/select karein!');
    return;
  }
  const ov = document.getElementById('overlay-video-studio');
  const page = ov?.querySelector('.ed-caption-page');
  if (!page) return;
  const medV = ov.querySelector('.ed-media-video');
  if (medV) medV.pause();

  const inp = document.getElementById('ed-cap-user-inp');
  const readyBox = document.getElementById('ed-cap-ready-box');
  if (inp) inp.value = ed.rawUserCaption || '';
  if (readyBox) readyBox.style.display = ed.captionConfirmed ? 'block' : 'none';
  page.style.display = 'flex';
  setTimeout(() => inp?.focus(), 80);
};

window.edCloseCaptionPage = function () {
  const ov = document.getElementById('overlay-video-studio');
  const page = ov?.querySelector('.ed-caption-page');
  if (page) page.style.display = 'none';
  const medV = ov?.querySelector('.ed-media-video');
  if (medV && getEd('reel').mediaType === 'video') medV.play().catch(() => {});
};

window.edConfirmCaptionOk = function () {
  const ed = getEd('reel');
  const inp = document.getElementById('ed-cap-user-inp');
  const userTxt = (inp ? inp.value : '').trim();
  ed.rawUserCaption = userTxt;
  const fullCap = userTxt ? `@tikki.nova#❤ ${userTxt}` : '@tikki.nova#❤';
  ed.caption = fullCap;
  ed.captionConfirmed = true;
  const prev = document.getElementById('ed-cap-full-preview');
  const readyBox = document.getElementById('ed-cap-ready-box');
  if (prev) prev.textContent = fullCap;
  if (readyBox) readyBox.style.display = 'block';
  showToast('✓ Caption OK! Ab Post Now ➤ dabayein');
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
  const arCvs = ov?.querySelector('.ed-ar-canvas');
  if (arCvs && ed.arEffect && ed.arEffect !== 'none') ctx.drawImage(arCvs, 0, 0, W, H);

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
  const postBtn = kind === 'reel' ? document.getElementById('ed-cap-post-btn') : ov?.querySelector('.gold-btn');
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
      const cap = (ed.caption || '').trim() || '@tikki.nova#❤';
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
