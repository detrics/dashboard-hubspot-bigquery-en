#!/usr/bin/env node
/**
 * Applies the .sql files in sql/ against BigQuery.
 *
 *   node scripts/apply-sql.js            # all of them, alphabetically
 *   node scripts/apply-sql.js crm        # only sql/crm.sql
 *
 * The views live versioned in sql/ so the warehouse can be rebuilt from the repo.
 * Each file is a set of CREATE OR REPLACE VIEW statements separated by
 * semicolons, so re-running it is idempotent.
 *
 * Config, the same the app uses (nothing hardcoded):
 *   BQ_DATASET               project.dataset where the tables and views live
 *   BQ_KEYFILE               path to the service account JSON
 *   GOOGLE_CREDENTIALS_JSON  alternative: the whole JSON as an env var
 *
 * Inside the SQL you write ${DATASET} and this script substitutes it, so the same
 * file works for any project that clones the repo.
 */
const { BigQuery } = require("@google-cloud/bigquery");
const path = require("path");
const fs = require("fs");

const DATASET = process.env.BQ_DATASET;
if (!DATASET) {
  console.error(
    "Missing BQ_DATASET (format: project.dataset).\n" +
      "  export BQ_DATASET=my-project.my_dataset\n" +
      "  export BQ_KEYFILE=./service-account.json"
  );
  process.exit(1);
}

const SQL_DIR = path.join(__dirname, "..", "sql");

// Splits into statements without cutting on a semicolon that lives inside a
// literal or a comment. The second part matters: the prose in these files uses
// semicolons fairly often and splitting there produces baffling syntax errors.
// The comment text is preserved, so BigQuery stores it in the view definition and
// dump-views.js can bring it back into the repo.
function statements(sql) {
  const out = [];
  let cur = "";
  let inStr = false;
  let inComment = false;
  for (let i = 0; i < sql.length; i++) {
    const c = sql[i];
    if (inComment) {
      cur += c;
      if (c === "\n") inComment = false;
      continue;
    }
    if (!inStr && c === "-" && sql[i + 1] === "-") {
      inComment = true;
      cur += c;
      continue;
    }
    if (c === "'" && sql[i - 1] !== "\\") inStr = !inStr;
    if (c === ";" && !inStr) {
      out.push(cur);
      cur = "";
      continue;
    }
    cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim()).filter((s) => s.replace(/^\s*--.*$/gm, "").trim());
}

function client() {
  if (process.env.GOOGLE_CREDENTIALS_JSON)
    return new BigQuery({ credentials: JSON.parse(process.env.GOOGLE_CREDENTIALS_JSON) });
  if (process.env.BQ_KEYFILE) return new BigQuery({ keyFilename: process.env.BQ_KEYFILE });
  // With no explicit credential it falls back to Application Default Credentials,
  // which works if you already ran `gcloud auth application-default login`.
  return new BigQuery();
}

async function main() {
  const only = process.argv[2];
  const files = fs
    .readdirSync(SQL_DIR)
    .filter((f) => f.endsWith(".sql"))
    .filter((f) => !only || f === `${only}.sql`)
    .sort();
  if (!files.length)
    throw new Error(`No .sql to apply${only ? ` for "${only}"` : ""} in ${SQL_DIR}`);

  const bq = client();
  console.log(`Dataset: ${DATASET}`);

  for (const file of files) {
    const raw = fs.readFileSync(path.join(SQL_DIR, file), "utf8").replaceAll("${DATASET}", DATASET);
    const sts = statements(raw);
    console.log(`\n${file} · ${sts.length} statement(s)`);
    for (const st of sts) {
      // The name is the last segment: `project.dataset.the_view` → the_view.
      const name =
        st.match(/CREATE\s+OR\s+REPLACE\s+VIEW\s+`?([\w.-]+)`?/i)?.[1].split(".").pop() ??
        "statement";
      try {
        await bq.query({ query: st });
        console.log(`  OK    ${name}`);
      } catch (e) {
        console.error(`  FAIL  ${name}: ${e.message.split("\n")[0]}`);
        process.exitCode = 1;
      }
    }
  }
}

main().catch((e) => {
  console.error("FAILED:", e.message);
  process.exit(1);
});
