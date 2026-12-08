import { Router } from "express";
import type { Router as RouterType } from "express";
import { asyncHandler } from "../../utils/async-handler.js";
import { ok } from "../../utils/api-response.js";
import { HttpError } from "../../middleware/error.middleware.js";
import { uploadFor, urlForFile } from "../../middleware/upload.middleware.js";
import { removeStoredFile } from "../../services/file.service.js";
import {
  cleanFooter,
  cleanPageText,
  clearImage,
  getImage,
  getSiteSettings,
  imageSlotSchema,
  imageUrlSchema,
  optionsSchema,
  setFooter,
  setImage,
  setOptions,
  setPageText,
} from "../site-settings/site-settings.service.js";

export const siteSettingsRouter: RouterType = Router();

const siteUpload = uploadFor("site");

siteSettingsRouter.get(
  "/site-settings",
  asyncHandler(async (_req, res) => {
    return ok(res, "Site settings fetched successfully", await getSiteSettings());
  }),
);

// Replace one page image with an uploaded file ("image") or a pasted URL
// ("imageUrl"). The previous upload is deleted once the new one is saved.
siteSettingsRouter.put(
  "/site-settings/images/:slot",
  siteUpload.single("image"),
  asyncHandler(async (req, res) => {
    const slotResult = imageSlotSchema.safeParse(req.params.slot);
    const uploaded = urlForFile(req.file);
    if (!slotResult.success) {
      // The file was already stored by the upload middleware.
      if (uploaded) await removeStoredFile(uploaded).catch(() => undefined);
      throw new HttpError(404, "Unknown page image");
    }
    const slot = slotResult.data;

    let url = uploaded;
    if (!url) {
      const pasted = imageUrlSchema.safeParse(req.body?.imageUrl ?? "");
      if (!pasted.success) {
        throw new HttpError(422, "Choose an image file or paste an image URL starting with https://");
      }
      url = pasted.data;
    }

    const previous = await getImage(slot);
    await setImage(slot, url);
    if (previous && previous !== url) {
      await removeStoredFile(previous).catch(() => undefined);
    }

    return ok(res, "Page image updated successfully", { slot, imageUrl: url });
  }),
);

// Go back to the website's original photo for this slot.
siteSettingsRouter.delete(
  "/site-settings/images/:slot",
  asyncHandler(async (req, res) => {
    const slotResult = imageSlotSchema.safeParse(req.params.slot);
    if (!slotResult.success) throw new HttpError(404, "Unknown page image");
    const previous = await getImage(slotResult.data);
    await clearImage(slotResult.data);
    if (previous) await removeStoredFile(previous).catch(() => undefined);
    return ok(res, "Page image reset to the original", null);
  }),
);

siteSettingsRouter.put(
  "/site-settings/footer",
  asyncHandler(async (req, res) => {
    const footer = cleanFooter(req.body ?? {});
    await setFooter(footer);
    return ok(res, "Footer updated successfully", footer);
  }),
);

siteSettingsRouter.put(
  "/site-settings/options",
  asyncHandler(async (req, res) => {
    const options = optionsSchema.parse(req.body ?? {});
    await setOptions(options);
    return ok(res, "Settings updated successfully", options);
  }),
);

// Replace the page text. Fields left out or blank go back to the default.
siteSettingsRouter.put(
  "/site-settings/text",
  asyncHandler(async (req, res) => {
    const text = cleanPageText(req.body ?? {});
    await setPageText(text);
    return ok(res, "Page text updated successfully", text);
  }),
);
