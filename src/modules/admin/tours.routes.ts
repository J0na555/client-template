import { Router } from "express";
import type { Router as RouterType } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "../../config/database.js";
import { asyncHandler } from "../../utils/async-handler.js";
import { ok } from "../../utils/api-response.js";
import { HttpError } from "../../middleware/error.middleware.js";
import { uploadFor, urlForFile } from "../../middleware/upload.middleware.js";
import { parseValidDate } from "../../utils/dates.js";
import { mapTour } from "../../utils/mappers.js";
import { removeStoredFile } from "../../services/file.service.js";
import { slugify } from "../../utils/slug.js";
import { idParam, parseTourBody } from "./tours.validation.js";

export const toursRouter: RouterType = Router();

async function uniqueTourSlug(title: string, excludeId?: number): Promise<string> {
  const base = slugify(title) || "tour";
  let candidate = base;
  let suffix = 2;
  while (true) {
    const existing = await prisma.tour.findUnique({ where: { slug: candidate }, select: { id: true } });
    if (!existing || existing.id === excludeId) return candidate;
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
}

const tourUpload = uploadFor("tour");

const tourIncludes = {
  destination: true,
  destinations: { include: { destination: true } } as const,
  gallery: {
    orderBy: [
      { sortOrder: Prisma.SortOrder.asc },
      { id: Prisma.SortOrder.asc },
    ],
  },
  categories: { include: { category: true } } as const,
};

toursRouter.get(
  "/tours",
  asyncHandler(async (_req, res) => {
    const tours = await prisma.tour.findMany({ include: tourIncludes, orderBy: { id: "desc" } });
    return ok(res, "Tours fetched successfully", tours.map((t) => mapTour(t)));
  }),
);

toursRouter.get(
  "/tours/:id",
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const tour = await prisma.tour.findUnique({ where: { id }, include: tourIncludes });
    if (!tour) throw new HttpError(404, "Tour not found");
    return ok(res, "Tour fetched successfully", mapTour(tour, true));
  }),
);

toursRouter.post(
  "/tours",
  tourUpload.array("tourImages", 20),
  asyncHandler(async (req, res) => {
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    const imagePaths = files.map((f) => urlForFile(f)).filter((p): p is string => Boolean(p));
    if (imagePaths.length === 0) throw new HttpError(422, "At least one tour image is required");
    const storedPaths = files.map((f) => (f as any).storedPath).filter((p): p is string => Boolean(p));

    try {
      const parsed = parseTourBody(req.body);
      const slug = await uniqueTourSlug(parsed.title);
      const created = await prisma.tour.create({
        data: {
          ...parsed.data,
          slug,
          destinations: {
            createMany: {
              data: parsed.destinationIds.map((destinationId) => ({ destinationId })),
              skipDuplicates: true,
            },
          },
          gallery: { createMany: { data: imagePaths.map((imageUrl, sortOrder) => ({ imageUrl, sortOrder })) } },
          ...(parsed.categoryIds.length
            ? {
                categories: {
                  createMany: {
                    data: parsed.categoryIds.map((categoryId) => ({ categoryId })),
                    skipDuplicates: true,
                  },
                },
              }
            : {}),
        },
        include: tourIncludes,
      });

      return ok(res, "Tour created successfully", mapTour(created, true), 201);
    } catch (error) {
      await Promise.all(storedPaths.map((storedPath) => removeStoredFile(storedPath)));
      throw error;
    }
  }),
);

toursRouter.put(
  "/tours/:id",
  tourUpload.fields([{ name: "tourImages", maxCount: 20 }, { name: "ctaBandImage", maxCount: 1 }]),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const parsed = parseTourBody(req.body);
    const { data, destinationIds, categoryIds, deleteImageIds } = parsed;
    const fileMap = (req.files as Record<string, Express.Multer.File[]> | undefined) ?? {};
    const files = fileMap["tourImages"] ?? [];
    const ctaBandFile = (fileMap["ctaBandImage"] ?? [])[0];
    const imagePaths = files.map((f) => urlForFile(f)).filter((p): p is string => Boolean(p));

    let imagesToRemove: string[] = [];
    const updated = await prisma.$transaction(async (tx) => {
      await tx.tour.update({
        where: { id },
        data: {
          // The slug stays put on edit: it is the public URL and the key that
          // ties this row to its translated copy.
          ...data,
          ctaBandImageUrl: ctaBandFile
            ? (urlForFile(ctaBandFile) ?? null)
            : data.ctaBandImageUrl,
          destinations: {
            deleteMany: {},
            createMany: {
              data: destinationIds.map((destinationId) => ({ destinationId })),
              skipDuplicates: true,
            },
          },
        },
      });

      if (deleteImageIds.length) {
        const deleting = await tx.gallery.findMany({ where: { id: { in: deleteImageIds }, tourId: id } });
        await tx.gallery.deleteMany({ where: { id: { in: deleteImageIds }, tourId: id } });
        imagesToRemove = deleting.map((image) => image.imageUrl);
      }

      if (imagePaths.length) {
        // New photos go after the existing ones so they never displace the
        // cover the admin chose.
        const last = await tx.gallery.aggregate({ where: { tourId: id }, _max: { sortOrder: true } });
        const start = (last._max.sortOrder ?? -1) + 1;
        await tx.gallery.createMany({
          data: imagePaths.map((imageUrl, index) => ({ imageUrl, tourId: id, sortOrder: start + index })),
        });
      }

      await tx.tourCategoryJunction.deleteMany({ where: { tourId: id } });
      if (categoryIds.length) {
        await tx.tourCategoryJunction.createMany({
          data: categoryIds.map((categoryId) => ({ tourId: id, categoryId })),
          skipDuplicates: true,
        });
      }

      return tx.tour.findUnique({ where: { id }, include: tourIncludes });
    }, { maxWait: 10000, timeout: 30000 });

    await Promise.all(imagesToRemove.map((imageUrl) => removeStoredFile(imageUrl)));

    return ok(res, "Tour updated successfully", mapTour(updated, true));
  }),
);

toursRouter.delete(
  "/tours/:id",
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const gallery = await prisma.gallery.findMany({ where: { tourId: id } });
    await prisma.$transaction([
      prisma.booking.updateMany({ where: { tourId: id }, data: { tourId: null } }),
      prisma.tourBlockedDate.deleteMany({ where: { tourId: id } }),
      prisma.tourCategoryJunction.deleteMany({ where: { tourId: id } }),
      prisma.tourDestinationJunction.deleteMany({ where: { tourId: id } }),
      prisma.gallery.deleteMany({ where: { tourId: id } }),
      prisma.tour.delete({ where: { id } }),
    ]);
    await Promise.all(gallery.map((image) => removeStoredFile(image.imageUrl)));
    return ok(res, "Tour deleted successfully", null);
  }),
);

// ---------------------- Blocked dates ----------------------

const blockedDateSchema = z.object({
  dates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).min(1),
  reason: z.string().optional(),
});

toursRouter.get(
  "/tours/:id/blocked-dates",
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const tour = await prisma.tour.findUnique({ where: { id }, select: { id: true } });
    if (!tour) throw new HttpError(404, "Tour not found");

    const blockedDates = await prisma.tourBlockedDate.findMany({
      where: { tourId: id },
      orderBy: { date: "asc" },
    });

    return ok(res, "Blocked dates fetched successfully", blockedDates.map((bd) => ({
      id: bd.id,
      date: bd.date.toISOString().slice(0, 10),
      reason: bd.reason,
    })));
  }),
);

toursRouter.post(
  "/tours/:id/blocked-dates",
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const body = blockedDateSchema.parse(req.body);

    const tour = await prisma.tour.findUnique({ where: { id }, select: { id: true } });
    if (!tour) throw new HttpError(404, "Tour not found");

    // Validate dates parse to real calendar dates only (rejects "2026-02-31",
    // "2026-13-01", "2026-00-10" and treats them as unprocessable input)
    const parsedDates = body.dates.map((date: string) => {
      const parsed = parseValidDate(date);
      if (!parsed) throw new HttpError(422, `Invalid date: ${date}`);
      return parsed;
    });

    const created = await prisma.tourBlockedDate.createMany({
      data: parsedDates.map((d: Date) => ({
        tourId: id,
        date: d,
        reason: body.reason,
      })),
      skipDuplicates: true,
    });

    return ok(res, `${created.count} blocked dates created successfully`, { count: created.count }, 201);
  }),
);

toursRouter.delete(
  "/tours/:id/blocked-dates/:blockedDateId",
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const blockedDateId = idParam.parse(req.params.blockedDateId);

    const blockedDate = await prisma.tourBlockedDate.findFirst({
      where: { id: blockedDateId, tourId: id },
    });
    if (!blockedDate) throw new HttpError(404, "Blocked date not found");

    await prisma.tourBlockedDate.delete({ where: { id: blockedDateId } });
    return ok(res, "Blocked date deleted successfully", null);
  }),
);
