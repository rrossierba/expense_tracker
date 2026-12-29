import { PageSkeleton } from "../../components/shared/page-skeleton";

// Shown when a dashboard page is opened before its prefetch is ready. Pages
// are rendered per request (CSP nonce), so without a loading boundary a click
// would wait for the server before changing screen. No user data; it renders
// inside the layout's ProtectedRoute like the pages themselves.
export default function DashboardLoading() {
  return <PageSkeleton />;
}
