export type StudioStatus = 'active' | 'suspended' | 'archived';
export type UserRole = 'owner' | 'manager' | 'editor' | 'viewer';
export type AssetKind = 'original' | 'preview' | 'thumbnail' | 'download';
export type AssetState = 'pending' | 'ready' | 'superseded' | 'failed';
export type GalleryAccessState = 'active' | 'revoked' | 'expired';
export type EditingRequestStatus = 'submitted' | 'approved' | 'rejected' | 'completed';
export type EditingRequestType = 'note' | 'review' | 'retouch';
export type PhotographVersionStatus = 'processing' | 'ready' | 'failed';

export interface Studio {
  id: string;
  name: string;
  status: StudioStatus;
  createdAt?: string;
  updatedAt?: string;
}

export interface User {
  id: string;
  email: string;
  studioId: string;
  role: UserRole;
  createdAt?: string;
  updatedAt?: string;
}

export interface StudioMembership {
  id: string;
  studioId: string;
  userId: string;
  role: UserRole;
  active: boolean;
}

export interface Client {
  id: string;
  studioId: string;
  name: string;
  email?: string;
  active: boolean;
}

export interface Gallery {
  id: string;
  studioId: string;
  title: string;
  published: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface GalleryAccess {
  id: string;
  galleryId: string;
  clientId: string;
  state: GalleryAccessState;
  issuedAt: string;
  expiresAt?: string;
}

export interface Photo {
  id: string;
  galleryId: string;
  studioId: string;
  title: string;
  order: number;
  active: boolean;
}

export interface PhotoAsset {
  id: string;
  photoId: string;
  kind: AssetKind;
  state: AssetState;
  objectKey: string;
  createdAt: string;
  updatedAt?: string;
}

export interface EditingRequest {
  id: string;
  galleryId: string;
  photoId: string;
  galleryAccessId: string;
  requestType: EditingRequestType;
  message: string;
  status: EditingRequestStatus;
  decisionNote?: string | null;
  decidedByUserId?: string | null;
  decidedAt?: string | null;
  completedByUserId?: string | null;
  completedAt?: string | null;
  resultVersionId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PhotographVersion {
  id: string;
  photoId: string;
  editingRequestId?: string | null;
  versionNumber: number;
  status: PhotographVersionStatus;
  originalAssetId?: string | null;
  previewAssetId?: string | null;
  thumbnailAssetId?: string | null;
  downloadAssetId?: string | null;
  createdByUserId?: string | null;
  createdAt: string;
  updatedAt: string;
  isCurrent: boolean;
}

export interface Recommendation {
  id: string;
  clientId: string;
  galleryId: string;
  body: string;
  createdAt: string;
}

export interface Feedback {
  id: string;
  clientId: string;
  galleryId?: string;
  photoId?: string;
  message: string;
  createdAt: string;
}
