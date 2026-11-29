"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";

export function UpiQr({ url, label }: { url: string; label?: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(url, { margin: 1, width: 240, color: { dark: "#1c1917", light: "#fffcf7" } })
      .then((d) => {
        if (live) setSrc(d);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [url]);
  if (!src) return null;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={label || "UPI QR"} className="mx-auto h-52 w-52 rounded-xl bg-card" />;
}
