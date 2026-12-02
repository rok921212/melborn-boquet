import { Suspense } from "react";
import { OrdersList } from "@/components/admin/OrdersList";
import { Loading } from "@/components/admin/ui";

export default function AdminOrdersPage() {
  return (
    <Suspense fallback={<Loading />}>
      <OrdersList />
    </Suspense>
  );
}
