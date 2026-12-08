import { z } from "zod";
import {
  parseCategoryIds,
  parseLineList,
  parseOptionalJsonArrayString,
  toBoolean,
  toNumber,
} from "../../utils/parsers.js";

export const idParam = z.coerce.number().int().positive();

function parseItinerary(value: unknown): string {
  if (typeof value !== "string" || value.trim() === "") return "[]";
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? JSON.stringify(parsed) : "[]";
  } catch {
    return "[]";
  }
}

const numberOrNull = z.preprocess((value) => toNumber(value), z.number().nullable());

// Fields shown on the public tour page beyond the overview and itinerary. They
// arrive as multipart strings on create/update, so each is parsed explicitly
// rather than trusted from the request body.
const tourDetailsFields = z.object({
  days: z.string().trim().min(1).max(120),
  nights: z.coerce.number().int().min(0),
  style: z.string().trim().min(1).max(255),
  season: z.string().trim().min(1).max(255),
  group: z.string().trim().min(1).max(255),
  teaser: z.string().trim().min(1),
  highlights: z.string().optional(),
  places: z.string().trim().min(1),
});

// Multipart bodies arrive as strings, so arrays and numbers are coerced here.
// Every write to a tour goes through this schema, which keeps the route free of
// ad-hoc Number()/Boolean() calls and gives one place to audit the contract.
const tourBodySchema = tourDetailsFields
  .extend({
    tourTitle: z.string().trim().min(1, "Tour name is required").max(255),
    tourDestination: z.coerce.number().int().positive().optional(),
    tourDestinations: z.any().optional(),
    tourCategories: z.any().optional(),
    tourOverview: z.any().optional(),
    adultPrice: numberOrNull,
    childPrice: numberOrNull,
    tourDiscount: z.string().trim().max(255).optional(),
    tourRating: z.preprocess((value) => toNumber(value) ?? 0, z.number().min(0)),
    tourReviews: z.preprocess(
      (value) => (value === undefined || value === null || value === "" ? 0 : Number(value)),
      z.number().int().min(0),
    ),
    isFeatured: z.preprocess(toBoolean, z.boolean()),
    tourIncluded: z.any().optional(),
    tourExcluded: z.any().optional(),
    tourItinerary: z.any().optional(),
    tourMap: z.any().optional(),
    ctaBandImageUrl: z.any().optional(),
    deleteImages: z.any().optional(),
  })
  .superRefine((body, ctx) => {
    const selected = parseCategoryIds(body.tourDestinations).filter((id) => id > 0);
    if (selected.length === 0 && body.tourDestination === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["tourDestination"],
        message: "A destination is required",
      });
    }
  })
  .transform((body) => {
    const destinationIds = [
      ...new Set(parseCategoryIds(body.tourDestinations).filter((id) => id > 0)),
    ];
    const resolvedDestinationIds =
      destinationIds.length > 0 ? destinationIds : [body.tourDestination as number];

    return {
      title: body.tourTitle,
      destinationIds: resolvedDestinationIds,
      categoryIds: parseCategoryIds(body.tourCategories).filter((id) => id > 0),
      deleteImageIds: parseCategoryIds(body.deleteImages),
      data: {
        tourName: body.tourTitle,
        destinationId: resolvedDestinationIds[0],
        days: body.days,
        nights: body.nights,
        style: body.style,
        season: body.season,
        groupSize: body.group,
        teaser: body.teaser,
        highlights: JSON.stringify(parseLineList(body.highlights)),
        places: JSON.stringify(parseLineList(body.places)),
        adultPrice: body.adultPrice,
        childPrice: body.childPrice,
        discount: body.tourDiscount ? String(body.tourDiscount) : null,
        rating: body.tourRating,
        noOfRates: body.tourReviews,
        isFeatured: body.isFeatured,
        overview: String(body.tourOverview ?? ""),
        included: parseOptionalJsonArrayString(body.tourIncluded),
        excluded: parseOptionalJsonArrayString(body.tourExcluded),
        itinerary: parseItinerary(body.tourItinerary),
        journeyMap: body.tourMap ? String(body.tourMap) : null,
        ctaBandImageUrl: body.ctaBandImageUrl ? String(body.ctaBandImageUrl) : null,
      },
    };
  });

export type TourBody = z.infer<typeof tourBodySchema>;

export function parseTourBody(input: unknown): TourBody {
  return tourBodySchema.parse(input);
}
