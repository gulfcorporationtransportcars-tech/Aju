/**
 * Public shipment tracking — the page a consignee reaches by scanning the QR
 * code on a waybill (`/track/<tracking code>`). No sign-in and no workspace
 * shell. It shows only the public projection of a trip (`publicTrackingView`):
 * waybill number, status, places and times, promised delivery and — once
 * delivered — who signed for the goods. Never prices, client or cargo
 * details, staff, vehicles or notes.
 */
import { useMemo, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, Clock, MapPin, PackageSearch, Search } from 'lucide-react';
import { COMPANY } from '@/core/company';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useDocumentTitle, useMediaQuery, useNow } from '@/core/lib/hooks';
import {
  Alert,
  Badge,
  Button,
  CompanyWordmark,
  Field,
  Input,
  KeyValue,
  LanguageToggle,
  Panel,
  ProgressBar,
  StatusPipeline,
  ThemeToggle,
} from '@/core/ui';
import {
  emptyLogisticsData,
  findTripByTrackingCode,
  publicTrackingView,
  terms,
  TRIP_PIPELINE,
  TRIP_STATUS_TONE,
  tripStatus,
  useLogistics,
  type PublicTrackingView,
} from '@/sectors/logistics/data';
// The bits file alone, not the shared barrel: the public page stays a small download.
import { TRIP_STATUS_ICON } from '../shared/bits';

const m = defineMessages({
  title: { en: 'Shipment tracking', ar: 'تتبّع الشحنة' },
  intro: { en: 'Follow your {company} shipment from pickup to delivery.', ar: 'تابع شحنتك مع {company} من التحميل حتى التسليم.' },
  waybill: { en: 'Waybill', ar: 'بوليصة الشحن' },
  from: { en: 'From', ar: 'من' },
  to: { en: 'To', ar: 'إلى' },
  statusLabel: { en: 'Shipment status', ar: 'حالة الشحنة' },
  delayed: { en: 'Running late', ar: 'متأخرة عن موعدها' },
  delayedNote: {
    en: 'This shipment is running later than its promised delivery time. We are sorry for the delay.',
    ar: 'هذه الشحنة متأخرة عن موعد التسليم المتفق عليه. نعتذر عن التأخير.',
  },
  cancelledTitle: { en: 'This shipment was cancelled', ar: 'أُلغيت هذه الشحنة' },
  cancelledNote: { en: 'For details, call us on', ar: 'للاستفسار اتصل بنا على' },
  progress: { en: 'Journey covered', ar: 'ما قُطع من الرحلة' },
  lastSeen: { en: 'Last recorded at {place}', ar: 'آخر موقع مسجّل: {place}' },
  details: { en: 'Delivery details', ar: 'تفاصيل التسليم' },
  deliveredAt: { en: 'Delivered on', ar: 'تاريخ التسليم' },
  distance: { en: 'Route distance', ar: 'مسافة الرحلة' },
  km: { en: '{n} km', ar: '{n} كم' },
  history: { en: 'Shipment history', ar: 'سجل الشحنة' },
  historyAt: { en: '{time}, {place}', ar: '{time}، {place}' },
  timesNote: { en: 'All times are Oman time (GST, UTC+4).', ar: 'جميع الأوقات بتوقيت سلطنة عُمان (غرينتش +4).' },
  notFoundTitle: { en: 'No shipment found for this code', ar: 'لم يُعثر على شحنة بهذا الرمز' },
  notFoundBody: {
    en: 'Check the tracking code printed under the QR code on your waybill and enter it again.',
    ar: 'تحقّق من رمز التتبّع المطبوع أسفل رمز QR في بوليصة الشحن ثم أدخله من جديد.',
  },
  codeEntered: { en: 'Code entered', ar: 'الرمز المُدخل' },
  trackAnother: { en: 'Track another shipment', ar: 'تتبّع شحنة أخرى' },
  codeLabel: { en: 'Waybill tracking code', ar: 'رمز تتبّع البوليصة' },
  codeHint: { en: 'The 10 letters and digits printed under the QR code on the waybill.', ar: 'الأحرف والأرقام العشرة المطبوعة أسفل رمز QR في البوليصة.' },
  codeInvalid: { en: 'A tracking code has 10 letters and digits, without spaces or symbols.', ar: 'رمز التتبّع مكوّن من 10 أحرف وأرقام دون مسافات أو رموز.' },
  track: { en: 'Track shipment', ar: 'تتبّع الشحنة' },
  contact: { en: 'Questions about your shipment? Call', ar: 'للاستفسار عن شحنتك اتصل على' },
});

const CODE_LENGTH = 10;
/** What the visitor typed, as a tracking code: spaces and dashes dropped, upper case. */
const cleanCode = (value: string) => value.replace(/[\s-]/g, '').toUpperCase();

function TrackForm({ title }: { title?: string }) {
  const { tr } = useI18n();
  const navigate = useNavigate();
  const [value, setValue] = useState('');
  const code = cleanCode(value);
  const malformed = code.length > CODE_LENGTH || !/^[A-Z0-9]*$/.test(code);
  const ready = code.length === CODE_LENGTH && !malformed;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    setValue('');
    navigate(`/track/${code}`);
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3 text-start" aria-label={title ?? tr(m.track)}>
      <Field label={tr(m.codeLabel)} hint={tr(m.codeHint)} error={malformed ? tr(m.codeInvalid) : undefined}>
        <Input
          ltr
          inputSize="lg"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={CODE_LENGTH + 6}
          inputClassName="uppercase"
          data-testid="track-code"
        />
      </Field>
      <Button type="submit" variant="primary" size="lg" icon={Search} disabled={!ready} block data-testid="track-submit">
        {tr(m.track)}
      </Button>
    </form>
  );
}

function Shipment({ view }: { view: PublicTrackingView }) {
  const { tr, L, dateTime, num } = useI18n();
  // Five steps side by side: the smaller markers and labels keep them apart on a phone.
  const roomy = useMediaQuery('(min-width: 640px)');
  const StatusIcon = TRIP_STATUS_ICON[view.status];
  const cancelled = view.status === 'cancelled';
  const delivered = view.status === 'delivered';
  const lastIndex = view.history.length - 1;

  return (
    <>
      <Panel>
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div className="min-w-0">
            <p className="text-[13px] text-ink-2">{tr(m.waybill)}</p>
            <p className="num text-2xl leading-tight font-semibold text-ink" data-testid="track-waybill">
              {view.waybillNo}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5" data-testid="track-status">
            <Badge tone={TRIP_STATUS_TONE[view.status]} icon={StatusIcon}>
              {tr(tripStatus[view.status])}
            </Badge>
            {view.delayed ? (
              <Badge tone="warn" icon={Clock}>
                {tr(m.delayed)}
              </Badge>
            ) : null}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-3 rounded-md bg-sunken px-3 py-3">
          <div className="min-w-0">
            <p className="text-xs text-ink-2">{tr(m.from)}</p>
            <p className="text-[15px] font-semibold text-ink">{L(view.origin) || '—'}</p>
          </div>
          <ArrowRight className="rtl-flip size-5 shrink-0 text-ink-3" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-xs text-ink-2">{tr(m.to)}</p>
            <p className="text-[15px] font-semibold text-ink">{L(view.destination) || '—'}</p>
          </div>
        </div>

        {cancelled ? (
          <Alert tone="bad" title={tr(m.cancelledTitle)} className="mt-4">
            {tr(m.cancelledNote)} <span className="num">{COMPANY.phone}</span>
          </Alert>
        ) : (
          <>
            <StatusPipeline
              className="mt-5"
              size={roomy ? 'md' : 'sm'}
              label={tr(m.statusLabel)}
              current={view.status}
              tone={delivered ? 'good' : 'accent'}
              steps={TRIP_PIPELINE.map((status) => ({ id: status, label: tr(tripStatus[status]), icon: TRIP_STATUS_ICON[status] }))}
            />
            <ProgressBar className="mt-4" value={view.progressPct} label={tr(m.progress)} showValue tone={delivered ? 'good' : 'accent'} />
            {!delivered && view.lastPlace ? (
              <p className="mt-2 flex items-center gap-1.5 text-[13px] text-ink-2">
                <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
                {tr(m.lastSeen, { place: L(view.lastPlace) })}
              </p>
            ) : null}
            {view.delayed ? (
              <Alert tone="warn" className="mt-4">
                {tr(m.delayedNote)}
              </Alert>
            ) : null}
          </>
        )}
      </Panel>

      <Panel title={tr(m.details)}>
        <KeyValue
          columns={2}
          items={[
            { label: tr(terms.pickup), value: dateTime(view.pickupAt) },
            { label: tr(terms.promisedDelivery), value: dateTime(view.eta) },
            ...(delivered && view.deliveredAt
              ? [
                  { label: tr(m.deliveredAt), value: dateTime(view.deliveredAt) },
                  { label: tr(terms.receivedBy), value: view.receivedBy ? L(view.receivedBy) || '—' : '—' },
                ]
              : []),
            { label: tr(m.distance), value: tr(m.km, { n: num(view.distanceKm) }) },
          ]}
        />
      </Panel>

      <Panel title={tr(m.history)} subtitle={tr(m.timesNote)}>
        <StatusPipeline
          orientation="vertical"
          label={tr(m.history)}
          current={String(lastIndex)}
          tone={cancelled ? 'bad' : delivered ? 'good' : 'accent'}
          steps={view.history.map((event, index) => ({
            id: String(index),
            label: tr(tripStatus[event.status]),
            caption: event.place ? tr(m.historyAt, { time: dateTime(event.at), place: L(event.place) }) : dateTime(event.at),
            icon: TRIP_STATUS_ICON[event.status],
          }))}
        />
      </Panel>
    </>
  );
}

export default function TrackingPage() {
  const { code = '' } = useParams();
  const { tr, L } = useI18n();
  const now = useNow(60_000);
  const trips = useLogistics((state) => state.trips);
  const trip = useMemo(() => findTripByTrackingCode({ ...emptyLogisticsData(), trips }, code), [trips, code]);
  const view = useMemo(() => (trip ? publicTrackingView(trip, now) : null), [trip, now]);
  useDocumentTitle(view ? `${tr(m.title)} ${view.waybillNo}` : tr(m.title));

  return (
    <div data-sector="logistics" className="flex min-h-dvh flex-col bg-canvas text-ink">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex w-full max-w-2xl items-center justify-between gap-2 px-4 py-2.5">
          <CompanyWordmark compact />
          <div className="flex shrink-0 items-center gap-1">
            <LanguageToggle />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4 px-4 py-5">
        <div>
          <h1 className="text-xl font-semibold text-ink sm:text-2xl">{tr(m.title)}</h1>
          <p className="mt-1 text-sm text-ink-2">{tr(m.intro, { company: L(COMPANY, 'shortName') })}</p>
        </div>

        {view ? (
          <>
            <Shipment view={view} />
            <Panel title={tr(m.trackAnother)}>
              <TrackForm key={code} title={tr(m.trackAnother)} />
            </Panel>
          </>
        ) : (
          <Panel>
            <div className="flex flex-col items-center px-2 py-4 text-center" data-testid="track-not-found">
              <span className="grid size-12 place-items-center rounded-lg bg-sunken text-ink-3">
                <PackageSearch className="size-6" aria-hidden="true" />
              </span>
              <h2 className="mt-4 text-base font-semibold text-ink">{tr(m.notFoundTitle)}</h2>
              <p className="mt-1 max-w-sm text-sm text-ink-2">{tr(m.notFoundBody)}</p>
              {code ? (
                <p className="mt-2 text-[13px] text-ink-2">
                  {tr(m.codeEntered)}: <span className="num font-medium break-all whitespace-normal text-ink">{code.slice(0, 40)}</span>
                </p>
              ) : null}
              <div className="mt-5 w-full max-w-sm">
                <TrackForm key={code} />
              </div>
            </div>
          </Panel>
        )}
      </main>

      <footer className="border-t border-line bg-surface">
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-0.5 px-4 py-3 text-[13px] text-ink-2">
          <p>
            {tr(m.contact)} <span className="num font-medium text-ink">{COMPANY.phone}</span>
          </p>
          <p className="flex flex-wrap gap-x-3">
            <span>{L(COMPANY)}</span>
            <span>
              {tr(common.crNo)} <span className="num">{COMPANY.cr}</span>
            </span>
          </p>
        </div>
      </footer>
    </div>
  );
}
