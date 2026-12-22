import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";
import {
  getFirestore, doc, addDoc, updateDoc, onSnapshot,
  collection, query, where, arrayUnion, arrayRemove, increment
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

/* ================= 1. SAVE POST / REEL + THREE DOT MENUS ================= */
window.toggleSaveCloudPost = function (docId) {
  const p = (window._allCloudPosts || []).find(x => x.docId === docId || String(x.id) === String(docId));
  if (!p) return;
  const key = p.docId || String(p.id);
  const idx = savedIds.indexOf(key);
  if (idx >= 0) { savedIds.splice(idx, 1); showToast('Removed from Saved'); }
  else { savedIds.push(key); showToast('🔖 Saved to Profile!'); }
  savePref('tn_saved_ids', savedIds);
  syncSavedProfileUI();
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
    <button class="follow-btn" style="width:100%;padding:11px;font-size:13px;background:#230c4a;margin-bottom:8px;" onclick="closeModal();openShareSheet()">↗️ Share ${isReel ? 'Reel' : 'Post'}</button>
    <button class="follow-btn" style="width:100%;padding:11px;font-size:13px;background:#230c4a;margin-bottom:8px;" onclick="copyText('https://tikki-nova.vercel.app/?post=${key}','🔗 Link Copied!');closeModal()">🔗 Copy Link</button>
    ${isReel ? `<button class="follow-btn" style="width:100%;padding:11px;font-size:13px;background:#230c4a;margin-bottom:8px;" onclick="userSettings.notifLikes=!userSettings.notifLikes;savePref('tn_user_settings',userSettings);showToast(userSettings.notifLikes?'🔔 Notifications On':'🔕 Notifications Off');closeModal()">🔔 Turn On/Off Notifications</button>` : ''}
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

/* ================= 2. HOME & REELS FULL BUTTONS + COMMENT LIKE & REPLY ================= */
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

// Upgrade Home & Reels Cards with Verified Badge, Three-Dot Menu, Save, & Sound Button
const _prevRenderCloudPro = window.renderCloudHomeAndReels;
window.renderCloudHomeAndReels = function () {
  if (_prevRenderCloudPro) _prevRenderCloudPro();
  syncSavedProfileUI();
  const posts = (window._allCloudPosts || []).filter(p => p.mediaUrl && !(state.blockedUsers || []).includes(p.uid) && !hiddenIds.includes(p.docId || String(p.id)));
  const myUid = auth.currentUser ? auth.currentUser.uid : '';
  const liveRooms = (window.tikkiLiveCtx && window.tikkiLiveCtx.rooms) || [];

  // Home Cards Three-Dot + Save + Verified
  document.querySelectorAll('#home-cloud-feed .cloud-home-card').forEach((card, i) => {
    const p = posts[i]; if (!p) return;
    const key = p.docId || String(p.id);
    if (hiddenIds.includes(key)) { card.style.display = 'none'; return; }

    if (!card.querySelector('.pro-three-dot')) {
      const dot = document.createElement('button');
      dot.className = 'icon-btn pro-three-dot';
      dot.style.cssText = 'position:absolute;top:12px;right:12px;z-index:8;background:rgba(0,0,0,0.55);';
      dot.textContent = '⋮';
      dot.onclick = e => { e.stopPropagation(); window.openPostThreeDotMenu(key, false); };
      card.appendChild(dot);
      const chk = card.querySelector('.daily-checkin-card');
      if (chk) chk.style.right = '54px';
    }
    const rail = card.querySelector('.right-rail');
    if (rail && !rail.querySelector('.pro-save-btn')) {
      const sb = document.createElement('button');
      sb.className = 'rail-btn pro-save-btn';
      sb.innerHTML = `<div class="rail-icon">${savedIds.includes(key) ? '🔖' : '📑'}</div><span class="rail-label">Save</span>`;
      sb.onclick = e => { e.stopPropagation(); window.toggleSaveCloudPost(key); };
      rail.appendChild(sb);
    }
    const hdl = card.querySelector('.creator-row .handle');
    if (hdl && !hdl.querySelector('.ver-badge')) {
      hdl.innerHTML += ' <span class="ver-badge" style="color:#38bdf8;font-size:12px;">✓</span>';
    }
  });

  // Reels Right 6 Buttons + Three-Dot + LIVE Badge
  document.querySelectorAll('#reels-snap-feed .full-post-slide').forEach((sl, i) => {
    const p = posts[i]; if (!p) return;
    const key = p.docId || String(p.id);
    if (hiddenIds.includes(key)) { sl.style.display = 'none'; return; }

    const saveBtn = sl.querySelector('button[onclick="toggleSaveVideo()"]');
    if (saveBtn) saveBtn.onclick = e => { e.stopPropagation(); window.toggleSaveCloudPost(key); };

    const rail = sl.querySelector('.reels-right-rail');
    if (rail && !rail.querySelector('.pro-sound-btn')) {
      const snd = document.createElement('button');
      snd.className = 'reels-action pro-sound-btn';
      snd.innerHTML = '<span style="font-size:22px;">🎵</span><span>Sound</span>';
      snd.onclick = e => {
        e.stopPropagation();
        const v = sl.querySelector('video');
        if (v) { v.muted = !v.muted; showToast(v.muted ? '🔇 Sound Muted' : '🔊 Sound On'); }
      };
      rail.insertBefore(snd, rail.querySelector('.vinyl-disc'));
    }
    if (rail && !rail.querySelector('.pro-reel-dots')) {
      const dot = document.createElement('button');
      dot.className = 'reels-action pro-reel-dots';
      dot.innerHTML = '<span style="font-size:22px;">⋮</span><span>More</span>';
      dot.onclick = e => { e.stopPropagation(); window.openPostThreeDotMenu(key, true); };
      rail.insertBefore(dot, rail.querySelector('.vinyl-disc'));
    }

    const isHostLive = liveRooms.some(r => r.active && r.hostUid === p.uid);
    const avCirc = sl.querySelector('.reels-avatar-circle');
    if (avCirc && isHostLive) {
      avCirc.style.borderColor = '#ef4444';
      avCirc.onclick = e => { e.stopPropagation(); window.watchAgoraLive(p.uid); };
    } else if (avCirc && p.uid !== myUid) {
      avCirc.onclick = e => { e.stopPropagation(); openUserPublicProfile(p.uid); };
    }
  });
};

/* ================= 3. CREATE (+) 6 OPTIONS + TEXT POST + STORY TOOLS ================= */
window.openUploadModal = function () {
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
  txt.match(/.{1,26}/g)?.slice(0, 8).forEach((line, idx) => ctx.fillText(line, 360, 360 + idx * 54));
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
  } catch (e) { showToast('⚠️ Post error'); }
};

// Story Studio Extra Tools (Background, Stickers, Privacy, Preview)
const _origOpenStoryStuPro = window.openStoryStudio;
window.openStoryStudio = function () {
  if (_origOpenStoryStuPro) _origOpenStoryStuPro();
  const sb = document.querySelector('#overlay-story-studio .studio-tools-bar');
  if (sb && !document.getElementById('story-pro-extra')) {
    const row = document.createElement('div');
    row.id = 'story-pro-extra';
    row.className = 'tool-chips';
    row.style.marginTop = '6px';
    row.innerHTML = `
      <div class="t-chip" onclick="cycleStoryBg()">🎨 Bg Color</div>
      <div class="t-chip" onclick="setStoryEmoji('🎉')">✨ Stickers</div>
      <div class="t-chip" onclick="toggleStoryPrivacy()">🔒 Privacy: <span id="st-priv-lbl">Public</span></div>
      <div class="t-chip" onclick="showToast('👁️ Preview Ready!')">👁️ Preview</div>`;
    sb.appendChild(row);
  }
};
let _bgIdx = 0;
const _bgs = ['linear-gradient(155deg,#3b0764,#831843,#1e0536)', 'linear-gradient(155deg,#0f172a,#1e3a8a)', 'linear-gradient(155deg,#064e3b,#047857)', 'linear-gradient(155deg,#7c2d12,#be123c)'];
window.cycleStoryBg = function () {
  _bgIdx = (_bgIdx + 1) % _bgs.length;
  const c = document.getElementById('story-studio-canvas');
  if (c) c.style.background = _bgs[_bgIdx];
};
window.toggleStoryPrivacy = function () {
  const lbl = document.getElementById('st-priv-lbl');
  if (lbl) lbl.textContent = lbl.textContent === 'Public' ? 'Followers' : 'Public';
};

/* ================= 4. INBOX PAGE (4 TABS + SEARCH + PHOTO/VIDEO/VOICE/REACTION CHAT) ================= */
(function upgradeInboxHeader() {
  const scr = document.getElementById('screen-inbox'); if (!scr) return;
  const hdr = scr.querySelector('.top-header');
  if (hdr && !document.getElementById('inbox-pro-actions')) {
    const act = document.createElement('div');
    act.id = 'inbox-pro-actions';
    act.style.cssText = 'display:flex;gap:6px;';
    act.innerHTML = `<button class="icon-btn" onclick="toggleInboxSearch()">🔍</button><button class="icon-btn" onclick="openProfileSettingsModal()">⚙️</button>`;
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
  if (typeof window.renderDMUsers === 'function') window.renderDMUsers();
};

const _origRenderDMPro = window.renderDMUsers;
window.renderDMUsers = function () {
  const box = document.getElementById('dm-list-box'); if (!box) return;
  const liveRooms = (window.tikkiLiveCtx && window.tikkiLiveCtx.rooms) || [];
  let list = (state.usersList || []).filter(u => !(state.blockedUsers || []).includes(u.id));
  if (inboxSearchTerm) list = list.filter(u => (u.handle + u.name).toLowerCase().includes(inboxSearchTerm));
  if (inboxFilterTab === 'primary') list = list.filter(u => u.youFollow && u.followsYou);
  else if (inboxFilterTab === 'requests') list = list.filter(u => u.followsYou && !u.youFollow);
  else if (inboxFilterTab === 'unread') list = list.filter(u => u.messages && u.messages.length && u.messages[u.messages.length - 1].from === 'them');

  if (!list.length) {
    box.innerHTML = '<div class="card-box" style="text-align:center;color:#c4b5fd;font-size:12px;">Is tab mein abhi koi chat nahi hai.</div>';
    return;
  }
  box.innerHTML = list.map(u => {
    const mutual = u.youFollow && u.followsYou;
    const isLive = liveRooms.some(r => r.active && r.hostUid === u.id);
    const lastMsg = u.messages && u.messages.length ? u.messages[u.messages.length - 1].text : (mutual ? 'Say Hi 👋' : 'Follow back to chat');
    const av = u.dpUrl ? `background-image:url('${u.dpUrl}');` : '';
    const btn = mutual
      ? `<button class="follow-btn" style="background:linear-gradient(90deg,#facc15,#eab308);color:#2e1065;font-weight:800;" onclick="openChatWithUser('${u.id}')">💬 Chat</button>`
      : `<button class="follow-btn ${u.youFollow ? 'following' : ''}" onclick="toggleUserFollow('${u.id}')">${u.youFollow ? 'Following' : '+ Follow Back'}</button>`;
    return `
      <div class="card-box" style="padding:11px 12px;margin-bottom:8px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
          <div style="display:flex;align-items:center;gap:9px;min-width:0;cursor:pointer;" onclick="openUserPublicProfile('${u.id}')">
            <div class="mini-avatar ${isLive ? 'live-dp-ring' : ''}" style="width:40px;height:40px;${av}">${u.dpUrl ? '' : '👤'}</div>
            <div style="min-width:0;">
              <div style="font-size:13px;font-weight:800;">${esc(u.handle)} ${isLive ? '<span style="background:#ef4444;font-size:9px;padding:1px 5px;border-radius:6px;">LIVE</span>' : ''}</div>
              <div style="font-size:11px;color:#c4b5fd;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:170px;">${esc(lastMsg)}</div>
            </div>
          </div>
          ${btn}
        </div>
      </div>`;
  }).join('');
};

// Enhanced Chat Modal with Photo/Video/Voice/Emoji/Gift/3-dot Menu
const _origRenderChatPro = window.renderChatModal;
window.renderChatModal = function () {
  if (_origRenderChatPro) _origRenderChatPro();
  const mc = document.getElementById('modal-content');
  const u = (state.usersList || []).find(x => x.id === state.activeChatUserId);
  if (!mc || !u || document.getElementById('dm-pro-tools')) return;

  const tools = document.createElement('div');
  tools.id = 'dm-pro-tools';
  tools.style.cssText = 'display:flex;gap:6px;margin-bottom:8px;overflow-x:auto;';
  tools.innerHTML = `
    <label class="t-chip" style="cursor:pointer;">📷 Photo<input type="file" accept="image/*" style="display:none;" onchange="sendChatMedia(event,'photo')" /></label>
    <label class="t-chip" style="cursor:pointer;">🎥 Video<input type="file" accept="video/*" style="display:none;" onchange="sendChatMedia(event,'video')" /></label>
    <button class="t-chip" onclick="sendQuickChatEmoji('❤️')">❤️</button>
    <button class="t-chip" onclick="sendQuickChatEmoji('😍')">😍</button>
    <button class="t-chip" onclick="sendQuickChatEmoji('🔥')">🔥</button>
    <button class="t-chip" onclick="closeModal();openVideoGiftModal()">🎁 Gift</button>
    <button class="t-chip" onclick="openChatThreeDot('${u.id}')">⋮</button>`;
  const inputRow = mc.querySelector('.live-input-row');
  if (inputRow) mc.insertBefore(tools, inputRow);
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
  document.getElementById('modal-content').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <span style="font-size:15px;font-weight:800;">⋮ Chat Options</span>
      <button class="icon-btn" onclick="renderChatModal()">←</button>
    </div>
    <button class="follow-btn" style="width:100%;padding:11px;margin-bottom:8px;background:#230c4a;" onclick="openUserPublicProfile('${uid}')">👤 View Profile</button>
    <button class="follow-btn" style="width:100%;padding:11px;margin-bottom:8px;background:#230c4a;" onclick="if(${isMuted}) mutedChats=mutedChats.filter(x=>x!=='${uid}'); else mutedChats.push('${uid}'); savePref('tn_muted_chats',mutedChats); showToast('🔔 Updated!'); renderChatModal();">${isMuted ? '🔊 Unmute Chat' : '🔕 Mute Chat'}</button>
    <button class="follow-btn" style="width:100%;padding:11px;margin-bottom:8px;background:#230c4a;" onclick="reportCloudUser && reportCloudUser('${uid}')">🚩 Report User</button>
    <button class="primary-btn" style="background:#ef4444;" onclick="blockUserById('${uid}');closeModal()">🚫 Block User</button>`;
};

/* ================= 5. ONE UNIFIED SETTINGS & PRIVACY PAGE (MY PROFILE ONLY) ================= */
(function initUnifiedSettings() {
  const inboxGear = document.querySelector('#inbox-pro-actions button[onclick*="Settings"]');
  if (inboxGear) inboxGear.remove();

  const profHdr = document.querySelector('#screen-profile .top-header');
  if (profHdr) {
    const titleEl = profHdr.querySelector('.brand-title');
    profHdr.innerHTML = '';
    if (titleEl) profHdr.appendChild(titleEl);
    const sBtn = document.createElement('button');
    sBtn.id = 'profile-main-settings-btn';
    sBtn.className = 'follow-btn';
    sBtn.style.cssText = 'padding:7px 14px;font-size:12px;background:linear-gradient(90deg,#3b1373,#7e22ce);border:1px solid rgba(168,85,247,0.65);';
    sBtn.textContent = '⚙️ Settings';
    sBtn.onclick = () => window.openProfileSettingsModal();
    profHdr.appendChild(sBtn);
  }
  document.querySelectorAll('#screen-profile .card-box').forEach(card => {
    if (card.textContent.includes('Account, Safety') || card.textContent.includes('Delete My Account')) {
      card.style.display = 'none';
    }
  });
  document.querySelectorAll('#screen-profile button[onclick*="Settings"], #screen-profile button[onclick*="settings"]').forEach(btn => {
    if (btn.id !== 'profile-main-settings-btn') btn.style.display = 'none';
  });
})();

function ensureSettingsOverlay() {
  let ov = document.getElementById('overlay-settings-page');
  if (ov) return ov;
  ov = document.createElement('div');
  ov.id = 'overlay-settings-page';
  ov.className = 'overlay-screen';
  ov.style.zIndex = '48';
  document.querySelector('.app-shell')?.appendChild(ov);
  return ov;
}

window.closeUnifiedSettingsPage = function () {
  document.getElementById('overlay-settings-page')?.classList.remove('active');
};

window.openLogoutConfirmModal = function () {
  const mb = document.getElementById('modal-backdrop');
  if (mb) mb.style.zIndex = '95';
  document.getElementById('modal-content').innerHTML = `
    <div style="text-align:center;margin-bottom:12px;">
      <div style="font-size:36px;">🚪</div>
      <div style="font-size:16px;font-weight:900;color:#fca5a5;">Logout from Tikki Nova?</div>
      <div style="font-size:12px;color:#d8b4fe;margin-top:6px;">Kya aap sach mein apne account se Logout karna chahte hain?</div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
      <button class="primary-btn" style="background:#230c4a;" onclick="closeModal()">Cancel</button>
      <button class="primary-btn" style="background:#ef4444;" onclick="closeModal();closeUnifiedSettingsPage();logoutToLogin()">Yes, Logout</button>
    </div>`;
  document.getElementById('modal-backdrop').classList.add('active');
};

window.openProfileSettingsModal = function () {
  const blkCnt = (state.blockedUsers || []).length;
  const ov = ensureSettingsOverlay();
  ov.innerHTML = `
    <div class="top-header">
      <div class="brand-row">
        <button class="icon-btn" onclick="closeUnifiedSettingsPage()">←</button>
        <div class="brand-title"><span>Settings &</span> <span class="nova">Privacy</span></div>
      </div>
    </div>
    <div class="section-pad" style="overflow-y:auto;flex:1;padding-bottom:24px;">
      <button class="follow-btn" style="width:100%;padding:12px;font-size:13px;background:#230c4a;margin-bottom:9px;text-align:left;" onclick="openEditProfileModal()">✏️ Edit Profile, DP & Bio</button>
      <button class="follow-btn" style="width:100%;padding:12px;font-size:13px;background:#230c4a;margin-bottom:9px;text-align:left;" onclick="openRankingModal && openRankingModal()">🏆 Daily & Monthly Ranking</button>
      <button class="follow-btn" style="width:100%;padding:12px;font-size:13px;background:#230c4a;margin-bottom:9px;text-align:left;" onclick="openPrivacySettingsSub()">🔒 Privacy Settings</button>
      <button class="follow-btn" style="width:100%;padding:12px;font-size:13px;background:#230c4a;margin-bottom:9px;text-align:left;" onclick="openNotifSettingsSub()">🔔 Notification Settings</button>
      <button class="follow-btn" style="width:100%;padding:12px;font-size:13px;background:#230c4a;margin-bottom:9px;text-align:left;" onclick="closeUnifiedSettingsPage();openWallet('buy')">💳 Wallet, Coins & KYC</button>
      <button class="follow-btn" style="width:100%;padding:12px;font-size:13px;background:#230c4a;margin-bottom:9px;text-align:left;" onclick="openAiHelpModal()">🤖 Help & AI Support</button>
      <button class="follow-btn" style="width:100%;padding:12px;font-size:13px;background:#230c4a;border-color:#a855f7;margin-bottom:9px;text-align:left;" onclick="openBlockedUsersModal()">🚫 Blocked Users (${blkCnt})</button>
      <button class="follow-btn" style="width:100%;padding:12px;font-size:13px;background:#230c4a;margin-bottom:9px;text-align:left;" onclick="openLegalModal('privacy')">📜 Privacy Policy</button>
      <button class="follow-btn" style="width:100%;padding:12px;font-size:13px;background:#230c4a;margin-bottom:9px;text-align:left;" onclick="openLegalModal('terms')">📄 Terms & Community Rules</button>
      <button class="follow-btn" style="width:100%;padding:12px;font-size:13px;background:rgba(239,68,68,0.2);border-color:#ef4444;color:#fca5a5;margin-bottom:9px;text-align:left;" onclick="openDeleteAccountModal()">🗑️ Delete My Account</button>
      <button class="primary-btn" style="background:#ef4444;margin-top:4px;" onclick="openLogoutConfirmModal()">🚪 Logout</button>
    </div>`;
  ov.classList.add('active');
};
window.openSettingsModal = window.openProfileSettingsModal;

window.openPrivacySettingsSub = function () {
  const mb = document.getElementById('modal-backdrop'); if (mb) mb.style.zIndex = '95';
  document.getElementById('modal-content').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
      <span style="font-size:15.5px;font-weight:800;">🔒 Privacy Settings</span>
      <button class="icon-btn" onclick="closeModal()">✕</button>
    </div>
    <div class="viewer-row"><span>Private Account</span><button class="follow-btn" onclick="userSettings.privateAccount=!userSettings.privateAccount;savePref('tn_user_settings',userSettings);openPrivacySettingsSub()">${userSettings.privateAccount ? 'ON' : 'OFF'}</button></div>
    <div class="viewer-row"><span>Who Can Message</span><button class="follow-btn" onclick="userSettings.whoMsg=userSettings.whoMsg==='mutual'?'everyone':'mutual';savePref('tn_user_settings',userSettings);openPrivacySettingsSub()">${userSettings.whoMsg === 'mutual' ? 'Mutual Only' : 'Everyone'}</button></div>
    <div class="viewer-row"><span>Who Can View Story</span><button class="follow-btn" onclick="userSettings.whoStory=userSettings.whoStory==='all'?'followers':'all';savePref('tn_user_settings',userSettings);openPrivacySettingsSub()">${userSettings.whoStory === 'all' ? 'Public' : 'Followers'}</button></div>`;
  document.getElementById('modal-backdrop').classList.add('active');
};

window.openNotifSettingsSub = function () {
  const mb = document.getElementById('modal-backdrop'); if (mb) mb.style.zIndex = '95';
  document.getElementById('modal-content').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
      <span style="font-size:15.5px;font-weight:800;">🔔 Notification Settings</span>
      <button class="icon-btn" onclick="closeModal()">✕</button>
    </div>
    <div class="viewer-row"><span>❤️ Likes Notifications</span><button class="follow-btn" onclick="userSettings.notifLikes=!userSettings.notifLikes;savePref('tn_user_settings',userSettings);openNotifSettingsSub()">${userSettings.notifLikes ? 'ON' : 'OFF'}</button></div>
    <div class="viewer-row"><span>💬 Comments Notifications</span><button class="follow-btn" onclick="userSettings.notifComments=!userSettings.notifComments;savePref('tn_user_settings',userSettings);openNotifSettingsSub()">${userSettings.notifComments ? 'ON' : 'OFF'}</button></div>
    <div class="viewer-row"><span>➕ New Followers Alerts</span><button class="follow-btn" onclick="userSettings.notifFollows=!userSettings.notifFollows;savePref('tn_user_settings',userSettings);openNotifSettingsSub()">${userSettings.notifFollows ? 'ON' : 'OFF'}</button></div>
    <div class="viewer-row"><span>🔴 LIVE Alerts</span><button class="follow-btn" onclick="userSettings.notifLive=!userSettings.notifLive;savePref('tn_user_settings',userSettings);openNotifSettingsSub()">${userSettings.notifLive ? 'ON' : 'OFF'}</button></div>`;
  document.getElementById('modal-backdrop').classList.add('active');
};

if (window._allCloudPosts && window._allCloudPosts.length && typeof window.renderCloudHomeAndReels === 'function') {
  window.renderCloudHomeAndReels();
}