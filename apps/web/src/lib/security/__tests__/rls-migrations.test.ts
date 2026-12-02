import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

function collectSqlFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(dir, entry.name)

    if (entry.isDirectory()) {
      return collectSqlFiles(fullPath)
    }

    return entry.isFile() && entry.name.endsWith('.sql') ? [fullPath] : []
  })
}

const identifier = '(?:"[a-z_][\\w$]*"|[a-z_][\\w$]*)'
const tableName = '(?:(' + identifier + ')\\s*\\.\\s*)?(' + identifier + ')(?![\\w$".]|\\s*\\.)'
const createTable = new RegExp('\\bcreate\\s+table\\s+(?:if\\s+not\\s+exists\\s+)?' + tableName, 'gi')
const enableRls = new RegExp(
  '\\balter\\s+table\\s+(?:if\\s+exists\\s+)?(?:only\\s+)?' + tableName + '\\s+enable\\s+row\\s+level\\s+security\\b',
  'gi',
)

function normalizeIdentifier(name: string): string {
  return name.startsWith('"') ? name.slice(1, -1) : name.toLowerCase()
}

function publicTables(source: string, pattern: RegExp): string[] {
  return Array.from(source.matchAll(pattern)).flatMap(([, schema, table]) =>
    !schema || normalizeIdentifier(schema) === 'public' ? [normalizeIdentifier(table)] : [],
  )
}

function loopProtectedTables(source: string): string[] {
  // Solo se acepta el patrón de las migraciones live: un bloque DO con una lista
  // literal y la activación de RLS como primera instrucción incondicional.
  const loop = /\bdo\s+\$\$\s+declare\s+([a-z_]\w*)\s+text\s*;\s*begin\s+foreach\s+\1\s+in\s+array\s+array\s*\[\s*((?:'[a-z_]\w*'\s*,\s*)*'[a-z_]\w*')\s*\]\s+loop\s+execute\s+format\(\s*'alter\s+table\s+public\.%I\s+enable\s+row\s+level\s+security'\s*,\s*\1\s*\)\s*;/gi
  return Array.from(source.matchAll(loop)).flatMap(([, , names]) =>
    Array.from(names.matchAll(/'([^']+)'/g), ([, name]) => name),
  )
}

function inspectMigrationRls(sql: string) {
  const source = sql.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--.*$/gm, '')
  const createdTables = new Set(publicTables(source, createTable))
  const enabledTables = new Set([...publicTables(source, enableRls), ...loopProtectedTables(source)])

  return {
    checkedTables: createdTables.size,
    missingRls: [...createdTables].filter(table => !enabledTables.has(table)).sort(),
  }
}

describe('RLS en migraciones de Supabase', () => {
  it('exige habilitar RLS en todas las tablas públicas creadas por las migraciones', () => {
    const migrationsDir = path.resolve(process.cwd(), '../../supabase/migrations')
    const sources = collectSqlFiles(migrationsDir).map(filePath => fs.readFileSync(filePath, 'utf8'))

    const result = inspectMigrationRls(sources.join('\n'))
    expect(result.checkedTables).toBeGreaterThan(0)
    expect(result.missingRls).toEqual([])
  })

  it('reconoce RLS directo y un bucle explícito sin excluir tablas públicas sin RLS', () => {
    const result = inspectMigrationRls([
      'CREATE TABLE "public"."directa" (id int);',
      'CREATE TABLE public.id_en_bucle (id int);',
      'CREATE TABLE public.sin_rls (id int);',
      'CREATE TABLE private.contador (id int);',
      '-- ALTER TABLE public.sin_rls ENABLE ROW LEVEL SECURITY;',
      'ALTER TABLE "public"."directa" ENABLE ROW LEVEL SECURITY;',
      'ALTER TABLE private.sin_rls ENABLE ROW LEVEL SECURITY;',
      "DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['id_en_bucle'] LOOP",
      "EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);",
      'END LOOP; END $$;',
    ].join('\n'))
    expect(result).toEqual({ checkedTables: 3, missingRls: ['sin_rls'] })
  })

  it('reporta tablas si la activación dinámica es condicional o usa otro identificador', () => {
    const result = inspectMigrationRls([
      'CREATE TABLE public.condicional (id int);',
      'CREATE TABLE public.identificador_distinto (id int);',
      "DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['condicional'] LOOP",
      "IF false THEN EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t); END IF;",
      'END LOOP; END $$;',
      "DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['identificador_distinto'] LOOP",
      "EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', otro_id);",
      'END LOOP; END $$;',
    ].join('\n'))
    expect(result.missingRls).toEqual(['condicional', 'identificador_distinto'])
  })
})
