// Records calls to api.razorpay.com and answers them from a routing table.
export function fakeRazorpay(routes) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const path = new URL(url).pathname.replace(/^\/v1/, '');
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method, path, body, auth: init.headers?.authorization });
    const handler = routes[`${method} ${path}`];
    if (!handler) return new Response(JSON.stringify({ error: { description: `no route ${method} ${path}` } }), { status: 404 });
    const out = await handler(body);
    return new Response(JSON.stringify(out), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return { auth: { keyId: 'rzp_test_key', keySecret: 'test_secret', fetch }, calls };
}
