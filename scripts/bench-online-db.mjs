// Load test for the online POS against a DISPOSABLE Postgres (never production).
// Compares the database before and after the performance migrations, then makes many registers
// charge the same table at once.
//   BENCH_DATABASE_URL=postgres://postgres@127.0.0.1:5432/postgres node scripts/bench-online-db.mjs
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const adminUrl = process.env.BENCH_DATABASE_URL;
if (!adminUrl) throw new Error("Define BENCH_DATABASE_URL apuntando a un Postgres desechable.");
if (!["127.0.0.1", "localhost", "::1"].includes(new URL(adminUrl).hostname)) {
  throw new Error("Esta prueba solo se ejecuta contra una base local.");
}
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const USERS = Number(process.env.BENCH_USERS ?? 200);
const POOL = Number(process.env.BENCH_POOL ?? 20); // PostgREST-like: many users share few connections
const SECONDS = Number(process.env.BENCH_SECONDS ?? 8);
const TENANTS = 200;
const DB = "cloudix_bench";

const admin = new pg.Client({ connectionString: adminUrl });
await admin.connect();
await admin.query(`DROP DATABASE IF EXISTS ${DB}`);
await admin.query(`CREATE DATABASE ${DB}`);
await admin.end();
const url = new URL(adminUrl);
url.pathname = `/${DB}`;
const runFile = (file) => execFileSync("psql", ["-qX", "-v", "ON_ERROR_STOP=1", "-d", url.href, "-1", "-f", path.join(root, file)], { stdio: ["ignore", "ignore", "inherit"] });

runFile("test/sql/fixtures/online_db.sql");
const pool = new pg.Pool({ connectionString: url.href, max: POOL });
await pool.query(`
  INSERT INTO tenants (id) SELECT fx('t', n) FROM generate_series(1,${TENANTS}) n;
  INSERT INTO sucursales SELECT fx('s', n), fx('t', n) FROM generate_series(1,${TENANTS}) n;
  INSERT INTO tenant_users (id, tenant_id, auth_user_id, email, rol) SELECT fx('tu', n*10+i), fx('t', n), fx('u', n*10+i), format('u%s@x.com', n*10+i), CASE i WHEN 0 THEN 'admin' ELSE 'cajera' END
    FROM generate_series(1,${TENANTS}) n, generate_series(0,4) i;
  INSERT INTO tenant_user_sucursales SELECT tenant_id, id, s.id FROM tenant_users JOIN sucursales s USING (tenant_id) WHERE rol = 'cajera'`.replace("SELECT tenant_id, id, s.id", "SELECT tenant_users.tenant_id, tenant_users.id, s.id").replace("JOIN sucursales s USING (tenant_id)", "JOIN sucursales s ON s.tenant_id = tenant_users.tenant_id"));
await pool.query(`
  INSERT INTO facturas (numero_factura, mesa_numero, estado, total, tenant_id, sucursal_id, created_at, items)
    SELECT n, n%30, 'pagada', 500, fx('t', t), fx('s', t), now() - (n || ' minutes')::interval,
      '[{"plato_id":7,"nombre":"Sandwich","cantidad":2,"precio":250}]' FROM generate_series(1,${TENANTS}) t, generate_series(1,1000) n;
  INSERT INTO consumos (plato_id, nombre, precio_unitario, subtotal, estado, tenant_id, sucursal_id, mesa_numero)
    SELECT 7, 'Sandwich', 250, 250, CASE WHEN n <= 60 THEN 'pedido' ELSE 'pagado' END, fx('t', t), fx('s', t), n%30 FROM generate_series(1,${TENANTS}) t, generate_series(1,400) n`);
await pool.query("VACUUM ANALYZE");

const ids = (await pool.query(`SELECT n, fx('t', n) t, fx('s', n) s, ARRAY(SELECT fx('u', n*10+i) FROM generate_series(0,4) i) users FROM generate_series(1,${TENANTS}) n`)).rows;

// One HTTP request as PostgREST runs it: role + JWT claims + statement in its own transaction.
async function asUser(user, sql, params) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('role','authenticated',true), set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: user })]);
    const result = await client.query(sql, params);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

const READS = [
  ["Últimas 100 facturas", "SELECT * FROM facturas WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 100", (b) => [b.t]],
  ["Facturas del turno (hasta 500)", "SELECT * FROM facturas WHERE tenant_id=$1 AND created_at >= now() - interval '500 minutes' ORDER BY created_at DESC", (b) => [b.t]],
  ["Cuenta de una mesa", "SELECT * FROM consumos WHERE tenant_id=$1 AND mesa_numero=$2 AND estado <> 'pagado'", (b) => [b.t, Math.floor(Math.random() * 30)]],
  ["Mesas abiertas", "SELECT mesa_numero, subtotal FROM consumos WHERE tenant_id=$1 AND estado <> 'pagado'", (b) => [b.t]],
];

const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? NaN;
async function load() {
  const samples = new Map(READS.map(([name]) => [name, []]));
  let errors = 0;
  const end = performance.now() + SECONDS * 1000;
  await Promise.all(Array.from({ length: USERS }, async (_, i) => {
    const business = ids[i % TENANTS];
    while (performance.now() < end) {
      const [name, sql, params] = READS[Math.floor(Math.random() * READS.length)];
      const start = performance.now();
      try {
        await asUser(business.users[i % 5], sql, params(business));
        samples.get(name).push(performance.now() - start);
      } catch { errors++; }
    }
  }));
  const rows = {};
  let total = 0;
  for (const [name, list] of samples) {
    list.sort((a, b) => a - b);
    total += list.length;
    rows[name] = { consultas: list.length, "p50 ms": Math.round(pct(list, 0.5)), "p95 ms": Math.round(pct(list, 0.95)) };
  }
  console.table(rows);
  console.log(`Total: ${Math.round(total / SECONDS)} consultas/s, errores: ${errors}`);
}

console.log(`\n== ANTES: ${USERS} usuarios, ${POOL} conexiones, ${TENANTS} negocios, ${TENANTS * 1000} facturas ==`);
await load();
runFile("supabase/migrations/20261228100000_rls_initplan_performance.sql");
runFile("supabase/migrations/20261228110000_atomic_checkout.sql");
await pool.query("ANALYZE");
console.log("\n== DESPUÉS ==");
await load();

// 40 tables, 10 registers charging each one at the same instant.
const business = ids[0];
const items = (await pool.query("SELECT id, mesa_numero, cantidad, subtotal FROM consumos WHERE tenant_id=$1 AND estado <> 'pagado'", [business.t])).rows;
const outcomes = {};
const times = [];
const tables = [...new Set(items.map((item) => item.mesa_numero))];
let number = 100000;
await Promise.all(tables.flatMap((mesa) => Array.from({ length: 10 }, async (_, register) => {
  const invoice = randomUUID();
  const writes = [
    { table: "facturas", op: "insert", id: invoice, payload: { numero_factura: number++, mesa_numero: mesa, estado: "pagada", total: 500, sucursal_id: business.s, items: [] } },
    ...items.filter((item) => item.mesa_numero === mesa).map((item) => ({ table: "consumos", op: "update", id: item.id, payload: { cantidad: item.cantidad, subtotal: item.subtotal, factura_id: invoice } })),
  ];
  const start = performance.now();
  const outcome = await asUser(business.users[register % 5], "SELECT cloudix_commit_checkout($1,$2::jsonb)->>'status' s", [business.t, JSON.stringify(writes)])
    .then((r) => r.rows[0].s, (error) => error.message);
  times.push(performance.now() - start);
  outcomes[outcome] = (outcomes[outcome] ?? 0) + 1;
})));
times.sort((a, b) => a - b);
const { rows: [check] } = await pool.query("SELECT count(*)::int invoices, count(DISTINCT mesa_numero)::int tables FROM facturas WHERE numero_factura >= 100000");
console.log(`\n== COBRO SIMULTÁNEO: ${tables.length} mesas, 10 cajas por mesa ==`);
console.log(outcomes, `facturas creadas: ${check.invoices}, p95: ${Math.round(pct(times, 0.95))} ms`);
await pool.end();
if (check.invoices !== tables.length || check.tables !== tables.length || outcomes.committed !== tables.length || outcomes.CHECKOUT_ALREADY_PAID !== tables.length * 9) {
  console.error("FALLO: alguna mesa se cobró dos veces o no se cobró.");
  process.exit(1);
}
console.log("OK: cada mesa se cobró exactamente una vez.");
