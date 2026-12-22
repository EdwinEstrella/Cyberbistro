import type { FormEvent } from "react";
import type { PublicContact } from "../../menu-links/lib/publicMenuCalendar";
import type { PublicMenuSettingsFormState } from "../../digital-menu/hooks/usePublicMenuSettings";
import { PublicMenuSettingsForm } from "../../digital-menu/components/public-menu/PublicMenuSettingsForm";
import {
  mergeDeliverySurchargeCategories,
} from "../../digital-menu/lib/deliverySurcharges";

export interface AparienciaTabProps {
  form: PublicMenuSettingsFormState;
  onUpdateField: <K extends keyof PublicMenuSettingsFormState>(
    key: K,
    value: PublicMenuSettingsFormState[K]
  ) => void;
  contactErrors: Partial<Record<keyof PublicContact, string>>;
  deliverySurchargeErrors?: Record<string, string>;
  categories?: string[];
  savingSettings: boolean;
  onSubmit: (e: FormEvent) => void;
}

export function AparienciaTab({
  form,
  onUpdateField,
  contactErrors,
  deliverySurchargeErrors = {},
  categories = [],
  savingSettings,
  onSubmit,
}: AparienciaTabProps) {
  const surchargeCategories = mergeDeliverySurchargeCategories(
    categories,
    form.deliverySurcharges
  );

  return (
    <div className="max-w-2xl">
      <PublicMenuSettingsForm
        enabled={form.enabled}
        onEnabledChange={(val) => onUpdateField("enabled", val)}
        slug={form.slug}
        onSlugChange={(val) => onUpdateField("slug", val)}
        title={form.title}
        onTitleChange={(val) => onUpdateField("title", val)}
        description={form.description}
        onDescriptionChange={(val) => onUpdateField("description", val)}
        logoUrl={form.logoUrl}
        onLogoUrlChange={(val) => onUpdateField("logoUrl", val)}
        bannerUrl={form.bannerUrl}
        onBannerUrlChange={(val) => onUpdateField("bannerUrl", val)}
        wifiName={form.wifi_name}
        onWifiNameChange={(val) => onUpdateField("wifi_name", val)}
        wifiPassword={form.wifi_password}
        onWifiPasswordChange={(val) => onUpdateField("wifi_password", val)}
        whatsapp={form.whatsapp}
        onWhatsappChange={(val) => onUpdateField("whatsapp", val)}
        instagram={form.instagram}
        onInstagramChange={(val) => onUpdateField("instagram", val)}
        facebook={form.facebook}
        onFacebookChange={(val) => onUpdateField("facebook", val)}
        tiktok={form.tiktok}
        onTiktokChange={(val) => onUpdateField("tiktok", val)}
        googleReviewUrl={form.google_review_url}
        onGoogleReviewUrlChange={(val) => onUpdateField("google_review_url", val)}
        mapsUrl={form.maps_url}
        onMapsUrlChange={(val) => onUpdateField("maps_url", val)}
        suggestionEmail={form.suggestion_email}
        onSuggestionEmailChange={(val) => onUpdateField("suggestion_email", val)}
        contactErrors={contactErrors}
        deliverySurchargeCategories={surchargeCategories}
        deliverySurcharges={form.deliverySurcharges}
        onDeliverySurchargeChange={(category, value) =>
          onUpdateField("deliverySurcharges", {
            ...form.deliverySurcharges,
            [category]: value,
          })
        }
        deliverySurchargeErrors={deliverySurchargeErrors}
        savingSettings={savingSettings}
        onSubmit={onSubmit}
      />
    </div>
  );
}
