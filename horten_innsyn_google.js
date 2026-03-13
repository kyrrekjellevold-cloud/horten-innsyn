// ═══════════════════════════════════════════════════════════════════════════════
// Horten innsynsliste — Google Apps Script
// ───────────────────────────────────────────────────────────────────────────────
// HOW TO SET UP (one-time, takes ~5 minutes):
//   1. Go to https://script.google.com and click "New project"
//   2. Delete everything in the editor and paste this entire file
//   3. Click the floppy-disk icon to save (name it "Horten Innsyn")
//   4. In the top toolbar, select "setupTrigger" from the function dropdown
//   5. Click ▶ Run — approve permissions when Google asks
//   6. Done! Runs every weekday at 12:00 Oslo time, even when your Mac is off.
//
// To test manually: select "runDaily" from the dropdown and click ▶ Run
// ═══════════════════════════════════════════════════════════════════════════════

// ─── Config ───────────────────────────────────────────────────────────────────
const BASE_URL    = 'https://www.horten.kommune.no';
const PAGE_URL    = BASE_URL + '/innsyn/sok-i-postlister-saker-og-dokumenter/';
const API_PATH    = '/api/presentation/v2/nye-innsyn/overview';
const DATASOURCE  = 'ab97bcf8-a0c4-4689-b236-9b89dcb06f7a';
const PAGE_SIZE   = 100;
const RECIPIENTS  = ['kyrre.kjellevold@usn.no', 'torgeir.lorentzen@amedia.no'];
const INNSYN_BASE = BASE_URL + '/innsyn/sok-i-postlister-saker-og-dokumenter/#/details';
const TIMEZONE    = 'Europe/Oslo';


// ─── Step 1: Get session cookies from Horten's page ──────────────────────────
function getSessionCookies() {
  const response = UrlFetchApp.fetch(PAGE_URL, {
    muteHttpExceptions: true,
    followRedirects: true,
    headers: {
      'User-Agent':      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
      'Accept-Language': 'nb-NO,nb;q=0.9',
    }
  });

  const allHeaders = response.getAllHeaders();
  const setCookie  = allHeaders['Set-Cookie'] || allHeaders['set-cookie'];
  if (!setCookie) return '';

  const cookieList = Array.isArray(setCookie) ? setCookie : [setCookie];
  const parsed = {};
  cookieList.forEach(str => {
    const nameVal = str.split(';')[0].trim();
    const eq = nameVal.indexOf('=');
    if (eq > 0) {
      parsed[nameVal.substring(0, eq).trim()] = nameVal.substring(eq + 1).trim();
    }
  });

  return Object.entries(parsed).map(([k, v]) => `${k}=${v}`).join('; ');
}


// ─── Step 2: Fetch all entries for a given date ───────────────────────────────
function fetchAll(targetDate) {
  const cookieHeader = getSessionCookies();
  const items = [];
  let page = 1;

  while (true) {
    const payload = {
      type: 0,
      keyValues: [
        { key: 'Datasource',    value: DATASOURCE   },
        { key: 'Dato',          value: targetDate   },  // FromDate
        { key: 'Dato',          value: targetDate   },  // ToDate
        { key: 'Dato',          value: 'Other'      },  // custom range flag
        { key: 'FilterContent'                       },
        { key: 'Type'                                },
        { key: 'Sakstype'                            },
        { key: 'page',          value: String(page) },
        { key: 'pageSize',      value: String(PAGE_SIZE) },
      ]
    };

    const response = UrlFetchApp.fetch(BASE_URL + API_PATH, {
      method:           'post',
      contentType:      'application/json',
      payload:          JSON.stringify(payload),
      muteHttpExceptions: true,
      headers: {
        'Cookie':          cookieHeader,
        'Referer':         PAGE_URL,
        'Origin':          BASE_URL,
        'Accept':          'application/json, text/plain, */*',
        'Accept-Language': 'nb-NO,nb;q=0.9',
        'User-Agent':      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
      }
    });

    if (response.getResponseCode() !== 200) {
      throw new Error('API feil ' + response.getResponseCode() + ': ' + response.getContentText());
    }

    const data      = JSON.parse(response.getContentText());
    const si        = (data.content || {}).searchItems || {};
    const pageItems = si.items || [];

    if (pageItems.length === 0) break;
    items.push(...pageItems);
    if (!si.hasNextPage) break;
    page++;
  }

  return items;
}


// ─── Helper: Norwegian date string ───────────────────────────────────────────
function toNorDate(dateStr) {
  return new Date(dateStr + 'T12:00:00').toLocaleDateString('nb-NO', {
    day: 'numeric', month: 'long', year: 'numeric'
  });
}


// ─── Step 3: Send email with items as an HTML table ──────────────────────────
function sendEmail(fromDate, toDate, items, dateNor) {
  const timeStr = Utilities.formatDate(new Date(), TIMEZONE, 'HH:mm');
  const subject = 'Horten innsynsliste — ' + dateNor + ' (' + items.length + ' oppføringer)';

  // ── Build HTML table rows ──
  const thStyle = 'padding:8px 10px;font-size:12px;font-weight:bold;color:#FFFFFF;' +
                  'background:#1F497D;text-align:left;white-space:nowrap;';
  let tableRows = '';
  if (items.length === 0) {
    tableRows = '<tr><td colspan="7" style="padding:12px;color:#888;font-style:italic;">' +
                'Ingen oppføringer publisert.</td></tr>';
  } else {
    items.forEach((item, i) => {
      const props  = item.properties || {};
      const bg     = i % 2 === 1 ? '#EEF3FA' : '#FFFFFF';
      const parent = item.parentIdentifier || '';
      const url    = INNSYN_BASE + '/' + (parent ? parent + '/' : '') + (item.identifier || '');
      const td     = 'padding:6px 10px;font-size:12px;border-bottom:1px solid #e0e0e0;' +
                     'vertical-align:top;background:' + bg + ';';
      tableRows +=
        '<tr>' +
        '<td style="' + td + 'white-space:nowrap;">' + (props.dato      || '') + '</td>' +
        '<td style="' + td + 'white-space:nowrap;">' + (props.saksnummer|| '') + '</td>' +
        '<td style="' + td + 'white-space:nowrap;">' + (props.dokumentID|| '') + '</td>' +
        '<td style="' + td + 'white-space:nowrap;">' + (item.type       || '') + '</td>' +
        '<td style="' + td + '">'                    + (item.title      || '') + '</td>' +
        '<td style="' + td + '">'                    + (props.avsender  || '') + '</td>' +
        '<td style="' + td + 'text-align:center;white-space:nowrap;">' +
          '<a href="' + url + '" style="color:#1F497D;text-decoration:none;">Åpne →</a>' +
        '</td>' +
        '</tr>';
    });
  }

  const htmlBody =
    '<div style="font-family:Arial,sans-serif;max-width:960px;">' +
    '<h2 style="color:#1F497D;margin-bottom:4px;">Horten kommune — Innsynsliste</h2>' +
    '<p style="color:#666;font-size:13px;margin-top:0;">' +
      dateNor + '&nbsp;&nbsp;|&nbsp;&nbsp;' +
      items.length + ' oppføringer&nbsp;&nbsp;|&nbsp;&nbsp;Hentet ' + timeStr +
    '</p>' +
    '<table border="0" cellspacing="0" cellpadding="0" ' +
           'style="border-collapse:collapse;width:100%;margin-top:16px;">' +
    '<thead><tr>' +
    '<th style="' + thStyle + '">Dato</th>' +
    '<th style="' + thStyle + '">Saksnummer</th>' +
    '<th style="' + thStyle + '">DokumentID</th>' +
    '<th style="' + thStyle + '">Type</th>' +
    '<th style="' + thStyle + '">Tittel</th>' +
    '<th style="' + thStyle + '">Avsender</th>' +
    '<th style="' + thStyle + '">Lenke</th>' +
    '</tr></thead>' +
    '<tbody>' + tableRows + '</tbody>' +
    '</table>' +
    '<p style="color:#888;font-size:12px;margin-top:24px;">' +
      'Kilde: <a href="' + PAGE_URL + '">' + PAGE_URL + '</a>' +
    '</p>' +
    '</div>';

  // ── Plain-text fallback ──
  const lines = items.map((item, i) => {
    const props  = item.properties || {};
    const parent = item.parentIdentifier || '';
    const url    = INNSYN_BASE + '/' + (parent ? parent + '/' : '') + (item.identifier || '');
    return [
      (i + 1) + '. ' + (item.title || '(uten tittel)'),
      '   Dato: '  + (props.dato || '') +
        (props.saksnummer ? '  |  Saksnummer: ' + props.saksnummer : '') +
        (props.dokumentID ? '  |  DokumentID: ' + props.dokumentID : ''),
      '   Type: '  + (item.type || '') +
        (props.avsender ? '  |  Avsender: ' + props.avsender : ''),
      '   Lenke: ' + url,
    ].join('\n');
  });

  const plainBody =
    'Horten kommune — Innsynsliste\n' +
    dateNor + ' | ' + items.length + ' oppføringer | Hentet ' + timeStr + '\n' +
    '='.repeat(60) + '\n\n' +
    (items.length === 0 ? 'Ingen oppføringer publisert.' : lines.join('\n\n')) +
    '\n\nKilde: ' + PAGE_URL;

  RECIPIENTS.forEach(r => GmailApp.sendEmail(r, subject, plainBody, { htmlBody }));
}


// ─── Main: runs every weekday at 12:00 ───────────────────────────────────────
function runDaily() {
  const now = new Date();

  // Skip weekends (0 = Sunday, 6 = Saturday)
  if (now.getDay() === 0 || now.getDay() === 6) {
    console.log('Weekend — skipping.');
    return;
  }

  const today     = Utilities.formatDate(now, TIMEZONE, 'yyyy-MM-dd');
  const yest      = new Date(now);
  yest.setDate(yest.getDate() - 1);
  const yesterday = Utilities.formatDate(yest, TIMEZONE, 'yyyy-MM-dd');

  console.log('Fetching Horten innsyn for ' + yesterday + ' and ' + today + ' …');
  const itemsYesterday = fetchAll(yesterday);
  const itemsToday     = fetchAll(today);
  const allItems       = [...itemsYesterday, ...itemsToday];
  console.log('Items found: ' + allItems.length + ' (' + itemsYesterday.length + ' yesterday, ' + itemsToday.length + ' today)');

  const dateNor = toNorDate(yesterday) + ' – ' + toNorDate(today);
  sendEmail(yesterday, today, allItems, dateNor);
  console.log('Email sent to: ' + RECIPIENTS.join(', '));
}


// ─── One-time setup: creates the daily trigger ────────────────────────────────
// Run this ONCE manually from the Apps Script editor to activate the automation.
function setupTrigger() {
  // Remove any existing triggers to avoid duplicates
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));

  // Fire runDaily every day at 12:00 Oslo time
  ScriptApp.newTrigger('runDaily')
    .timeBased()
    .atHour(12)
    .everyDays(1)
    .inTimezone(TIMEZONE)
    .create();

  console.log('✓ Trigger set: runDaily at 12:00 Oslo time, every day.');
}
