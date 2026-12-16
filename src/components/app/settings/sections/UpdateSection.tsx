import { lazy, Suspense } from "react";
import type { SettingsPanelContext } from "../useSettingsPanelScope";

const UpdateCenterSection = lazy(() => import("../../UpdateCenter").then(({ UpdateCenterSection }) => ({ default: UpdateCenterSection })));

export function UpdateSection({ c: _c }: { c: SettingsPanelContext }) {
  return (
    <Suspense fallback={<p role="status">加载更新中心…</p>}>
      <UpdateCenterSection />
    </Suspense>
  );
}
