// API メタデータ（tools/api-extractor が作る <version>.json.gz）の読み込みと検索。

import { M } from '../i18n/messages';

export interface MemberData {
  n: string;            // 名前（コンストラクタは <init>）
  t?: string;           // 戻り値 / フィールドの型（Java の総称型表記）
  p?: [string, string][]; // 引数 [名前, 型]
  tp?: string[];        // メソッドの型パラメータ
  s?: 1;                // static
  e?: 1;                // enum 定数
  dep?: 1;              // 非推奨
  x?: 1;                // 検査例外を投げる（Java では try で包む必要がある）
  doc?: string;         // javadoc の要約（英語）
}

export interface ClassData {
  k: 'c' | 'i' | 'e' | 'r' | 'a';
  o: string;
  abs?: 1;
  dep?: 1;
  ev?: 1;
  cancel?: 1;
  doc?: string;
  tp?: string[];
  sup?: string[];
  m?: MemberData[];
  f?: MemberData[];
  c?: MemberData[];
}

export interface ApiVersion {
  label: string;
  paperVersion: string;
  javaVersion: number;
}

export interface MethodRef {
  owner: string;   // 宣言しているクラス
  member: MemberData;
  key: string;     // name(erased,erased)
}

const PRIMITIVE_BOX: Record<string, string> = {
  int: 'java.lang.Integer', long: 'java.lang.Long', double: 'java.lang.Double', float: 'java.lang.Float',
  short: 'java.lang.Short', byte: 'java.lang.Byte', boolean: 'java.lang.Boolean', char: 'java.lang.Character',
};

export const NUMBER_TYPES = new Set([
  'int', 'long', 'double', 'float', 'short', 'byte',
  'java.lang.Integer', 'java.lang.Long', 'java.lang.Double', 'java.lang.Float', 'java.lang.Short',
  'java.lang.Byte', 'java.lang.Number',
]);

/** 総称型の引数を取り除いた型名。可変長引数・配列は [] に揃える。 */
export function erase(type: string, typeParams: string[] = []): string {
  let t = type.replace('...', '[]');
  let dims = '';
  while (t.endsWith('[]')) {
    dims += '[]';
    t = t.slice(0, -2);
  }
  const i = t.indexOf('<');
  if (i >= 0) t = t.slice(0, i);
  if (t.startsWith('? extends ')) t = t.slice(10);
  if (t === '?' || t.startsWith('? super ') || typeParams.includes(t) || /^[A-Z][A-Z0-9]?$/.test(t)) {
    t = 'java.lang.Object';
  }
  return t + dims;
}

export function boxed(type: string): string {
  return PRIMITIVE_BOX[type] ?? type;
}

export function simpleName(fqcn: string): string {
  const e = erase(fqcn);
  return e.slice(e.lastIndexOf('.') + 1);
}

export class ApiRegistry {
  readonly classes: Record<string, ClassData>;
  private ancestorCache = new Map<string, string[]>();
  private methodCache = new Map<string, MethodRef[]>();

  constructor(readonly version: ApiVersion, classes: Record<string, ClassData>) {
    this.classes = classes;
  }

  static async listVersions(): Promise<ApiVersion[]> {
    const res = await fetch('/api/index.json');
    return res.json();
  }

  static async load(version: ApiVersion): Promise<ApiRegistry> {
    const res = await fetch(`/api/${version.label}.json.gz`);
    if (!res.ok || !res.body) throw new Error(M.api.cannotRead(version.label));
    let text: string;
    const buf = new Uint8Array(await res.arrayBuffer());
    // サーバーが既に展開して返す場合もあるので gzip の先頭バイトを見る
    if (buf[0] === 0x1f && buf[1] === 0x8b) {
      const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
      text = await new Response(stream).text();
    } else {
      text = new TextDecoder().decode(buf);
    }
    const data = JSON.parse(text);
    return new ApiRegistry(version, data.classes);
  }

  get(name: string): ClassData | undefined {
    return this.classes[erase(name)];
  }

  /** 自分自身を含む全ての親型（erase 済み）。プリミティブは箱型として扱う。 */
  ancestors(type: string): string[] {
    const start = boxed(erase(type));
    const cached = this.ancestorCache.get(start);
    if (cached) return cached;
    const out: string[] = [];
    const seen = new Set<string>();
    const queue = [start];
    while (queue.length) {
      const t = queue.shift()!;
      if (seen.has(t)) continue;
      seen.add(t);
      out.push(t);
      const c = this.classes[t];
      for (const s of c?.sup ?? []) queue.push(erase(s));
    }
    if (!seen.has('java.lang.Object') && !start.endsWith('[]')) out.push('java.lang.Object');
    this.ancestorCache.set(start, out);
    return out;
  }

  isAssignable(from: string, to: string): boolean {
    const target = boxed(erase(to));
    if (target === 'java.lang.Object') return true;
    return this.ancestors(from).includes(target);
  }

  /** インスタンスメソッド（継承分を含む、同じシグネチャは子クラス優先）。 */
  instanceMethods(type: string): MethodRef[] {
    const key = erase(type);
    const cached = this.methodCache.get(key);
    if (cached) return cached;
    const out: MethodRef[] = [];
    const seen = new Set<string>();
    for (const owner of this.ancestors(key)) {
      for (const m of this.classes[owner]?.m ?? []) {
        if (m.s) continue;
        const k = methodKey(m);
        if (seen.has(k)) continue;
        seen.add(k);
        out.push({ owner, member: m, key: k });
      }
    }
    this.methodCache.set(key, out);
    return out;
  }

  staticMethods(type: string): MethodRef[] {
    return (this.classes[erase(type)]?.m ?? [])
      .filter((m) => m.s)
      .map((m) => ({ owner: erase(type), member: m, key: methodKey(m) }));
  }

  constructors(type: string): MethodRef[] {
    return (this.classes[erase(type)]?.c ?? []).map((m) => ({ owner: erase(type), member: m, key: methodKey(m) }));
  }

  staticFields(type: string): MemberData[] {
    return (this.classes[erase(type)]?.f ?? []).filter((f) => f.s);
  }

  findMethod(type: string, key: string, kind: 'instance' | 'static' | 'ctor'): MethodRef | undefined {
    const list = kind === 'instance' ? this.instanceMethods(type) : kind === 'static' ? this.staticMethods(type) : this.constructors(type);
    return list.find((m) => m.key === key);
  }

  events(): string[] {
    return Object.keys(this.classes).filter((n) => this.classes[n].ev).sort((a, b) => simpleName(a).localeCompare(simpleName(b)));
  }

  /** クラス選択用：公開されている型すべて（アノテーションを除く）。 */
  allTypes(): string[] {
    return Object.keys(this.classes).filter((n) => this.classes[n].k !== 'a');
  }
}

export function methodKey(m: MemberData): string {
  const params = (m.p ?? []).map(([, t]) => erase(t, m.tp));
  return `${m.n}(${params.join(',')})`;
}

/** Blockly の接続チェック用の型名。Object や型変数は「何でも」= null。 */
export function inputCheck(type: string | undefined, typeParams: string[] = []): string[] | null {
  if (!type) return null;
  const e = boxed(erase(type, typeParams));
  if (e === 'java.lang.Object') return null;
  if (NUMBER_TYPES.has(e)) return ['java.lang.Number'];
  return [e];
}
