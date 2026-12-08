import { Router } from "express";
import type { Router as RouterType } from "express";
import { asyncHandler } from "../../utils/async-handler.js";
import { ok } from "../../utils/api-response.js";
import { HttpError } from "../../middleware/error.middleware.js";
import { uploadFor, urlForFile } from "../../middleware/upload.middleware.js";
import {
  clearPage,
  getPage,
  getPages,
  pageKeySchema,
  parsePage,
  setPage,
  type PageKey,
} from "../pages/pages.service.js";

export const pagesRouter: RouterType = Router();

const siteUpload = uploadFor("site");

function keyFrom(value: unknown): PageKey {
  const key = pageKeySchema.safeParse(value);
  if (!key.success) throw new HttpError(404, "Unknown page");
  return key.data;
}

// Every editable page: its saved content, or null while it shows the original.
pagesRouter.get(
  "/pages",
  asyncHandler(async (_req, res) => {
    return ok(res, "Pages fetched successfully", await getPages());
  }),
);

pagesRouter.get(
  "/pages/:key",
  asyncHandler(async (req, res) => {
    return ok(res, "Page fetched successfully", await getPage(keyFrom(req.params.key)));
  }),
);

// Replace the whole page. Validation errors are returned field by field.
pagesRouter.put(
  "/pages/:key",
  asyncHandler(async (req, res) => {
    const key = keyFrom(req.params.key);
    const page = parsePage(key, req.body);
    await setPage(key, page);
    return ok(res, "Page saved successfully", page);
  }),
);

// Go back to the website's original text.
pagesRouter.delete(
  "/pages/:key",
  asyncHandler(async (req, res) => {
    await clearPage(keyFrom(req.params.key));
    return ok(res, "Page reset to the original", null);
  }),
);

// Upload a photo for a page section; the editor stores the returned URL.
pagesRouter.post(
  "/pages/images",
  siteUpload.single("image"),
  asyncHandler(async (req, res) => {
    const url = urlForFile(req.file);
    if (!url) throw new HttpError(422, "Choose an image file to upload");
    return ok(res, "Image uploaded successfully", { imageUrl: url });
  }),
);
