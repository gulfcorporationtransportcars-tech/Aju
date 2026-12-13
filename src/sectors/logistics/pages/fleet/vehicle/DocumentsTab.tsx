/** Vehicle file, documents: Mulkiya, insurance, roadworthiness and gate passes with their validity; add and renew. */
import { useMemo, useState } from 'react';
import { FilePlus2, FileText, RefreshCw } from 'lucide-react';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { Alert, Button, DataTable, EmptyState, ExpiryBadge, Panel, type Column } from '@/core/ui';
import {
  currentDocument,
  documentType,
  errorMessage,
  isExpiredOn,
  VEHICLE_DOCUMENT_TYPES,
  vehicleDocumentsValid,
  type LogisticsErrorCode,
  type Vehicle,
  type VehicleDocument,
} from '@/sectors/logistics/data';
import { RenewDocumentDialog, vehicleRenewalTarget } from '@/sectors/logistics/shared';
import { NoDispatchBadge } from '../components/bits';
import { DocumentDialog } from '../components/DocumentDialog';
import { m } from '../messages';

/** Why `dispatchTrip` refuses this vehicle, as the store's own error codes. */
function dispatchBlocks(vehicle: Vehicle, today: string): LogisticsErrorCode[] {
  const lapsed = (type: 'mulkiya' | 'insurance') => {
    const document = currentDocument(vehicle, type);
    return !document || isExpiredOn(document.expiryDate, today);
  };
  const blocks: LogisticsErrorCode[] = [];
  if (lapsed('mulkiya')) blocks.push(vehicle.kind === 'trailer' ? 'trailer_mulkiya_expired' : 'mulkiya_expired');
  if (vehicle.kind === 'truck' && lapsed('insurance')) blocks.push('insurance_expired');
  return blocks;
}

export function DocumentsTab({ vehicle, canManage }: { vehicle: Vehicle; canManage: boolean }) {
  const { tr, lang, date } = useI18n();
  const today = todayISO();
  const [adding, setAdding] = useState(false);
  const [renewing, setRenewing] = useState<VehicleDocument | null>(null);

  const valid = vehicleDocumentsValid(vehicle, today);
  const blocks = valid ? [] : dispatchBlocks(vehicle, today);
  const documents = useMemo(
    () => [...vehicle.documents].sort((a, b) => VEHICLE_DOCUMENT_TYPES.indexOf(a.type) - VEHICLE_DOCUMENT_TYPES.indexOf(b.type)),
    [vehicle.documents],
  );
  const missing = VEHICLE_DOCUMENT_TYPES.filter((type) => !vehicle.documents.some((document) => document.type === type));

  const columns = useMemo<Column<VehicleDocument>[]>(() => {
    const list: Column<VehicleDocument>[] = [
      {
        key: 'type',
        header: tr(m.docType),
        cell: (document) => <span className="font-medium">{tr(documentType[document.type])}</span>,
        sortValue: (document) => VEHICLE_DOCUMENT_TYPES.indexOf(document.type),
      },
      {
        key: 'number',
        header: tr(m.docNumber),
        cell: (document) => <span className="num">{document.number || '—'}</span>,
        sortValue: (document) => document.number,
      },
      {
        key: 'issue',
        header: tr(m.docIssue),
        hideBelow: 'sm',
        cell: (document) => <span className="tabular whitespace-nowrap">{date(document.issueDate)}</span>,
        sortValue: (document) => document.issueDate,
      },
      {
        key: 'expiry',
        header: tr(m.docExpiry),
        cell: (document) => <ExpiryBadge date={document.expiryDate} showDate />,
        sortValue: (document) => document.expiryDate,
      },
    ];
    if (canManage) {
      list.push({
        key: 'actions',
        header: tr(common.actions),
        align: 'end',
        cell: (document) => (
          <Button size="sm" icon={RefreshCw} onClick={() => setRenewing(document)} aria-label={tr(m.renewDocumentTitle, { document: tr(documentType[document.type]) })}>
            {tr(m.renew)}
          </Button>
        ),
      });
    }
    return list;
  }, [tr, date, canManage]);

  return (
    <div className="flex flex-col gap-4">
      {valid ? null : (
        <Alert tone="bad" title={tr(m.blockedTitle)}>
          <ul className="flex flex-col gap-0.5">
            {blocks.map((code) => (
              <li key={code}>{tr(errorMessage(code))}</li>
            ))}
          </ul>
        </Alert>
      )}
      <Panel
        title={
          <span className="flex flex-wrap items-center gap-2">
            {tr(m.documentsTitle)}
            {valid ? null : <NoDispatchBadge subject="vehicle" size="sm" />}
          </span>
        }
        subtitle={tr(m.documentsSubtitle)}
        padding="none"
        actions={
          canManage && missing.length > 0 ? (
            <Button size="sm" icon={FilePlus2} onClick={() => setAdding(true)}>
              {tr(m.addDocument)}
            </Button>
          ) : undefined
        }
      >
        <DataTable
          bare
          caption={tr(m.documentsTitle)}
          rows={documents}
          rowKey={(document) => document.id}
          columns={columns}
          pageSize={0}
          empty={
            <EmptyState
              icon={FileText}
              title={tr(m.noDocumentsTitle)}
              description={tr(canManage ? m.noDocumentsBody : m.noDocumentsBodyReadOnly)}
              action={
                canManage ? (
                  <Button variant="primary" icon={FilePlus2} onClick={() => setAdding(true)}>
                    {tr(m.addDocument)}
                  </Button>
                ) : undefined
              }
            />
          }
        />
        {documents.length > 0 && missing.length > 0 ? (
          <p className="border-t border-line px-4 py-3 text-[13px] text-ink-2">
            {tr(m.missingDocuments, { list: missing.map((type) => tr(documentType[type])).join(lang === 'ar' ? '، ' : ', ') })}
          </p>
        ) : null}
      </Panel>

      {adding ? <DocumentDialog open vehicle={vehicle} onClose={() => setAdding(false)} /> : null}
      {renewing ? <RenewDocumentDialog key={renewing.id} open target={vehicleRenewalTarget(vehicle, renewing)} onClose={() => setRenewing(null)} /> : null}
    </div>
  );
}
