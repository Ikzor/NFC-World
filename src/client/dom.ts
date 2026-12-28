type Child = Node | string | null | false | undefined;
type Props = Record<string, string | boolean | number | ((e: Event) => void)>;

/** Maakt een element. Tekst gaat altijd als tekst de pagina in, nooit als HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (typeof v === "function") el.addEventListener(k, v);
    else if (typeof v === "boolean") el.toggleAttribute(k, v);
    else el.setAttribute(k, String(v));
  }
  // De Workers-types overschrijven append() met een smallere variant; Node mag hier gewoon
  for (const c of children) if (c !== null && c !== false && c !== undefined) el.append(c as string);
  return el;
}

export const $ = (selector: string): HTMLElement => {
  const el = document.querySelector<HTMLElement>(selector);
  if (!el) throw new Error(`${selector} ontbreekt`);
  return el;
};

/** Ingevuld door build.mjs */
declare const __VERSION__: string;
export const showVersion = () => { $("#version").textContent = `Versie ${__VERSION__}`; };

export const clock = (t: number) =>
  new Date(t).toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" });

export const dayAndTime = (t: number) =>
  new Date(t).toLocaleString("nl-NL", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

export async function post<T>(path: string, token: string | null, body: object = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "Geen verbinding. Controleer je internet.");
  }
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !data) throw new ApiError(res.status, data?.error ?? "De server antwoordt niet goed.");
  return data;
}

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/** Knop die eerst om een tweede tik vraagt */
export function confirmButton(label: string, sure: string, action: () => void, cls = "quiet") {
  let armed = false;
  const b = h("button", {
    type: "button", class: cls,
    click: () => {
      if (armed) return action();
      armed = true;
      b.textContent = sure;
      setTimeout(() => { armed = false; b.textContent = label; }, 4000);
    },
  }, label);
  return b;
}
