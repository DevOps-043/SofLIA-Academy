import { ForgotPasswordForm } from "@/features/auth/components/ForgotPasswordForm";
import { ResetPasswordForm } from "@/features/auth/components/ResetPasswordForm";
import { OrganizationAuthLayout } from "@/features/auth/components/OrganizationAuth/OrganizationAuthLayout";
import { recoverySlug } from "@/features/auth/recovery-links";
import { getPublicAuthOrganizationBySlug } from "@/features/auth/services/organization.service";
import { canUseCustomLogin } from "@/lib/organization-auth";
import { AuthShell } from "./AuthShell";

export interface RecoveryPageProps {
  searchParams: Promise<{ org?: string | string[] }>;
}

export async function RecoveryPage({
  mode,
  searchParams,
}: RecoveryPageProps & { mode: "forgot" | "reset" }) {
  const Form = mode === "forgot" ? ForgotPasswordForm : ResetPasswordForm;
  const slug = recoverySlug((await searchParams).org);
  const org = slug ? await getPublicAuthOrganizationBySlug(slug) : null;
  if (
    !org ||
    org.slug?.toLowerCase() !== slug?.toLowerCase() ||
    !canUseCustomLogin(org)
  ) {
    return (
      <AuthShell>
        <Form />
      </AuthShell>
    );
  }

  return (
    <OrganizationAuthLayout
      organization={{
        id: org.id,
        slug: org.slug,
        name: org.name,
        logo_url: org.brand_logo_url || org.logo_url,
        brand_favicon_url: org.brand_favicon_url,
        brand_color_primary: org.brand_color_primary,
        brand_color_secondary: org.brand_color_secondary,
        brand_font_family: org.brand_font_family,
        login_styles: {
          ...(org.brand_color_accent && {
            accent_color: org.brand_color_accent,
          }),
          ...org.login_styles,
        },
      }}
    >
      <Form organizationSlug={slug} />
    </OrganizationAuthLayout>
  );
}
