export type StudioRole = "owner" | "admin" | "photographer" | "assistant";

export type StudioRoleMeta = {
  role: StudioRole | "member";
  label: string;
  summary: string;
  isManager: boolean;
  tone: "accent" | "neutral";
};

const ROLE_META: Record<StudioRole, StudioRoleMeta> = {
  owner: {
    role: "owner",
    label: "Owner",
    summary:
      "Full control over studio settings, team invitations, clients, projects, and galleries.",
    isManager: true,
    tone: "accent",
  },
  admin: {
    role: "admin",
    label: "Admin",
    summary:
      "Manage studio defaults, clients, projects, galleries, and invite photographers or assistants.",
    isManager: true,
    tone: "accent",
  },
  photographer: {
    role: "photographer",
    label: "Photographer",
    summary:
      "Work on galleries shared with you, upload photos, review selections, and manage proofing.",
    isManager: false,
    tone: "neutral",
  },
  assistant: {
    role: "assistant",
    label: "Assistant",
    summary:
      "Support galleries shared with you by uploading and checking photographs.",
    isManager: false,
    tone: "neutral",
  },
};

export function getStudioRoleMeta(role?: string | null): StudioRoleMeta {
  if (role && role in ROLE_META) {
    return ROLE_META[role as StudioRole];
  }
  return {
    role: "member",
    label: "Studio member",
    summary: "Access depends on the role assigned by your studio owner.",
    isManager: false,
    tone: "neutral",
  };
}

/**
 * Returns true for owners/admins. When a session omits `role` (e.g. minimal fixtures),
 * keep manager UI available and rely on server authorization as the authority.
 */
export function hasStudioManagerAccess(role?: string | null): boolean {
  if (!role) return true;
  return role === "owner" || role === "admin";
}

export const STUDIO_PERMISSION_MATRIX = [
  {
    capability: "Studio defaults & branding",
    owner: true,
    admin: true,
    photographer: false,
    assistant: false,
  },
  {
    capability: "Invite & manage studio team",
    owner: true,
    admin: "Photographers & assistants",
    photographer: false,
    assistant: false,
  },
  {
    capability: "Create galleries, projects & edit clients",
    owner: true,
    admin: true,
    photographer: false,
    assistant: false,
  },
  {
    capability: "Upload & review shared galleries",
    owner: true,
    admin: true,
    photographer: "When shared",
    assistant: "When shared",
  },
] as const;
