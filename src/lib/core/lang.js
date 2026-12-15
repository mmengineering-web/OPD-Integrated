// UI language: English by default, Indonesian optional. Stored per device; switching reloads the app.
const KEY = 'opd_lang';
export const lang = () => { try { return localStorage.getItem(KEY) === 'id' ? 'id' : 'en'; } catch { return 'en'; } };
export const L = (en, id) => (lang() === 'id' ? id : en);
export const setLang = v => { try { localStorage.setItem(KEY, v); } catch {} location.reload(); };
