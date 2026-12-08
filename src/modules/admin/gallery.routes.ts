import { Router } from "express";
import type { Router as RouterType } from "express";
import { z } from "zod";
import { prisma } from "../../config/database.js";
import { asyncHandler } from "../../utils/async-handler.js";
import { ok } from "../../utils/api-response.js";
import { HttpError } from "../../middleware/error.middleware.js";
import { uploadFor, urlForFile } from "../../middleware/upload.middleware.js";
import { mapGalleryImage } from "../../utils/mappers.js";
import { removeStoredFile } from "../../services/file.service.js";

export const galleryRouter: RouterType = Router();

const idParam = z.coerce.number().int().positive();

const galleryUpload = uploadFor("gallery");

const captionSchema = z.object({
  location: z.string().trim().max(255).optional(),
  caption: z.string().trim().optional(),
});

// Multipart bodies send an absent tourId as "" (homepage gallery) or a numeric
// string, so coerce it explicitly here instead of in the handler.
const createGallerySchema = captionSchema.extend({
  tourId: z
    .union([z.coerce.number().int().positive(), z.literal("")])
    .optional()
    .transform((value) => (value === "" || value === undefined ? null : value)),
});

galleryRouter.get(
  "/gallery",
  asyncHandler(async (_req, res) => {
    const images = await prisma.gallery.findMany({
      include: { tour: { select: { id: true, tourName: true } } },
      orderBy: [{ sortOrder: "asc" }, { id: "desc" }],
    });
    return ok(
      res,
      "Gallery images fetched successfully",
      images.map((img) => ({
        ...mapGalleryImage(img),
        tour: img.tour ? { id: img.tour.id, name: img.tour.tourName } : null,
      })),
    );
  }),
);

galleryRouter.post(
  "/gallery",
  galleryUpload.single("galleryImage"),
  asyncHandler(async (req, res) => {
    const imageUrl = req.file ? urlForFile(req.file) : undefined;
    if (!imageUrl) throw new HttpError(422, "Gallery image is required");

    try {
      const { tourId, ...caption } = createGallerySchema.parse(req.body);
      // Added photos go to the end, so a new upload never replaces the cover.
      const last = await prisma.gallery.aggregate({ where: { tourId }, _max: { sortOrder: true } });
      const image = await prisma.gallery.create({
        data: {
          imageUrl,
          tourId,
          sortOrder: (last._max.sortOrder ?? -1) + 1,
          ...caption,
        },
      });
      return ok(
        res,
        "Gallery image created successfully",
        mapGalleryImage(image),
        201,
      );
    } catch (error) {
      // Unknown tour or bad caption: do not leave the stored file behind.
      await removeStoredFile(imageUrl).catch(() => undefined);
      throw error;
    }
  }),
);

galleryRouter.put(
  "/gallery/reorder",
  asyncHandler(async (req, res) => {
    // No tourId means the homepage gallery (images not tied to a tour).
    const schema = z.object({
      tourId: z.coerce.number().int().positive().nullable().optional(),
      imageIds: z.array(z.coerce.number().int().positive()).min(1),
    });
    const parsed = schema.parse(req.body);
    const tourId = parsed.tourId ?? null;
    const { imageIds } = parsed;

    await prisma.$transaction(
      imageIds.map((imageId, index) =>
        prisma.gallery.updateMany({
          where: { id: imageId, tourId },
          data: { sortOrder: index },
        }),
      ),
    );

    return ok(res, "Gallery order updated successfully", null);
  }),
);

galleryRouter.put(
  "/gallery/:id",
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const image = await prisma.gallery.update({
      where: { id },
      data: captionSchema.parse(req.body),
    });
    return ok(res, "Gallery image updated successfully", mapGalleryImage(image));
  }),
);

galleryRouter.delete(
  "/gallery/:id",
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const image = await prisma.gallery.delete({ where: { id } });
    await removeStoredFile(image.imageUrl);
    return ok(res, "Gallery image deleted successfully", null);
  }),
);
