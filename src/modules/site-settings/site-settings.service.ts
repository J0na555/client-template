import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "../../config/database.js";

// Every page image the admin can replace. The frontend owns the default photo
// for each slot and shows it while no row exists, so this list only has to
// agree with the frontend on the names.
export const imageSlots = [
  "home.hero",
  "home.planJourney",
  "about.hero",
  "about.cta",
  "tours.hero",
  "tours.cta",
  "destinations.hero",
  "destinations.cta",
  "layover.hero",
  "layover.cta",
  "travelGuide.hero",
  "travelGuide.cta",
  "aboutEthiopia.hero",
  "aboutEthiopia.cta",
  "blog.hero",
  "blog.cta",
  "contact.hero",
] as const;

export type ImageSlot = (typeof imageSlots)[number];

export const imageSlotSchema = z.enum(imageSlots);

const IMAGE_PREFIX = "image:";
const FOOTER_KEY = "footer";
const OPTIONS_KEY = "options";
const TEXT_KEY = "text";

// An image is either one this API stored or an absolute http(s) URL.
export const imageUrlSchema = z
  .string()
  .trim()
  .max(2000)
  .refine(
    (value) => value.startsWith("/api/v1/media/") || /^https?:\/\/\S+$/i.test(value),
    "Image URL must start with http:// or https://",
  );

// Blank means "use the website's default", so every field is optional and
// empty strings are dropped rather than stored.
const text = (max: number) => z.string().trim().max(max).optional();
const link = z
  .string()
  .trim()
  .max(500)
  .refine((value) => value === "" || /^https?:\/\/\S+$/i.test(value), "Links must start with http:// or https://")
  .optional();

export const footerSchema = z
  .object({
    about: text(600),
    address: text(255),
    phone: text(40),
    ukPhone: text(40),
    email: z
      .string()
      .trim()
      .max(255)
      .refine((value) => value === "" || z.string().email().safeParse(value).success, "Enter a valid email address")
      .optional(),
    instagram: link,
    youtube: link,
    facebook: link,
    tiktok: link,
    tripadvisor: link,
    safariBookings: link,
    getYourGuide: link,
    newsletterTitle: text(120),
    newsletterText: text(400),
  })
  .strict();

export type FooterSettings = z.infer<typeof footerSchema>;

export const optionsSchema = z
  .object({
    // The homepage header plays a video over its photo. A replaced photo is
    // hidden behind it, so the admin can switch the video off.
    homeHeroVideo: z.boolean().optional(),
  })
  .strict();

export type SiteOptions = z.infer<typeof optionsSchema>;

// Page text the admin changed, by field name such as "tours.hero.title". The
// frontend owns the field list and each default, so only the shape is checked
// here; a field left out (or blank) shows the website's default text.
const textKey = /^[a-zA-Z]+(?:\.[a-zA-Z0-9]+){1,4}$/;
export const pageTextSchema = z
  .record(z.string().regex(textKey, "Unknown text field").max(100), z.string().trim().max(5000))
  .superRefine((text, ctx) => {
    if (Object.keys(text).length > 500) {
      ctx.addIssue({ code: "custom", message: "Too many text fields" });
    }
    for (const [key, value] of Object.entries(text)) {
      if (key.endsWith("Href") && value && !(value.startsWith("/") || /^https?:\/\/\S+$/i.test(value))) {
        ctx.addIssue({ code: "custom", path: [key], message: "Links must start with / or https://" });
      }
    }
  });

export type PageText = Record<string, string>;

export type SiteSettings = {
  images: Partial<Record<ImageSlot, string>>;
  footer: FooterSettings;
  options: SiteOptions;
  text: PageText;
};

function dropBlank<T extends Record<string, unknown>>(value: T): T {
  return Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== undefined && v !== ""),
  ) as T;
}

export function cleanFooter(input: unknown): FooterSettings {
  return dropBlank(footerSchema.parse(input));
}

export async function getSiteSettings(): Promise<SiteSettings> {
  const rows = await prisma.siteSetting.findMany();
  const settings: SiteSettings = { images: {}, footer: {}, options: {}, text: {} };

  for (const row of rows) {
    if (row.key.startsWith(IMAGE_PREFIX)) {
      const slot = imageSlotSchema.safeParse(row.key.slice(IMAGE_PREFIX.length));
      const url = imageUrlSchema.safeParse(row.value);
      if (slot.success && url.success) settings.images[slot.data] = url.data;
    } else if (row.key === FOOTER_KEY) {
      // A row written by an older version must not break the whole footer.
      const footer = footerSchema.safeParse(row.value);
      if (footer.success) settings.footer = dropBlank(footer.data);
    } else if (row.key === OPTIONS_KEY) {
      const options = optionsSchema.safeParse(row.value);
      if (options.success) settings.options = options.data;
    } else if (row.key === TEXT_KEY) {
      const text = pageTextSchema.safeParse(row.value);
      if (text.success) settings.text = dropBlank(text.data);
    }
  }

  return settings;
}

export async function getImage(slot: ImageSlot): Promise<string | null> {
  const row = await prisma.siteSetting.findUnique({ where: { key: IMAGE_PREFIX + slot } });
  return typeof row?.value === "string" ? row.value : null;
}

export async function setImage(slot: ImageSlot, url: string) {
  await prisma.siteSetting.upsert({
    where: { key: IMAGE_PREFIX + slot },
    create: { key: IMAGE_PREFIX + slot, value: url },
    update: { value: url },
  });
}

export async function clearImage(slot: ImageSlot) {
  await prisma.siteSetting.deleteMany({ where: { key: IMAGE_PREFIX + slot } });
}

async function setJson(key: string, value: Record<string, unknown>) {
  if (Object.keys(value).length === 0) {
    await prisma.siteSetting.deleteMany({ where: { key } });
    return;
  }
  const json = value as Prisma.InputJsonObject;
  await prisma.siteSetting.upsert({
    where: { key },
    create: { key, value: json },
    update: { value: json },
  });
}

export async function setFooter(footer: FooterSettings) {
  await setJson(FOOTER_KEY, footer);
}

export async function setOptions(options: SiteOptions) {
  await setJson(OPTIONS_KEY, dropBlank(options));
}

export function cleanPageText(input: unknown): PageText {
  return dropBlank(pageTextSchema.parse(input));
}

export async function setPageText(text: PageText) {
  await setJson(TEXT_KEY, text);
}
