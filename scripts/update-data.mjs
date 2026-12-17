import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const SEASON = process.env.OM_SEASON || '2026-2027';
const [startYear, endYear] = SEASON.split('-').map(Number);

const MONTHS = [
  `${startYear}-07`, `${startYear}-08`, `${startYear}-09`, `${startYear}-10`, `${startYear}-11`, `${startYear}-12`,
  `${endYear}-01`, `${endYear}-02`, `${endYear}-03`, `${endYear}-04`, `${endYear}-05`, `${endYear}-06`
];

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.5'
};

function decodeHtml(str) {
  if (!str) return '';
  const entities = {
    '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&#039;': "'",
    '&apos;': "'", '&nbsp;': ' ', '&rsquo;': '’', '&lsquo;': '‘', '&ndash;': '–',
    '&mdash;': '—', '&eacute;': 'é', '&egrave;': 'è', '&ecirc;': 'ê', '&agrave;': 'à',
    '&ccedil;': 'ç', '&ocirc;': 'ô', '&icirc;': 'î', '&ucirc;': 'û', '&ugrave;': 'ù',
    '&Eacute;': 'É', '&Agrave;': 'À', '&atilde;': 'ã', '&oslash;': 'ø', '&iuml;': 'ï'
  };
  return str
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&[a-zA-Z0-9]+;/g, m => entities[m] ?? m);
}

function cleanText(s) {
  if (!s) return '';
  return decodeHtml(s.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function parseIntVal(s) {
  const digits = String(s || '').replace(/[^0-9]/g, '');
  return digits ? parseInt(digits, 10) : 0;
}

function parseEuroValue(s) {
  if (!s || s === '-') return null;
  const c = String(s).toLowerCase().replace(',', '.').trim();
  const m = c.match(/([0-9]+(?:\.[0-9]+)?)/);
  if (!m) return null;
  const num = parseFloat(m[1]);
  if (/mio|m\s*€/.test(c)) return Math.round(num * 1_000_000);
  if (/k\.?\b|mil/.test(c)) return Math.round(num * 1_000);
  return Math.round(num);
}

function normalizeKey(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

async function fetchHtml(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const res = await fetch(url, { headers: HEADERS, signal: controller.signal, redirect: 'follow' });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

function parseAgendaMonth(html, monthKey, seenKeys) {
  const cards = [...html.matchAll(/<article class="agenda-match-card"[\s\S]*?<\/article>/g)];
  const items = [];

  for (const m of cards) {
    const card = m[0];
    const compSlug = (card.match(/data-competition="([^"]+)"/) || [])[1] || '';
    const badge = cleanText((card.match(/<span class="agenda-competition-logo[^"]*"[^>]*>([\s\S]*?)<\/span>/) || [])[1] || '');

    const compBlock = (card.match(/<div class="agenda-competition">([\s\S]*?)<\/div>/) || [])[1] || '';
    const compSpans = [...compBlock.matchAll(/<span(?:\s+[^>]*)?>([\s\S]*?)<\/span>/g)];
    const compName = compSpans.length >= 2 ? cleanText(compSpans[1][1]) : compSlug;

    const dayBlock = (card.match(/<div class="agenda-day">([\s\S]*?)<\/div>/) || [])[1] || '';
    const daySpans = [...dayBlock.matchAll(/<span(?:\s+[^>]*)?>([\s\S]*?)<\/span>/g)];
    const dayName = daySpans.length >= 2 ? cleanText(daySpans[1][1]) : '';

    const timeTag = card.match(/<time[^>]*datetime="([^"]+)"[^>]*>([\s\S]*?)<\/time>/);
    const isoDate = timeTag ? timeTag[1] : '';
    const dateLabel = timeTag
      ? cleanText(timeTag[2])
      : cleanText((card.match(/<div class="agenda-date">[\s\S]*?<strong>([\s\S]*?)<\/strong>/) || [])[1] || '');

    const timeBlock = (card.match(/<div class="agenda-time">([\s\S]*?)<\/div>/) || [])[1] || '';
    const timeSpans = [...timeBlock.matchAll(/<span(?:\s+[^>]*)?>([\s\S]*?)<\/span>/g)];
    const timeLabel = timeSpans.length >= 2 ? cleanText(timeSpans[1][1]) : '';

    const tvBlock = (card.match(/<div class="agenda-broadcast">([\s\S]*?)<\/div>/) || [])[1] || '';
    const tvLogo = (tvBlock.match(/<img[^>]*src="([^"]+)"/) || [])[1] || '';
    const tvInner = (tvBlock.match(/<span class="agenda-tv">([\s\S]*?)<\/span>\s*<\/div>/) || [])[1] || tvBlock;
    const tvName = cleanText(tvInner).replace(/^TV\s*/i, '');

    const fixBlock = (card.match(/<div class="agenda-fixture">([\s\S]*?)<\/div>/) || [])[1] || '';
    const fixtureTitle = cleanText((fixBlock.match(/<strong>([\s\S]*?)<\/strong>/) || [])[1] || '');
    const teamBlocks = [...fixBlock.matchAll(/<span class="agenda-team">([\s\S]*?)<\/span>/g)];
    const homeLogo = teamBlocks.length >= 1 ? ((teamBlocks[0][1].match(/src="([^"]+)"/) || [])[1] || '') : '';
    const awayLogo = teamBlocks.length >= 2 ? ((teamBlocks[1][1].match(/src="([^"]+)"/) || [])[1] || '') : '';

    const parts = fixtureTitle.split(/\s+-\s+/);
    const homeTeam = (parts[0] || fixtureTitle).trim();
    const awayTeam = (parts.slice(1).join(' - ') || '').trim();
    const isHomeOM = homeTeam === 'OM' || /marseille/i.test(homeTeam);

    const scoreRaw = cleanText((card.match(/<div class="agenda-score"[^>]*>([\s\S]*?)<\/div>/) || [])[1] || '');
    const scoreMatch = scoreRaw.match(/^(\d+)\s*-\s*(\d+)$/);

    let isPlayed = false;
    let homeScore = null;
    let awayScore = null;
    let omResult = 'upcoming';

    if (scoreMatch) {
      isPlayed = true;
      homeScore = parseInt(scoreMatch[1], 10);
      awayScore = parseInt(scoreMatch[2], 10);
      const omGoals = isHomeOM ? homeScore : awayScore;
      const oppGoals = isHomeOM ? awayScore : homeScore;
      if (omGoals > oppGoals) omResult = 'win';
      else if (omGoals < oppGoals) omResult = 'loss';
      else omResult = 'draw';
    }

    const key = `${monthKey}|${dateLabel}|${fixtureTitle}|${compName}`;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      items.push({
        month: monthKey,
        competitionSlug: compSlug,
        competition: compName,
        badge,
        day: dayName,
        dateLabel,
        isoDate,
        time: timeLabel,
        tv: tvName,
        tvLogo,
        fixture: fixtureTitle,
        homeTeam,
        awayTeam,
        homeLogo,
        awayLogo,
        isHomeOM,
        score: scoreRaw,
        homeScore,
        awayScore,
        isPlayed,
        omResult
      });
    }
  }
  return items;
}

function parseStandings(html) {
  const tbody = (html.match(/<tbody>([\s\S]*?)<\/tbody>/) || [])[1] || '';
  const rows = [...tbody.matchAll(/<tr([^>]*)>([\s\S]*?)<\/tr>/g)];
  const standings = [];

  for (const r of rows) {
    const trClass = r[1] || '';
    const tds = [...r[2].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)];
    if (tds.length >= 10) {
      const logo = (tds[1][1].match(/src="([^"]+)"/) || [])[1] || '';
      standings.push({
        rank: parseIntVal(cleanText(tds[0][1])),
        club: cleanText(tds[1][1]),
        logo,
        isOM: trClass.includes('is-om'),
        points: parseIntVal(cleanText(tds[2][1])),
        played: parseIntVal(cleanText(tds[3][1])),
        won: parseIntVal(cleanText(tds[4][1])),
        drawn: parseIntVal(cleanText(tds[5][1])),
        lost: parseIntVal(cleanText(tds[6][1])),
        gf: parseIntVal(cleanText(tds[7][1])),
        ga: parseIntVal(cleanText(tds[8][1])),
        gd: cleanText(tds[9][1])
      });
    }
  }
  return standings;
}

function parsePhoceenPhotos(html) {
  const map = new Map();
  const cards = [...html.matchAll(/<a class="squad-card"[\s\S]*?<\/a>/g)];
  for (const c of cards) {
    const v = c[0];
    const fullName = cleanText((v.match(/aria-label="Fiche de ([^"]+)"/) || [])[1] || '');
    const photo = (v.match(/<img class="squad-card-photo"[^>]*src="([^"]+)"/) || [])[1] || '';
    const flag = (v.match(/<div class="squad-flags"[\s\S]*?src="([^"]+)"/) || [])[1] || '';
    const num = cleanText((v.match(/<div class="squad-card-copy">[\s\S]*?<strong>([^<]+)<\/strong>/) || [])[1] || '');
    if (fullName) {
      const entry = { photo, flag, num };
      map.set(normalizeKey(fullName), entry);
      if (num) map.set(`num:${num}`, entry);
    }
  }
  return map;
}

function parseTransfermarktStats(html, photoMap) {
  const idxStart = html.indexOf('<table class="items">');
  if (idxStart < 0) return [];
  const idxTbody = html.indexOf('<tbody>', idxStart);
  const idxTbodyEnd = html.indexOf('</tbody>', idxTbody);
  if (idxTbody < 0 || idxTbodyEnd < 0) return [];
  const tbody = html.slice(idxTbody, idxTbodyEnd);

  const rowStarts = [...tbody.matchAll(/<tr class="(?:odd|even)">/g)];
  const players = [];

  for (let i = 0; i < rowStarts.length; i++) {
    const start = rowStarts[i].index;
    const end = i + 1 < rowStarts.length ? rowStarts[i + 1].index : tbody.length;
    const rowHtml = tbody.slice(start, end);

    const inlineTable = (rowHtml.match(/<table class="inline-table"[\s\S]*?<\/table>/) || [])[0] || '';
    const name = cleanText((inlineTable.match(/<span class="hide-for-small"><a[^>]*>([\s\S]*?)<\/a><\/span>/) || [])[1] || '');
    const tmPhoto = (inlineTable.match(/data-src="([^"]+)"/) || [])[1]
      || (inlineTable.match(/src="(https:\/\/img\.a\.transfermarkt\.technology\/portrait\/[^"]+)"/) || [])[1]
      || '';
    const inlineTrs = [...inlineTable.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)];
    const position = inlineTrs.length >= 2 ? cleanText(inlineTrs[1][1]) : '';

    const stripped = rowHtml.replace(/<table class="inline-table"[\s\S]*?<\/table>/g, 'INLINE_PLAYER');
    const tds = [...stripped.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)];

    if (tds.length >= 15 && name) {
      const number = cleanText(tds[0][1]);
      const group = (tds[0][0].match(/title="([^"]+)"/) || [])[1] || '';
      const age = parseIntVal(cleanText(tds[2][1]));
      const nationality = (tds[3][1].match(/title="([^"]+)"/) || [])[1] || '';
      const tmFlag = (tds[3][1].match(/src="([^"]+)"/) || [])[1] || '';
      const matches = parseIntVal(cleanText(tds[5][1]));
      const goals = parseIntVal(cleanText(tds[6][1]));
      const assists = parseIntVal(cleanText(tds[7][1]));
      const yellowCards = parseIntVal(cleanText(tds[8][1]));
      const yellowRed = parseIntVal(cleanText(tds[9][1]));
      const red = parseIntVal(cleanText(tds[10][1]));
      const minutes = parseIntVal(cleanText(tds[14][1]));

      const matched = photoMap.get(normalizeKey(name)) || (number ? photoMap.get(`num:${number}`) : null);
      const photo = matched?.photo || tmPhoto;
      const flag = matched?.flag || tmFlag;

      players.push({
        number,
        name,
        position,
        group,
        age,
        nationality,
        flag,
        photo,
        matches,
        goals,
        assists,
        ga: goals + assists,
        minutes,
        yellowCards,
        redCards: yellowRed + red
      });
    }
  }
  return players;
}

function parseTransfermarktMarketValues(html, photoMap) {
  const idxStart = html.indexOf('<table class="items">');
  if (idxStart < 0) return [];
  const idxTbody = html.indexOf('<tbody>', idxStart);
  const idxTbodyEnd = html.indexOf('</tbody>', idxTbody);
  if (idxTbody < 0 || idxTbodyEnd < 0) return [];
  const tbody = html.slice(idxTbody, idxTbodyEnd);

  const rowStarts = [...tbody.matchAll(/<tr class="(?:odd|even)">/g)];
  const list = [];

  for (let i = 0; i < rowStarts.length; i++) {
    const start = rowStarts[i].index;
    const end = i + 1 < rowStarts.length ? rowStarts[i + 1].index : tbody.length;
    const rowHtml = tbody.slice(start, end);

    const inlineTable = (rowHtml.match(/<table class="inline-table"[\s\S]*?<\/table>/) || [])[0] || '';
    const name = cleanText((inlineTable.match(/<td class="hauptlink"[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/) || [])[1] || '');
    const tmPhoto = (inlineTable.match(/data-src="([^"]+)"/) || [])[1]
      || (inlineTable.match(/src="(https:\/\/img\.a\.transfermarkt\.technology\/portrait\/[^"]+)"/) || [])[1]
      || '';
    const inlineTrs = [...inlineTable.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)];
    const position = inlineTrs.length >= 2 ? cleanText(inlineTrs[1][1]) : '';

    const stripped = rowHtml.replace(/<table class="inline-table"[\s\S]*?<\/table>/g, 'INLINE_PLAYER');
    const tds = [...stripped.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)];

    if (tds.length >= 10 && name) {
      const number = cleanText(tds[0][1]);
      const group = (tds[0][0].match(/title="([^"]+)"/) || [])[1] || '';
      const ageRaw = cleanText(tds[2][1]);
      const age = parseInt((ageRaw.match(/\((\d+)\)/) || [])[1] || '0', 10);
      const nationality = (tds[3][1].match(/title="([^"]+)"/) || [])[1] || '';
      const tmFlag = (tds[3][1].match(/src="([^"]+)"/) || [])[1] || '';
      const height = cleanText(tds[4][1]);
      const foot = cleanText(tds[5][1]);
      const joined = cleanText(tds[6][1]);
      const contract = cleanText(tds[8][1]);

      const mvCell = tds[9][1];
      const mvHref = (mvCell.match(/href="([^"]+)"/) || [])[1] || '';
      const historyUrl = mvHref ? `https://www.transfermarkt.fr${mvHref}` : '';
      const valueLabel = cleanText(mvCell);
      const valueEur = parseEuroValue(valueLabel);

      const prevTitle = (mvCell.match(/title="([^"]*précédente[^"]*)"/) || [])[1]
        || (mvCell.match(/title="([^"]*)"/) || [])[1]
        || '';
      const prevMatch = prevTitle.match(/:\s*(.+)$/);
      const previousLabel = prevMatch ? prevMatch[1].trim() : '';
      const previousEur = parseEuroValue(previousLabel);

      const trend = mvCell.includes('green-arrow') ? 'up' : (mvCell.includes('red-arrow') ? 'down' : 'same');
      const deltaEur = valueEur !== null && previousEur !== null ? valueEur - previousEur : 0;
      const deltaPct = valueEur !== null && previousEur !== null && previousEur > 0
        ? Math.round(((valueEur - previousEur) / previousEur) * 1000) / 10
        : 0;

      const matched = photoMap.get(normalizeKey(name)) || (number ? photoMap.get(`num:${number}`) : null);
      const photo = matched?.photo || tmPhoto;
      const flag = matched?.flag || tmFlag;

      list.push({
        number,
        name,
        position,
        group,
        age,
        nationality,
        flag,
        photo,
        height,
        foot,
        joined,
        contract,
        valueEur: valueEur ?? 0,
        valueLabel,
        previousEur,
        previousLabel,
        deltaEur,
        deltaPct,
        trend,
        historyUrl
      });
    }
  }
  return list;
}

async function main() {
  const dataJsonPath = path.join(ROOT_DIR, 'data.json');
  const dataJsPath = path.join(ROOT_DIR, 'data.js');

  let existing = {
    season: SEASON,
    matches: [],
    standings: [],
    playerStats: { all: [], ligue1: [], europe: [] },
    marketValues: []
  };

  if (fs.existsSync(dataJsonPath)) {
    try {
      existing = JSON.parse(fs.readFileSync(dataJsonPath, 'utf8'));
    } catch {
      console.warn('Impossible de lire data.json existant, reconstruction complète.');
    }
  }

  // 1. Agenda OM (lephoceen.fr)
  let matches = [];
  const seenKeys = new Set();
  try {
    for (const monthKey of MONTHS) {
      console.log(`Récupération agenda ${monthKey}...`);
      const html = await fetchHtml(`https://www.lephoceen.fr/agenda?month=${monthKey}`);
      matches.push(...parseAgendaMonth(html, monthKey, seenKeys));
    }
  } catch (err) {
    console.warn(`Erreur agenda lephoceen.fr : ${err.message}`);
  }
  if (matches.length === 0) {
    console.warn('Aucun match récupéré : conservation des matchs existants.');
    matches = existing.matches || [];
  }

  // 2. Classement Ligue 1 (lephoceen.fr)
  let standings = [];
  try {
    console.log('Récupération classement Ligue 1...');
    const cHtml = await fetchHtml('https://www.lephoceen.fr/classement/ligue-1');
    standings = parseStandings(cHtml);
  } catch (err) {
    console.warn(`Erreur classement lephoceen.fr : ${err.message}`);
  }
  if (standings.length === 0) {
    console.warn('Aucun classement récupéré : conservation du classement existant.');
    standings = existing.standings || [];
  }

  // 3. Photos HD effectif (lephoceen.fr)
  let photoMap = new Map();
  try {
    console.log('Récupération photos effectif...');
    const efHtml = await fetchHtml('https://www.lephoceen.fr/effectif');
    photoMap = parsePhoceenPhotos(efHtml);
  } catch (err) {
    console.warn(`Erreur effectif lephoceen.fr : ${err.message}`);
  }

  // 4. Stats joueurs (transfermarkt.fr)
  const tmQueries = {
    all: `https://www.transfermarkt.fr/olympique-marseille/leistungsdaten/verein/244/plus/1?reldata=%26${startYear}`,
    ligue1: `https://www.transfermarkt.fr/olympique-marseille/leistungsdaten/verein/244/plus/1?reldata=FR1%26${startYear}`,
    europe: `https://www.transfermarkt.fr/olympique-marseille/leistungsdaten/verein/244/plus/1?reldata=EL%26${startYear}`
  };

  const playerStats = {
    all: existing.playerStats?.all || [],
    ligue1: existing.playerStats?.ligue1 || [],
    europe: existing.playerStats?.europe || []
  };

  for (const [key, url] of Object.entries(tmQueries)) {
    try {
      console.log(`Récupération stats joueurs (${key}) depuis transfermarkt.fr...`);
      const tmHtml = await fetchHtml(url);
      const parsed = parseTransfermarktStats(tmHtml, photoMap);
      if (parsed.length > 0) {
        playerStats[key] = parsed;
      } else {
        console.warn(`Tableau vide pour ${key} sur Transfermarkt : conservation des données existantes.`);
      }
    } catch (err) {
      console.warn(`Erreur stats joueurs (${key}) : ${err.message}`);
    }
  }

  // 5. Valeurs marchandes effectif (transfermarkt.fr/kader)
  const kaderUrl = `https://www.transfermarkt.fr/olympique-marseille/kader/verein/244/saison_id/${startYear}/plus/1`;
  let marketValues = existing.marketValues || [];
  try {
    console.log('Récupération des valeurs marchandes depuis transfermarkt.fr...');
    const kHtml = await fetchHtml(kaderUrl);
    const parsedMv = parseTransfermarktMarketValues(kHtml, photoMap);
    if (parsedMv.length > 0) {
      marketValues = parsedMv;
    } else {
      console.warn('Valeurs marchandes vides : conservation des données existantes.');
    }
  } catch (err) {
    console.warn(`Erreur valeurs marchandes : ${err.message}`);
  }

  const payload = {
    season: SEASON,
    source: 'https://www.lephoceen.fr/agenda',
    standingsSource: 'https://www.lephoceen.fr/classement/ligue-1',
    playersSource: tmQueries.all,
    marketValuesSource: kaderUrl,
    updatedAt: new Date().toISOString(),
    matches,
    standings,
    playerStats,
    marketValues
  };

  const json = JSON.stringify(payload, null, 2);
  fs.writeFileSync(dataJsonPath, json + '\n', 'utf8');
  fs.writeFileSync(dataJsPath, `window.OM_SEASON_DATA = ${json};\n`, 'utf8');

  console.log(`Terminé : ${matches.length} matchs, ${standings.length} clubs, ${playerStats.all.length} joueurs, ${marketValues.length} valeurs marchandes.`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
