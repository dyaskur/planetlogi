/**
 * Printed on the student sign-in page during development only, so production never shows a password.
 * A test in apps/api/cmd/seed checks that the seed creates this account.
 */
export const DEMO_LOGIN = import.meta.env.DEV ? "pilot1 / planet123" : null;
