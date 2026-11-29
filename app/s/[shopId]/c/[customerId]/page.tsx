"use client";
import { CustomerApp } from "@/components/customer-app";
import { useParams } from "next/navigation";
export default function Page() {
  const { shopId, customerId } = useParams<{ shopId: string; customerId: string }>();
  return <CustomerApp shopId={String(shopId || "")} customerId={String(customerId || "")} />;
}
