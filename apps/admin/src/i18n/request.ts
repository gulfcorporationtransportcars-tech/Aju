import { getRequestConfig } from "next-intl/server";
import { isLocale, routing } from "./routing";

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = isLocale(requested) ? requested : routing.defaultLocale;
  const messages = locale === "ar" ? (await import("@luxora/i18n/admin/ar.json")).default : (await import("@luxora/i18n/admin/en.json")).default;
  return { locale, messages, timeZone: "Asia/Dubai" };
});
