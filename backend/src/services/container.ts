import { GalleryMemberService } from './gallery-member-service.js';
import { StudioInvitationService } from './studio-invitation-service.js';
import { AccountService, type AccountEmailDelivery } from './account-service.js';
import { unavailableAccountEmail } from '../infrastructure/account-email.js';
import { DeliveryService } from './delivery-service.js';
import type { Pool } from 'pg';
import type { PasswordVerifier, PhotographerAuthService } from './photographer-auth-service.js';
import { PhotographerAuthService as AuthService, PostgresScryptPasswordVerifier } from './photographer-auth-service.js';
import { GalleryService } from './gallery-service.js';
import { PhotoService, type PhotoStorage } from './photo-service.js';
import { ClientSessionService, GalleryAccessService, type AccessCredentialDelivery, type PinAttemptLimiter } from './client-access-service.js';
import { DownloadService, FeedbackService, RecommendationService, SelectionService } from './client-workflow-services.js';
import { ServiceUnavailableError } from '../errors.js';
import { CatalogService } from './catalog-service.js';
import { PostgresRateLimitService } from './rate-limit-service.js';
import { JobService } from './job-service.js';
import { PhotoRepresentationService } from './photo-representation-service.js';
import { ClientPhotoRepresentationService } from './client-photo-representation-service.js';
import { ProofingService } from './proofing-service.js';
import { PortfolioConsentService } from './portfolio-consent-service.js';
import { ReferralService } from './referral-service.js';
import { accountEmail } from './account-identity.js';
import { ProjectService } from './project-service.js';
import { SignupApprovalService } from './signup-approval-service.js';
import { EditingRequestService } from './editing-request-service.js';

export type ApplicationServices = {
  auth: PhotographerAuthService;
  accounts: AccountService;
  signups: SignupApprovalService;
  galleries: GalleryService;
  photos: PhotoService;
  galleryAccess: GalleryAccessService;
  clientSessions: ClientSessionService;
  selections: SelectionService;
  editingRequests: EditingRequestService;
  recommendations: RecommendationService;
  downloads: DownloadService;
  feedback: FeedbackService;
  proofing: ProofingService;
  portfolioConsent: PortfolioConsentService;
  referrals: ReferralService;
  delivery: DeliveryService;
  catalog: CatalogService;
  clientPhotoRepresentations: ClientPhotoRepresentationService;
  rateLimits: RateLimitProvider;
  jobs: JobService;
  projects: ProjectService;
  invitations: StudioInvitationService;
  galleryMembers: GalleryMemberService;
};

export interface RateLimitProvider {
  assertAllowed(key: string, scope: 'login' | 'client-access' | 'access-reset' | 'download' | 'feedback' | 'account-request' | 'account-email' | 'email-change' | 'account-action' | 'public-inquiry' | 'public-inquiry-link' | 'public-inquiry-view'): Promise<void>;
}

export type ServiceProviders = {
  database: Pool;
  accountEmail?: AccountEmailDelivery;
  passwords: PasswordVerifier;
  photoStorage: PhotoStorage;
  accessDelivery: AccessCredentialDelivery;
  pinAttemptLimiter: PinAttemptLimiter;
  rateLimits: RateLimitProvider;
  signup?: { mode: 'open' | 'approval'; adminEmails: readonly string[] };
};

export function createApplicationServices(providers: ServiceProviders): ApplicationServices {
  const mail = providers.accountEmail ?? unavailableAccountEmail();
  const accounts = new AccountService(providers.database, mail, providers.rateLimits, providers.passwords, providers.signup?.mode ?? 'open');
  return {
    auth: new AuthService(providers.database, providers.passwords),
    accounts,
    signups: new SignupApprovalService(providers.database, accounts, mail, (providers.signup?.adminEmails ?? []).map(accountEmail)),
    galleries: new GalleryService(providers.database),
    photos: new PhotoService(providers.database, providers.photoStorage, new JobService(providers.database)),
    galleryAccess: new GalleryAccessService(providers.database, providers.accessDelivery, undefined, providers.accountEmail),
    clientSessions: new ClientSessionService(providers.database, providers.pinAttemptLimiter),
    selections: new SelectionService(providers.database),
    editingRequests: new EditingRequestService(providers.database),
    recommendations: new RecommendationService(providers.database),
    downloads: new DownloadService(providers.database, providers.photoStorage, undefined, new JobService(providers.database)),
    feedback: new FeedbackService(providers.database),
    proofing: new ProofingService(providers.database),
    portfolioConsent: new PortfolioConsentService(providers.database),
    referrals: new ReferralService(providers.database, providers.accountEmail),
    delivery: new DeliveryService(providers.database),
    catalog: new CatalogService(
      providers.database,
      new PhotoRepresentationService(providers.photoStorage),
    ),
    clientPhotoRepresentations: new ClientPhotoRepresentationService(providers.database, providers.photoStorage),
    rateLimits: providers.rateLimits,
    jobs: new JobService(providers.database),
    projects: new ProjectService(providers.database),
    galleryMembers: new GalleryMemberService(providers.database),
    invitations: new StudioInvitationService(providers.database, providers.accountEmail ?? unavailableAccountEmail()),
  };
}

export function unavailableServices(): ApplicationServices {
  const unavailable = async (): Promise<never> => { throw new ServiceUnavailableError(); };
  return {
    accounts: { request: unavailable, inspect: unavailable, create: unavailable, resetPassword: unavailable, requestEmailChange: unavailable, confirmEmailChange: unavailable } as unknown as AccountService,
    signups: { apply: unavailable, list: unavailable, approve: unavailable, deny: unavailable, resend: unavailable, invite: unavailable, listStudios: unavailable, setStudioStatus: unavailable, isPlatformAdmin: () => false } as unknown as SignupApprovalService,
    auth: { login: unavailable, resolve: unavailable, logout: unavailable, updateDisplayName: unavailable } as unknown as PhotographerAuthService,
    galleries: { create: unavailable, get: unavailable, update: unavailable, publish: unavailable, archive: unavailable } as unknown as GalleryService,
    photos: { create: unavailable, get: unavailable, update: unavailable, delete: unavailable, reorder: unavailable, uploadComplete: unavailable, list: unavailable, resolveGalleryId: unavailable } as unknown as PhotoService,
    galleryAccess: { create: unavailable, get: unavailable, reset: unavailable, revoke: unavailable, revokeAllForStudio: unavailable, resend: unavailable, history: unavailable, downloadSummary: unavailable, downloadHistory: unavailable, recordShare: unavailable } as unknown as GalleryAccessService,
    clientSessions: { create: unavailable, resolve: unavailable, revoke: unavailable } as unknown as ClientSessionService,
    selections: { setSelection: unavailable, getSelections: unavailable, getSelection: unavailable, submitSelection: unavailable, reopenSelection: unavailable, approveSelection: unavailable, sendBackSelection: unavailable } as unknown as SelectionService,
    editingRequests: { submit: unavailable, listForStudio: unavailable, listForClient: unavailable, approve: unavailable, reject: unavailable, complete: unavailable } as unknown as EditingRequestService,
    recommendations: { recommend: unavailable, unrecommend: unavailable, list: unavailable } as unknown as RecommendationService,
    downloads: { create: unavailable } as unknown as DownloadService,
    feedback: { createGalleryFeedback: unavailable, createPhotoFeedback: unavailable, listForStudio: unavailable } as unknown as FeedbackService,
    proofing: { setReview: unavailable, list: unavailable } as unknown as ProofingService,
    referrals: { createLink: unavailable, listLinks: unavailable, revokeLink: unavailable, listInquiries: unavailable, removeInquiry: unavailable, analytics: unavailable, inspect: unavailable, submit: unavailable } as unknown as ReferralService,
    portfolioConsent: { listForClient: unavailable, setForClient: unavailable, listForStudio: unavailable, withdrawForStudio: unavailable } as unknown as PortfolioConsentService,
    delivery: { getDelivery: unavailable, prepareDelivery: unavailable, releaseDelivery: unavailable } as unknown as DeliveryService,
    catalog: { listClients: unavailable, getClient: unavailable, getClientHistory: unavailable, createClient: unavailable, updateClient: unavailable, listGalleries: unavailable, listPhotos: unavailable, getClientGallery: unavailable, listClientPhotos: unavailable, getStudioSummary: unavailable, listStudioMembers: unavailable } as unknown as CatalogService,
    clientPhotoRepresentations: { read: unavailable } as unknown as ClientPhotoRepresentationService,
    rateLimits: { assertAllowed: unavailable },
    jobs: { enqueue: unavailable, enqueueInTransaction: unavailable, claim: unavailable, heartbeat: unavailable, complete: unavailable, fail: unavailable } as unknown as JobService,
    projects: { create: unavailable, list: unavailable, get: unavailable, update: unavailable, linkGallery: unavailable, unlinkGallery: unavailable } as unknown as ProjectService,
    galleryMembers: { list: unavailable, grant: unavailable, changeRole: unavailable, remove: unavailable } as unknown as GalleryMemberService,
    invitations: { create: unavailable, list: unavailable, revoke: unavailable, inspect: unavailable, accept: unavailable } as unknown as StudioInvitationService,
  };
}
export function developmentAccessDelivery(): AccessCredentialDelivery {
  return {
    // Manual delivery is handled by the photographer using the one-time API response.
    deliver: async () => undefined,
    resend: async ({ galleryId, accessId }) => {
      console.info('[DEV ACCESS RESEND]', {
        galleryId,
        accessId,
        note: 'Original credentials cannot be recovered from their hashes.',
      });
    },
  };
}
export function unavailableProviders(database: Pool): ServiceProviders {
  const unavailable = async (): Promise<never> => { throw new ServiceUnavailableError('External storage, delivery, or processing provider is not configured.'); };
  const rateLimits = new PostgresRateLimitService(database);
  return {
    database,
    passwords: new PostgresScryptPasswordVerifier(database),
    photoStorage: {
      createUploadCapability: unavailable,
      verifyObject: unavailable,
      readObject: unavailable,
      createViewCapability: unavailable,
      createDownloadCapability: unavailable,
    },
    accessDelivery: { deliver: unavailable, resend: unavailable },
    pinAttemptLimiter: { assertAllowed: (key) => rateLimits.assertAllowed(key, 'client-access') },
    rateLimits,
  };
}