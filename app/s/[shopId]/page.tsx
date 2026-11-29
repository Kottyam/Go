"use client";
import { CustomerApp } from "@/components/customer-app";
import { useParams } from "next/navigation";
export default function Page() {
  const { shopId } = useParams<{ shopId: string }>();
  return <CustomerApp shopId={String(shopId || "")} />;
}
