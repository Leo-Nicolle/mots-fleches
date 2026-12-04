// Maps a failed auth request to an `alert.*` i18n key. A 429 from the API rate
// limiter used to be shown as "wrong password", which made users retry and
// stay locked out.
export function authErrorId(e: unknown, fallback: string): string {
  const status = (e as { response?: { status?: number } })?.response?.status;
  if (status === undefined) return "serverUnreachable";
  if (status === 429) return "tooManyAttempts";
  return fallback;
}
