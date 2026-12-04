import { Router } from "express";
import { requireAdmin } from "../../middleware/auth.js";
import { revalidateWebCache, tagsForAdminPath } from "../../lib/revalidate.js";
import { adminStatsRouter } from "./stats.js";
import { adminOrdersRouter } from "./orders.js";
import { adminStockRouter } from "./stock.js";
import { adminSettingsRouter } from "./settings.js";
import { adminCustomersRouter } from "./customers.js";
import { adminUploadsRouter } from "./uploads.js";
import { adminCatalogueRouter } from "./catalogue.js";
import { adminDeliveryRouter } from "./delivery.js";
import { adminCouponsRouter } from "./coupons.js";

/** Everything under /admin requires an ADMIN session (401 logged out, 403 for customers). */
export const adminRouter = Router();

const admin = Router();
admin.use(requireAdmin);
// After a successful catalogue/stock write, expire the web app's cached catalogue pages.
admin.use((req, res, next) => {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return next();
  const tags = tagsForAdminPath(req.path);
  if (tags.length) {
    res.on("finish", () => {
      if (res.statusCode < 400) void revalidateWebCache(tags);
    });
  }
  next();
});
admin.use(adminStatsRouter);
admin.use(adminOrdersRouter);
admin.use(adminStockRouter);
admin.use(adminSettingsRouter);
admin.use(adminCustomersRouter);
admin.use(adminUploadsRouter);
admin.use(adminCatalogueRouter);
admin.use(adminDeliveryRouter);
admin.use(adminCouponsRouter);

adminRouter.use("/admin", admin);
