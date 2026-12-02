import { Suspense } from "react";
import { OrderDetail } from "@/components/admin/OrderDetail";
import { Loading } from "@/components/admin/ui";

export default function AdminOrderPage() {
  return (
    <Suspense fallback={<Loading />}>
      <OrderDetail />
    </Suspense>
  );
}
