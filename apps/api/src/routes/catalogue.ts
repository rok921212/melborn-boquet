import { Router } from "express";
import { z } from "zod";
import { parseQuery } from "../middleware/validate.js";
import { getBuilderCatalogue, getProductBySlug, listProducts } from "../services/catalogue.js";
import { notFound } from "../lib/errors.js";

export const catalogueRouter = Router();

const ProductQuery = z.object({
  occasion: z.string().max(40).optional(),
  colour: z.string().max(40).optional(),
  flowerType: z.string().max(40).optional(),
  minPrice: z.coerce.number().int().min(0).optional(), // cents
  maxPrice: z.coerce.number().int().min(0).optional(), // cents
  featured: z.enum(["true", "false"]).optional(),
});

catalogueRouter.get("/products", async (req, res) => {
  const q = parseQuery(ProductQuery, req);
  const products = await listProducts({
    occasion: q.occasion,
    colour: q.colour,
    flowerType: q.flowerType,
    minPriceCents: q.minPrice,
    maxPriceCents: q.maxPrice,
    featured: q.featured === "true",
  });
  res.json({ products });
});

catalogueRouter.get("/products/:slug", async (req, res) => {
  const slug = z.string().max(120).parse(req.params.slug);
  const product = await getProductBySlug(slug);
  if (!product) throw notFound("Product");
  res.json({ product });
});

catalogueRouter.get("/builder/catalogue", async (_req, res) => {
  res.json(await getBuilderCatalogue());
});
