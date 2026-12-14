/**
 * Utilidades de texto puras para las métricas de sesión: agrupar preguntas, extraer
 * términos frecuentes y retirar datos de contacto antes de mostrar texto anónimo.
 */

const STOPWORDS = new Set(`
a al algo algun alguna algunas alguno algunos ante antes aqui asi aun aunque bien cada como con contra cual cuales cuando
de del desde donde dos el ella ellas ellos en entre era es esa esas ese eso esos esta estaba estan estar este esto estos
fue gracias ha hay hacer hola la las le les lo los mas me mi mis mucho muy nada ni no nos nosotros o otra otro otros para pero
poco por porque puede pueden puedo que quien se sea ser si sin sobre solo son su sus tambien tan te tengo tiene tienen
todo todos tu tus un una uno unos usted ustedes va vamos y ya yo
about after also and are can could does for from have how into its just like more not now only other our please
should than that the their them then there these they this those was what when where which while who why will with would you your
ao as com da das do dos ela ele eles em essa esse esta este eu isso mais mas muito na nas nao no nos num numa os ou
pela pelo pode por porque pra quando qual sao sem ser seu sua tem uma voce
soflia sofia profe profesor profesora instructor instructora pregunta duda dudas favor entonces ejemplo
`.split(/\s+/).filter(Boolean));

/** Minúsculas sin acentos ni signos; útil para comparar y agrupar. */
export function foldText(value: string): string {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}

export function clipText(value: string, max: number): string {
  const trimmed = value.replace(/\s+/g, ' ').trim();
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max - 1).trimEnd()}…`;
}

/** Retira correos, teléfonos, enlaces y menciones a personas del texto que verá el instructor. */
export function redactPersonalData(value: string): string {
  return value
    .replace(/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu, '[correo]')
    .replace(/https?:\/\/\S+|www\.\S+/giu, '[enlace]')
    .replace(/(?<![\p{L}\p{N}])@(?!sofl[ií]a\b)[\p{L}\p{N}_.-]{2,}/giu, '@…')
    .replace(/\+?\d[\d\s().-]{6,}\d/g, '[teléfono]');
}

export function isQuestionText(value: string): boolean {
  return /[?¿]/.test(value);
}

type TermCount = { term: string; count: number };

/**
 * Términos más frecuentes contados una vez por texto (frecuencia documental), para que un
 * mensaje repetitivo no domine. Devuelve la forma escrita más habitual de cada término.
 */
export function topTerms(texts: readonly string[], limit: number, minCount = 2): TermCount[] {
  const counts = new Map<string, number>();
  const surfaces = new Map<string, Map<string, number>>();
  for (const text of texts) {
    const seen = new Set<string>();
    for (const raw of text.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
      const key = foldText(raw);
      if (key.length < 4 || STOPWORDS.has(key) || /^\d+$/.test(key) || seen.has(key)) continue;
      seen.add(key);
      counts.set(key, (counts.get(key) ?? 0) + 1);
      const forms = surfaces.get(key) ?? new Map<string, number>();
      forms.set(raw, (forms.get(raw) ?? 0) + 1);
      surfaces.set(key, forms);
    }
  }
  return [...counts.entries()]
    .filter(([, count]) => count >= minCount)
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .slice(0, limit)
    .map(([key, count]) => {
      const forms = [...(surfaces.get(key) ?? new Map<string, number>()).entries()].sort((left, right) => right[1] - left[1]);
      return { term: clipText(forms[0]?.[0] ?? key, 60), count };
    });
}
