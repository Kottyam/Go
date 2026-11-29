"use client";
import { useT } from "@/lib/i18n";
import Link from "next/link";
import { Shell } from "@/components/ui";

export default function Home() {
  const { t } = useT();
  return (
    <Shell title="Go Service" sub={t("tagline")}>
      <Link href="/owner" className="btn mb-3">
        {t("owner")}
      </Link>
      <p className="mb-6 text-center text-sm text-muted">{t("customersEntry")}</p>
      <div className="text-center">
        <Link href="/admin" className="btn-ghost text-sm text-muted">
          {t("superAdmin")}
        </Link>
      </div>
    </Shell>
  );
}
