import { RecoveryPage, type RecoveryPageProps } from '../RecoveryPage';

export const metadata = {
  title: 'Restablecer contraseña | SofLIA Academy',
  description: 'Crea una nueva contraseña segura para tu cuenta',
};

export default function ResetPasswordPage({ searchParams }: RecoveryPageProps) {
  return <RecoveryPage mode="reset" searchParams={searchParams} />;
}
