const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const { NextRequest } = require('next/server');
let staff = { id: 'staff', role: 'admin' };
let order = { mercado_pago_order_id: null, payments: [] };
let rpcCalls = 0;
let updateCalls = 0;
let rows = [{ id: 'item' }];
const db = { rpc: async () => { rpcCalls++; return { error: null }; }, from: () => {
  const chain = { select: () => chain, eq: () => chain, single: async () => ({ data: order }),
    update: () => { updateCalls++; return chain; }, then: (resolve) => resolve({ data: rows, error: null }) };
  return chain;
} };
function load(file) {
  const module = { exports: {} };
  const overrides = {
    '@/lib/server/request-auth': { requireStaff: async () => staff },
    '@/lib/server/supabase-admin': { supabaseAdmin: db },
    '@/lib/server/request-security': { isUuid: (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/.test(s), readJsonBody: (r) => r.json(), rejectCrossSiteRequest: () => null, rejectRateLimitedRequest: () => null },
  };
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  new Function('require', 'module', 'exports', code)((id) => overrides[id] ?? (id.startsWith('@/') ? load(id.slice(2) + '.ts') : require(id)), module, module.exports);
  return module.exports;
}
const orders = load('app/api/admin/pedidos/route.ts');
const items = load('app/api/admin/itens/route.ts');
const id = '00000000-0000-4000-8000-000000000001';
const request = (method, body) => new NextRequest('http://localhost/api/admin', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
(async () => {
  const deletion = () => orders.DELETE(request('DELETE', { orderId: id, revision: 0 }));
  assert.equal((await deletion()).status, 200); assert.equal(rpcCalls, 1);
  for (const online of [{ mercado_pago_order_id: 'mp-order', payments: [] }, { mercado_pago_order_id: null, payments: [{ id: 'pix' }] }]) {
    order = online; assert.equal((await deletion()).status, 409); assert.equal(rpcCalls, 1);
  }
  staff = { id: 'cashier', role: 'cashier' };
  assert.equal((await deletion()).status, 401);
  staff = { id: 'admin', role: 'admin' };
  const product = { id, name: 'Suco', price: 5.5, stockQuantity: 0, previous: { name: 'Suco', price: 5, stockQuantity: 10 } };
  assert.equal((await items.PATCH(request('PATCH', product))).status, 200);
  assert.equal(updateCalls, 1);
  for (const invalid of [{ ...product, price: -1 }, { ...product, stockQuantity: 1.5 }, { ...product, previous: undefined }]) {
    assert.equal((await items.PATCH(request('PATCH', invalid))).status, 400);
  }
  assert.equal(updateCalls, 1);
  rows = [];
  assert.equal((await items.PATCH(request('PATCH', product))).status, 409);
  console.log('PASS: caixa, bloqueio de pagamento online, permissão, edição, validação e conflito de estoque');
})().catch((error) => { console.error(error); process.exitCode = 1; });
