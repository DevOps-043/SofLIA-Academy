import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useThemeStore } from '@/core/stores/themeStore';
import common from '../../../../../../public/locales/es/common.json';
import home from '../../../../../../public/locales/es/home.json';
import { AuthTabProvider, useAuthTab } from '../../AuthTabs/AuthTabContext';
import { RegisterForm } from '../RegisterForm';

const { registerActionMock } = vi.hoisted(() => {
  vi.stubGlobal('localStorage', {
    getItem: () => null,
    setItem: vi.fn(),
    removeItem: vi.fn(),
  });
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: vi.fn(),
  });
  return { registerActionMock: vi.fn() };
});

vi.mock('../../../actions/register', () => ({
  registerAction: registerActionMock,
}));

vi.mock('../RegisterFooter', () => ({ RegisterFooter: () => null }));

function AuthContent() {
  const { activeTab } = useAuthTab();
  return activeTab === 'register' ? <RegisterForm /> : <h1>Iniciar sesión</h1>;
}

describe('public registration', () => {
  beforeEach(async () => {
    const i18n = createInstance();
    await i18n.init({
      lng: 'es',
      resources: { es: { common, home } },
      interpolation: { escapeValue: false },
    });
    render(
      <I18nextProvider i18n={i18n}>
        <AuthTabProvider initialTab="register">
          <AuthContent />
        </AuthTabProvider>
      </I18nextProvider>,
    );
  });

  afterEach(() => {
    cleanup();
    useThemeStore.getState().setTheme('system');
    registerActionMock.mockReset();
  });

  it('selects and clears a birthday without a native date input', async () => {
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: common.demographics.dateOfBirth }));
    const day = new Date(new Date().getFullYear() - 25, new Date().getMonth(), 12);
    const name = new Intl.DateTimeFormat('es', { dateStyle: 'long' }).format(day);
    await user.click(screen.getByRole('button', { name }));
    const input = document.getElementById('dateOfBirth');
    expect(input).toHaveValue([day.getFullYear(), String(day.getMonth()+1).padStart(2,'0'), '12'].join('-'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await user.click(screen.getByRole('button', { name: common.datePicker.clear }));
    expect(input).toHaveValue('');
  });

  it('keeps the selected gender and entered values when switching themes', async () => {
    const user = userEvent.setup();
    const firstName = screen.getByLabelText(common.auth.register.firstNameLabel);
    await user.type(firstName, 'Ada');

    const gender = screen.getByRole('combobox', { name: common.demographics.gender.label });
    gender.focus();
    await user.keyboard('{ArrowDown}');
    screen.getByRole('option', { name: common.demographics.gender.options.female }).focus();
    await user.keyboard('{Enter}');
    expect(gender).toHaveTextContent(common.demographics.gender.options.female);

    await user.click(screen.getByRole('button', { name: home.nav.switchToDark }));
    expect(document.documentElement).toHaveClass('dark');
    await user.click(screen.getByRole('button', { name: home.nav.switchToLight }));
    expect(document.documentElement).toHaveClass('light');
    expect(gender).toHaveTextContent(common.demographics.gender.options.female);
    expect(firstName).toHaveValue('Ada');
  });

  it('shows validation and service errors, preserves values on retry, and waits for the user to continue', async () => {
    const user = userEvent.setup();
    const submit = screen.getByRole('button', { name: common.auth.register.create });
    await user.type(screen.getByLabelText(common.auth.register.firstNameLabel), 'Ada');
    await user.type(screen.getByLabelText(common.auth.register.lastNameLabel), 'Lovelace');
    await user.type(screen.getByLabelText(common.auth.register.usernameLabel), 'adalovelace');
    const email = 'learner@example.test';
    await user.type(screen.getByLabelText(common.auth.register.emailLabel), email);
    await user.type(screen.getByLabelText(common.auth.register.confirmEmailLabel), email);
    await user.type(screen.getByPlaceholderText(common.auth.register.phonePlaceholder), '5512345678');
    const password = screen.getByLabelText(common.auth.register.passwordLabel, { exact: true });
    const confirmation = screen.getByLabelText(common.auth.register.confirmPasswordLabel);
    await user.type(password, 'CedarFog2026 ');
    await user.type(confirmation, 'CedarFog2026 ');
    await user.click(screen.getByRole('checkbox'));
    await user.click(submit);

    expect(await screen.findByText(common.auth.register.validation.passwordSpecial)).toBeVisible();
    expect(registerActionMock).not.toHaveBeenCalled();
    await user.clear(password);
    await user.clear(confirmation);
    await user.type(password, 'CedarFog2026#');
    await user.type(confirmation, 'CedarFog2026#');

    let finishRequest!: (result: { error: string }) => void;
    registerActionMock.mockReturnValueOnce(new Promise((resolve) => {
      finishRequest = resolve;
    }));
    await user.click(submit);
    expect(await screen.findByRole('button', { name: common.auth.register.creating })).toBeDisabled();
    const serviceError = 'No se pudo enviar el correo de verificación.';
    finishRequest({ error: serviceError });
    expect(await screen.findByRole('alert')).toHaveTextContent(serviceError);
    expect(screen.getByLabelText(common.auth.register.emailLabel)).toHaveValue(email);

    registerActionMock.mockResolvedValueOnce({ success: true });
    await user.click(submit);
    expect(await screen.findByRole('status')).toHaveTextContent(email);
    expect(screen.getByRole('heading', { name: common.auth.register.confirmationTitle })).toHaveFocus();
    expect(registerActionMock).toHaveBeenCalledTimes(2);
    expect(registerActionMock.mock.lastCall?.[0].get('email')).toBe(email);
    await user.click(screen.getByRole('button', { name: common.auth.register.goToLogin }));
    expect(screen.getByRole('heading', { name: 'Iniciar sesión' })).toBeVisible();
  });
});
