import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";
import {
  getFirestore, doc, addDoc, updateDoc, onSnapshot,
  collection, increment
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";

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

export const TIKKI_GIFTS = [
  { id: 'heart',    emoji: '❤️', name: 'Heart',        cost: 10,    tier: 1, dur: 3200, desc: 'Growing Red Heart + Floating Hearts' },
  { id: 'rose',     emoji: '🌹', name: 'Rose',         cost: 20,    tier: 1, dur: 3400, desc: 'Red Rose + Falling Petals' },
  { id: 'bouquet',  emoji: '💐', name: 'Bouquet',      cost: 50,    tier: 2, dur: 3600, desc: 'Big Bouquet + Colorful Petals Rain' },
  { id: 'cake',     emoji: '🎂', name: 'Cake',         cost: 100,   tier: 2, dur: 3800, desc: 'Birthday Cake + Candles + Confetti' },
  { id: 'diamond',  emoji: '💎', name: '10 Diamonds',  cost: 500,   tier: 3, dur: 4000, desc: '10 Spinning Diamonds + Sparkles' },
  { id: 'crown',    emoji: '👑', name: 'Crown',        cost: 1000,  tier: 3, dur: 4200, desc: 'Golden Crown + Royal Magic Glow' },
  { id: 'car',      emoji: '🚗', name: 'Car',          cost: 5000,  tier: 4, dur: 4500, desc: 'Luxury Car Drive + Smoke + Engine Sound' },
  { id: 'palace',   emoji: '🏰', name: 'Royal Palace', cost: 10000, tier: 4, dur: 4800, desc: 'Royal Palace Gates + Fireworks' },
  { id: 'proposal', emoji: '💍', name: 'Proposal',     cost: 15000, tier: 5, dur: 5200, desc: 'Diamond Ring Open + PROPOSAL' },
  { id: 'marriage', emoji: '💒', name: 'Marriage',     cost: 30000, tier: 5, dur: 5800, desc: 'Wedding Stage + Flowers + GRAND MARRIAGE' }
];

window.TIKKI_GIFTS = TIKKI_GIFTS;

let selectedGiftId = 'heart';
let giftQueue = [];
let isPlayingGift = false;
let currentGiftTimer = null;
let currentOverlayEl = null;
let giftsUnsub = null;
let attachedHostUid = null;
let joinedAtTs = 0;
let seenGiftIds = new Set();
window._giftSoundMuted = false;

function esc(s) {
  return typeof escapeHtml === 'function' ? escapeHtml(s) : String(s || '').replace(/[<>&"']/g, '');
}

/* ================= 10 CUSTOM GIFT SOUNDS (WEB AUDIO API) ================= */
function playGiftSound(giftId) {
  if (window._giftSoundMuted) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!window._tnGiftAudioCtx) window._tnGiftAudioCtx = new AC();
    const ctx = window._tnGiftAudioCtx;
    if (ctx.state === 'suspended') ctx.resume();
    const now = ctx.currentTime;

    const playSeq = (freqs, type, step, dur, vol = 0.16) => {
      freqs.forEach((f, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(f, now + i * step);
        gain.gain.setValueAtTime(0.001, now + i * step);
        gain.gain.exponentialRampToValueAtTime(vol, now + i * step + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * step + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * step);
        osc.stop(now + i * step + dur + 0.04);
      });
    };

    if (giftId === 'heart') {
      playSeq([440, 554.37, 659.25, 880], 'sine', 0.14, 0.45, 0.15);
    } else if (giftId === 'rose') {
      playSeq([523.25, 659.25, 783.99, 659.25, 1046.5], 'sine', 0.12, 0.45, 0.15);
    } else if (giftId === 'bouquet') {
      playSeq([587.33, 739.99, 880, 1174.66, 880, 1174.66], 'triangle', 0.1, 0.4, 0.16);
    } else if (giftId === 'cake') {
      playSeq([392, 392, 440, 392, 523.25, 493.88, 392, 392, 440, 392, 587.33, 523.25], 'triangle', 0.15, 0.35, 0.18);
    } else if (giftId === 'diamond') {
      playSeq([1046.5, 1318.5, 1567.98, 2093, 1567.98, 2093], 'sine', 0.09, 0.45, 0.14);
    } else if (giftId === 'crown') {
      playSeq([392, 523.25, 659.25, 783.99, 1046.5, 1046.5], 'sawtooth', 0.13, 0.5, 0.09);
    } else if (giftId === 'car') {
      // Car engine rev effect
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(65, now);
      osc.frequency.exponentialRampToValueAtTime(220, now + 0.7);
      osc.frequency.exponentialRampToValueAtTime(110, now + 1.1);
      osc.frequency.exponentialRampToValueAtTime(280, now + 1.9);
      g.gain.setValueAtTime(0.01, now);
      g.gain.linearRampToValueAtTime(0.14, now + 0.25);
      g.gain.exponentialRampToValueAtTime(0.001, now + 2.3);
      osc.connect(g); g.connect(ctx.destination);
      osc.start(now); osc.stop(now + 2.4);
    } else if (giftId === 'palace') {
      playSeq([261.63, 329.63, 392, 523.25, 659.25, 783.99, 1046.5], 'triangle', 0.16, 0.65, 0.2);
    } else if (giftId === 'proposal') {
      playSeq([440, 554.37, 659.25, 880, 1108.73, 1318.51, 880], 'sine', 0.17, 0.7, 0.18);
    } else if (giftId === 'marriage') {
      playSeq([392, 523.25, 523.25, 523.25, 392, 587.33, 493.88, 523.25, 659.25, 783.99, 1046.5], 'triangle', 0.16, 0.6, 0.2);
    }
  } catch {}
}

/* ================= 10 CUSTOM ANIMATIONS + GIFT QUEUE ================= */
function injectGiftFxStyles() {
  if (document.getElementById('tn-gift-fx-css')) return;
  const st = document.createElement('style');
  st.id = 'tn-gift-fx-css';
  st.textContent = `
    @keyframes tnGiftRise { 0% { transform:translateY(40px) scale(0.5); opacity:0; } 20% { opacity:1; } 100% { transform:translateY(-380px) scale(1.3) rotate(18deg); opacity:0; } }
    @keyframes tnGiftRain { 0% { transform:translateY(-40px) rotate(0deg); opacity:0; } 15% { opacity:1; } 100% { transform:translateY(460px) rotate(320deg); opacity:0; } }
    @keyframes tnHeartGrow { 0% { transform:scale(0.3); opacity:0; } 45% { transform:scale(1.35); opacity:1; } 70% { transform:scale(1.1); } 100% { transform:scale(1.25); opacity:1; } }
    @keyframes tnCarDrive { 0% { transform:translateX(-240px) scale(0.85); opacity:0; } 18% { opacity:1; } 55% { transform:translateX(0px) scale(1.15); } 100% { transform:translateX(260px) scale(0.95); opacity:0; } }
    @keyframes tnSpinZoom { 0% { transform:scale(0.2) rotate(0deg); opacity:0; } 40% { transform:scale(1.2) rotate(180deg); opacity:1; } 100% { transform:scale(1) rotate(360deg); opacity:1; } }
    @keyframes tnCrownDrop { 0% { transform:translateY(-90px) scale(0.5); opacity:0; } 55% { transform:translateY(0) scale(1.22); opacity:1; } 100% { transform:translateY(-4px) scale(1.08); opacity:1; } }
    @keyframes tnGatesOpen { 0% { letter-spacing:0px; transform:scale(0.6); opacity:0; } 50% { letter-spacing:6px; transform:scale(1.15); opacity:1; } 100% { letter-spacing:2px; transform:scale(1); opacity:1; } }
    @keyframes tnRingOpen { 0% { transform:scale(0.3) rotateX(65deg); opacity:0; } 50% { transform:scale(1.25) rotateX(0deg); opacity:1; } 100% { transform:scale(1.08); opacity:1; } }
  `;
  document.head.appendChild(st);
}

function buildParticles(icons, animName, count) {
  let out = '';
  for (let i = 0; i < count; i++) {
    const left = Math.round(4 + Math.random() * 90);
    const delay = (Math.random() * 1.1).toFixed(2);
    const sz = Math.round(18 + Math.random() * 20);
    const ic = icons[i % icons.length];
    const pos = animName === 'tnGiftRain' ? 'top:0;' : 'bottom:10%;';
    out += `<span style="position:absolute;${pos}left:${left}%;font-size:${sz}px;opacity:0;animation:${animName} 2.6s ease-out ${delay}s infinite;">${ic}</span>`;
  }
  return out;
}

function buildGiftVisualHtml(g) {
  if (g.id === 'heart') {
    return buildParticles(['❤️', '💖', '💕', '💗'], 'tnGiftRise', 20) +
      `<div style="font-size:88px;animation:tnHeartGrow 1.4s ease-out forwards;filter:drop-shadow(0 0 24px #f43f5e);">❤️</div>`;
  }
  if (g.id === 'rose') {
    return buildParticles(['🌹', '🌺', '🌸', '🥀'], 'tnGiftRain', 22) +
      `<div style="font-size:88px;animation:tnSpinZoom 1.2s ease-out forwards;filter:drop-shadow(0 0 24px #e11d48);">🌹</div>`;
  }
  if (g.id === 'bouquet') {
    return buildParticles(['💐', '🌸', '🌼', '🌺', '🌷'], 'tnGiftRain', 24) +
      `<div style="font-size:90px;animation:tnHeartGrow 1.3s ease-out forwards;filter:drop-shadow(0 0 24px #ec4899);">💐</div>`;
  }
  if (g.id === 'cake') {
    return buildParticles(['🎉', '🎊', '✨', '🕯️', '🎈'], 'tnGiftRain', 26) +
      `<div style="font-size:86px;animation:tnHeartGrow 1.1s ease-out forwards;">🎂</div>
       <div style="font-size:22px;margin-top:-12px;">🕯️🔥🕯️🔥🕯️</div>`;
  }
  if (g.id === 'diamond') {
    let ring = '';
    for (let i = 0; i < 10; i++) {
      const ang = i * 36;
      ring += `<span style="position:absolute;left:50%;top:50%;transform:rotate(${ang}deg) translate(56px) rotate(-${ang}deg);font-size:26px;filter:drop-shadow(0 0 10px #38bdf8);">💎</span>`;
    }
    return buildParticles(['✨', '💎', '💫', '⭐'], 'tnGiftRise', 20) +
      `<div style="position:relative;width:140px;height:140px;margin:0 auto;animation:tnSpinZoom 2.2s linear infinite;">${ring}<div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:52px;">💎</div></div>`;
  }
  if (g.id === 'crown') {
    return buildParticles(['✨', '🌟', '👑', '💛'], 'tnGiftRise', 22) +
      `<div style="font-size:96px;animation:tnCrownDrop 1.2s ease-out forwards;filter:drop-shadow(0 0 28px #facc15);">👑</div>`;
  }
  if (g.id === 'car') {
    return buildParticles(['💨', '✨', '⚡', '🔥'], 'tnGiftRise', 16) +
      `<div style="animation:tnCarDrive 2.8s ease-in-out infinite;display:inline-flex;align-items:center;gap:6px;">
        <span style="font-size:30px;">💨💨</span>
        <span style="font-size:88px;filter:drop-shadow(0 0 20px #38bdf8);">🚗</span>
        <span style="font-size:26px;">💡✨</span>
      </div>`;
  }
  if (g.id === 'palace') {
    return buildParticles(['🎆', '🎇', '✨', '🌟', '🔥'], 'tnGiftRise', 26) +
      `<div style="font-size:94px;animation:tnGatesOpen 1.4s ease-out forwards;filter:drop-shadow(0 0 30px #facc15);">🏰</div>
       <div style="font-size:15px;font-weight:900;color:#fde047;letter-spacing:2px;margin-top:4px;">✨ ROYAL PALACE ✨</div>`;
  }
  if (g.id === 'proposal') {
    return buildParticles(['❤️', '🌹', '💖', '✨', '🌸'], 'tnGiftRain', 28) +
      `<div style="font-size:94px;animation:tnRingOpen 1.4s ease-out forwards;filter:drop-shadow(0 0 30px #67e8f9);">💍</div>
       <div style="font-size:20px;font-weight:900;color:#fda4af;letter-spacing:3px;text-shadow:0 0 14px #f43f5e;margin-top:4px;">💍 PROPOSAL 💍</div>`;
  }
  // marriage (30,000)
  return buildParticles(['🌸', '🌹', '🎆', '🎇', '✨', '💐'], 'tnGiftRain', 32) +
    `<div style="font-size:94px;animation:tnHeartGrow 1.4s ease-out forwards;filter:drop-shadow(0 0 34px #facc15);">💒</div>
     <div style="font-size:21px;font-weight:900;background:linear-gradient(90deg,#fef08a,#f472b6,#fde047);-webkit-background-clip:text;-webkit-text-fill-color:transparent;letter-spacing:2.5px;margin-top:4px;">✨ GRAND MARRIAGE ✨</div>`;
}

function playSingleGiftAnimation(evt) {
  injectGiftFxStyles();
  const giftObj = TIKKI_GIFTS.find(x => x.id === evt.giftId) || { id: 'heart', emoji: evt.giftEmoji || '🎁', name: evt.giftName || 'Gift', cost: evt.coins || 10, dur: 3500 };

  const hostContainer = document.querySelector('#overlay-live.active .live-bg') || document.querySelector('.app-shell');
  if (!hostContainer) { finishCurrentGift(); return; }

  playGiftSound(giftObj.id);

  const ov = document.createElement('div');
  currentOverlayEl = ov;
  ov.style.cssText = 'position:absolute;inset:0;z-index:94;background:radial-gradient(circle,rgba(46,10,89,0.72),rgba(5,1,10,0.85));display:flex;flex-direction:column;align-items:center;justify-content:center;padding:18px;overflow:hidden;';

  const sDp = evt.senderDp ? `background-image:url('${evt.senderDp}');` : 'background:linear-gradient(135deg,#ec4899,#9333ea);';
  const rDp = evt.receiverDp ? `background-image:url('${evt.receiverDp}');` : 'background:linear-gradient(135deg,#facc15,#9333ea);';
  const bannerTxt = `${String(evt.senderName || evt.senderHandle || 'USER').toUpperCase()} SENT A ${String(giftObj.name).toUpperCase()} TO ${String(evt.receiverName || evt.receiverHandle || 'HOST').toUpperCase()}!`;

  ov.innerHTML = `
    <div style="position:absolute;top:14px;right:14px;z-index:10;display:flex;gap:8px;">
      <button class="follow-btn" style="background:rgba(0,0,0,0.65);border-color:#a855f7;" onclick="toggleGiftSoundMute()">${window._giftSoundMuted ? '🔇 Muted' : '🔊 Sound'}</button>
      <button class="follow-btn" style="background:rgba(0,0,0,0.65);border-color:#facc15;" onclick="skipCurrentGiftAnim()">⏭️ Skip</button>
    </div>

    <div style="position:relative;z-index:4;text-align:center;width:100%;">
      <div style="display:flex;align-items:center;justify-content:center;gap:14px;margin-bottom:16px;">
        <div style="text-align:center;">
          <div class="mini-avatar" style="width:48px;height:48px;margin:0 auto 4px;border:2px solid #facc15;${sDp}">${evt.senderDp ? '' : '👤'}</div>
          <div style="font-size:11px;font-weight:800;color:#fde047;">${esc(evt.senderHandle || evt.senderName)}</div>
        </div>
        <span style="font-size:22px;">➡️</span>
        <div style="text-align:center;">
          <div class="mini-avatar" style="width:48px;height:48px;margin:0 auto 4px;border:2px solid #4ade80;${rDp}">${evt.receiverDp ? '' : '👑'}</div>
          <div style="font-size:11px;font-weight:800;color:#86efac;">${esc(evt.receiverHandle || evt.receiverName)}</div>
        </div>
      </div>

      <div style="min-height:135px;display:flex;flex-direction:column;align-items:center;justify-content:center;position:relative;">
        ${buildGiftVisualHtml(giftObj)}
      </div>

      <div style="margin-top:14px;background:linear-gradient(90deg,rgba(147,51,234,0.92),rgba(236,72,153,0.92));border:2px solid #facc15;border-radius:18px;padding:10px 14px;box-shadow:0 0 28px rgba(250,204,21,0.5);">
        <div style="font-size:13px;font-weight:900;color:#fff;letter-spacing:0.4px;">${esc(bannerTxt)}</div>
        <div style="font-size:12px;font-weight:800;color:#fef08a;margin-top:3px;">${giftObj.emoji} ${esc(giftObj.name)} • 🪙 ${Number(giftObj.cost).toLocaleString('en-IN')} Coins</div>
      </div>
    </div>`;

  hostContainer.appendChild(ov);
  clearTimeout(currentGiftTimer);
  currentGiftTimer = setTimeout(finishCurrentGift, giftObj.dur || 3600);
}

function finishCurrentGift() {
  clearTimeout(currentGiftTimer);
  if (currentOverlayEl) {
    try { currentOverlayEl.remove(); } catch {}
    currentOverlayEl = null;
  }
  isPlayingGift = false;
  processGiftQueue();
}

window.skipCurrentGiftAnim = function () {
  finishCurrentGift();
};

window.toggleGiftSoundMute = function () {
  window._giftSoundMuted = !window._giftSoundMuted;
  showToast(window._giftSoundMuted ? '🔇 Gift Music Muted' : '🔊 Gift Music On');
};

function enqueueGiftAnim(evt) {
  giftQueue.push(evt);
  processGiftQueue();
}

function processGiftQueue() {
  if (isPlayingGift || !giftQueue.length) return;
  isPlayingGift = true;
  const next = giftQueue.shift();
  playSingleGiftAnimation(next);
}

/* ================= GIFT STORE MODAL ================= */
function renderGiftStoreHtml(contextType) {
  const gObj = TIKKI_GIFTS.find(x => x.id === selectedGiftId) || TIKKI_GIFTS[0];
  const cards = TIKKI_GIFTS.map(g => {
    const sel = g.id === gObj.id;
    return `
      <div class="pack-card ${sel ? 'selected' : ''}" style="padding:9px 6px;" onclick="selectStoreGift('${g.id}','${contextType}')">
        <div style="font-size:26px;">${g.emoji}</div>
        <div style="font-size:11.5px;font-weight:800;margin-top:2px;">${esc(g.name)}</div>
        <div style="font-size:11px;color:var(--gold);font-weight:800;">🪙 ${g.cost.toLocaleString('en-IN')}</div>
      </div>`;
  }).join('');

  return `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <div>
        <div style="font-size:16px;font-weight:900;">🎁 Tikki Gift Store</div>
        <div style="font-size:11px;color:#c4b5fd;">Balance: <b style="color:var(--gold);">🪙 ${state.coins.toLocaleString('en-IN')}</b> <span style="color:#4ade80;cursor:pointer;text-decoration:underline;margin-left:6px;" onclick="closeModal();closeLiveScreen && closeLiveScreen();openWallet('buy')">+ Buy Coins</span></div>
      </div>
      <div style="display:flex;gap:6px;align-items:center;">
        <button class="icon-btn" onclick="toggleGiftSoundMute()">${window._giftSoundMuted ? '🔇' : '🔊'}</button>
        <button class="icon-btn" onclick="closeModal()">✕</button>
      </div>
    </div>

    <div style="background:linear-gradient(135deg,#240a4d,#120429);border:1px solid #facc15;border-radius:16px;padding:10px 12px;display:flex;align-items:center;gap:12px;margin-bottom:10px;">
      <div style="font-size:38px;animation:tnHeartGrow 1.2s ease-in-out infinite alternate;">${gObj.emoji}</div>
      <div style="flex:1;">
        <div style="font-size:14px;font-weight:900;color:#fff;">${esc(gObj.name)} • <span style="color:var(--gold);">🪙 ${gObj.cost.toLocaleString('en-IN')}</span></div>
        <div style="font-size:11px;color:#d8b4fe;">${esc(gObj.desc)}</div>
      </div>
    </div>

    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;max-height:220px;overflow-y:auto;margin-bottom:12px;">
      ${cards}
    </div>

    <button class="gold-btn" onclick="confirmSendStoreGift('${contextType}')">🎁 Send ${esc(gObj.name)} (🪙 ${gObj.cost.toLocaleString('en-IN')})</button>`;
}

window.selectStoreGift = function (gid, contextType) {
  selectedGiftId = gid;
  document.getElementById('modal-content').innerHTML = renderGiftStoreHtml(contextType);
};

window.openLiveGiftStore = function () {
  document.getElementById('modal-backdrop').style.zIndex = '95';
  document.getElementById('modal-content').innerHTML = renderGiftStoreHtml('live');
  document.getElementById('modal-backdrop').classList.add('active');
};

window.openVideoGiftModal = function (target) {
  window._videoGiftTarget = (target && target.uid) ? target : null;
  document.getElementById('modal-backdrop').style.zIndex = '95';
  document.getElementById('modal-content').innerHTML = renderGiftStoreHtml('video');
  document.getElementById('modal-backdrop').classList.add('active');
};

window.confirmSendStoreGift = async function (contextType) {
  const u = auth.currentUser;
  if (!u) { showToast('⚠️ Pehle Login karein!'); return; }
  const gObj = TIKKI_GIFTS.find(x => x.id === selectedGiftId) || TIKKI_GIFTS[0];

  if (state.coins < gObj.cost) {
    closeModal();
    if (contextType === 'live' && typeof window.closeLiveScreen === 'function') window.closeLiveScreen();
    openWallet('buy');
    showToast(`⚠️ ${gObj.cost} Coins chahiye! Pehle Coins kharidein`);
    return;
  }

  // 1. Sender Coins deduct & save
  state.coins -= gObj.cost;
  updateAllCoinsUI();
  if (window.saveUserWalletToCloud) window.saveUserWalletToCloud();
  closeModal();

  const ctx = window.tikkiLiveCtx || {};
  const hostUid = contextType === 'live' ? (ctx.hostUid || u.uid) : '';
  const room = ctx.room || {};
  const vt = contextType === 'video' ? (window._videoGiftTarget || {}) : {};
  const receiverUid = hostUid || vt.uid || u.uid;
  const receiverName = (contextType === 'live' ? room.hostName : vt.name) || state.profile.name || 'Creator';
  const receiverHandle = (contextType === 'live' ? room.hostHandle : vt.handle) || state.profile.handle || '@Creator';
  const receiverDp = (contextType === 'live' ? room.hostDp : vt.dp) || '';

  const now = new Date();
  const dayKey = now.toISOString().slice(0, 10);
  const monthKey = now.toISOString().slice(0, 7);

  const giftEvt = {
    giftId: gObj.id,
    giftName: gObj.name,
    giftEmoji: gObj.emoji,
    coins: gObj.cost,
    senderUid: u.uid,
    senderName: state.profile.name || 'User',
    senderHandle: state.profile.handle || '@User',
    senderDp: (state.profile.dpUrl && state.profile.dpUrl.length < 35000) ? state.profile.dpUrl : '',
    receiverUid,
    receiverName,
    receiverHandle,
    receiverDp,
    context: contextType,
    dayKey,
    monthKey,
    createdAt: Date.now()
  };

  try {
    // 2. Permanent Gift Record (Daily/Monthly Ranking ke liye)
    await addDoc(collection(db, 'giftRecords'), giftEvt);

    // 3. Receiver Creator ko Diamonds / Gift Coins credit (100 Coins = 2 Diamonds)
    if (receiverUid && receiverUid !== u.uid) {
      const earnedDiamonds = Math.floor(gObj.cost / 50);
      const upd = { totalGiftCoinsReceived: increment(gObj.cost) };
      if (earnedDiamonds > 0) upd.diamonds = increment(earnedDiamonds);
      else upd.coins = increment(Math.floor(gObj.cost * 0.5));
      await updateDoc(doc(db, 'users', receiverUid), upd).catch(() => {});
    }

    // 4. LIVE room stats + real-time Gift Animation broadcast to all viewers
    if (contextType === 'live' && hostUid) {
      await updateDoc(doc(db, 'liveRooms', hostUid), {
        giftCount: increment(1),
        totalGiftCoins: increment(gObj.cost)
      }).catch(() => {});
      await addDoc(collection(db, 'liveRooms', hostUid, 'gifts'), giftEvt);
      await addDoc(collection(db, 'liveRooms', hostUid, 'chat'), {
        uid: u.uid,
        user: state.profile.handle || 'User',
        giftName: gObj.name,
        emoji: gObj.emoji,
        cost: gObj.cost,
        isGift: true,
        createdAt: Date.now()
      });
      // Hook for Step 5 PK Battle score
      if (typeof window.onTikkiLiveGiftSent === 'function') {
        window.onTikkiLiveGiftSent(gObj.cost);
      }
    } else {
      // Video / Reels gift local animation
      enqueueGiftAnim(giftEvt);
    }
    showToast(`🎉 Sent ${gObj.emoji} ${gObj.name}!`);
  } catch (err) {
    showToast('⚠️ Gift sync error: ' + (err.message || err));
  }
};

/* ================= REALTIME LIVE GIFT QUEUE LISTENER ================= */
setInterval(() => {
  const ctx = window.tikkiLiveCtx || {};
  const activeHost = ctx.hostUid;
  const isLiveOpen = document.getElementById('overlay-live')?.classList.contains('active');

  if (!isLiveOpen || !activeHost) {
    if (giftsUnsub) { try { giftsUnsub(); } catch {} giftsUnsub = null; }
    attachedHostUid = null;
    return;
  }

  if (attachedHostUid !== activeHost) {
    if (giftsUnsub) { try { giftsUnsub(); } catch {} }
    attachedHostUid = activeHost;
    joinedAtTs = Date.now() - 2500;
    seenGiftIds.clear();

    giftsUnsub = onSnapshot(collection(db, 'liveRooms', activeHost, 'gifts'), snap => {
      const fresh = [];
      snap.docChanges().forEach(ch => {
        if (ch.type === 'added') {
          const d = ch.doc.data();
          if (!seenGiftIds.has(ch.doc.id) && (d.createdAt || 0) >= joinedAtTs) {
            seenGiftIds.add(ch.doc.id);
            fresh.push(d);
          }
        }
      });
      fresh.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      fresh.forEach(evt => enqueueGiftAnim(evt));
    });
  }
}, 400);