import { z } from 'zod';

import { hasDangerousPattern, isCommonPassword } from './checks';
import { PASSWORD_REQUIREMENTS } from './types';

const defaultMessages = {
  min: `La contraseña debe tener al menos ${PASSWORD_REQUIREMENTS.minLength} caracteres`,
  max: `La contraseña no puede exceder ${PASSWORD_REQUIREMENTS.maxLength} caracteres`,
  lowercase: 'La contraseña debe contener al menos una letra minúscula',
  uppercase: 'La contraseña debe contener al menos una letra mayúscula',
  number: 'La contraseña debe contener al menos un número',
  special: 'La contraseña debe contener al menos un carácter especial',
  common: 'Esta contraseña es muy común. Por favor elige otra más segura',
  pattern: 'La contraseña contiene un patrón inseguro (caracteres repetidos o secuencias)',
};

export function createPasswordSchema(messages = defaultMessages) {
  return z
    .string()
    .min(PASSWORD_REQUIREMENTS.minLength, messages.min)
    .max(PASSWORD_REQUIREMENTS.maxLength, messages.max)
    .regex(/[a-z]/, messages.lowercase)
    .regex(/[A-Z]/, messages.uppercase)
    .regex(/[0-9]/, messages.number)
    .regex(/[!@#$%^&*()_+\-=\[\]{}|;:,.<>?]/, messages.special)
    .refine((password) => !isCommonPassword(password), messages.common)
    .refine((password) => !hasDangerousPattern(password), messages.pattern);
}

export const passwordSchema = createPasswordSchema();

export const passwordConfirmationSchema = z
  .object({
    password: passwordSchema,
    passwordConfirmation: z.string(),
  })
  .refine((data) => data.password === data.passwordConfirmation, {
    message: 'Las contraseñas no coinciden',
    path: ['passwordConfirmation'],
  });
