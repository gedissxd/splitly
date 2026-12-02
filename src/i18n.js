// Tiny i18n: English text is the key; Lithuanian lives in LT. Missing keys fall back to English.
import { LT, PLURALS } from './lt.js';

const ls = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
export let LANG = ls.get('splitly-lang', null) || ((navigator.language || '').toLowerCase().startsWith('lt') ? 'lt' : 'en');
export const setLang = l => { LANG = l; ls.set('splitly-lang', l); document.documentElement.lang = l === 'lt' ? 'lt' : 'en-GB'; };
setLang(LANG);
export const locale = () => LANG === 'lt' ? 'lt-LT' : 'en-GB';

export function t(s, vars) {
  let out = (LANG === 'lt' && LT[s]) || s;
  if (vars) out = out.replace(/\{(\w+)\}/g, (m, k) => vars[k] ?? m);
  return out;
}
// Plural word for n. English forms [one, other]; Lithuanian [one, few, many].
export function pl(n, key) {
  const f = PLURALS[LANG][key];
  if (LANG !== 'lt') return n === 1 ? f[0] : f[1];
  const a = n % 10, b = n % 100;
  if (a === 1 && b !== 11) return f[0];
  if (a >= 2 && a <= 9 && (b < 10 || b >= 20)) return f[1];
  return f[2];
}
