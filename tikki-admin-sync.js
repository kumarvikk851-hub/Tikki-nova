import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-app.js";
import { getAuth, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";
import { getFirestore, doc, onSnapshot, updateDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";

const APP_VERSION = "1.0.0";

const firebaseConfig = {
  apiKey: "AIzaSyA6C4A2iLh7IxIZYJIL0NMr2TaCRCYLlns",
  authDomain: "tikki-87f96.firebaseapp.com",
  projectId: "tikki-87f96",
  storageBucket: "tikki-87f96.firebasestorage.app",
  messagingSenderId: "261597745927",
  appId: "1:261597745927:web:44f9b7e0371fef02b72ba2",
  measurementId: "G-9L5SLTMSVZ"
};

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

function cmpVer(a, b) {
  const pa = String(a || "1.0.0").split(".").map(Number);
  const pb = String(b || "1.0.0").split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) < (pb[i] || 0)) return -1;
    if ((pa[i] || 0) > (pb[i] || 0)) return 1;
  }
  return 0;
}

function getOrCreateOverlay(id) {
  let el = document.getElementById(id);
  if (!el) {
    el = document.createElement("div");
    el.id = id;
    document.body.appendChild(el);
  }
  return el;
}

function removeOverlay(id) {
  const el = document.getElementById(id);
  if (el) el.remove();
}

function showBlockingScreen(id, title, msg, btnText, btnUrl) {
  const el = getOrCreateOverlay(id);
  el.style.cssText = "position:fixed;inset:0;z-index:999999;background:rgba(15,7,32,0.97);display:flex;align-items:center;justify-content:center;padding:24px;text-align:center;color:#fff;font-family:system-ui,sans-serif;";
  el.innerHTML = `
    <div style="max-width:360px;background:#1b1035;border:1px solid rgba(245,183,0,0.4);border-radius:20px;padding:26px;">
      <h2 style="color:#f5b700;margin:0 0 12px 0;">${esc(title)}</h2>
      <p style="color:#d8ccf2;font-size:15px;line-height:1.5;margin:0 0 18px 0;">${esc(msg)}</p>
      ${btnText && btnUrl ? `<a href="${esc(btnUrl)}" target="_blank" style="display:inline-block;background:#f5b700;color:#111;font-weight:800;padding:12px 22px;border-radius:12px;text-decoration:none;">${esc(btnText)}</a>` : ""}
    </div>
  `;
}

// 1. Live App Config Listener
onSnapshot(doc(db, "app_config", "settings"), (snap) => {
  if (!snap.exists()) return;
  const d = snap.data();
  window.TIKKI_ADMIN_CONFIG = d;
  window.dispatchEvent(new CustomEvent("tikkiAdminConfig", { detail: d }));

  // Maintenance Mode
  if (d.maintenanceMode === true) {
    showBlockingScreen("tikki-maint-overlay", "🛠️ Under Maintenance", d.maintenanceMessage || "App update ho raha hai, kuch der mein wapas aayein.");
  } else {
    removeOverlay("tikki-maint-overlay");
  }

  // Force Update
  if (d.forceUpdate === true && d.minVersion && cmpVer(APP_VERSION, d.minVersion) < 0) {
    showBlockingScreen("tikki-update-overlay", "🚀 Update Available", "Naya version aa gaya hai. Kripya app update karein.", "Update Now", d.updateUrl || "https://play.google.com/store/apps/details?id=com.tikkinova.app");
  } else {
    removeOverlay("tikki-update-overlay");
  }

  // Live Banner Text
  if (d.bannerText && d.bannerText.trim()) {
    const b = getOrCreateOverlay("tikki-live-banner");
    b.style.cssText = "position:fixed;top:0;left:0;right:0;z-index:99990;background:linear-gradient(90deg,#f5b700,#ff8c00);color:#111;font-weight:800;font-size:13px;padding:6px 34px 6px 12px;text-align:center;font-family:system-ui,sans-serif;";
    b.innerHTML = `${esc(d.bannerText)} <span id="tikki-banner-x" style="position:absolute;right:10px;top:4px;cursor:pointer;font-size:16px;">✕</span>`;
    document.getElementById("tikki-banner-x").onclick = () => b.remove();
  } else {
    removeOverlay("tikki-live-banner");
  }

  // Live Notice Popup
  const noticeKey = String(d.noticeUpdatedAt?.seconds || d.liveNoticeMessage || "");
  let seen = "";
  try { seen = localStorage.getItem("tikki_seen_notice") || ""; } catch {}
  if (d.liveNoticeActive === true && (d.liveNoticeTitle || d.liveNoticeMessage) && seen !== noticeKey) {
    const n = getOrCreateOverlay("tikki-notice-overlay");
    n.style.cssText = "position:fixed;inset:0;z-index:999995;background:rgba(0,0,0,0.75);display:flex;align-items:center;justify-content:center;padding:24px;font-family:system-ui,sans-serif;";
    n.innerHTML = `
      <div style="max-width:360px;width:100%;background:#1b1035;border:1px solid #f5b700;border-radius:18px;padding:22px;text-align:center;color:#fff;">
        <h3 style="color:#f5b700;margin:0 0 10px 0;">${esc(d.liveNoticeTitle || "📢 Notice")}</h3>
        <p style="color:#e2d9f3;font-size:14px;line-height:1.5;margin:0 0 18px 0;">${esc(d.liveNoticeMessage || "")}</p>
        <button id="tikki-notice-ok" style="background:#f5b700;color:#111;border:none;border-radius:10px;padding:10px 24px;font-weight:800;cursor:pointer;">OK</button>
      </div>
    `;
    document.getElementById("tikki-notice-ok").onclick = () => {
      try { localStorage.setItem("tikki_seen_notice", noticeKey); } catch {}
      n.remove();
    };
  } else {
    removeOverlay("tikki-notice-overlay");
  }
});

// 2. Live Online Presence + Live Block Check
let userUnsub = null;
let pingTimer = null;

onAuthStateChanged(auth, (user) => {
  if (userUnsub) { try { userUnsub(); } catch {} userUnsub = null; }
  if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
  removeOverlay("tikki-blocked-overlay");

  if (!user) return;
  const uRef = doc(db, "users", user.uid);
  const pingOnline = () => updateDoc(uRef, { isOnline: true, lastSeen: serverTimestamp() }).catch(() => {});
  pingOnline();
  pingTimer = setInterval(pingOnline, 60000);

  userUnsub = onSnapshot(uRef, (snap) => {
    if (!snap.exists()) return;
    if (snap.data().isBlocked === true) {
      showBlockingScreen("tikki-blocked-overlay", "🚫 Account Blocked", "Aapka account Admin dwara block kar diya gaya hai.");
      signOut(auth).catch(() => {});
    } else {
      removeOverlay("tikki-blocked-overlay");
    }
  });
});