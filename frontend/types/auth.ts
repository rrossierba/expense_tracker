import type { components } from "./generated";

export type User = components["schemas"]["UserResponse"];
export type LoginCredentials = components["schemas"]["UserLogin"];
/** Body of `POST /auth/register`; currency, time zone and language default on the server. */
export type RegisterPayload = Omit<
  components["schemas"]["UserCreate"],
  "base_currency" | "timezone" | "language"
> &
  Partial<
    Pick<components["schemas"]["UserCreate"], "base_currency" | "timezone" | "language">
  >;
export type UserUpdatePayload = components["schemas"]["UserUpdate"];
export type TwoFactorChallenge = components["schemas"]["TwoFactorChallengeResponse"];
export type TwoFactorStatus = components["schemas"]["TwoFactorStatusResponse"];
export type TwoFactorSetup = components["schemas"]["TwoFactorSetupResponse"];
export type RecoveryCodes = components["schemas"]["RecoveryCodesResponse"];
export type AccountDeletionPayload = components["schemas"]["AccountDeletion"];
export type PasswordChangePayload = components["schemas"]["PasswordChange"];
