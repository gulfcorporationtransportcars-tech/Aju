import { getTranslations } from "next-intl/server";
import { btn } from "@/components/ui";
import { Wordmark } from "@/components/Wordmark";
import { Link } from "@/i18n/navigation";

export default async function NotFound() {
  const t = await getTranslations("common");
  return (
    <main className="grid min-h-dvh place-items-center bg-noir px-4 text-center text-ivory">
      <div>
        <Wordmark className="text-3xl" />
        <h1 className="mt-8 font-heading text-4xl">{t("notFoundTitle")}</h1>
        <p className="mt-3 text-mist">{t("notFoundText")}</p>
        <Link href="/" className={`${btn.secondary} mt-8 border-gold text-gold`}>
          {t("home")}
        </Link>
      </div>
    </main>
  );
}
