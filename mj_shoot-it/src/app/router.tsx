import { lazy, type ReactNode, Suspense } from "react";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useParams,
} from "react-router-dom";

const AccountCompletePage = lazy(() =>
  import("@/components/AccountPages").then((m) => ({
    default: m.AccountCompletePage,
  })),
);
const AccountRequestPage = lazy(() =>
  import("@/components/AccountPages").then((m) => ({
    default: m.AccountRequestPage,
  })),
);
const JoinStudioPage = lazy(() =>
  import("@/components/JoinStudioPage").then((m) => ({
    default: m.JoinStudioPage,
  })),
);
const PrivacyPage = lazy(() =>
  import("@/components/PublicInformationPages").then((m) => ({
    default: m.PrivacyPage,
  })),
);
const SupportPage = lazy(() =>
  import("@/components/PublicInformationPages").then((m) => ({
    default: m.SupportPage,
  })),
);
const PublicInquiryPage = lazy(() =>
  import("@/components/PublicInquiryPage").then((m) => ({
    default: m.PublicInquiryPage,
  })),
);
const PrototypePage = lazy(() => import("@/features/prototype/PrototypePage"));
const ReviewModePage = lazy(() => import("@/features/review/ReviewModePage"));
const AdminApplicationsPage = lazy(
  () => import("@/features/studio/pages/AdminApplicationsPage"),
);
const ClientDirectoryPage = lazy(
  () => import("@/features/studio/pages/ClientDirectoryPage"),
);
const ConfirmEmailPage = lazy(
  () => import("@/features/studio/pages/ConfirmEmailPage"),
);
const GalleryAccessHistoryPage = lazy(
  () => import("@/features/studio/pages/GalleryAccessHistoryPage"),
);
const PhotographerProjectsPage = lazy(
  () => import("@/features/studio/pages/PhotographerProjectsPage"),
);
const StudioInquiriesPage = lazy(
  () => import("@/features/studio/pages/StudioInquiriesPage"),
);
const StudioProfilePage = lazy(
  () => import("@/features/studio/pages/StudioProfilePage"),
);
const StudioSettingsPage = lazy(
  () => import("@/features/studio/pages/StudioSettingsPage"),
);
const StudioTeamPage = lazy(
  () => import("@/features/studio/pages/StudioTeamPage"),
);

type AppRouterProps = {
  home: ReactNode;
  photographerLogin: ReactNode;
  photographerStudioSelection: ReactNode;
  photographerDashboard: ReactNode;
  photographerGalleries: ReactNode;
  photographerGalleryDetail: ReactNode;
  clientAccess: ReactNode;
  clientGallery: ReactNode;
  clientSelection: ReactNode;
  clientCompletion: ReactNode;
  clientDelivery: ReactNode;
};

function ClientGalleryRedirect() {
  const { galleryId } = useParams();
  return (
    <Navigate
      to={
        galleryId
          ? `/client/gallery/${encodeURIComponent(galleryId)}`
          : "/client/access"
      }
      replace
    />
  );
}

export default function AppRouter({
  home,
  photographerLogin,
  photographerStudioSelection,
  photographerDashboard,
  photographerGalleries,
  photographerGalleryDetail,
  clientAccess,
  clientGallery,
  clientDelivery,
}: AppRouterProps) {
  return (
    <BrowserRouter>
      <Suspense fallback={null}>
        <Routes>
          <Route path="/" element={home} />
          <Route path="/review" element={<ReviewModePage />} />
          <Route path="/prototype" element={<PrototypePage />} />
          <Route path="/support" element={<SupportPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/photographer/login" element={photographerLogin} />
          <Route
            path="/photographer/select-studio"
            element={photographerStudioSelection}
          />
          <Route
            path="/signup"
            element={<Navigate to="/photographer/create-account" replace />}
          />
          <Route
            path="/photographer/signup"
            element={<Navigate to="/photographer/create-account" replace />}
          />
          <Route
            path="/photographer/create-account"
            element={<AccountRequestPage key="signup" />}
          />
          <Route
            path="/photographer/recover"
            element={<AccountRequestPage key="recover" recovery />}
          />
          <Route
            path="/photographer/setup"
            element={<AccountCompletePage key="setup" />}
          />
          <Route
            path="/photographer/reset-password"
            element={<AccountCompletePage key="reset" recovery />}
          />
          <Route path="/photographer/join" element={<JoinStudioPage />} />
          <Route path="/inquire/:code" element={<PublicInquiryPage />} />
          <Route
            path="/photographer/inquiries"
            element={<StudioInquiriesPage />}
          />
          <Route
            path="/photographer/dashboard"
            element={photographerDashboard}
          />
          <Route
            path="/photographer/galleries"
            element={photographerGalleries}
          />
          <Route
            path="/photographer/clients"
            element={<ClientDirectoryPage />}
          />
          <Route path="/photographer/team" element={<StudioTeamPage />} />
          <Route
            path="/photographer/admin/applications"
            element={<AdminApplicationsPage />}
          />
          <Route path="/photographer/profile" element={<StudioProfilePage />} />
          <Route
            path="/photographer/confirm-email"
            element={<ConfirmEmailPage />}
          />
          <Route
            path="/photographer/settings"
            element={<StudioSettingsPage />}
          />
          <Route
            path="/photographer/projects"
            element={<PhotographerProjectsPage />}
          />
          <Route
            path="/photographer/projects/:projectId"
            element={<PhotographerProjectsPage />}
          />
          <Route
            path="/photographer/galleries/:galleryId/access-history"
            element={<GalleryAccessHistoryPage />}
          />
          <Route
            path="/photographer/galleries/:galleryId"
            element={photographerGalleryDetail}
          />
          <Route path="/client/access" element={clientAccess} />
          <Route path="/client/gallery/:galleryId" element={clientGallery} />
          <Route
            path="/client/gallery/:galleryId/selection"
            element={<ClientGalleryRedirect />}
          />
          <Route
            path="/client/gallery/:galleryId/complete"
            element={<ClientGalleryRedirect />}
          />
          <Route
            path="/client/gallery/:galleryId/delivery"
            element={clientDelivery}
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
