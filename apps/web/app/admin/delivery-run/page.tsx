import { Suspense } from "react";
import { DeliveryRun } from "@/components/admin/DeliveryRun";
import { Loading } from "@/components/admin/ui";

export default function AdminDeliveryRunPage() {
  return (
    <Suspense fallback={<Loading />}>
      <DeliveryRun />
    </Suspense>
  );
}
