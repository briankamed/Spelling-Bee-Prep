// Optional cloud sync with Firebase (username + PIN login, progress in Firestore).
// If Firebase can't load (offline / blocked), the site keeps working with local-only progress.
(function () {
  "use strict";
  const cfg = window.BEE_FIREBASE_CONFIG;
  const API = { available: false, user: null, status: "idle", error: "", lastSync: null };
  let auth = null, db = null, hooks = null, chain = Promise.resolve(), timer = null;

  const clean = u => String(u || "").trim().toLowerCase();
  const toEmail = u => clean(u) + "@beeprep.example.com";
  const nameOf = user => (user && user.email ? user.email.split("@")[0] : "");

  function friendly(e) {
    const c = (e && e.code) || "";
    if (c === "auth/email-already-in-use") return "That username is already taken. Try another, or log in.";
    if (["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found", "auth/invalid-login-credentials"].includes(c)) return "Wrong username or PIN.";
    if (c === "auth/weak-password") return "The PIN needs at least 6 characters.";
    if (c === "auth/configuration-not-found") return "Firebase Authentication isn't set up yet: open Build → Authentication → Get started, then enable Email/Password.";
    if (c === "auth/operation-not-allowed") return "Logins aren't switched on yet in Firebase (Authentication → Sign-in method → Email/Password).";
    if (c === "auth/too-many-requests") return "Too many tries. Wait a few minutes and try again.";
    if (c === "auth/network-request-failed" || c === "unavailable") return "No internet connection right now.";
    if (c === "permission-denied") return "The cloud database refused the request. Check the Firestore rules are published.";
    if (c === "failed-precondition" || c === "not-found") return "The Firestore database isn't created yet in Firebase.";
    return (e && e.message) ? e.message : "Something went wrong.";
  }
  function setStatus(s, err) {
    API.status = s; API.error = err || "";
    hooks && hooks.onStatus && hooks.onStatus();
  }
  const strip = d => ({ v: d.v, days: d.days, sessions: d.sessions, words: d.words });

  async function doSync() {
    if (!API.user) return;
    setStatus("syncing");
    try {
      const ref = db.collection("users").doc(API.user.uid);
      const snap = await ref.get();
      // Local progress that belongs to a different account must never leak into this one.
      const owner = hooks.getOwner();
      if (owner && owner !== API.user.uid) hooks.wipeLocal();
      let merged = hooks.getData();
      if (snap.exists) {
        const cloud = JSON.parse(snap.data().data);
        merged = hooks.merge(merged, cloud);
      }
      hooks.setData(merged, API.user.uid);
      await ref.set({ data: JSON.stringify(strip(merged)), updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
      API.lastSync = new Date();
      setStatus("ok");
    } catch (e) { setStatus("error", friendly(e)); }
  }
  API.syncNow = function () {
    if (!API.user) return Promise.resolve();
    chain = chain.then(doSync).catch(() => {});
    return chain;
  };
  API.schedule = function () {
    if (!API.user) return;
    clearTimeout(timer);
    timer = setTimeout(API.syncNow, 1500);
  };
  API.overwrite = async function (data) {
    if (!API.user) return;
    try {
      await db.collection("users").doc(API.user.uid).set({ data: JSON.stringify(strip(data)), updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
      API.lastSync = new Date(); setStatus("ok");
    } catch (e) { setStatus("error", friendly(e)); }
  };
  function checkCreds(username, pin) {
    const u = clean(username);
    if (!/^[a-z0-9_]{3,20}$/.test(u)) throw new Error("Username: 3–20 letters, numbers or underscores.");
    if (String(pin).length < 6) throw new Error("The PIN needs at least 6 characters.");
    return u;
  }
  API.signUp = async function (username, pin) {
    const u = checkCreds(username, pin);
    try { await auth.createUserWithEmailAndPassword(toEmail(u), pin); } catch (e) { throw new Error(friendly(e)); }
  };
  API.signIn = async function (username, pin) {
    const u = checkCreds(username, pin);
    try { await auth.signInWithEmailAndPassword(toEmail(u), pin); } catch (e) { throw new Error(friendly(e)); }
  };
  API.signOut = async function () {
    // Save anything pending first, then clear this device so the next person starts fresh.
    clearTimeout(timer);
    await API.syncNow();
    if (API.status === "error") throw new Error("Couldn't save progress to the cloud (" + API.error + "). Stay logged in until you're back online.");
    await auth.signOut();
    hooks.wipeLocal();
  };
  API.username = () => nameOf(API.user);

  API.init = function (h) {
    hooks = h;
    if (!window.firebase || !cfg) return;
    try {
      firebase.initializeApp(cfg);
      auth = firebase.auth();
      db = firebase.firestore();
      API.available = true;
      auth.onAuthStateChanged(u => {
        API.user = u;
        API.status = u ? "idle" : "idle";
        hooks.onAuth && hooks.onAuth();
        if (u) API.syncNow();
      });
    } catch (e) { API.available = false; }
  };
  window.BeeSync = API;
})();
