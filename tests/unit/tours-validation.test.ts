import { describe, expect, it } from "vitest";
import { parseTourBody } from "../../src/modules/admin/tours.validation.js";

// Multipart bodies arrive as strings, which is the shape this schema exists to
// tame. These cases pin that contract.
const multipart = {
  tourTitle: "Simien Trek",
  tourDestination: "3",
  days: "5",
  nights: "4",
  style: "Trekking",
  season: "Oct-Mar",
  group: "2-10",
  teaser: "Highlands",
  places: "Gondar\nLalibela",
  tourCategories: "1,2",
  adultPrice: "1200.50",
  childPrice: "",
  tourRating: "4.7",
  tourReviews: "12",
  isFeatured: "true",
  tourOverview: "Overview",
  tourIncluded: "Guide, Meals",
  tourExcluded: "",
  tourItinerary: JSON.stringify([{ day: 1, title: "Start" }]),
};

describe("tour body validation", () => {
  it("coerces multipart strings into the prisma shape", () => {
    const parsed = parseTourBody(multipart);

    expect(parsed.title).toBe("Simien Trek");
    expect(parsed.destinationIds).toEqual([3]);
    expect(parsed.categoryIds).toEqual([1, 2]);
    expect(parsed.data.destinationId).toBe(3);
    expect(parsed.data.adultPrice).toBe(1200.5);
    expect(parsed.data.childPrice).toBeNull();
    expect(parsed.data.rating).toBe(4.7);
    expect(parsed.data.noOfRates).toBe(12);
    expect(parsed.data.isFeatured).toBe(true);
    expect(parsed.data.places).toBe(JSON.stringify(["Gondar", "Lalibela"]));
    expect(parsed.data.included).toBe(JSON.stringify(["Guide", "Meals"]));
    expect(parsed.data.excluded).toBe("[]");
    expect(parsed.data.itinerary).toBe(JSON.stringify([{ day: 1, title: "Start" }]));
  });

  it("uses an explicit destination list when one is sent", () => {
    const parsed = parseTourBody({
      ...multipart,
      tourDestinations: "4,5,5",
    });
    expect(parsed.destinationIds).toEqual([4, 5]);
  });

  it("requires at least one destination", () => {
    expect(() =>
      parseTourBody({ ...multipart, tourDestination: undefined, tourDestinations: "" }),
    ).toThrow();
  });

  it("rejects a missing title and negative nights", () => {
    expect(() => parseTourBody({ ...multipart, tourTitle: "  " })).toThrow();
    expect(() => parseTourBody({ ...multipart, nights: "-1" })).toThrow();
  });
});
