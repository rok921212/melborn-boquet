/**
 * Seed: 3 products, 8 flower variants, 1 template, wraps/ribbons, 3 zones, 3 slots, settings,
 * a WELCOME10 coupon, 2 peak days and 1 admin.
 * Safe to re-run: it upserts by stable ids.
 */
import "dotenv/config";
import argon2 from "argon2";
import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient, type SizeClass } from "../src/generated/prisma/client.js";
import { SlotListSchema, type Slot } from "@bloom/shared";

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
});

/** Slots on a dome: 1 centre, 6 inner, 12 outer. Flowers face outwards along the dome normal. */
function roundTemplateSlots(): Slot[] {
  const slots: Slot[] = [{ id: "c1", position: [0, 1, 0], normal: [0, 1, 0], ring: "CENTER", accepts: ["FOCAL"] }];
  const ring = (prefix: string, count: number, polarDeg: number, r: Slot["ring"], accepts: SizeClass[]) => {
    const polar = (polarDeg * Math.PI) / 180;
    for (let i = 0; i < count; i++) {
      const az = (i / count) * Math.PI * 2 + (r === "OUTER" ? Math.PI / count : 0);
      const n: [number, number, number] = [
        +(Math.sin(polar) * Math.cos(az)).toFixed(4),
        +Math.cos(polar).toFixed(4),
        +(Math.sin(polar) * Math.sin(az)).toFixed(4),
      ];
      slots.push({ id: `${prefix}${i + 1}`, position: n, normal: n, ring: r, accepts });
    }
  };
  ring("i", 6, 28, "INNER", ["FOCAL", "MEDIUM"]);
  ring("o", 12, 58, "OUTER", ["SMALL", "FILLER", "GREENERY"]);
  return SlotListSchema.parse(slots);
}

async function main() {
  // ---------- Settings ----------
  // Defaults only fill fields that are still empty, so admin edits survive a re-seed.
  const settingsDefaults = {
    abn: "00 000 000 000", // placeholder: replace with the real ABN in Admin → Settings
    address: "123 Chapel Street, Prahran VIC 3181",
    phone: "03 9000 0000",
    openingHours: "Mon–Fri 8am–6pm, Sat 8am–3pm, Sun closed",
    shopEmail: process.env.SEED_SHOP_EMAIL?.trim() || null,
  };
  const current = await prisma.shopSettings.findUnique({ where: { id: 1 } });
  const fill = Object.fromEntries(
    Object.entries(settingsDefaults).filter(([k, v]) => v !== null && current?.[k as keyof typeof current] == null),
  );
  await prisma.shopSettings.upsert({
    where: { id: 1 },
    update: fill,
    create: { id: 1, businessName: "Bloom Melbourne", sameDayCutoff: "13:00", maxDaysAhead: 30, ...settingsDefaults },
  });

  // ---------- Coupons & peak days ----------
  await prisma.coupon.upsert({
    where: { code: "WELCOME10" },
    update: {},
    create: { code: "WELCOME10", percentOff: 10, minSubtotalCents: 5000, active: true },
  });
  // Valentine's Day and Mother's Day 2027 fall on Sundays, when no delivery slots run,
  // so the peak is the Saturday before. Remove the Sunday rows an earlier seed created.
  await prisma.peakDay.deleteMany({
    where: { date: { in: [new Date("2027-02-14T00:00:00Z"), new Date("2027-05-09T00:00:00Z")] } },
  });
  const peakDays = [
    { date: "2027-02-13", name: "Valentine's Day (Sat before)", extraCapacity: 10, surchargeCents: 1000 },
    { date: "2027-05-08", name: "Mother's Day (Sat before)", extraCapacity: 10, surchargeCents: 1000 },
  ];
  for (const { date, ...p } of peakDays) {
    const d = new Date(`${date}T00:00:00Z`);
    await prisma.peakDay.upsert({ where: { date: d }, update: p, create: { date: d, ...p } });
  }

  // ---------- Flowers ----------
  const types = [
    { id: "ft-rose", name: "Rose", modelUrl: "/models/rose.glb" },
    { id: "ft-peony", name: "Peony", modelUrl: "/models/peony.glb" },
    { id: "ft-tulip", name: "Tulip", modelUrl: "/models/tulip.glb" },
    { id: "ft-lisianthus", name: "Lisianthus", modelUrl: "/models/lisianthus.glb" },
    { id: "ft-gypsophila", name: "Gypsophila", modelUrl: "/models/gypsophila.glb" },
    { id: "ft-eucalyptus", name: "Eucalyptus", modelUrl: "/models/eucalyptus.glb" },
  ];
  for (const t of types) await prisma.flowerType.upsert({ where: { id: t.id }, update: t, create: t });

  const variants: Array<{ id: string; flowerTypeId: string; colourName: string; colourHex: string; sizeClass: SizeClass; priceCents: number; stock: number }> = [
    { id: "rose-red", flowerTypeId: "ft-rose", colourName: "Red", colourHex: "#b3122e", sizeClass: "FOCAL", priceCents: 650, stock: 120 },
    { id: "rose-blush", flowerTypeId: "ft-rose", colourName: "Blush", colourHex: "#f4c2c2", sizeClass: "FOCAL", priceCents: 650, stock: 80 },
    { id: "peony-pink", flowerTypeId: "ft-peony", colourName: "Pink", colourHex: "#e48ab0", sizeClass: "FOCAL", priceCents: 950, stock: 40 },
    { id: "tulip-white", flowerTypeId: "ft-tulip", colourName: "White", colourHex: "#f7f5ef", sizeClass: "MEDIUM", priceCents: 450, stock: 100 },
    { id: "tulip-yellow", flowerTypeId: "ft-tulip", colourName: "Yellow", colourHex: "#f5d547", sizeClass: "MEDIUM", priceCents: 450, stock: 60 },
    { id: "lisianthus-purple", flowerTypeId: "ft-lisianthus", colourName: "Purple", colourHex: "#7d4e9e", sizeClass: "SMALL", priceCents: 400, stock: 70 },
    { id: "gypsophila-white", flowerTypeId: "ft-gypsophila", colourName: "White", colourHex: "#ffffff", sizeClass: "FILLER", priceCents: 250, stock: 200 },
    { id: "eucalyptus-green", flowerTypeId: "ft-eucalyptus", colourName: "Silver dollar", colourHex: "#8fa79a", sizeClass: "GREENERY", priceCents: 200, stock: 200 },
  ];
  for (const v of variants) await prisma.flowerVariant.upsert({ where: { id: v.id }, update: v, create: v });

  // ---------- Template, wraps, ribbons ----------
  const slots = roundTemplateSlots();
  const template = {
    name: "Classic Round",
    baseModelUrl: "/models/base-round.glb",
    slots,
    minStems: 7,
    maxStems: slots.length,
    basePriceCents: 2500,
  };
  await prisma.bouquetTemplate.upsert({ where: { id: "tpl-round" }, update: template, create: { id: "tpl-round", ...template } });

  const wraps = [
    { id: "wrap-kraft", name: "Kraft paper", colourHex: "#c8a27a", priceCents: 0 },
    { id: "wrap-white", name: "White tissue", colourHex: "#f3f1ec", priceCents: 300 },
    { id: "wrap-black", name: "Matte black", colourHex: "#222222", priceCents: 500 },
  ];
  for (const w of wraps) await prisma.wrapOption.upsert({ where: { id: w.id }, update: w, create: w });

  const ribbons = [
    { id: "ribbon-ivory", name: "Ivory satin", colourHex: "#f8f1e0", priceCents: 0 },
    { id: "ribbon-blush", name: "Blush silk", colourHex: "#e9b7b7", priceCents: 200 },
    { id: "ribbon-forest", name: "Forest velvet", colourHex: "#2f4a3a", priceCents: 300 },
  ];
  for (const r of ribbons) await prisma.ribbonOption.upsert({ where: { id: r.id }, update: r, create: r });

  const addons = [
    { id: "addon-vase", name: "Glass vase", priceCents: 2500, stock: 30 },
    { id: "addon-choc", name: "Handmade chocolates", priceCents: 1800, stock: 50 },
    { id: "addon-card", name: "Premium greeting card", priceCents: 600, stock: null },
  ];
  for (const a of addons) await prisma.addon.upsert({ where: { id: a.id }, update: a, create: a });

  // ---------- Products ----------
  const products = [
    {
      id: "p-yarra",
      slug: "yarra-blush",
      name: "Yarra Blush",
      description: "Soft blush roses and pink peonies with silver dollar eucalyptus, wrapped in white tissue.",
      images: ["/images/products/yarra-blush.jpg"],
      occasions: ["Birthday", "Anniversary", "Mother's Day"],
      colours: ["Pink", "White"],
      flowerTypes: ["Rose", "Peony", "Eucalyptus"],
      featured: true,
      sizes: [8995, 11995, 15995],
    },
    {
      id: "p-fitzroy",
      slug: "fitzroy-red",
      name: "Fitzroy Red",
      description: "A classic dozen red roses with gypsophila, wrapped in matte black.",
      images: ["/images/products/fitzroy-red.jpg"],
      occasions: ["Valentine's", "Anniversary"],
      colours: ["Red"],
      flowerTypes: ["Rose", "Gypsophila"],
      featured: true,
      sizes: [9995, 13995, 18995],
    },
    {
      id: "p-southbank",
      slug: "southbank-sunshine",
      name: "Southbank Sunshine",
      description: "Yellow and white tulips with purple lisianthus. Bright, cheerful and seasonal.",
      images: ["/images/products/southbank-sunshine.jpg"],
      occasions: ["Birthday", "Get Well", "Thank You"],
      colours: ["Yellow", "White", "Purple"],
      flowerTypes: ["Tulip", "Lisianthus"],
      featured: false,
      sizes: [7495, 9995, 12995],
    },
  ];
  const sizeNames = ["Standard", "Deluxe", "Grand"];
  for (const { sizes, ...p } of products) {
    await prisma.product.upsert({ where: { id: p.id }, update: p, create: p });
    for (const [i, priceCents] of sizes.entries()) {
      const id = `${p.id}-${i}`;
      const data = { productId: p.id, name: sizeNames[i]!, priceCents, sortOrder: i, stock: null };
      await prisma.productSize.upsert({ where: { id }, update: data, create: { id, ...data } });
    }
  }

  // ---------- Delivery ----------
  const zones = [
    { id: "zone-cbd", name: "CBD & Inner City", feeCents: 1200, postcodes: ["3000", "3002", "3003", "3004", "3005", "3006", "3008", "3051", "3053", "3054", "3065", "3066", "3067", "3121", "3141"] },
    { id: "zone-east", name: "Inner East", feeCents: 1500, postcodes: ["3101", "3102", "3103", "3104", "3122", "3123", "3124", "3126", "3127", "3142", "3143", "3144", "3146"] },
    { id: "zone-bayside", name: "Bayside & South", feeCents: 1800, postcodes: ["3181", "3182", "3183", "3184", "3185", "3186", "3187", "3188", "3204", "3205", "3206", "3207"] },
  ];
  for (const z of zones) await prisma.deliveryZone.upsert({ where: { id: z.id }, update: z, create: z });

  // Zone shapes for the map (Phase 9). APPROXIMATE, hand-drawn outlines ([lng, lat]) that roughly
  // cover each zone's suburbs and don't overlap — replace them via Admin → Delivery zones →
  // "Import from postcodes" (ABS postal areas) or by drawing. Only set when a zone has no polygon yet,
  // so re-seeding never overwrites shapes edited in the admin.
  const ring = (pts: [number, number][]) => ({ type: "Polygon", coordinates: [[...pts, pts[0]!]] });
  const zoneShapes: Record<string, { colourHex: string; polygon: ReturnType<typeof ring> }> = {
    // CBD, Docklands, Carlton, Fitzroy, Collingwood, Abbotsford, Richmond (3121), South Yarra (3141)
    "zone-cbd": {
      colourHex: "#E8A0B4",
      polygon: ring([
        [144.93, -37.775], [144.985, -37.775], [145.012, -37.79], [145.012, -37.83], [145.005, -37.833],
        [145.005, -37.846], [144.982, -37.846], [144.975, -37.833], [144.962, -37.828], [144.935, -37.825],
      ]),
    },
    // Kew, Balwyn, Hawthorn, Camberwell, Canterbury, Surrey Hills, Toorak, Armadale, Malvern, Glen Iris
    "zone-east": {
      colourHex: "#9BC4A8",
      polygon: ring([
        [145.012, -37.775], [145.115, -37.775], [145.115, -37.87], [145.008, -37.87], [145.005, -37.846],
        [145.005, -37.833], [145.012, -37.83], [145.012, -37.79],
      ]),
    },
    // Port Melbourne, South Melbourne, Albert Park, Prahran/Windsor, St Kilda, Elwood, Elsternwick, Brighton, Hampton, Bentleigh
    "zone-bayside": {
      colourHex: "#8FB8DE",
      polygon: ring([
        [144.92, -37.828], [144.935, -37.825], [144.962, -37.828], [144.975, -37.833], [144.982, -37.846],
        [145.005, -37.846], [145.008, -37.87], [145.015, -37.884], [145.045, -37.905], [145.055, -37.93],
        [145.02, -37.95], [144.985, -37.945], [144.97, -37.9], [144.965, -37.875], [144.95, -37.855], [144.925, -37.845],
      ]),
    },
  };
  for (const [id, shape] of Object.entries(zoneShapes)) {
    await prisma.deliveryZone.updateMany({ where: { id, polygon: { equals: Prisma.DbNull } }, data: shape });
  }

  const allDays = [1, 2, 3, 4, 5, 6];
  const deliverySlots = [
    { id: "slot-am", label: "9am – 12pm", startTime: "09:00", endTime: "12:00", capacity: 15, weekdays: allDays },
    { id: "slot-mid", label: "12pm – 3pm", startTime: "12:00", endTime: "15:00", capacity: 15, weekdays: allDays },
    { id: "slot-pm", label: "3pm – 6pm", startTime: "15:00", endTime: "18:00", capacity: 10, weekdays: [1, 2, 3, 4, 5] },
  ];
  for (const s of deliverySlots) await prisma.deliverySlot.upsert({ where: { id: s.id }, update: s, create: s });

  // ---------- Admin ----------
  const adminEmail = (process.env.SEED_ADMIN_EMAIL ?? "admin@bloom.local").toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD;
  if (adminPassword) {
    const passwordHash = await argon2.hash(adminPassword, { type: argon2.argon2id });
    await prisma.user.upsert({
      where: { email: adminEmail },
      update: { role: "ADMIN" },
      create: { email: adminEmail, passwordHash, role: "ADMIN", emailVerified: new Date(), name: "Shop Admin" },
    });
    console.log(`Admin user ready: ${adminEmail}`);
  } else {
    console.log("SEED_ADMIN_PASSWORD not set — skipped creating the admin user.");
  }

  console.log("Seed complete.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
