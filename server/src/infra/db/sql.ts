// parts の境界だけがバインド位置。SQL 本文中の ? は演算子や文字列として保持する。
const parts = Symbol("SQLFragment");

export interface SQLFragment {
  readonly [parts]: readonly string[];
  readonly query: string;
  readonly params: readonly unknown[];
}

function make(chunks: string[], params: unknown[]): SQLFragment {
  return { [parts]: chunks, query: chunks.join("?"), params };
}

function append(chunks: string[], params: unknown[], fragment: SQLFragment) {
  const nested = fragment[parts];
  chunks[chunks.length - 1] += nested[0];
  for (const chunk of nested.slice(1)) chunks.push(chunk);
  for (const param of fragment.params) params.push(param);
}

export function finalize(fragment: SQLFragment) {
  const query = fragment[parts]
    .map((chunk, i) => (i === 0 ? chunk : `$${i}${chunk}`))
    .join("");
  return { query, params: fragment.params };
}

export function sql(
  strings: TemplateStringsArray,
  ...values: unknown[]
): SQLFragment {
  const chunks = [strings[0]];
  const params: unknown[] = [];
  for (const [i, value] of values.entries()) {
    if (typeof value === "object" && value !== null && parts in value) {
      const fragment = value as SQLFragment;
      append(chunks, params, fragment);
    } else {
      params.push(value);
      chunks.push("");
    }
    chunks[chunks.length - 1] += strings[i + 1];
  }
  return make(chunks, params);
}

export namespace sql {
  // separator と raw には信頼できる SQL 構文だけを渡す。
  export function join(
    fragments: SQLFragment[],
    separator: string,
  ): SQLFragment {
    const chunks = [""];
    const params: unknown[] = [];
    for (const [i, fragment] of fragments.entries()) {
      if (i) chunks[chunks.length - 1] += separator;
      append(chunks, params, fragment);
    }
    return make(chunks, params);
  }

  export function raw(query: string): SQLFragment {
    return make([query], []);
  }

  export function list(values: unknown[]): SQLFragment {
    const chunks = Array<string>(values.length + 1).fill(", ");
    chunks[0] = chunks[values.length] = "";
    return make(chunks, [...values]);
  }

  export function empty(): SQLFragment {
    return raw("1=1");
  }
}
