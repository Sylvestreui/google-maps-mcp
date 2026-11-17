const { chromium } = require('playwright');

function extractEmailsFromString(input) {
  if (!input) return [];

  const uniq = new Set();
  const addFrom = (txt) => {
    if (!txt) return;
    const found = txt.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [];
    for (const item of found) {
      uniq.add(item.toLowerCase());
    }
  };

  const raw = String(input);
  addFrom(raw);

  const deobfuscated = raw
    .replace(/\(\s*at\s*\)|\[\s*at\s*\]|\{\s*at\s*\}/gi, '@')
    .replace(/\(\s*dot\s*\)|\[\s*dot\s*\]|\{\s*dot\s*\}/gi, '.')
    .replace(/\s+at\s+/gi, '@')
    .replace(/\s+dot\s+/gi, '.')
    .replace(/\s*\[arrobase\]\s*/gi, '@')
    .replace(/\s*\(arrobase\)\s*/gi, '@')
    .replace(/\s+/g, ' ');

  addFrom(deobfuscated);

  return Array.from(uniq);
}

// Domains that show up in site templates, website builders and tracking scripts, never the business itself.
const JUNK_EMAIL_DOMAINS = [
  'example.com', 'example.org', 'example.net', 'exemple.com', 'exemple.fr', 'domain.com', 'domaine.com', 'doe.com',
  'email.com', 'test.com', 'yourdomain.com', 'votredomaine.com', 'votresite.com', 'mysite.com', 'monsite.com',
  'e-monsite.com', 'wix.com', 'wixpress.com', 'jimdo.com', 'squarespace.com', 'webflow.io', 'godaddy.com',
  'sentry.io', 'sentry-next.wixpress.com', 'wordpress.com', 'wordpress.org', 'w3.org', 'schema.org', 'ionos.fr', 'ionos.com'
];
const JUNK_EMAIL_LOCALS = /^(name|nom|prenom|prenom\.nom|john|jane|john\.doe|jane\.doe|user|username|your|youremail|votre|votreemail|email|e-mail|mail|exemple|example|test)$/i;
const FREE_MAIL_DOMAINS = /^(gmail|googlemail|hotmail|outlook|live|yahoo|orange|wanadoo|free|sfr|laposte|icloud|me|gmx|aol|bbox|neuf)\./i;

function isUsableEmail(email, websiteUrl) {
  const [local, domain] = String(email || '').toLowerCase().split('@');
  if (!local || !domain) return false;
  if (/\.(png|jpe?g|gif|webp|svg|css|js|ico)$/.test(domain)) return false; // e.g. "logo@2x.png"
  if (JUNK_EMAIL_LOCALS.test(local)) return false;
  let host = '';
  try { host = new URL(websiteUrl).hostname.toLowerCase(); } catch {}
  // A site hosted on a builder can legitimately use that builder's domain only if it is that domain.
  return !JUNK_EMAIL_DOMAINS.some((d) => (domain === d || domain.endsWith(`.${d}`)) && !(host === d || host.endsWith(`.${d}`)));
}

// Prefer an address on the site's own domain, then a personal mailbox (gmail, orange...), then anything else.
function pickBestEmail(emails, websiteUrl) {
  let host = '';
  try { host = new URL(websiteUrl).hostname.toLowerCase().replace(/^www\./, ''); } catch {}
  const usable = emails.filter((e) => isUsableEmail(e, websiteUrl));
  const score = (e) => {
    const domain = e.split('@')[1];
    if (host && (domain === host || host.endsWith(`.${domain}`) || domain.endsWith(`.${host}`))) return 2;
    return FREE_MAIL_DOMAINS.test(domain) ? 1 : 0;
  };
  return usable.sort((a, b) => score(b) - score(a))[0] || '';
}

// Phones are returned in international format; national numbers are assumed to be French (0X XX XX XX XX).
function normalizePhoneCandidate(raw) {
  let s = String(raw || '').replace(/\u00A0/g, ' ').trim();
  if (!s) return '';

  s = s.replace(/[),.;:]+$/g, '').trim();
  s = s.replace(/(?:ext\.?|extension|poste|x)\s*\d+$/i, '').trim();

  const startsWithPlus = s.startsWith('+');
  const startsWith00 = s.startsWith('00');
  const digits = s.replace(/\D/g, '');
  if (!digits) return '';

  if (startsWith00 && digits.length > 2) return `+${digits.slice(2)}`;
  if (startsWithPlus) return `+${digits}`;
  if (digits.length === 10 && digits.startsWith('0')) return `+33${digits.slice(1)}`;
  if (digits.length === 11 && digits.startsWith('33')) return `+${digits}`;
  return digits;
}

function extractBestPhoneFromText(input) {
  if (!input) return '';

  const matches = String(input).match(/(?:\+|00)?\d[\d\s().-]{6,}\d/g) || [];
  let best = '';
  let bestScore = -1;

  for (const candidate of matches) {
    const trimmed = String(candidate || '').trim();
    if (!trimmed) continue;
    if (/^\d{1,2}[:h]\d{2}$/i.test(trimmed)) continue;

    const normalized = normalizePhoneCandidate(trimmed);
    const digits = normalized.replace(/\D/g, '');
    if (digits.length < 8 || digits.length > 15) continue;

    let score = digits.length;
    if (normalized.startsWith('+')) score += 2;
    if (/[()\s.-]/.test(trimmed)) score += 0.5;

    if (score > bestScore) {
      bestScore = score;
      best = normalized;
    }
  }

  return best;
}

function collectCandidateUrls(baseUrl, links) {
  const out = new Set();

  const add = (href) => {
    try {
      const u = new URL(href, baseUrl);
      const b = new URL(baseUrl);
      if (u.hostname !== b.hostname) return;
      if (!/^https?:$/i.test(u.protocol)) return;
      out.add(u.toString());
    } catch {
    }
  };

  add(baseUrl);

  const keywords = [
    'contact', 'contact-us', 'contactez', 'nous-contacter', 'impressum',
    'mentions', 'mentions-legales', 'legal', 'about', 'a-propos', 'apropos', 'team', 'equipe'
  ];

  for (const link of links) {
    const href = String(link.href || '');
    const label = String(link.label || '').toLowerCase();
    const lowerHref = href.toLowerCase();
    if (keywords.some((k) => lowerHref.includes(k) || label.includes(k))) add(href);
  }

  ['/contact', '/contact-us', '/nous-contacter', '/impressum', '/mentions-legales', '/legal', '/about', '/a-propos']
    .forEach((p) => add(p));

  return Array.from(out).slice(0, 8);
}

// Cloudflare "email protection" replaces addresses with a hex string XOR-ed with its first byte,
// in data-cfemail="..." or /cdn-cgi/l/email-protection#... links.
function decodeCloudflareEmails(html) {
  const out = [];
  const re = /data-cfemail="([0-9a-f]+)"|email-protection#([0-9a-f]+)/gi;
  let m;
  while ((m = re.exec(String(html || '')))) {
    const hex = m[1] || m[2];
    if (hex.length < 4 || hex.length % 2) continue;
    const key = parseInt(hex.slice(0, 2), 16);
    let s = '';
    for (let i = 2; i < hex.length; i += 2) s += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
    out.push(s);
  }
  return out;
}

async function extractEmailsFromCurrentPage(page) {
  const content = await page.content().catch(() => '');
  const bodyText = await page.locator('body').innerText().catch(() => '');

  const hrefs = await page.$$eval('a[href]', (nodes) =>
    nodes.map((n) => ({ href: n.getAttribute('href') || '', text: n.textContent || '' }))
  ).catch(() => []);

  const candidates = [content, bodyText, ...decodeCloudflareEmails(content)];

  for (const a of hrefs) {
    if (String(a.href || '').toLowerCase().startsWith('mailto:')) {
      candidates.push(decodeURIComponent(String(a.href).slice(7)).split('?')[0]);
    }
    candidates.push(String(a.text || ''));
  }

  const uniq = new Set();
  for (const c of candidates) {
    for (const email of extractEmailsFromString(c)) uniq.add(email);
  }

  return Array.from(uniq);
}

async function enrichEmailFromWebsite(browser, websiteUrl, timeoutMs) {
  let page;
  try {
    page = await browser.newPage();
    page.setDefaultTimeout(timeoutMs);

    await page.route('**/*', (route) => {
      const type = route.request().resourceType();
      if (type === 'image' || type === 'media' || type === 'font') return route.abort();
      return route.continue();
    });

    await page.goto(websiteUrl, { waitUntil: 'domcontentloaded', timeout: timeoutMs });

    let email = pickBestEmail(await extractEmailsFromCurrentPage(page), websiteUrl);
    if (email) return email;

    const links = await page.$$eval('a[href]', (nodes) =>
      nodes.map((n) => ({ href: n.getAttribute('href') || '', label: (n.textContent || '').toLowerCase() }))
    ).catch(() => []);

    const targets = collectCandidateUrls(websiteUrl, links);

    for (const target of targets) {
      if (target === page.url()) continue;
      await page.goto(target, { waitUntil: 'domcontentloaded', timeout: timeoutMs }).catch(() => null);
      email = pickBestEmail(await extractEmailsFromCurrentPage(page), websiteUrl);
      if (email) return email;
    }

    return '';
  } catch {
    return '';
  } finally {
    if (page) await page.close().catch(() => {});
  }
}

// Social pages and Google links never expose an email to a headless browser; crawling them only costs time.
const NON_CRAWLABLE_SITES = /(^|\.)(facebook\.com|instagram\.com|linkedin\.com|twitter\.com|x\.com|tiktok\.com|youtube\.com|g\.page|google\.[a-z.]+|goo\.gl|pagesjaunes\.fr)$/i;

function isCrawlableSite(url) {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) && !NON_CRAWLABLE_SITES.test(u.hostname);
  } catch {
    return false;
  }
}

async function enrichRowsEmails(rows, browser, timeoutMs, maxSites, concurrency = 4) {
  const todo = rows.filter((r) => !r.email && r.website && isCrawlableSite(r.website)).slice(0, maxSites);
  let found = 0;
  let next = 0;

  const worker = async () => {
    while (next < todo.length) {
      const row = todo[next];
      next += 1;
      const email = await enrichEmailFromWebsite(browser, row.website, timeoutMs);
      if (email) {
        row.email = email;
        found += 1;
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, todo.length) }, worker));
  return { found, attempted: todo.length };
}

// The place page lists contact items as [data-item-id] entries: "phone:tel:+33..." and "authority" (website).
async function readPlaceDetails(browser, mapsLink, timeoutMs) {
  let page;
  try {
    page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    await page.goto(mapsLink, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
    // "address" or "oloc" (plus code) is present on every place, so we don't wait out a timeout when there is no phone.
    await page
      .waitForSelector('[data-item-id^="phone:"], [data-item-id="address"], [data-item-id="oloc"]', { timeout: timeoutMs })
      .catch(() => {});
    return await page.evaluate(() => {
      const phoneEl = document.querySelector('[data-item-id^="phone:tel:"]');
      const siteEl = document.querySelector('a[data-item-id="authority"]');
      return {
        phone: phoneEl ? (phoneEl.getAttribute('data-item-id') || '').replace(/^phone:tel:/, '') : '',        website: siteEl ? siteEl.href || '' : ''
      };
    });
  } catch {
    return { phone: '', website: '' };
  } finally {
    if (page) await page.close().catch(() => {});
  }
}

async function enrichRowsFromPlacePages(rows, browser, timeoutMs, concurrency = 3) {
  const todo = rows.filter((r) => !r.phone && r.maps_link);
  let found = 0;
  let next = 0;

  const worker = async () => {
    while (next < todo.length) {
      const row = todo[next];
      next += 1;
      const details = await readPlaceDetails(browser, row.maps_link, timeoutMs);
      if (details.phone) {
        row.phone = normalizePhoneCandidate(details.phone);
        found += 1;
      }
      if (!row.website && details.website) row.website = details.website;
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, todo.length) }, worker));
  return { found, attempted: todo.length };
}

async function scrapeGoogleMaps({
  query,
  maxResults = 50,
  headless = true,
  enrichEmails = false,
  enrichPhones = true,
  timeoutMs = 90000,
  emailMaxSites = 100,
  enableHeadfulFallback = false
}) {
  if (!query || typeof query !== 'string') {
    throw new Error('Missing required string parameter: query');
  }

  const browser = await chromium.launch({ headless: !!headless });
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  page.setDefaultTimeout(timeoutMs);

  try {
    const url = `https://www.google.com/maps/search/${encodeURIComponent(query)}`;
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs });

    await page.waitForSelector('div[role="feed"], div[role="main"]', { timeout: timeoutMs });

    const seen = new Set();
    const rows = [];

    for (let round = 0; round < 140 && rows.length < maxResults; round += 1) {
      const cards = await page.$$('div[role="article"], div.Nv2PK');

      for (const card of cards) {
        const name = await card.$eval('.qBF1Pd, .fontHeadlineSmall, h3', (el) => (el.textContent || '').trim()).catch(() => '');
        if (!name) continue;

        // Info lines are nested .W4Efsd rows: "Category · [icons] · Address", then "Hours · Phone".
        const info = await card.evaluate((el) => {
          const lines = [...el.querySelectorAll('.W4Efsd .W4Efsd')];
          const parts = lines[0]
            ? [...lines[0].children].map((s) => (s.textContent || '').replace(/^[\s·]+/, '').trim()).filter(Boolean)
            : [];
          return {
            category: parts[0] || '',
            address: parts.length > 1 ? parts[parts.length - 1] : '',
            linesText: lines.map((l) => l.textContent || '').join('\n')
          };
        }).catch(() => ({ category: '', address: '', linesText: '' }));
        const { category, address } = info;
        const phoneRaw = await card.innerText().catch(() => '');
        const phone = extractBestPhoneFromText(info.linesText) || extractBestPhoneFromText(phoneRaw);

        const mapsLink = await card.$eval('a[href*="/maps/place/"]', (a) => a.href).catch(() => '');
        const website = await card.$$eval('a[href^="http"]', (anchors) => {
          const bad = ['google.com/maps', 'google.fr/maps', 'google.be/maps', 'google.ch/maps', 'google.ci/maps'];
          const link = anchors.map((a) => a.href || '').find((href) => href && !bad.some((b) => href.includes(b)));
          return link || '';
        }).catch(() => '');
        const emailFromCard = pickBestEmail(extractEmailsFromString(phoneRaw), website);

        const key = `${name}|${address}|${phone}`.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);

        rows.push({
          name,
          category,
          website,
          email: emailFromCard,
          phone,
          maps_link: mapsLink,
          address
        });

        if (rows.length >= maxResults) break;
      }

      const feed = await page.$('div[role="feed"]');
      if (!feed) break;
      const before = await feed.evaluate((el) => el.scrollTop);
      await feed.evaluate((el) => el.scrollBy(0, Math.max(500, Math.floor(el.clientHeight * 0.9))));
      await page.waitForTimeout(1200);
      const after = await feed.evaluate((el) => el.scrollTop);
      if (after === before) break;
    }

    rows.splice(maxResults);

    // Before email enrichment, so websites found on place pages can be crawled for emails too.
    if (enrichPhones) {
      await enrichRowsFromPlacePages(rows, browser, Math.min(timeoutMs, 20000));
    }

    if (enrichEmails) {
      const cappedSites = Math.max(1, Number(emailMaxSites || 100));
      const primary = await enrichRowsEmails(rows, browser, Math.min(timeoutMs, 15000), Math.min(cappedSites, rows.length));

      if (enableHeadfulFallback && headless && primary.found === 0) {
        const remaining = rows.filter((r) => !r.email && r.website);
        if (remaining.length) {
          let fallbackBrowser;
          try {
            fallbackBrowser = await chromium.launch({ headless: false, slowMo: 30 });
            await enrichRowsEmails(rows, fallbackBrowser, Math.min(timeoutMs, 30000), Math.min(25, remaining.length));
          } catch {
          } finally {
            if (fallbackBrowser) await fallbackBrowser.close().catch(() => {});
          }
        }
      }
    }

    return rows.slice(0, maxResults);
  } finally {
    await page.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}

function toCsv(rows) {
  const cols = [
    { header: 'noms', key: 'name' },
    { header: 'categories', key: 'category' },
    { header: 'site web', key: 'website' },
    { header: 'adresses mails', key: 'email' },
    { header: 'numeros de telephone', key: 'phone' },
    { header: 'maps links', key: 'maps_link' }
  ];

  const norm = (v) => String(v == null ? '' : v).replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  const esc = (v) => {
    const s = norm(v);
    return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  const lines = [cols.map((c) => c.header).join(';')];
  for (const row of rows) lines.push(cols.map((c) => esc(row[c.key] || '')).join(';'));
  return lines.join('\n');
}

module.exports = {
  scrapeGoogleMaps,
  toCsv,
  pickBestEmail,
  normalizePhoneCandidate
};
