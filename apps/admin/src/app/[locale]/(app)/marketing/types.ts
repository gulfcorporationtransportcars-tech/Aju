export interface Kpis {
  impressions: number;
  clicks: number;
  leads: number;
  conversions: number;
  spendAed: string;
  revenueAed: string;
  ctrPct: string;
  cpcAed: string;
  cpmAed: string;
  cplAed: string;
  conversionRatePct: string;
  roas: string;
}
export interface Performance {
  totals: Kpis & { reach: number; engagements: number; videoViews: number };
  byChannel: (Kpis & { channel: string })[];
  attribution: { leads: number; orders: number; b2bSignups: number; revenueAed: string };
}
