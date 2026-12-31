import { useEffect, useState } from "react";

export interface MenuCoverProps {
  bannerUrl?: string | null;
  description?: string | null;
}

/** Cover photo and short business description at the top of the customer menu. */
export function MenuCover({ bannerUrl, description }: MenuCoverProps) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [bannerUrl]);

  const banner = failed ? "" : (bannerUrl?.trim() ?? "");
  const text = description?.trim() ?? "";
  if (!banner && !text) return null;

  return (
    <div className="px-4 pt-3 space-y-2.5 lg:px-6">
      {banner && (
        <img
          src={banner}
          alt=""
          onError={() => setFailed(true)}
          className="h-[140px] w-full rounded-[18px] border border-[#262626] object-cover lg:h-[220px]"
        />
      )}
      {text && <p className="text-[13px] leading-relaxed text-[#adaaaa]">{text}</p>}
    </div>
  );
}
