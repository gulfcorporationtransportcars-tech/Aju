import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { Link } from "@/i18n/navigation";
import { BagIcon, MenuIcon, SearchIcon, UserIcon } from "../icons";
import { LocaleSwitch } from "../LocaleSwitch";
import { Wordmark } from "../Wordmark";

/**
 * The shop's top bar: black with the gold wordmark. On phones the menu folds into a <details>
 * drawer (works without JavaScript); the bag and account stay one tap away.
 */
export async function Header({ bagCount, signedIn }: { bagCount: number; signedIn: boolean }) {
  const t = await getTranslations("common");
  const tn = await getTranslations("nav");
  const locale = await getLocale();
  const links = [
    { href: "/shop", label: tn("shop") },
    { href: "/brands", label: tn("brands") },
    { href: "/shop?gender=WOMEN", label: tn("women") },
    { href: "/shop?gender=MEN", label: tn("men") },
    { href: "/shop?gender=UNISEX", label: tn("unisex") },
  ];
  const accountHref = signedIn ? "/account" : "/login";
  return (
    <header className="sticky top-0 z-30 bg-noir text-ivory">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:start-2 focus:top-2 focus:z-50 focus:bg-paper focus:px-3 focus:py-2 focus:text-ink">
        {t("skip")}
      </a>
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-2 px-4 sm:px-6">
        {/* Phone menu */}
        <details className="group lg:hidden">
          <summary className="grid size-11 cursor-pointer place-items-center rounded-sm text-ivory hover:text-gold" aria-label={t("menu")}>
            <MenuIcon />
          </summary>
          <div className="absolute inset-x-0 top-16 z-40 border-t border-noir-soft bg-noir px-4 pb-6 pt-2 shadow-2xl">
            <form action={`/${locale}/shop`} role="search" className="my-3 flex gap-2">
              <label className="sr-only" htmlFor="m-search">
                {t("search")}
              </label>
              <input id="m-search" type="search" name="q" placeholder={t("searchPlaceholder")} className="min-w-0 flex-1 rounded-sm border border-noir-soft bg-noir-soft px-3 py-2.5 text-base text-ivory placeholder:text-mist/60" />
              <button type="submit" className="grid w-11 place-items-center rounded-sm bg-gold text-noir" aria-label={t("search")}>
                <SearchIcon />
              </button>
            </form>
            <nav aria-label={tn("main")}>
              <ul className="divide-y divide-noir-soft">
                {links.map((l) => (
                  <li key={l.href}>
                    <Link href={l.href} className="block py-3 font-heading text-xl tracking-wide hover:text-gold">
                      {l.label}
                    </Link>
                  </li>
                ))}
                <li>
                  <Link href={accountHref} className="block py-3 text-sm text-mist hover:text-gold">
                    {signedIn ? t("account") : t("signIn")}
                  </Link>
                </li>
                <li>
                  <Link href="/b2b" className="block py-3 text-sm text-mist hover:text-gold">
                    {tn("trade")}
                  </Link>
                </li>
                <li className="pt-3">
                  <Suspense>
                    <LocaleSwitch className="text-sm text-gold underline-offset-4 hover:underline" />
                  </Suspense>
                </li>
              </ul>
            </nav>
          </div>
        </details>

        <Link href="/" className="flex-1 text-center lg:flex-none lg:text-start" aria-label="LUXORA">
          <Wordmark className="text-2xl sm:text-[1.7rem]" />
        </Link>

        <nav aria-label={tn("main")} className="hidden flex-1 justify-center lg:flex">
          <ul className="flex gap-7 text-[0.8rem] uppercase tracking-[0.18em]">
            {links.map((l) => (
              <li key={l.href}>
                <Link href={l.href} className="py-2 text-ivory/90 transition hover:text-gold">
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex items-center gap-1">
          <form action={`/${locale}/shop`} role="search" className="hidden items-center xl:flex">
            <label className="sr-only" htmlFor="d-search">
              {t("search")}
            </label>
            <input id="d-search" type="search" name="q" placeholder={t("searchPlaceholder")} className="w-56 rounded-sm border border-noir-soft bg-noir-soft px-3 py-1.5 text-sm text-ivory placeholder:text-mist/60" />
          </form>
          <Suspense>
            <LocaleSwitch className="hidden px-2 py-2 text-sm text-gold hover:underline lg:inline" />
          </Suspense>
          <Link href={accountHref} className="grid size-11 place-items-center rounded-sm hover:text-gold" aria-label={signedIn ? t("account") : t("signIn")}>
            <UserIcon />
          </Link>
          <Link href="/cart" className="relative grid size-11 place-items-center rounded-sm hover:text-gold" aria-label={t("bagLabel", { count: bagCount })} data-testid="bag-link">
            <BagIcon />
            {bagCount > 0 && (
              <span aria-hidden className="absolute end-1 top-1 grid min-w-5 place-items-center rounded-full bg-gold px-1 text-[0.7rem] font-semibold leading-5 text-noir">
                {bagCount}
              </span>
            )}
          </Link>
        </div>
      </div>
    </header>
  );
}
