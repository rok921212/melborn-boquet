/* global __ENV */
// Light load test for the busiest read paths of checkout (run before Valentine's / Mother's Day).
//
//   k6 run load/checkout.k6.js
//   k6 run -e API_URL=https://api-staging.bloom.com.au/v1 -e PEAK_VUS=100 load/checkout.k6.js
//
// Hits POST /cart/quote and GET /delivery/availability only. It does NOT create orders, so it is
// safe against staging; never point it at production during trading hours.
//
// Rate limits: /delivery/availability allows 60 req/min per IP, so a single k6 machine gets 429s
// (and fails the thresholds) unless the API runs with NODE_ENV=test (limits skipped), e.g.
//   NODE_ENV=test RUN_JOBS=false pnpm --filter @bloom/api dev
// That measures the app + database, not the limiter — which is what we want before a peak day.
import http from "k6/http";
import { check, group, sleep } from "k6";

const API_URL = (__ENV.API_URL || "http://localhost:4000/v1").replace(/\/$/, "");
const PEAK_VUS = Number(__ENV.PEAK_VUS || 50);
const POSTCODES = ["3000", "3121", "3101", "3181", "3141", "3053"];

export const options = {
  scenarios: {
    checkout: {
      executor: "ramping-vus",
      startVUs: 0,
      stages: [
        { duration: "30s", target: Math.ceil(PEAK_VUS / 5) }, // warm up
        { duration: "1m", target: PEAK_VUS }, // ramp to peak
        { duration: "2m", target: PEAK_VUS }, // hold
        { duration: "30s", target: 0 }, // ramp down
      ],
      gracefulRampDown: "10s",
    },
  },
  thresholds: {
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<500"],
    "http_req_duration{endpoint:quote}": ["p(95)<500"],
    "http_req_duration{endpoint:availability}": ["p(95)<500"],
    checks: ["rate>0.99"],
  },
};

/** Pick real product size ids from the catalogue once, shared by all VUs. */
export function setup() {
  const res = http.get(`${API_URL}/products`);
  check(res, { "catalogue loaded": (r) => r.status === 200 });
  const products = res.status === 200 ? res.json("products") || [] : [];
  const sizeIds = [];
  for (const p of products) for (const s of p.sizes || []) sizeIds.push(s.id);
  if (sizeIds.length === 0) throw new Error(`No product sizes at ${API_URL}/products — seed the database first`);
  return { sizeIds };
}

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

export default function (data) {
  const postcode = pick(POSTCODES);
  const headers = { "Content-Type": "application/json" };

  group("quote", () => {
    const items = [{ type: "PRODUCT", productSizeId: pick(data.sizeIds), quantity: 1 + Math.floor(Math.random() * 2) }];
    if (Math.random() < 0.3) items.push({ type: "PRODUCT", productSizeId: pick(data.sizeIds), quantity: 1 });
    const res = http.post(`${API_URL}/cart/quote`, JSON.stringify({ items, postcode }), { headers, tags: { endpoint: "quote" } });
    check(res, {
      "quote 200": (r) => r.status === 200,
      "quote has total": (r) => r.status === 200 && Number.isInteger(r.json("totalCents")),
    });
  });

  sleep(0.5 + Math.random());

  group("availability", () => {
    const res = http.get(`${API_URL}/delivery/availability?postcode=${postcode}`, { tags: { endpoint: "availability" } });
    check(res, {
      "availability 200": (r) => r.status === 200,
      "availability has days": (r) => r.status === 200 && Array.isArray(r.json("days")),
    });
  });

  sleep(1 + Math.random() * 2);
}
