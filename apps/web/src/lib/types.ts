export type RoleCode =
  | 'admin'
  | 'producer'
  | 'camera_crew'
  | 'editor'
  | 'reviewer'
  | 'publisher'
  | 'external_collaborator';

export interface AuthUser {
  id: string;
  organisation_id: string;
  email: string;
  name: string;
  title: string | null;
  avatar_color: string;
  roles: RoleCode[];
  notification_prefs: {
    animationsEnabled?: boolean;
    soundEnabled?: boolean;
    [k: string]: unknown;
  };
}

export type NavPage =
  | 'dashboard'
  | 'shows'
  | 'episodes'
  | 'tasks'
  | 'media'
  | 'editing'
  | 'reviews'
  | 'short-form'
  | 'publishing'
  | 'analytics'
  | 'team'
  | 'settings';

export interface RouteState {
  page: NavPage;
  showId?: string;
  episodeId?: string;
  episodeTab?: string;
  deliverableId?: string;
  versionId?: string;
  clipId?: string;
  shareToken?: string;
}

export function hasRole(user: AuthUser | null, allowed: RoleCode[]): boolean {
  if (!user) return false;
  if (user.roles.includes('admin')) return true;
  return user.roles.some((r) => allowed.includes(r));
}
