export type LoginPortalMode = "all" | "student" | "parent" | "teacher";

type LoginTextKey =
  | "title"
  | "subtitle"
  | "loginIdLabel"
  | "loginIdPlaceholder"
  | "submit"
  | "signingIn"
  | "forgotPassword"
  | "resetParentPasswordLink"
  | "errorInvalidCredentials"
  | "errorGeneric"
  | "sessionExpiredBody"
  | "sessionExpiredCurrentAccount";

/** Text keys of a sign-in form: the site's own text if it has one, else the text all sites share. */
export function loginTextKeys(mode: LoginPortalMode, key: LoginTextKey): string[] {
  return mode === "all" ? [`auth:${key}`] : [`auth:login.${mode}.${key}`, `auth:${key}`];
}
