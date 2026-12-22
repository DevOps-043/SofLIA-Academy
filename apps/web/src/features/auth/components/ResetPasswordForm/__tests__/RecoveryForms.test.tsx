import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { ResetPasswordForm } from "../ResetPasswordForm";
import { ForgotPasswordForm } from "../../ForgotPasswordForm";

const push = vi.fn();
const actions = vi.hoisted(() => ({
  validateResetTokenAction: vi.fn(),
  resetPasswordAction: vi.fn(),
  requestPasswordResetAction: vi.fn(),
}));
vi.mock("../../../actions/reset-password", () => actions);
vi.mock("@/lib/supabase/client", () => ({ createClient: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  useSearchParams: () => new URLSearchParams("token=fixture"),
}));
const translate = (key: string) => key;
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: translate }) }));
vi.mock("../../HumanVerificationField", () => ({
  HumanVerificationField: () => null,
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("renders the email confirmation and prevents a second request", async () => {
  const user = userEvent.setup();
  actions.requestPasswordResetAction.mockResolvedValue({ message: "sent" });
  render(<ForgotPasswordForm />);
  await user.type(screen.getByRole("textbox"), "example@example.com");
  const submit = screen.getByRole("button", {
    name: "auth.forgotPassword.sendLink",
  });
  await user.click(submit);
  expect(await screen.findByText("sent")).toBeInTheDocument();
  expect(submit).toBeDisabled();
  expect(actions.requestPasswordResetAction).toHaveBeenCalledTimes(1);
});

it("keeps the two password fields behind link validation and shows live requirements", async () => {
  const user = userEvent.setup();
  actions.validateResetTokenAction.mockResolvedValue({ valid: true });
  actions.resetPasswordAction.mockResolvedValue({ error: "retry" });
  render(<ResetPasswordForm />);
  const first = await screen.findByLabelText(
    "auth.resetPassword.newPasswordLabel",
  );
  const confirm = screen.getByLabelText(
    "auth.resetPassword.confirmPasswordLabel",
  );
  const symbol = screen.getByText("auth.resetPassword.requirements.special");
  const length = screen.getByText("auth.resetPassword.requirements.minChars");
  await user.type(first, "Example1234");
  expect(length.parentElement).toHaveAttribute("data-met", "false");
  expect(symbol.parentElement).toHaveAttribute("data-met", "false");
  await user.type(first, "!");
  expect(length.parentElement).toHaveAttribute("data-met", "true");
  expect(symbol.parentElement).toHaveAttribute("data-met", "true");
  await user.type(confirm, "Example1234!");
  await user.click(
    screen.getByRole("button", { name: "auth.resetPassword.update" }),
  );
  expect(await screen.findByText("retry")).toBeInTheDocument();
  expect(actions.resetPasswordAction.mock.calls[0][0].get("token")).toBe(
    "fixture",
  );
});

it("keeps organization branding in the recovery request and login link", async () => {
  const user = userEvent.setup();
  actions.requestPasswordResetAction.mockResolvedValue({ message: "sent" });
  render(<ForgotPasswordForm organizationSlug="demo-org" />);
  expect(screen.getByRole("link")).toHaveAttribute("href", "/auth/demo-org");
  await user.type(screen.getByRole("textbox"), "example@example.com");
  await user.click(
    screen.getByRole("button", { name: "auth.forgotPassword.sendLink" }),
  );
  expect(await screen.findByText("sent")).toBeInTheDocument();
  expect(
    actions.requestPasswordResetAction.mock.calls[0][0].get("organizationSlug"),
  ).toBe("demo-org");
});

it("keeps the organization when requesting a replacement for an expired link", async () => {
  actions.validateResetTokenAction.mockResolvedValue({ valid: false });
  render(<ResetPasswordForm organizationSlug="demo-org" />);
  await userEvent.click(
    await screen.findByRole("button", {
      name: "auth.resetPassword.requestNewLink",
    }),
  );
  expect(push).toHaveBeenCalledWith("/auth/forgot-password?org=demo-org");
});
