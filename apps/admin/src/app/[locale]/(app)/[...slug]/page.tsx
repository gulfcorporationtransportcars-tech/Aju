import { hasPermission } from "@luxora/shared/dist/permissions";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Card, PageTitle } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { requireStaff } from "@/lib/me";
import { navItemFor } from "@/lib/nav";

/**
 * Menu sections whose screens come in a later part (4B or 5). Anything that is not a known
 * menu section is a real 404; sections the user may not open are also 404.
 */
export default async function ComingSoon({ params }: { params: Promise<{ locale: string; slug: string[] }> }) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const me = await requireStaff(locale);
  const item = navItemFor("/" + slug.join("/"));
  if (!item?.step || (item.permission && !hasPermission(me.permissions, item.permission))) notFound();
  const t = await getTranslations("common");
  const tn = await getTranslations("nav");
  return (
    <>
      <PageTitle title={tn(item.key)} />
      <Card>
        <div className="py-10 text-center">
          <p className="font-heading text-2xl font-semibold">{t("comingSoonTitle")}</p>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted">{t("comingSoonBody", { section: tn(item.key), step: item.step })}</p>
          <Link href="/" className="mt-6 inline-block rounded-md bg-noir px-4 py-2 text-sm text-gold">
            {tn("dashboard")}
          </Link>
        </div>
      </Card>
    </>
  );
}
