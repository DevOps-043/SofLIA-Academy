import { expect, it, vi } from "vitest";
import { RecoveryPage } from "../RecoveryPage";
import { resetPasswordPath } from "@/features/auth/recovery-links";

const lookup = vi.hoisted(() => vi.fn());
vi.mock("@/features/auth/services/organization.service", () => ({
  getPublicAuthOrganizationBySlug: lookup,
}));
vi.mock("../AuthShell", () => ({ AuthShell: () => null }));
vi.mock(
  "@/features/auth/components/OrganizationAuth/OrganizationAuthLayout",
  () => ({
    OrganizationAuthLayout: () => null,
  }),
);
vi.mock("@/features/auth/components/ForgotPasswordForm", () => ({
  ForgotPasswordForm: () => null,
}));
vi.mock("@/features/auth/components/ResetPasswordForm", () => ({
  ResetPasswordForm: () => null,
}));

it.each(["forgot", "reset"] as const)(
  "uses public login branding for %s",
  async (mode) => {
    lookup.mockResolvedValueOnce({
      id: "example",
      slug: "demo",
      name: "Demo",
      is_active: true,
      logo_url: "/default.svg",
      brand_logo_url: "/custom.svg",
      brand_color_primary: "var(--color-primary)",
      brand_color_secondary: "var(--color-secondary)",
      login_styles: { accent_color: "var(--color-accent)" },
    });
    const page = await RecoveryPage({
      mode,
      searchParams: Promise.resolve({ org: "demo" }),
    });
    expect(page.props.organization).toMatchObject({
      logo_url: "/custom.svg",
      brand_color_primary: "var(--color-primary)",
      brand_color_secondary: "var(--color-secondary)",
      login_styles: { accent_color: "var(--color-accent)" },
    });
    expect(page.props.children.props.organizationSlug).toBe("demo");
  },
);

it("falls back to regular recovery for inactive organizations", async () => {
  lookup.mockResolvedValueOnce({ slug: "demo", is_active: false });
  const page = await RecoveryPage({
    mode: "reset",
    searchParams: Promise.resolve({ org: "demo" }),
  });
  expect(page.props.organization).toBeUndefined();
  expect(page.props.children.props.organizationSlug).toBeUndefined();
});

it("only adds the organization identifier to the fixed Supabase return path", () => {
  expect(resetPasswordPath("demo-org")).toBe(
    "/auth/reset-password?mode=supabase&org=demo-org",
  );
  expect(resetPasswordPath(undefined)).toBe(
    "/auth/reset-password?mode=supabase",
  );
  expect(resetPasswordPath("bad&org=other")).toBe(
    "/auth/reset-password?mode=supabase",
  );
});
