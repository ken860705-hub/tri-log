// 把 scripts/i18n/en.tsv 轉成網站載入的 i18n-en.js
import fs from 'node:fs';
const src = fs.readFileSync(new URL('./en.tsv', import.meta.url), 'utf8').split('\n').filter((l) => l && !l.startsWith('#'));
const D = {};
for (const l of src) { const i = l.indexOf('\t'); if (i > 0) D[l.slice(0, i)] = l.slice(i + 1); }
fs.writeFileSync(new URL('../../i18n-en.js', import.meta.url), '/* 由 scripts/i18n/build.mjs 從 en.tsv 產生，請改 en.tsv 再重新產生 */\nwindow.I18N_EN = ' + JSON.stringify(D) + ';\n');
console.log('entries', Object.keys(D).length);
