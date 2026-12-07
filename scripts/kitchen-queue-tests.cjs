const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const { NextRequest } = require("next/server");
let staff = { id: "staff", role: "kitchen" };
let filters = [];
let rpcCalls = [];
let rows = [];
const db = {
  rpc: async (name, args) => { rpcCalls.push({ name, args }); return { error: null }; },
  from: () => {
    const query = { then: (resolve) => resolve({ data: rows, error: null }) };
    for (const method of ["select", "is", "in", "eq", "order", "gte", "lt"]) {
      query[method] = (...args) => { filters.push([method, ...args]); return query; };
    }
    return query;
  },
};
const cache = new Map();
function load(file) {
  if (cache.has(file)) return cache.get(file);
  const target = { exports: {} };
  const overrides = {
    "@/lib/server/request-auth": { requireStaff: async () => staff },
    "@/lib/server/supabase-admin": { supabaseAdmin: db },
    "@/lib/server/request-security": {
      isUuid: (id) => typeof id === "string" && /^[0-9a-f-]{36}$/.test(id),
      readJsonBody: (request) => request.json(),
      rejectCrossSiteRequest: () => null, rejectRateLimitedRequest: () => null,
    },
  };
  const code = ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  new Function("require", "module", "exports", code)(
    (id) => overrides[id] ?? (id.startsWith("@/") ? load(id.slice(2) + ".ts") : require(id)),
    target, target.exports);
  cache.set(file, target.exports);
  return target.exports;
}
const dates = load("lib/business-date.ts");
const kitchen = load("app/api/cozinha/pedidos/route.ts");
const display = load("app/api/cozinha/painel/route.ts");
const admin = load("app/api/admin/pedidos/route.ts");
const id = "00000000-0000-4000-8000-000000000001";
const edit = { orderId: id, revision: 0, customerName: "Maria", notes: "", items: [{ item_id: id, quantity: 2 }] };
const patch = (body) => new NextRequest("http://localhost/api/cozinha/pedidos", { method: "PATCH", body: JSON.stringify(body) });
(async () => {
  for (const tz of ["UTC", "America/Sao_Paulo", "Asia/Tokyo"]) {
    process.env.TZ = tz;
    assert.equal(dates.businessDate(new Date("2026-11-22T02:59:59.999Z")), "2026-11-21");
    assert.equal(dates.businessDate(new Date("2026-11-22T03:00:00Z")), "2026-11-22");
    assert.equal(dates.businessDayStart("2026-11-21"), "2026-11-21T03:00:00.000Z");
    assert.equal(dates.shiftDate("2026-03-01", -1), "2026-02-28");
  }
  assert.equal((await kitchen.PATCH(patch(edit))).status, 200);
  assert.equal(rpcCalls[0].name, "admin_edit_order");
  assert.deepEqual(rpcCalls[0].args.p_items, edit.items);
  for (const role of ["cashier", "totem"]) {
    staff.role = role;
    assert.equal((await kitchen.PATCH(patch(edit))).status, 401);
    assert.equal((await display.GET(new NextRequest("http://localhost/api/cozinha/painel"))).status, 401);
  }
  assert.equal(rpcCalls.length, 1);
  staff.role = "kitchen";
  assert.equal((await kitchen.PATCH(patch({ ...edit, items: [{ item_id: id, quantity: -1 }] }))).status, 400);
  assert.equal((await admin.PATCH(patch(edit))).status, 401);
  filters = [];
  assert.equal((await display.GET(new NextRequest("http://localhost/api/cozinha/painel"))).status, 200);
  assert(filters.some((entry) => entry[0] === "eq" && entry[1] === "payment_status" && entry[2] === "approved"));
  assert(filters.some((entry) => entry[0] === "is" && entry[1] === "deleted_at" && entry[2] === null));
  staff.role = "admin";
  filters = [];
  assert.equal((await admin.GET(new NextRequest("http://localhost/api/admin/pedidos?from=2026-11-21&to=2026-11-21"))).status, 200);
  assert.deepEqual(filters.find((entry) => entry[0] === "gte"), ["gte", "created_at", "2026-11-21T03:00:00.000Z"]);
  assert.deepEqual(filters.find((entry) => entry[0] === "lt"), ["lt", "created_at", "2026-11-22T03:00:00.000Z"]);
  filters = [];
  await admin.GET(new NextRequest("http://localhost/api/admin/pedidos?all=true"));
  assert(!filters.some((entry) => ["gte", "lt"].includes(entry[0])));
  assert.equal((await admin.GET(new NextRequest("http://localhost/api/admin/pedidos?from=2026-02-30"))).status, 400);
  console.log("PASS: business dates in three timezones, inclusive day bounds, all dates, kitchen editing, validation, role isolation and display filters");
})().catch((error) => { console.error(error); process.exitCode = 1; });
