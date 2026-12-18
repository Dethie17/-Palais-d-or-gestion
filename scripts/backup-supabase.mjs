import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function parseEnvFile(content) {
  const env = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const idx = line.indexOf("=");
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    let value = line.slice(idx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    env[key] = value;
  }
  return env;
}

async function loadEnv() {
  const env = { ...process.env };
  for (const name of [".env.local", ".env"]) {
    try {
      const content = await readFile(path.join(projectRoot, name), "utf8");
      const parsed = parseEnvFile(content);
      for (const [key, value] of Object.entries(parsed)) {
        if (!env[key]) env[key] = value;
      }
    } catch {
      // fichier absent, on continue
    }
  }
  return env;
}

function timestamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
}

function safeFileName(name) {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_");
}

function toCsv(rows) {
  if (rows.length === 0) return "";
  const colSet = new Set();
  for (const row of rows) {
    for (const key of Object.keys(row)) colSet.add(key);
  }
  const cols = [...colSet];
  const escape = (value) => {
    if (value === null || value === undefined) return "";
    const str = typeof value === "object" ? JSON.stringify(value) : String(value);
    return /[",\r\n;]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };
  const lines = [cols.map(escape).join(",")];
  for (const row of rows) {
    lines.push(cols.map((col) => escape(row[col])).join(","));
  }
  return lines.join("\r\n") + "\r\n";
}

async function fetchAllRows(baseUrl, headers, table) {
  const rows = [];
  const pageSize = 1000;
  let offset = 0;
  let total = null;

  while (true) {
    const res = await fetch(
      `${baseUrl}/rest/v1/${encodeURIComponent(table)}?select=*`,
      {
        headers: {
          ...headers,
          "Range-Unit": "items",
          Range: `${offset}-${offset + pageSize - 1}`,
          Prefer: "count=exact",
        },
      },
    );

    if (res.status === 416) break;
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`HTTP ${res.status} ${text.slice(0, 300)}`);
    }

    const contentRange = res.headers.get("content-range");
    if (contentRange) {
      const match = contentRange.match(/\/(\d+|\*)$/);
      if (match && match[1] !== "*") total = Number(match[1]);
    }

    const batch = await res.json();
    if (!Array.isArray(batch)) throw new Error("Réponse JSON inattendue");
    if (batch.length === 0) break;

    for (const row of batch) rows.push(row);
    offset += batch.length;

    if (total !== null && offset >= total) break;
    if (batch.length < pageSize && total === null) break;
  }

  return rows;
}

async function pruneOldBackups(backupsRoot, keep, currentName) {
  let entries;
  try {
    entries = await readdir(backupsRoot, { withFileTypes: true });
  } catch {
    return;
  }
  const matcher = /^supabase-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}$/;
  const dirs = entries
    .filter((e) => e.isDirectory() && matcher.test(e.name))
    .map((e) => e.name)
    .sort()
    .reverse();
  const toDelete = dirs.filter((name, index) => index >= keep && name !== currentName);
  for (const name of toDelete) {
    await rm(path.join(backupsRoot, name), { recursive: true, force: true });
    console.log(`Ancienne sauvegarde supprimée : ${name}`);
  }
  if (toDelete.length === 0) {
    console.log(`Rétention : ${dirs.length}/${keep} sauvegarde(s) conservée(s).`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  let outArg = null;
  let keepArg = 8;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--out" && args[i + 1]) {
      outArg = args[i + 1];
      i++;
    } else if (args[i] === "--keep" && args[i + 1]) {
      keepArg = Number.parseInt(args[i + 1], 10);
      if (!Number.isFinite(keepArg) || keepArg < 1) {
        throw new Error("--keep doit être un entier >= 1");
      }
      i++;
    }
  }

  const env = await loadEnv();
  const url = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || "").replace(/\/+$/, "");
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error(
      "SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont requis dans .env.local",
    );
  }

  const headers = {
    apikey: key,
    Authorization: `Bearer ${key}`,
  };

  const outDir = outArg
    ? path.resolve(outArg)
    : path.join(projectRoot, "backups", `supabase-${timestamp()}`);
  const dataDir = path.join(outDir, "data");
  await mkdir(dataDir, { recursive: true });

  console.log(`Connexion à ${new URL(url).host}...`);
  const specRes = await fetch(`${url}/rest/v1/`, { headers });
  if (!specRes.ok) {
    const text = await specRes.text().catch(() => "");
    throw new Error(`Impossible de lire l'API REST (${specRes.status}): ${text.slice(0, 300)}`);
  }
  const spec = await specRes.json();

  const tables = Object.keys(spec.paths ?? {})
    .filter((p) => p.startsWith("/") && !p.startsWith("/rpc/") && !p.startsWith("/rpc"))
    .map((p) => p.slice(1))
    .filter((t) => t && !t.includes("/"))
    .sort();

  if (tables.length === 0) {
    throw new Error("Aucune table trouvée dans l'API PostgREST");
  }

  console.log(`${tables.length} tables/vues à sauvegarder -> ${outDir}`);
  await writeFile(
    path.join(outDir, "openapi.json"),
    JSON.stringify(spec, null, 2),
    "utf8",
  );

  const manifest = {
    createdAt: new Date().toISOString(),
    projectHost: new URL(url).host,
    tableCount: tables.length,
    totalRows: 0,
    tables: [],
  };

  for (const table of tables) {
    const fileBase = safeFileName(table);
    try {
      const rows = await fetchAllRows(url, headers, table);
      await writeFile(
        path.join(dataDir, `${fileBase}.json`),
        JSON.stringify(rows, null, 2),
        "utf8",
      );
      await writeFile(path.join(dataDir, `${fileBase}.csv`), toCsv(rows), "utf8");
      manifest.tables.push({ name: table, rows: rows.length, error: null });
      manifest.totalRows += rows.length;
      console.log(`  OK  ${table} (${rows.length} lignes)`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      manifest.tables.push({ name: table, rows: 0, error: message });
      console.error(`  ERR ${table}: ${message}`);
    }
  }

  await writeFile(
    path.join(outDir, "manifest.json"),
    JSON.stringify(manifest, null, 2),
    "utf8",
  );

  const failed = manifest.tables.filter((t) => t.error).length;
  console.log(
    `\nTerminé : ${manifest.totalRows} lignes exportées sur ${manifest.tables.length - failed}/${manifest.tables.length} tables.`,
  );
  console.log(`Dossier : ${outDir}`);
  if (failed > 0) {
    console.log(`${failed} table(s) en erreur (voir manifest.json).`);
  } else {
    await pruneOldBackups(path.dirname(outDir), keepArg, path.basename(outDir));
  }
}

main().catch((err) => {
  console.error(`Échec de la sauvegarde : ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});
