import type { ApiErrorCode } from './api';
import type {
  Locale,
  PrivacyVisibility,
  ProfileThemeSettings,
  UserProfile,
} from './domain';

export type AuthErrorCode =
  | ApiErrorCode
  | 'INVALID_CREDENTIALS'
  | 'EMAIL_NOT_VERIFIED'
  | 'EMAIL_ALREADY_REGISTERED'
  | 'USERNAME_TAKEN'
  | 'INVALID_OR_EXPIRED_TOKEN';

export interface AuthUserSummary {
  id: string;
  email: string;
  emailConfirmed: boolean;
}

export interface RegisterRequestDto {
  email: string;
  password: string;
  confirmPassword: string;
  username: string;
  displayName: string;
  preferredLocale?: Locale;
}

export interface RegisterResponseDto {
  userId: string;
  email: string;
  username: string;
  displayName: string;
  requiresEmailVerification: boolean;
}

export interface LoginRequestDto {
  email: string;
  password: string;
}

export interface LoginResponseDto {
  user: AuthUserSummary;
  profile: UserProfile | null;
  accessToken?: string;
}

export interface ForgotPasswordRequestDto {
  email: string;
}

export interface ResetPasswordRequestDto {
  password: string;
  confirmPassword: string;
}

export interface ResendVerificationRequestDto {
  email: string;
}

export interface UsernameAvailabilityDto {
  username: string;
  available: boolean;
  reason?: string;
}

export interface UpdateProfileRequestDto {
  username?: string;
  displayName?: string;
  bio?: string;
  preferredLocale?: Locale;
  discoverableByUsername?: boolean;
  avatarVisibility?: PrivacyVisibility;
  bioVisibility?: PrivacyVisibility;
  birthDate?: string | null;
  birthDateShowYear?: boolean;
  showBioInProfile?: boolean;
  birthDateVisibility?: PrivacyVisibility;
  lastSeenVisibility?: PrivacyVisibility;
  onlineVisibility?: PrivacyVisibility;
  searchVisibility?: PrivacyVisibility;
  firstMessageVisibility?: PrivacyVisibility;
  groupInviteVisibility?: PrivacyVisibility;
  sharedGroupsVisibility?: PrivacyVisibility;
  profilePostsVisibility?: PrivacyVisibility;
  callVisibility?: PrivacyVisibility;
  profileTheme?: ProfileThemeSettings;
}

export interface CreateDirectConversationDto {
  targetUserId: string;
}

export interface SendMessageDto {
  body: string;
  clientNonce?: string;
}

export interface AddContactDto {
  contactUserId: string;
}
