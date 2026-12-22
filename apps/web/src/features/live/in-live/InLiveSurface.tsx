"use client";

import { createContext, useContext, type CSSProperties, type ReactNode } from "react";
import { useOptionalOrganizationStylesContext } from "@/features/business-panel/contexts/OrganizationStylesContext";
import { useBusinessPanelTheme, type BusinessPanelThemeTokens } from "@/features/business-panel/hooks/useBusinessPanelTheme";
import type { PremiumControlPalette } from "@/shared/components/premium-form-controls";
import { cn } from "@/shared/utils/cn";
import styles from "./InLive.module.css";

/** Tokens de color de In Live; mismos nombres que el catálogo de cursos (`--content-*`). */
export interface InLiveTokens {
  primary: string;
  accent: string;
  action: string;
  border: string;
  card: string;
  danger: string;
  divider: string;
  input: string;
  muted: string;
  onAction: string;
  subtext: string;
  success: string;
  text: string;
  warning: string;
  hero: string;
  heroBorder: string;
}

/** Fuera de OrganizationStylesProvider (pruebas, vistas aisladas): paleta del design system. */
const DESIGN_SYSTEM_TOKENS: InLiveTokens = {
  primary: "var(--color-primary)",
  accent: "var(--color-accent)",
  action: "var(--color-primary)",
  border: "color-mix(in srgb, var(--color-contrast) 9%, transparent)",
  card: "var(--color-surface)",
  danger: "var(--color-error)",
  divider: "color-mix(in srgb, var(--color-contrast) 10%, transparent)",
  input: "color-mix(in srgb, var(--color-contrast) 4%, transparent)",
  muted: "color-mix(in srgb, var(--color-contrast) 50%, transparent)",
  onAction: "var(--color-bg-light)",
  subtext: "var(--color-muted)",
  success: "var(--color-success)",
  text: "var(--color-contrast)",
  warning: "var(--color-warning)",
  hero: "linear-gradient(135deg, var(--color-primary) 0%, color-mix(in srgb, var(--color-primary) 80%, var(--color-black)) 55%, color-mix(in srgb, var(--color-accent) 30%, var(--color-primary)) 100%)",
  heroBorder: "color-mix(in srgb, var(--color-accent) 18%, transparent)",
};

const InLiveTokensContext = createContext<InLiveTokens>(DESIGN_SYSTEM_TOKENS);

export function useInLiveTokens(): InLiveTokens {
  return useContext(InLiveTokensContext);
}

/** Paleta para PremiumSelect: su menú vive en un portal y necesita valores ya resueltos. */
export function useInLiveControlPalette(): PremiumControlPalette {
  const tokens = useInLiveTokens();
  return {
    accentColor: tokens.accent,
    borderColor: tokens.border,
    inputBg: tokens.input,
    menuBg: tokens.card,
    mutedText: tokens.subtext,
    onPrimaryColor: tokens.onAction,
    primaryColor: tokens.action,
    surfaceColor: tokens.card,
    textColor: tokens.text,
  };
}

function tokensFromTheme(theme: BusinessPanelThemeTokens): InLiveTokens {
  return {
    primary: theme.primaryColor,
    accent: theme.accentColor,
    action: theme.actionColor,
    border: theme.borderColor,
    card: theme.cardBg,
    danger: theme.dangerColor,
    divider: theme.dividerColor,
    input: theme.inputBg,
    muted: theme.mutedTextColor,
    onAction: theme.onActionColor,
    subtext: theme.subtextColor,
    success: theme.successColor,
    text: theme.textColor,
    warning: theme.warningColor,
    hero: theme.heroBackground,
    heroBorder: theme.heroBorderColor,
  };
}

type SurfaceVariables = CSSProperties & Record<`--content-${string}`, string>;

function surfaceVariables(tokens: InLiveTokens): SurfaceVariables {
  return {
    "--content-primary": tokens.primary,
    "--content-accent": tokens.accent,
    "--content-action": tokens.action,
    "--content-border": tokens.border,
    "--content-card": tokens.card,
    "--content-danger": tokens.danger,
    "--content-divider": tokens.divider,
    "--content-input": tokens.input,
    "--content-muted": tokens.muted,
    "--content-on-action": tokens.onAction,
    "--content-subtext": tokens.subtext,
    "--content-success": tokens.success,
    "--content-text": tokens.text,
    "--content-warning": tokens.warning,
    "--content-hero": tokens.hero,
    "--content-hero-border": tokens.heroBorder,
  };
}

interface InLiveSurfaceProps {
  children: ReactNode;
  className?: string;
}

function Surface({ tokens, children, className }: InLiveSurfaceProps & { tokens: InLiveTokens }) {
  return (
    <InLiveTokensContext.Provider value={tokens}>
      <div className={cn(styles.surface, className)} style={surfaceVariables(tokens)}>{children}</div>
    </InLiveTokensContext.Provider>
  );
}

function OrganizationSurface(props: InLiveSurfaceProps) {
  const theme = useBusinessPanelTheme();
  return <Surface {...props} tokens={tokensFromTheme(theme)} />;
}

/** Aplica la marca de la organización (vía useBusinessPanelTheme) o la paleta por defecto. */
export function InLiveSurface(props: InLiveSurfaceProps) {
  const organization = useOptionalOrganizationStylesContext();
  return organization ? <OrganizationSurface {...props} /> : <Surface {...props} tokens={DESIGN_SYSTEM_TOKENS} />;
}
