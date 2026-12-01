import type { TableQrItem } from "../../digital-menu/hooks/usePublicMenuTableQrs";
import { PublicMenuShareSection } from "../../digital-menu/components/public-menu/PublicMenuShareSection";
import { PublicMenuTableQrSection } from "../../digital-menu/components/public-menu/PublicMenuTableQrSection";
import { MenuLinksList } from "../../menu-links/components/MenuLinksList";
import { LockedTabPanel } from "../components/LockedTabPanel";

export interface EnlaceTabProps {
  tenantId: string;
  sucursalId: string | null;
  enabled: boolean;
  canUseCompanyLinks: boolean;
  qrCodeDataUrl: string;
  qrUrl: string;
  copiedLink: boolean;
  onCopyLink: () => void;
  onDownloadQR: () => void;
  tableCount: number;
  tableQrItems: TableQrItem[];
  tableQrOpen: boolean;
  onToggleTableQrOpen: () => void;
  tableQrGenerating: boolean;
  onDownloadTableQr: (mesa: number) => void;
  onPrintAllTableQrs: () => void;
}

export function EnlaceTab({
  tenantId,
  sucursalId,
  enabled,
  canUseCompanyLinks,
  qrCodeDataUrl,
  qrUrl,
  copiedLink,
  onCopyLink,
  onDownloadQR,
  tableCount,
  tableQrItems,
  tableQrOpen,
  onToggleTableQrOpen,
  tableQrGenerating,
  onDownloadTableQr,
  onPrintAllTableQrs,
}: EnlaceTabProps) {
  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <PublicMenuShareSection
          qrCodeDataUrl={qrCodeDataUrl}
          qrUrl={qrUrl}
          copiedLink={copiedLink}
          onCopyLink={onCopyLink}
          onDownloadQR={onDownloadQR}
        />

        {enabled ? (
          <PublicMenuTableQrSection
            tableCount={tableCount}
            items={tableQrItems}
            isOpen={tableQrOpen}
            onToggleOpen={onToggleTableQrOpen}
            generating={tableQrGenerating}
            onDownloadTableQr={onDownloadTableQr}
            onPrintAll={onPrintAllTableQrs}
          />
        ) : (
          <div className="p-5 rounded-2xl border border-border bg-card shadow-sm flex flex-col gap-2">
            <h3 className="font-['Space_Grotesk'] text-sm font-bold text-foreground">
              Códigos QR por mesa
            </h3>
            <p className="text-xs text-muted-foreground">
              Activa el menú digital en la pestaña Apariencia para generar códigos QR por mesa.
            </p>
          </div>
        )}
      </div>

      <section aria-labelledby="company-links-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <h2
                id="company-links-heading"
                className="text-lg sm:text-xl font-bold font-['Space_Grotesk'] text-foreground tracking-tight"
              >
                Links de empresa
              </h2>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
                Empresarial+
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Enlaces corporativos asignados a clientes con horarios, control de empleados y límites de crédito.
            </p>
          </div>
        </div>

        {canUseCompanyLinks ? (
          <div className="rounded-2xl border border-border bg-card shadow-sm overflow-hidden">
            <MenuLinksList tenantId={tenantId} sucursalId={sucursalId} />
          </div>
        ) : (
          <LockedTabPanel
            subtitle="Plan Empresarial Requerido"
            description="Los enlaces corporativos para empresas con asignación de clientes, control de empleados autorizados y límites de crédito están disponibles a partir del plan Empresarial."
            ctaLabel="Subir a Plan Empresarial por WhatsApp"
          />
        )}
      </section>
    </div>
  );
}
