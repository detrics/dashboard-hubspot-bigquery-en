#!/usr/bin/env node
/**
 * Pulls the dataset's view definitions and writes them into sql/.
 *
 *   node scripts/dump-views.js
 *
 * It is the counterpart of apply-sql.js: use it to bring a view you edited by
 * hand in the BigQuery console back into the repo. The dataset name is replaced
 * with ${DATASET}, so the files stay unattached to any project.
 *
 * Config: the same env vars as apply-sql.js (BQ_DATASET + BQ_KEYFILE or
 * GOOGLE_CREDENTIALS_JSON).
 */
const { BigQuery } = require("@google-cloud/bigquery");
const path = require("path");
const fs = require("fs");

const DATASET = process.env.BQ_DATASET;
if (!DATASET) {
  console.error("Missing BQ_DATASET (format: project.dataset).");
  process.exit(1);
}

const SQL_DIR = path.join(__dirname, "..", "sql");

// Which views go to which file. If you add a view, add it here.
const GROUPS = {
  crm: ["v_deals", "v_pipeline_snapshots", "master_deals"],
};

function client() {
  if (process.env.GOOGLE_CREDENTIALS_JSON)
    return new BigQuery({ credentials: JSON.parse(process.env.GOOGLE_CREDENTIALS_JSON) });
  if (process.env.BQ_KEYFILE) return new BigQuery({ keyFilename: process.env.BQ_KEYFILE });
  return new BigQuery();
}

async function main() {
  const bq = client();
  const [rows] = await bq.query({
    query: `SELECT table_name, view_definition FROM \`${DATASET}.INFORMATION_SCHEMA.VIEWS\``,
  });
  const by = Object.fromEntries(rows.map((r) => [r.table_name, r.view_definition]));

  fs.mkdirSync(SQL_DIR, { recursive: true });
  for (const [file, views] of Object.entries(GROUPS)) {
    const present = views.filter((v) => by[v]);
    if (!present.length) continue;
    const parts = present.map((v) => {
      const body = by[v].split(DATASET).join("${DATASET}").trim();
      return "CREATE OR REPLACE VIEW `${DATASET}." + v + "` AS\n" + body + ";";
    });
    fs.writeFileSync(path.join(SQL_DIR, file + ".sql"), parts.join("\n\n") + "\n");
    console.log(`${file}.sql · ${present.join(", ")}`);
  }
}

main().catch((e) => {
  console.error("FAILED:", e.message);
  process.exit(1);
});
