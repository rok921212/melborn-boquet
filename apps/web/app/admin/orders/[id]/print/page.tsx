import { Suspense } from "react";
import { OrderPrintSheet } from "@/components/admin/OrderPrintSheet";
import { Loading } from "@/components/admin/ui";

export default function AdminOrderPrintPage() {
  return (
    <Suspense fallback={<Loading />}>
      <OrderPrintSheet />
    </Suspense>
  );
}
