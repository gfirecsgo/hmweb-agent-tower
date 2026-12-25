/**
 * HMWEB: fixed employees. Each one is a Hermes profile with a permanent place in the building
 * (config/funcionarios.json, or the file named by $ESCRITORIO_FUNCIONARIOS).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FLOORS, TASK_KINDS, isFloor, type Bilingual, type Employee, type Project, type TaskKind } from '../shared/building.ts';
import type { RosterEntry } from '../shared/engine.ts';
import { DESK_COUNT } from '../shared/protocol.ts';

/** Hermes profile names: lowercase letters, digits, "-" and "_". */
export const PROFILE_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

export type ProjectSeed = Pick<Project, 'name' | 'location'> & Partial<Pick<Project, 'next' | 'decision' | 'role'>>;

export interface Team {
  company?: string;
  /** Without `hired`: only the running service knows which profiles it can reach. */
  employees: Omit<Employee, 'hired'>[];
  projects: ProjectSeed[];
}

/** <repo>/config/funcionarios.json, from server/ and from dist-server/ alike. */
export function employeesPath(): string {
  const env = process.env.ESCRITORIO_FUNCIONARIOS;
  if (env) return path.resolve(env);
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'config', 'funcionarios.json');
}

/** Throws with a readable message when the file is invalid: a typo must not silently drop an employee. */
export function parseTeam(raw: unknown): Team {
  const file = raw as { empresa?: unknown; funcionarios?: unknown; projetos?: unknown } | null;
  if (!file || !Array.isArray(file.funcionarios)) throw new Error('falta a lista "funcionarios"');
  const seen = new Set<string>();
  const perFloor = new Map<string, number>();
  const employees = file.funcionarios.map((item: unknown, i) => {
    const f = (item ?? {}) as Record<string, unknown>;
    if (typeof f.perfil !== 'string' || !PROFILE_RE.test(f.perfil)) throw new Error(`funcionário ${i + 1}: "perfil" inválido`);
    if (seen.has(f.perfil)) throw new Error(`perfil repetido: ${f.perfil}`);
    seen.add(f.perfil);
    const both = (field: string, max: number): Bilingual => {
      const v = f[field] as Partial<Bilingual> | undefined;
      const one = (l: keyof Bilingual) => {
        const s = v?.[l];
        if (typeof s !== 'string' || !s.trim()) throw new Error(`${f.perfil as string}: falta "${field}" em ${l}`);
        return s.trim().slice(0, max);
      };
      return { 'pt-BR': one('pt-BR'), en: one('en') };
    };
    const names = both('nome', 40);
    if (!isFloor(f.andar)) throw new Error(`${f.perfil}: "andar" precisa ser um destes: ${FLOORS.join(', ')}`);
    if (!TASK_KINDS.includes(f.tipo as TaskKind)) throw new Error(`${f.perfil}: "tipo" precisa ser um destes: ${TASK_KINDS.join(', ')}`);
    perFloor.set(f.andar, (perFloor.get(f.andar) ?? 0) + 1);
    if (perFloor.get(f.andar)! > DESK_COUNT) throw new Error(`o andar ${f.andar} tem ${DESK_COUNT} lugares`);
    return {
      profile: f.perfil,
      floor: f.andar,
      kind: f.tipo as TaskKind,
      name: names,
      role: both('cargo', 60),
      mission: both('missao', 200),
      input: both('entrada', 200),
      delivery: both('entrega', 200),
      limit: both('limite', 200),
    };
  });
  const projects = (Array.isArray(file.projetos) ? file.projetos : []).map((p: { nome?: unknown; local?: unknown; proximo?: unknown; decisao?: unknown; papel?: unknown } | null, i) => {
    if (typeof p?.nome !== 'string' || !p.nome.trim()) throw new Error(`projeto ${i + 1}: falta "nome"`);
    const line = (v: unknown) => (typeof v === 'string' ? v : '');
    const role: Project['role'] = p.papel === 'principal' ? 'main' : p.papel === 'empresa' ? 'company' : undefined;
    if (p.papel !== undefined && !role) throw new Error(`projeto ${i + 1}: "papel" precisa ser "principal" ou "empresa"`);
    return { name: p.nome.trim(), location: line(p.local), next: line(p.proximo), decision: line(p.decisao), ...(role ? { role } : {}) };
  });
  return { company: typeof file.empresa === 'string' ? file.empresa.slice(0, 60) : undefined, employees, projects };
}

export function loadTeam(file = employeesPath()): Team {
  if (!fs.existsSync(file)) return { employees: [], projects: [] };
  try {
    return parseTeam(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch (err) {
    throw new Error(`${file}: ${(err as Error).message}`, { cause: err });
  }
}

/** Engine entries for the team, in order. */
export function rosterOf(team: Team, isHired: (profile: string) => boolean): RosterEntry[] {
  return team.employees.map((e) => ({
    provider: 'hermes',
    sessionId: e.profile,
    name: e.name['pt-BR'],
    role: e.role['pt-BR'],
    projectName: team.company,
    floor: e.floor,
    names: e.name,
    roles: e.role,
    hired: isHired(e.profile),
  }));
}
