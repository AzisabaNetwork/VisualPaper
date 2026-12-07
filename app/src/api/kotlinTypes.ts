// Java の型表記（総称型つき）を Kotlin の型表記に変換する。

const MAPPED: Record<string, string> = {
  'java.lang.Object': 'Any',
  'java.lang.String': 'String',
  'java.lang.CharSequence': 'CharSequence',
  'java.lang.Number': 'Number',
  'java.lang.Integer': 'Int',
  'java.lang.Long': 'Long',
  'java.lang.Double': 'Double',
  'java.lang.Float': 'Float',
  'java.lang.Short': 'Short',
  'java.lang.Byte': 'Byte',
  'java.lang.Boolean': 'Boolean',
  'java.lang.Character': 'Char',
  'java.lang.Comparable': 'Comparable',
  'java.lang.Enum': 'Enum',
  'java.lang.Iterable': 'Iterable',
  'java.lang.Throwable': 'Throwable',
  'java.util.Collection': 'MutableCollection',
  'java.util.List': 'MutableList',
  'java.util.Set': 'MutableSet',
  'java.util.Map': 'MutableMap',
  'java.util.Map.Entry': 'MutableMap.MutableEntry',
  'java.util.Iterator': 'MutableIterator',
  int: 'Int', long: 'Long', double: 'Double', float: 'Float', short: 'Short', byte: 'Byte',
  boolean: 'Boolean', char: 'Char', void: 'Unit',
};

const PRIMITIVE_ARRAYS: Record<string, string> = {
  int: 'IntArray', long: 'LongArray', double: 'DoubleArray', float: 'FloatArray', short: 'ShortArray',
  byte: 'ByteArray', boolean: 'BooleanArray', char: 'CharArray',
};

/** 型変数（T, E など）かどうか。 */
function isTypeVar(name: string, typeParams: string[]): boolean {
  return typeParams.includes(name) || /^[A-Z][A-Z0-9]?$/.test(name);
}

/** 総称型の引数部分をトップレベルのカンマで分割する。 */
function splitArgs(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '<') depth++;
    if (ch === '>') depth--;
    if (ch === ',' && depth === 0) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/**
 * Java の型を Kotlin の型に。
 * @param inArg 総称型の引数の中か（型変数・ワイルドカードの表し方が変わる）
 */
export function kotlinType(javaType: string, typeParams: string[] = [], inArg = false): string {
  let t = javaType.trim().replace('...', '[]');
  if (t === '?') return '*';
  if (t.startsWith('? extends ')) return 'out ' + kotlinType(t.slice(10), typeParams, true);
  if (t.startsWith('? super ')) return 'in ' + kotlinType(t.slice(8), typeParams, true);
  if (t.endsWith('[]')) {
    const comp = t.slice(0, -2);
    if (PRIMITIVE_ARRAYS[comp]) return PRIMITIVE_ARRAYS[comp];
    return `Array<${kotlinType(comp, typeParams, true)}>`;
  }
  const lt = t.indexOf('<');
  const base = lt >= 0 ? t.slice(0, lt) : t;
  if (isTypeVar(base, typeParams)) return inArg ? '*' : 'Any?';
  const mapped = MAPPED[base] ?? qualified(base);
  if (lt < 0) return mapped;
  const args = splitArgs(t.slice(lt + 1, t.lastIndexOf('>'))).map((a) => kotlinType(a, typeParams, true));
  return `${mapped}<${args.join(', ')}>`;
}

/** 型名から総称型引数を「*」で埋めた形（キャスト用）。引数の個数はメタデータから。 */
export function starProjected(fqcn: string, typeParamCount: number): string {
  const base = kotlinType(fqcn);
  if (typeParamCount === 0 || base.includes('<')) return base;
  return `${base}<${Array(typeParamCount).fill('*').join(', ')}>`;
}

const KEYWORDS = new Set([
  'as', 'break', 'class', 'continue', 'do', 'else', 'false', 'for', 'fun', 'if', 'in', 'interface', 'is', 'null',
  'object', 'package', 'return', 'super', 'this', 'throw', 'true', 'try', 'typealias', 'typeof', 'val', 'var',
  'when', 'while',
]);

/** Kotlin のキーワードと重なる名前はバッククォートで囲む。 */
export function ident(name: string): string {
  return KEYWORDS.has(name) ? `\`${name}\`` : name;
}

/** 完全修飾名の各部分を必要ならバッククォートで囲む（例: org.bukkit.`object`.Foo）。 */
export function qualified(fqcn: string): string {
  return fqcn.split('.').map(ident).join('.');
}
