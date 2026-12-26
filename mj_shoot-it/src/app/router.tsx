import type { ReactNode } from "react";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useParams,
} from "react-router-dom";
import {
  AccountCompletePage,
  AccountRequestPage,
} from "@/components/AccountPages";

import { JoinStudioPage } from "@/components/JoinStudioPage";
import { PrivacyPage, SupportPage } from "@/components/PublicInformationPages";
import { PublicInquiryPage } from "@/components/PublicInquiryPage";
import PrototypePage from "@/features/prototype/PrototypePage";
import ReviewModePage from "@/features/review/ReviewModePage";
import AdminApplicationsPage from "@/features/studio/pages/AdminApplicationsPage";
import ClientDirectoryPage from "@/features/studio/pages/ClientDirectoryPage";
import ConfirmEmailPage from "@/features/studio/pages/ConfirmEmailPage";
import GalleryAccessHistoryPage from "@/features/studio/pages/GalleryAccessHistoryPage";
import PhotographerProjectsPage from "@/features/studio/pages/PhotographerProjectsPage";
import StudioInquiriesPage from "@/features/studio/pages/StudioInquiriesPage";
import StudioProfilePage from "@/features/studio/pages/StudioProfilePage";
import StudioSettingsPage from "@/features/studio/pages/StudioSettingsPage";
import StudioTeamPage from "@/features/studio/pages/StudioTeamPage";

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
}: AppRouterProps) {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={home} />
        <Route path="/review" element={<ReviewModePage />} />
        <Route path="/prototype" element={<PrototypePage />} />
        <Route path="/support" element={<SupportPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route
          path="/photographer/login"
          element={photographerLogin}
        />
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
        <Route
          path="/photographer/profile"
          element={<StudioProfilePage />}
        />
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
          element={<ClientGalleryRedirect />}
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
