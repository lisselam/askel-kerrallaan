/* Hakee treenit Garminin Personal API:sta ja kirjoittaa ne salattuna tiedostoon.
   Ajon loki on julkinen, joten tänne ei tulosteta treenitietoja, määriä eikä Garminin vastauksia. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const { GARMIN_AVAIN: avain, TREENI_SALASANA: salasana, GARMIN_URL: palvelin = 'https://personal.connectapi.garmin.com', GITHUB_EVENT_NAME: tapa } = process.env;
const ulos = process.argv[2] || 'ulos/treenit.json';
const PAIVAT = 60, KIERROKSET = 300000;

// Ajastettu haku ei kaadu virheeseen, jotta GitHub ei lähetä sähköpostia joka tunti. Sovellus kertoo vanhentuneesta hausta.
function loppu(viesti) { console.log(`::warning::${viesti}`); process.exit(tapa === 'schedule' ? 0 : 1); }
if (!avain?.trim() || !salasana?.trim()) loppu('Salaisuudet GARMIN_AVAIN ja TREENI_SALASANA puuttuvat.');
if (salasana.trim().length < 16) loppu('TREENI_SALASANA on liian lyhyt. Käytä sovelluksen luomaa salasanaa.');

async function kutsu(polku, asetukset, mita) {
  let v;
  try { v = await fetch(palvelin + polku, { ...asetukset, signal: AbortSignal.timeout(30000) }); }
  catch { loppu(`${mita}: Garminiin ei saatu yhteyttä.`); }
  if (!v.ok) loppu(`${mita}: Garmin vastasi koodilla ${v.status}.${[400, 401, 403].includes(v.status) ? ' Avain on voinut vanhentua.' : ''}`);
  return v.text();
}
const json = t => { try { return JSON.parse(t); } catch { return null; } };

const vastaus = await kutsu('/personalapitoken-service/personal-api/personal-api-key/token', { method: 'POST', headers: { Authorization: `ApiKey ${avain.trim()}` } }, 'Kirjautuminen');
const o = json(vastaus), token = typeof o === 'string' ? o : o?.access_token ?? o?.accessToken ?? o?.token;
if (typeof token !== 'string' || !token) loppu('Kirjautuminen: Garminin vastaus oli odottamaton.');

const alku = new Date(Date.now() - PAIVAT * 864e5).toISOString().slice(0, 10);
const lista = json(await kutsu(`/activitylist-service/activities/search/activities?start=0&limit=200&startDate=${alku}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } }, 'Treenien haku'));
if (!Array.isArray(lista)) loppu('Treenien haku: Garminin vastaus oli odottamaton.');

// Mukaan vain se, mitä sovellus käyttää: ei nimiä, sijainteja eikä sykettä.
const treenit = lista.map(a => ({
  id: String(a.activityId ?? ''), pv: String(a.startTimeLocal ?? '').slice(0, 10), laji: String(a.activityType?.typeKey ?? 'other'),
  min: Math.round((a.duration || 0) / 60), kcal: Math.round(a.calories || 0),
})).filter(a => /^\d+$/.test(a.id) && /^\d{4}-\d\d-\d\d$/.test(a.pv) && a.min > 0);

const c = globalThis.crypto, b64 = b => Buffer.from(b).toString('base64');
const s = c.getRandomValues(new Uint8Array(16)), iv = c.getRandomValues(new Uint8Array(12));
const pohja = await c.subtle.importKey('raw', new TextEncoder().encode(salasana.trim()), 'PBKDF2', false, ['deriveKey']);
const kuori = await c.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: s, iterations: KIERROKSET }, pohja, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
// Täyte pitää tiedoston koon vakiona, jottei koko paljasta treenien määrää.
const teksti = JSON.stringify(treenit).padEnd(24576, ' ');
const d = await c.subtle.encrypt({ name: 'AES-GCM', iv }, kuori, new TextEncoder().encode(teksti));
mkdirSync(dirname(ulos), { recursive: true });
writeFileSync(ulos, JSON.stringify({ v: 1, haettu: new Date().toISOString(), n: KIERROKSET, s: b64(s), iv: b64(iv), d: b64(d) }));
console.log('Treenit haettu ja salattu.');
