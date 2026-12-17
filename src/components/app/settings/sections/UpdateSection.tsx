import { lazy, Suspense } from "react";

// 更新中心已并入「关于」页顶部；懒加载边界保留在这里，避免 UpdateCenter 进入设置主 chunk。
const UpdateCenterSection = lazy(() => import("../../UpdateCenter").then(({ UpdateCenterSection }) => ({ default: UpdateCenterSection })));

export function UpdateSection() {
  return (
    <Suspense fallback={<p role="status">加载更新中心…</p>}>
      <UpdateCenterSection />
    </Suspense>
  );
}
