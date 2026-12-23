// Local stand-in for Midtrans: POST /snap/v1/transactions, GET /v2/{order}/status, a payment page, and test controls.
import http from "node:http";
const orders = new Map(), KEY = process.env.MIDTRANS_SERVER_KEY;
let refuse = false;
http.createServer((req, res) => {
  let raw = ""; req.on("data", d => raw += d); req.on("end", () => {
    const send = (code, body, type = "application/json") => { res.writeHead(code, {"content-type": type}); res.end(type === "application/json" ? JSON.stringify(body) : body); };
    const u = new URL(req.url, "http://x"), body = raw ? JSON.parse(raw) : {};
    // Test controls (not part of Midtrans)
    if (u.pathname === "/_control/refuse") { refuse = body.on; return send(200, {}); }
    if (u.pathname === "/_control/set") { const o = orders.get(body.order_id); o.status = {...(o.status || {}), ...body.status}; return send(200, {}); }
    if (u.pathname.startsWith("/_control/order/")) return send(200, orders.get(u.pathname.split("/").pop()) || {});
    if (u.pathname.startsWith("/snap/v4/redirection/")) return send(200, "<h1>Midtrans test payment page</h1>", "text/html");
    if (req.headers.authorization !== "Basic " + Buffer.from(KEY + ":").toString("base64")) return send(401, {error_messages: ["Access denied"]});
    if (req.method === "POST" && u.pathname === "/snap/v1/transactions") {
      const t = body.transaction_details || {}, sum = (body.item_details || []).reduce((a, i) => a + i.price * i.quantity, 0);
      if (refuse) return send(500, {error_messages: ["test outage"]});
      if (!t.order_id || t.order_id.length > 50 || !Number.isInteger(t.gross_amount) || sum !== t.gross_amount || body.item_details.some(i => i.name.length > 50)) return send(400, {error_messages: ["invalid transaction"]});
      if (orders.has(t.order_id)) return send(400, {error_messages: ["order_id already used"]});
      orders.set(t.order_id, {request: body, status: null});
      return send(201, {token: "tok", redirect_url: `http://127.0.0.1:3197/snap/v4/redirection/${t.order_id}`});
    }
    const m = u.pathname.match(/^\/v2\/([^/]+)\/status$/);
    if (m) { const o = orders.get(decodeURIComponent(m[1])); if (!o?.status) return send(404, {status_code: "404", status_message: "Transaction doesn't exist."});
      return send(200, {order_id: m[1], gross_amount: o.request.transaction_details.gross_amount + ".00", status_code: "200", fraud_status: "accept", payment_type: "bank_transfer", transaction_id: "trx-" + m[1], ...o.status}); }
    send(404, {});
  });
}).listen(3197, "127.0.0.1");
