// Organization branding is optional and never determines the account to reset.
export function recoverySlug(value: unknown) {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,99}$/i.test(value)
    ? value
    : undefined;
}

export function forgotPasswordPath(slug?: string) {
  return '/auth/forgot-password' + (recoverySlug(slug) ? '?org=' + slug : '');
}

export function resetPasswordPath(value: unknown) {
  const slug = recoverySlug(value);
  return '/auth/reset-password?mode=supabase' + (slug ? '&org=' + slug : '');
}
