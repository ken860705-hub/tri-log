// 測試環境：假的登入。帳號由上方「測試帳號」選單決定（window.__SB_USER），不會連到 Google
let CB = null;
const u = () => window.__SB_USER || null;
export const getAuth = () => ({ get currentUser() { return u(); } });
export const GoogleAuthProvider = function () {};
export const signInWithPopup = async () => { window.__SB_PICK?.(); };
export const signInWithRedirect = signInWithPopup;
export const getRedirectResult = async () => null;
export const signOut = async () => { window.__SB_SIGNOUT?.(); };
export const onAuthStateChanged = (a, cb) => { CB = cb; setTimeout(() => cb(u()), 30); return () => {}; };
export const deleteUser = async () => { throw Object.assign(new Error('測試環境不能刪除帳號'), { code: 'sandbox' }); };
export const reauthenticateWithPopup = async () => {};
