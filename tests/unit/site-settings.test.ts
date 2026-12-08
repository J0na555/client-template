import { describe, expect, it } from "vitest";
import {
  cleanFooter,
  cleanPageText,
  imageSlotSchema,
  imageUrlSchema,
  optionsSchema,
} from "../../src/modules/site-settings/site-settings.service.js";

describe("site settings validation", () => {
  it("accepts known image slots only", () => {
    expect(imageSlotSchema.safeParse("home.hero").success).toBe(true);
    expect(imageSlotSchema.safeParse("contact.cta").success).toBe(false);
    expect(imageSlotSchema.safeParse("../etc").success).toBe(false);
  });

  it("accepts stored media and http(s) image URLs, nothing else", () => {
    expect(imageUrlSchema.safeParse("/api/v1/media/0b6c0f7e-1d1f-4a35-9d5b-1c1f0f7e1d1f").success).toBe(true);
    expect(imageUrlSchema.safeParse("https://res.cloudinary.com/x/a.jpg").success).toBe(true);
    expect(imageUrlSchema.safeParse("javascript:alert(1)").success).toBe(false);
    expect(imageUrlSchema.safeParse("/etc/passwd").success).toBe(false);
    expect(imageUrlSchema.safeParse("").success).toBe(false);
  });

  it("keeps only footer fields the admin filled in, trimmed", () => {
    expect(
      cleanFooter({ phone: " +251 900 000000 ", email: "", about: "   ", instagram: "https://instagram.com/x" }),
    ).toEqual({ phone: "+251 900 000000", instagram: "https://instagram.com/x" });
  });

  it("rejects bad emails, non-http links and unknown footer fields", () => {
    expect(() => cleanFooter({ email: "not-an-email" })).toThrow();
    expect(() => cleanFooter({ facebook: "javascript:alert(1)" })).toThrow();
    expect(() => cleanFooter({ script: "<script>" })).toThrow();
    expect(() => cleanFooter({ about: "x".repeat(601) })).toThrow();
  });

  it("validates options", () => {
    expect(optionsSchema.parse({ homeHeroVideo: false })).toEqual({ homeHeroVideo: false });
    expect(() => optionsSchema.parse({ homeHeroVideo: "no" })).toThrow();
  });
});

describe("page text", () => {
  it("keeps changed fields and drops blank ones", () => {
    expect(cleanPageText({ "tours.hero.title": "  New title ", "tours.hero.lede": "  " })).toEqual({
      "tours.hero.title": "New title",
    });
  });

  it("rejects bad field names and unsafe links", () => {
    expect(() => cleanPageText({ "not a key": "x" })).toThrow();
    expect(() => cleanPageText({ "about.cta.primaryHref": "javascript:alert(1)" })).toThrow();
    expect(cleanPageText({ "about.cta.primaryHref": "/contact" })).toEqual({ "about.cta.primaryHref": "/contact" });
  });
});
