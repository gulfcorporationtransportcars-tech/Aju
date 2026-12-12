/**
 * Super-admin only: move between the three sectors and the group consolidated
 * view without signing out. The shell of the destination workspace moves the
 * session there (`switchWorkspace`), so the audit trail records the switch.
 */
import { useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeftRight, Check, ChevronRight } from 'lucide-react';
import { useI18n } from '../i18n';
import { useDisclosure } from '../lib/hooks';
import { WORKSPACE_IDS, WORKSPACES } from '../sectors';
import type { WorkspaceId } from '../types';
import { Badge, Button, cn, Modal } from '../ui';
import { m, sectorCodesLabel } from './messages';

export interface SectorSwitcherProps {
  /** The workspace currently open. */
  current: WorkspaceId;
  /** Name of the signed-in super-admin, in the current language. */
  userName: string;
}

export function SectorSwitcher({ current, userName }: SectorSwitcherProps) {
  const { tr, lang } = useI18n();
  const navigate = useNavigate();
  const { open, show, hide } = useDisclosure();
  const currentRef = useRef<HTMLButtonElement>(null);

  const choose = (id: WorkspaceId) => {
    hide();
    navigate(WORKSPACES[id].basePath);
  };

  return (
    <>
      <Button
        data-testid="sector-switcher"
        icon={ArrowLeftRight}
        aria-haspopup="dialog"
        onClick={show}
        className="max-md:size-9 max-md:gap-0 max-md:px-0"
      >
        <span className="max-md:sr-only">{tr(m.switchSector)}</span>
      </Button>

      <Modal open={open} onClose={hide} size="sm" title={tr(m.switchSector)} description={tr(m.switchSectorHint, { name: userName })} initialFocusRef={currentRef}>
        <ul className="-mx-2 -my-1">
          {WORKSPACE_IDS.map((id) => {
            const workspace = WORKSPACES[id];
            const Icon = workspace.icon;
            const isCurrent = id === current;
            const isGroup = id === 'group';
            return (
              <li key={id} data-sector={id} className={cn(isGroup && 'mt-1 border-t border-line pt-1')}>
                <button
                  ref={isCurrent ? currentRef : undefined}
                  type="button"
                  data-testid={`switch-to-${id}`}
                  aria-current={isCurrent ? 'true' : undefined}
                  onClick={() => choose(id)}
                  className="flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-start transition-colors hover:bg-accent-soft focus-visible:outline-offset-[-2px] active:bg-accent-soft"
                >
                  <span className="grid size-10 shrink-0 place-items-center rounded-md bg-accent text-accent-fg">
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm leading-snug font-semibold text-ink">{tr(isGroup ? workspace.shortName : workspace.name)}</span>
                    <span className="mt-0.5 block text-[13px] leading-snug text-ink-2">{isGroup ? tr(workspace.subtitle) : sectorCodesLabel(workspace, lang)}</span>
                  </span>
                  {isCurrent ? (
                    <Badge tone="accent" icon={Check} size="sm">
                      {tr(m.current)}
                    </Badge>
                  ) : (
                    <ChevronRight className="rtl-flip size-4 shrink-0 text-ink-3" aria-hidden="true" />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </Modal>
    </>
  );
}
