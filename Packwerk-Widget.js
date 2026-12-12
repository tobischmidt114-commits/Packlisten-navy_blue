// Packwerk Widget für Scriptable (iPhone und iPad)
// Scriptable-Skriptname muss exakt sein: Packwerk Widget

const API_KEY = "AIzaSyApeBl7nnTtHHwpKwyjewZx7I8cndtGC1A";
const PROJECT_ID = "packliste-neu";
const PACKWERK_URL = "https://tobischmidt114-commits.github.io/Packwerk/";
const LOGIN_URL = "https://tobischmidt114-commits.github.io/Packwerk/scriptable-login.html";
const REFRESH_KEY = "packwerk_refresh_token";
const STATE_KEY = "packwerk_oauth_state";

function randomState() {
  const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-";
  let out = "";
  for (let i = 0; i < 36; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

async function request(url, method = "GET", body = null, headers = {}) {
  const req = new Request(url);
  req.method = method;
  req.headers = { ...headers };
  if (body !== null) {
    req.body = body;
    const hasContentType = Object.keys(req.headers).some(k => k.toLowerCase() === "content-type");
    if (!hasContentType) req.headers["Content-Type"] = "application/json";
  }
  const result = await req.loadJSON();
  if (req.response && req.response.statusCode >= 400) {
    throw new Error(result?.error?.message || `HTTP ${req.response.statusCode}`);
  }
  return result;
}

function acceptLoginCallback() {
  const params = args.queryParameters || {};
  if (!params.refreshToken) return;
  const expected = Keychain.contains(STATE_KEY) ? Keychain.get(STATE_KEY) : "";
  if (!expected || !params.state || params.state !== expected) {
    throw new Error("Google-Rückgabe konnte nicht verifiziert werden. Bitte Anmeldung erneut starten.");
  }
  Keychain.set(REFRESH_KEY, params.refreshToken);
  Keychain.remove(STATE_KEY);
}

async function startGoogleLogin() {
  if (config.runsInWidget) {
    throw new Error("Bitte öffne Scriptable und starte 'Packwerk Widget' einmal dort, um Google zu verbinden.");
  }
  const state = randomState();
  Keychain.set(STATE_KEY, state);
  Safari.open(`${LOGIN_URL}?state=${encodeURIComponent(state)}`);
  const w = basicWidget("Google-Anmeldung geöffnet", "Melde dich im Browser mit deinem Packwerk-Google-Konto an. Danach kehrt Scriptable automatisch zurück.");
  Script.setWidget(w);
  w.presentMedium();
  return null;
}

async function getToken() {
  if (!Keychain.contains(REFRESH_KEY)) return await startGoogleLogin();

  const refresh = Keychain.get(REFRESH_KEY);
  const data = await request(
    `https://securetoken.googleapis.com/v1/token?key=${API_KEY}`,
    "POST",
    `grant_type=refresh_token&refresh_token=${encodeURIComponent(refresh)}`,
    { "Content-Type": "application/x-www-form-urlencoded" }
  );
  if (!data.id_token) throw new Error(data.error?.message || "Firebase-Sitzung konnte nicht erneuert werden.");
  Keychain.set(REFRESH_KEY, data.refresh_token || refresh);
  return data.id_token;
}

function value(v) {
  if (!v) return null;
  if (v.stringValue !== undefined) return v.stringValue;
  if (v.booleanValue !== undefined) return v.booleanValue;
  if (v.integerValue !== undefined) return Number(v.integerValue);
  if (v.doubleValue !== undefined) return v.doubleValue;
  if (v.arrayValue) return (v.arrayValue.values || []).map(value);
  if (v.mapValue) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, value(x)]));
  return null;
}

async function loadLists(token) {
  const userInfo = await request(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${API_KEY}`,
    "POST",
    JSON.stringify({ idToken: token })
  );
  const userId = userInfo.users?.[0]?.localId;
  if (!userId) throw new Error("Firebase-Nutzer wurde nicht gefunden.");

  const url = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/users/${userId}/lists?pageSize=100`;
  const result = await request(url, "GET", null, { Authorization: `Bearer ${token}` });
  return (result.documents || []).map(doc => {
    const fields = Object.fromEntries(Object.entries(doc.fields || {}).map(([k, v]) => [k, value(v)]));
    return { title: fields.title || "Ohne Titel", items: fields.items || [], trip: fields.trip || {}, created: fields.created || 0 };
  }).sort((a, b) => Number(b.created || 0) - Number(a.created || 0));
}

function basicWidget(title, subtitle) {
  const w = new ListWidget();
  w.backgroundColor = new Color("#F3F1E9");
  w.setPadding(18, 18, 18, 18);
  w.url = PACKWERK_URL;
  const brand = w.addText("PACKWERK");
  brand.font = Font.boldSystemFont(10);
  brand.textColor = new Color("#55745B");
  w.addSpacer(12);
  const heading = w.addText(title);
  heading.font = Font.semiboldSystemFont(19);
  heading.textColor = new Color("#20251F");
  w.addSpacer(7);
  if (subtitle) {
    const detail = w.addText(subtitle);
    detail.font = Font.systemFont(12);
    detail.textColor = new Color("#77776F");
    detail.lineLimit = 4;
  }
  return w;
}

function makeWidget(list) {
  if (!list) return basicWidget("Deine Packlisten", "In deinem Packwerk-Konto wurden noch keine Packlisten gefunden.");
  const w = basicWidget(list.title, "");
  // Untertitel aus dem Basis-Widget entfernen und Inhalte ergänzen.
  const items = Array.isArray(list.items) ? list.items : [];
  const done = items.filter(item => item && item.done === true).length;
  const total = items.length;
  const percent = total ? Math.round(done / total * 100) : 0;

  w.addSpacer(2);
  const stats = w.addText(`${done} von ${total} erledigt`);
  stats.font = Font.systemFont(12);
  stats.textColor = new Color("#77776F");
  w.addSpacer(9);

  const bar = w.addStack();
  bar.size = new Size(260, 7);
  bar.backgroundColor = new Color("#DCDDD3");
  bar.cornerRadius = 4;
  const fill = bar.addStack();
  fill.size = new Size(Math.max(1, 260 * percent / 100), 7);
  fill.backgroundColor = new Color("#55745B");
  fill.cornerRadius = 4;

  w.addSpacer(8);
  const percentage = w.addText(`${percent}% FERTIG`);
  percentage.font = Font.boldSystemFont(10);
  percentage.textColor = new Color("#55745B");

  const open = items.filter(item => item && !item.done).slice(0, 3);
  if (open.length) {
    w.addSpacer(8);
    for (const item of open) {
      const row = w.addText("○  " + (item.t || "Gegenstand"));
      row.font = Font.systemFont(11);
      row.textColor = new Color("#343A33");
      row.lineLimit = 1;
    }
  }
  w.addSpacer();
  const footer = w.addText("PACKWERK  ↗");
  footer.font = Font.boldSystemFont(9);
  footer.textColor = new Color("#55745B");
  return w;
}

async function main() {
  try {
    acceptLoginCallback();
    const token = await getToken();
    if (!token) return;
    const lists = await loadLists(token);
    const widget = makeWidget(lists[0] || null);
    Script.setWidget(widget);
    if (!config.runsInWidget) await widget.presentMedium();
  } catch (e) {
    const w = basicWidget("Verbindung fehlgeschlagen", String(e.message || e).slice(0, 150));
    Script.setWidget(w);
    if (!config.runsInWidget) await w.presentMedium();
  }
}

await main();
Script.complete();
