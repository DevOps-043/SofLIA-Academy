import { RecoveryPage, type RecoveryPageProps } from '../RecoveryPage';

export const metadata = {
  title: 'Recuperar contraseña | SofLIA Academy',
  description: 'Solicita un enlace para restablecer tu contraseña',
};

export default function ForgotPasswordPage({ searchParams }: RecoveryPageProps) {
  return <RecoveryPage mode="forgot" searchParams={searchParams} />;
}
