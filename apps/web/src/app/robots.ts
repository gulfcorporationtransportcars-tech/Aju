import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo";

// Read SITE_URL when the site runs, not when it is built
export const dynamic = "force-dynamic";

/** Search engines may read the shop, not the signed-in areas, the bag or checkout. */
export default function robots(): MetadataRoute.Robots {
  const privateAreas = ["b2b", "client", "account", "cart", "checkout", "order", "login"].flatMap((a) => [`/en/${a}`, `/ar/${a}`]);
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/api/", "/go/", ...privateAreas] }],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
