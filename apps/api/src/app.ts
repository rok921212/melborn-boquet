import express from "express";
import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import { env } from "./lib/env.js";
import { httpLogger } from "./lib/httpLogger.js";
import { prisma } from "./lib/prisma.js";
import { LOCAL_UPLOAD_DIR } from "./lib/storage.js";
import { loadSession } from "./middleware/auth.js";
import { checkOrigin } from "./middleware/origin.js";
import { noStoreByDefault } from "./middleware/cacheControl.js";
import { catalogueRouter } from "./routes/catalogue.js";
import { deliveryRouter } from "./routes/delivery.js";
import { publicRouter } from "./routes/public.js";
import { cartRouter } from "./routes/cart.js";
import { checkoutRouter } from "./routes/checkout.js";
import { ordersRouter } from "./routes/orders.js";
import { designsRouter } from "./routes/designs.js";
import { webhooksRouter } from "./routes/webhooks.js";
import { devRouter } from "./routes/dev.js";
import { authRouter } from "./routes/auth.js";
import { meRouter } from "./routes/me.js";
import { adminRouter } from "./routes/admin/index.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";

export function createApp() {
  const app = express();
  app.set("trust proxy", 1);
  app.disable("x-powered-by");

  app.use(helmet());
  app.use(cors({ origin: env.WEB_ORIGIN, credentials: true }));
  app.use(httpLogger);

  // Locally stored uploads (when no STORAGE_BUCKET). File names are random, so cache forever;
  // CORP cross-origin lets the web app on another origin show the images.
  app.use(
    "/uploads",
    express.static(LOCAL_UPLOAD_DIR, {
      index: false,
      dotfiles: "deny",
      immutable: true,
      maxAge: "365d",
      setHeaders: (res, filePath) => {
        res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
        // Not in every mime table; KTX2Loader accepts octet-stream but the right type helps CDNs.
        if (filePath.endsWith(".ktx2")) res.setHeader("Content-Type", "image/ktx2");
      },
    }),
  );

  // Stripe webhook needs the raw body for its signature, so it goes BEFORE express.json().
  app.use("/v1", webhooksRouter);

  // Design thumbnails arrive as data URLs (≤ 1 MB image), so this path gets a larger limit.
  app.use("/v1/designs", express.json({ limit: "1.5mb" }));
  app.use(express.json({ limit: "200kb" }));
  app.use(cookieParser());

  app.get("/health", async (_req, res) => {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ ok: true });
  });

  const v1 = express.Router();
  v1.use(noStoreByDefault);
  v1.use(loadSession);
  v1.use(checkOrigin);
  v1.use(catalogueRouter);
  v1.use(deliveryRouter);
  v1.use(publicRouter);
  v1.use(cartRouter);
  v1.use(checkoutRouter);
  v1.use(ordersRouter);
  v1.use(designsRouter);
  v1.use(devRouter);
  v1.use(authRouter);
  v1.use(meRouter);
  v1.use(adminRouter);
  app.use("/v1", v1);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
