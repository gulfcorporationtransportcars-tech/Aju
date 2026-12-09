import Script from "next/script";
import { publicApi } from "@/lib/api";

interface Pixel {
  provider: string;
  pixelId: string;
}

/** Pixel ids are typed in by staff; only letters, digits and - are let into a script. */
const SAFE_ID = /^[A-Za-z0-9-]{3,40}$/;

function snippet(p: Pixel): string | null {
  const id = p.pixelId;
  switch (p.provider) {
    case "META_PIXEL":
      return `!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${id}');fbq('track','PageView');`;
    case "GA4":
    case "GOOGLE_ADS":
      return `(function(){var s=document.createElement('script');s.async=true;s.src='https://www.googletagmanager.com/gtag/js?id=${id}';document.head.appendChild(s);window.dataLayer=window.dataLayer||[];window.gtag=window.gtag||function(){dataLayer.push(arguments)};gtag('js',new Date());gtag('config','${id}');})();`;
    case "TIKTOK_PIXEL":
      return `!function(w,d,t){w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];ttq.methods=["page","track","identify"];ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);ttq.load=function(e){var s=d.createElement("script");s.async=!0;s.src="https://analytics.tiktok.com/i18n/pixel/events.js?sdkid="+e+"&lib="+t;var a=d.getElementsByTagName("script")[0];a.parentNode.insertBefore(s,a)};ttq.load('${id}');ttq.page()}(window,document,'ttq');`;
    case "SNAP_PIXEL":
      return `(function(e,t,n){if(e.snaptr)return;var a=e.snaptr=function(){a.handleRequest?a.handleRequest.apply(a,arguments):a.queue.push(arguments)};a.queue=[];var s='script';var r=t.createElement(s);r.async=!0;r.src=n;var u=t.getElementsByTagName(s)[0];u.parentNode.insertBefore(r,u)})(window,document,'https://sc-static.net/scevent.min.js');snaptr('init','${id}');snaptr('track','PAGE_VIEW');`;
    default:
      return null;
  }
}

/**
 * LUXORA's active tracking pixels (set in the staff panel under tracking) on public pages.
 * They load after the page is interactive, so they never slow the shop down.
 */
export async function Pixels({ pixels: given }: { pixels?: Pixel[] }) {
  let pixels = given;
  if (!pixels) {
    try {
      pixels = await publicApi<Pixel[]>("/public/pixels");
    } catch {
      pixels = []; // analytics must never break the shop
    }
  }
  return (
    <>
      {pixels
        .filter((p) => SAFE_ID.test(p.pixelId))
        .map((p) => {
          const code = snippet(p);
          return code ? (
            <Script key={`${p.provider}-${p.pixelId}`} id={`px-${p.provider}-${p.pixelId}`} strategy="afterInteractive" data-pixel={p.provider}>
              {code}
            </Script>
          ) : null;
        })}
    </>
  );
}
