import { supabase } from "@/lib/supabase";
import { BCN } from "./types";

/* ═══════════════════════════════════════════════════════════
   Proyecto Barcelona — SUPERMERCADO
   Recetario, menú de la semana, lista de la compra y nevera.

   El recetario es el centro: el menú apunta a recetas, la
   compra sale de sumar sus ingredientes y la nevera se llena
   al dar la compra por hecha.
   ═══════════════════════════════════════════════════════════ */

export type Seccion =
  | "fruta_verdura" | "carne_pescado" | "lacteos_huevos" | "panaderia"
  | "despensa" | "congelados" | "bebidas" | "drogueria" | "otros";

/** Unidades en las que la IA escribe las cantidades: así se pueden sumar. */
export type Unidad = "g" | "ml" | "ud" | "cda" | "cdta" | "pizca";

export interface Ingrediente {
  nombre: string;
  /** Para las raciones de la receta. 0 = al gusto. */
  cantidad: number;
  unidad: Unidad;
  seccion: Seccion;
}

export type Valoracion = "encanta" | "bien" | "nunca";
export type Dificultad = "facil" | "media" | "elaborada";
export type Momento = "comida" | "cena";

export interface Receta {
  id: string;
  nombre: string;
  descripcion: string | null;
  raciones: number;
  tiempo_min: number | null;
  dificultad: Dificultad | null;
  kcal_racion: number | null;
  proteinas_racion: number | null;
  hidratos_racion: number | null;
  grasas_racion: number | null;
  fibra_racion: number | null;
  ingredientes: Ingrediente[];
  pasos: string[];
  etiquetas: string[];
  origen: "ia" | "nuestra" | "enlace";
  enlace: string | null;
  foto_url: string | null;
  valoracion: Valoracion | null;
  nota: string | null;
  veces: number;
  ultima_vez: string | null;
  /** De los vuestros: la IA lo va poniendo en el menú a menudo. */
  fijo: boolean;
  /** Día de la semana preferido para un fijo (1 = lunes … 7 = domingo). */
  dia_fijo: number | null;
  creada_por: string | null;
  /** Cómo la hacéis vosotros: lo que contáis al valorarla. La IA lo tiene en cuenta. */
  como_la_hacemos: string | null;
  /** Si es una versión de otra receta ("Dame otra versión"), cuál. */
  variante_de: string | null;
  created_at: string;
}

/** Lo que devuelve la IA (o se escribe a mano) antes de guardarse. */
export type RecetaNueva = Pick<
  Receta,
  "nombre" | "descripcion" | "raciones" | "tiempo_min" | "dificultad" | "kcal_racion" |
  "proteinas_racion" | "hidratos_racion" | "grasas_racion" | "fibra_racion" |
  "ingredientes" | "pasos" | "etiquetas"
> & Partial<Pick<Receta, "origen" | "enlace" | "foto_url" | "nota" | "valoracion" | "variante_de">>;

export type Persona = "alejandro" | "rut";

/** El toque de cada uno en un plato compartido: "+ aguacate", "más ensalada y menos pasta"… */
export type Extras = Partial<Record<Persona, string>>;

/** Un plato que propone la IA para un hueco: uno vuestro (receta_id) o uno nuevo (receta). */
export interface Propuesta {
  fecha: string;
  momento: Momento;
  receta_id: string | null;
  receta: RecetaNueva | null;
  extras?: Extras | null;
}

export const DIAS_SEMANA = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];

export interface Hueco {
  id: string;
  fecha: string;
  momento: Momento;
  receta_id: string | null;
  texto: string | null;
  raciones: number;
  hecho: boolean;
  extras?: Extras | null;
}

export interface ItemLista {
  id: string;
  nombre: string;
  cantidad: string | null;
  seccion: Seccion;
  comprado: boolean;
  origen: "manual" | "menu" | "receta";
  anadido_por: string | null;
  created_at: string;
}

/** Dónde está guardado lo de casa. Lo congelado no corre prisa. */
export type Ubicacion = "nevera" | "congelador" | "despensa";

export interface ItemNevera {
  id: string;
  nombre: string;
  cantidad: string | null;
  seccion: Seccion;
  ubicacion: Ubicacion;
  caduca: string | null;
  /** La fecha la ha calculado la IA (un fresco sin etiqueta), no viene del envase. */
  caduca_estimada: boolean;
  created_at: string;
}

/** Lo que la IA ve en las fotos de la nevera, antes de guardarlo. */
export interface ProductoInventario {
  nombre: string;
  cantidad: string | null;
  seccion: Seccion;
  ubicacion: Ubicacion;
  caduca: string | null;
  caduca_estimada: boolean;
}

/* ─── Catálogos ────────────────────────────────────────────── */

/** En el orden en que se recorre un súper. */
export const SECCIONES: Record<Seccion, { label: string; icon: string; orden: number }> = {
  fruta_verdura:  { label: "Fruta y verdura",   icon: "🥬", orden: 1 },
  panaderia:      { label: "Panadería",         icon: "🥖", orden: 2 },
  carne_pescado:  { label: "Carne y pescado",   icon: "🐟", orden: 3 },
  lacteos_huevos: { label: "Lácteos y huevos",  icon: "🥚", orden: 4 },
  despensa:       { label: "Despensa",          icon: "🫙", orden: 5 },
  congelados:     { label: "Congelados",        icon: "🧊", orden: 6 },
  bebidas:        { label: "Bebidas",           icon: "🧃", orden: 7 },
  drogueria:      { label: "Droguería y casa",  icon: "🧴", orden: 8 },
  otros:          { label: "Otros",             icon: "🛒", orden: 9 },
};

export const LISTA_SECCIONES = Object.keys(SECCIONES) as Seccion[];

export const UBICACIONES: Record<Ubicacion, { label: string; icon: string }> = {
  nevera:     { label: "Nevera",     icon: "🧊" },
  congelador: { label: "Congelador", icon: "❄️" },
  despensa:   { label: "Despensa",   icon: "🫙" },
};

/** Dónde va algo que se apunta sin decirlo: lo congelado al congelador, lo de bote a la despensa. */
export function ubicacionDe(seccion: Seccion): Ubicacion {
  if (seccion === "congelados") return "congelador";
  if (seccion === "despensa" || seccion === "bebidas" || seccion === "panaderia") return "despensa";
  return "nevera";
}

export const VALORACION: Record<Valoracion, { label: string; icon: string; color: string }> = {
  encanta: { label: "Nos encanta", icon: "❤️", color: BCN.teja },
  bien:    { label: "Bien",        icon: "👍", color: BCN.oliva },
  nunca:   { label: "Nunca más",   icon: "👎", color: BCN.humo },
};

export const MOMENTOS: Record<Momento, { label: string; icon: string }> = {
  comida: { label: "Comida", icon: "☀️" },
  cena:   { label: "Cena",   icon: "🌙" },
};

export const DIFICULTAD: Record<Dificultad, string> = {
  facil: "Fácil",
  media: "Media",
  elaborada: "Elaborada",
};

/** Lo que se adivina por el nombre, para lo que se apunta a mano. */
const PISTAS_SECCION: [RegExp, Seccion][] = [
  [/lej[ií]a|friegasuelos|detergente|suavizante|papel (higi[eé]nico|de cocina)|servilleta|bolsas? de basura|jab[oó]n|champ[uú]|gel |pasta de dientes|desodorante|esponja|estropajo|lavavajillas|compresa|tamp[oó]n|cepillo/i, "drogueria"],
  [/congelad|helado/i, "congelados"],
  // Antes que la fruta: "tomate frito" es de bote, no de la frutería
  [/tomate (frito|triturado|natural)|en conserva|en lata|cocid[oa]s?\b/i, "despensa"],
  [/\bagua\b|cerveza|vino|zumo|refresco|coca.?cola|caf[eé] (soluble|en grano)|kombucha|t[oó]nica|batido/i, "bebidas"],
  [/pan\b|barra|baguette|pan de molde|tostadas|picos|croissant|biscote|tortillas? de trigo|wrap/i, "panaderia"],
  [/leche|yogur|queso|mantequilla|nata|huevo|kefir|reques[oó]n|burrata|mozzarella|skyr/i, "lacteos_huevos"],
  [/pollo|pavo|ternera|cerdo|lomo|carne|jam[oó]n|chorizo|salchich|bacon|beicon|hamburguesa|merluza|salm[oó]n|at[uú]n fresco|bacalao|gambas?|langostino|mejill|calamar|sepia|pescado|lubina|dorada|sardina|boquer/i, "carne_pescado"],
  [/manzana|pl[aá]tano|naranja|mandarina|pera|uva|fresa|kiwi|lim[oó]n|lima|mango|pi[ñn]a|aguacate|tomate|lechuga|cebolla|ajo|pimiento|calabac|berenjena|zanahoria|patata|boniato|calabaza|espinaca|br[oó]coli|coliflor|champi[ñn]|seta|pepino|puerro|apio|r[uú]cula|perejil|cilantro|albahaca|jengibre|fruta|verdura|ensalada/i, "fruta_verdura"],
  [/arroz|pasta|macarr|espagueti|fideo|lenteja|garbanzo|alubia|jud[ií]a|harina|az[uú]car|sal\b|aceite|vinagre|especia|piment[oó]n|comino|or[eé]gano|tomate frito|tomate triturado|at[uú]n|conserva|caldo|cereal|avena|galleta|chocolate|cacao|caf[eé]|\bt[eé](?=\s|$)|infusi|miel|mermelada|frutos secos|nueces|almendra|cacahuete|quinoa|cusc[uú]s|salsa|mayonesa|ketchup|mostaza|soja/i, "despensa"],
];

export function seccionDe(nombre: string): Seccion {
  for (const [patron, seccion] of PISTAS_SECCION) if (patron.test(nombre)) return seccion;
  return "otros";
}

/* ─── Nombres y cantidades ─────────────────────────────────── */

/**
 * Clave para comparar ingredientes: sin tildes, en minúscula y con
 * cada palabra recortada igual por los dos lados (sin la "s" y luego
 * sin la "e" finales). Así "tomates" y "tomate", o "limones" y
 * "limón", acaban en lo mismo. No es gramática: es para comparar.
 */
export function clave(nombre: string): string {
  return nombre
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[^a-z0-9ñ ]/g, " ")
    .split(/\s+/).filter(Boolean)
    .map((p) => {
      let r = p.length > 3 && p.endsWith("s") ? p.slice(0, -1) : p;
      if (r.length > 3 && r.endsWith("e")) r = r.slice(0, -1);
      return r;
    })
    .join(" ");
}

/** ¿Hablan del mismo producto? "Leche" vale para "leche entera". */
export function mismoProducto(a: string, b: string): boolean {
  const x = clave(a);
  const y = clave(b);
  return x === y || x.startsWith(`${y} `) || y.startsWith(`${x} `);
}

function numero(n: number): string {
  return n.toLocaleString("es-ES", { maximumFractionDigits: 1 });
}

/** "600 g", "1,2 kg", "3 ud", "2 cda", "al gusto" */
export function textoCantidad(cantidad: number, unidad: Unidad): string {
  if (!cantidad) return "al gusto";
  if (unidad === "g") return cantidad >= 1000 ? `${numero(cantidad / 1000)} kg` : `${numero(cantidad)} g`;
  if (unidad === "ml") return cantidad >= 1000 ? `${numero(cantidad / 1000)} l` : `${numero(cantidad)} ml`;
  if (unidad === "pizca") return cantidad === 1 ? "1 pizca" : `${numero(cantidad)} pizcas`;
  return `${numero(cantidad)} ${unidad}`;
}

/** Los ingredientes de una receta para otro número de raciones. */
export function escalar(ingredientes: Ingrediente[], de: number, a: number): Ingrediente[] {
  const factor = de > 0 ? a / de : 1;
  return ingredientes.map((i) => ({ ...i, cantidad: i.cantidad * factor }));
}

/** Redondeo de tienda: hacia arriba, a cantidades que se pueden comprar. */
function redondearCompra(cantidad: number, unidad: Unidad): number {
  if (unidad === "ud") return Math.ceil(cantidad - 0.05);
  if (unidad === "g" || unidad === "ml") {
    const paso = cantidad > 100 ? 50 : 10;
    return Math.ceil(cantidad / paso) * paso;
  }
  return cantidad;
}

/** Lo que se da por hecho que hay en cualquier cocina. */
const SIEMPRE_HAY = /^(sal|agua|agua del grifo|hielo)$/;

export interface ProductoCompra {
  nombre: string;
  cantidad: string | null;
  seccion: Seccion;
  /** Las recetas que lo piden. */
  para: string[];
}

/**
 * La compra que sale del menú: suma los ingredientes de todas las
 * recetas del periodo (escalados a las raciones de cada hueco),
 * quita lo que ya hay en la nevera y lo redondea a cantidades de súper.
 */
export function calcularCompra(
  huecos: Hueco[],
  recetas: Receta[],
  nevera: ItemNevera[],
): { productos: ProductoCompra[]; yaTeneis: string[] } {
  const porId = new Map(recetas.map((r) => [r.id, r]));
  const suma = new Map<string, { nombre: string; unidad: Unidad; cantidad: number; seccion: Seccion; sinMedida: boolean; para: Set<string> }>();

  for (const h of huecos) {
    const r = h.receta_id ? porId.get(h.receta_id) : null;
    if (!r) continue;
    for (const ing of escalar(r.ingredientes, r.raciones, h.raciones)) {
      if (SIEMPRE_HAY.test(clave(ing.nombre))) continue;
      // Las cucharadas y pizcas no se compran: basta con que esté en la lista
      const sinMedida = !ing.cantidad || ing.unidad === "cda" || ing.unidad === "cdta" || ing.unidad === "pizca";
      const k = sinMedida ? `${clave(ing.nombre)}|-` : `${clave(ing.nombre)}|${ing.unidad}`;
      const previo = suma.get(k);
      if (previo) {
        previo.cantidad += sinMedida ? 0 : ing.cantidad;
        previo.para.add(r.nombre);
      } else {
        suma.set(k, {
          nombre: ing.nombre.charAt(0).toUpperCase() + ing.nombre.slice(1),
          unidad: ing.unidad,
          cantidad: sinMedida ? 0 : ing.cantidad,
          seccion: ing.seccion,
          sinMedida,
          para: new Set([r.nombre]),
        });
      }
    }
  }

  const productos: ProductoCompra[] = [];
  const yaTeneis: string[] = [];
  for (const p of suma.values()) {
    if (nevera.some((n) => mismoProducto(n.nombre, p.nombre))) {
      yaTeneis.push(p.nombre);
      continue;
    }
    productos.push({
      nombre: p.nombre,
      cantidad: p.sinMedida ? null : textoCantidad(redondearCompra(p.cantidad, p.unidad), p.unidad),
      seccion: p.seccion,
      para: [...p.para],
    });
  }

  productos.sort((a, b) => SECCIONES[a.seccion].orden - SECCIONES[b.seccion].orden || a.nombre.localeCompare(b.nombre, "es"));
  return { productos, yaTeneis };
}

/* ─── Enlaces de inspiración ───────────────────────────────── */

export function buscarEnTikTok(nombre: string): string {
  return `https://www.tiktok.com/search?q=${encodeURIComponent(`${nombre} receta`)}`;
}

export function buscarEnPinterest(nombre: string): string {
  return `https://es.pinterest.com/search/pins/?q=${encodeURIComponent(`${nombre} receta`)}`;
}

export function buscarEnYouTube(nombre: string): string {
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(`${nombre} receta`)}`;
}

/* ─── Recetas ──────────────────────────────────────────────── */

function deBD(r: Receta): Receta {
  return {
    ...r,
    ingredientes: Array.isArray(r.ingredientes) ? r.ingredientes : [],
    pasos: Array.isArray(r.pasos) ? r.pasos : [],
    etiquetas: r.etiquetas ?? [],
  };
}

export async function getRecetas(): Promise<Receta[]> {
  const { data } = await supabase
    .from("super_recetas").select("*")
    .order("created_at", { ascending: false }).limit(1000);
  return ((data ?? []) as Receta[]).map(deBD);
}

export async function crearReceta(r: RecetaNueva, quien: string): Promise<Receta | null> {
  const { data } = await supabase
    .from("super_recetas")
    .insert({ ...r, origen: r.origen ?? "ia", creada_por: quien })
    .select().single();
  return data ? deBD(data as Receta) : null;
}

export async function actualizarReceta(id: string, cambios: Partial<Receta>): Promise<boolean> {
  const { error } = await supabase
    .from("super_recetas")
    .update({ ...cambios, updated_at: new Date().toISOString() })
    .eq("id", id);
  return !error;
}

export async function borrarReceta(id: string): Promise<boolean> {
  const { error } = await supabase.from("super_recetas").delete().eq("id", id);
  return !error;
}

/* ─── Menú ─────────────────────────────────────────────────── */

export async function getPlan(desde: string, hasta: string): Promise<Hueco[]> {
  const { data } = await supabase
    .from("super_plan").select("*")
    .gte("fecha", desde).lte("fecha", hasta)
    .order("fecha");
  return (data ?? []) as Hueco[];
}

export async function guardarHueco(
  fecha: string, momento: Momento,
  datos: { receta_id: string | null; texto: string | null; raciones?: number; extras?: Extras | null },
): Promise<boolean> {
  const { error } = await supabase
    .from("super_plan")
    .upsert(
      { fecha, momento, receta_id: datos.receta_id, texto: datos.texto?.trim() || null, raciones: datos.raciones ?? 2, hecho: false, extras: datos.extras ?? null },
      { onConflict: "fecha,momento" },
    );
  return !error;
}

export async function vaciarHueco(fecha: string, momento: Momento): Promise<boolean> {
  const { error } = await supabase.from("super_plan").delete().eq("fecha", fecha).eq("momento", momento);
  return !error;
}

/**
 * Pasa un plato a otro día. Si allí ya había algo, se intercambian;
 * si no, el hueco de origen se queda libre.
 */
export async function moverHueco(h: Hueco, fecha: string, momento: Momento): Promise<boolean> {
  if (h.fecha === fecha && h.momento === momento) return true;
  const { data: destino } = await supabase
    .from("super_plan").select("*").eq("fecha", fecha).eq("momento", momento).maybeSingle();
  const d = destino as Hueco | null;
  const contenido = (x: Hueco) => ({ receta_id: x.receta_id, texto: x.texto, raciones: x.raciones, extras: x.extras ?? null, hecho: false });
  const { error } = await supabase.from("super_plan")
    .upsert({ fecha, momento, ...contenido(h) }, { onConflict: "fecha,momento" });
  if (error) return false;
  if (d && (d.receta_id || d.texto)) {
    const { error: e2 } = await supabase.from("super_plan")
      .upsert({ fecha: h.fecha, momento: h.momento, ...contenido(d) }, { onConflict: "fecha,momento" });
    return !e2;
  }
  return vaciarHueco(h.fecha, h.momento);
}

/**
 * Borra una receta que puso la IA si nadie la llegó a usar: ni cocinada,
 * ni valorada, ni fija, ni en ningún día del menú. Para no llenar el recetario.
 */
export async function limpiarRecetaIA(id: string): Promise<void> {
  const { data: usada } = await supabase.from("super_plan").select("id").eq("receta_id", id).limit(1);
  if (usada && usada.length) return;
  await supabase.from("super_recetas").delete()
    .eq("id", id).eq("origen", "ia").eq("veces", 0).eq("fijo", false).is("valoracion", null);
}

/** Marca un hueco como cocinado y suma una vez a su receta. */
export async function marcarHecho(h: Hueco, receta: Receta | null, hecho: boolean): Promise<boolean> {
  const { error } = await supabase.from("super_plan").update({ hecho }).eq("id", h.id);
  if (error) return false;
  if (receta && hecho) {
    await actualizarReceta(receta.id, {
      veces: receta.veces + 1,
      ultima_vez: !receta.ultima_vez || h.fecha > receta.ultima_vez ? h.fecha : receta.ultima_vez,
    });
  }
  return true;
}

/**
 * "¿Qué tal ha salido?" al marcar un plato como hecho: la valoración y,
 * si lo contáis, cómo lo habéis hecho (se suma a lo que ya había).
 */
export async function valorar(receta: Receta, valoracion: Valoracion, comoLaHacemos: string): Promise<boolean> {
  const nota = comoLaHacemos.trim();
  const como = nota
    ? [receta.como_la_hacemos?.trim(), nota].filter(Boolean).join("\n").slice(-1500)
    : receta.como_la_hacemos;
  return actualizarReceta(receta.id, { valoracion, como_la_hacemos: como });
}

/* ─── Lista de la compra ───────────────────────────────────── */

export async function getLista(): Promise<ItemLista[]> {
  const { data } = await supabase
    .from("super_lista").select("*")
    .order("created_at").limit(1000);
  return (data ?? []) as ItemLista[];
}

/**
 * Añade a la lista sin repetir lo que ya está pendiente.
 * Devuelve cuántos ha añadido de verdad.
 */
export async function anadirALista(
  productos: { nombre: string; cantidad: string | null; seccion?: Seccion }[],
  origen: ItemLista["origen"],
  quien: string,
  actuales: ItemLista[],
): Promise<number | null> {
  const pendientes = actuales.filter((i) => !i.comprado);
  const nuevos = productos
    .filter((p) => p.nombre.trim())
    .filter((p) => !pendientes.some((i) => mismoProducto(i.nombre, p.nombre)))
    .map((p) => ({
      nombre: p.nombre.trim(),
      cantidad: p.cantidad?.trim() || null,
      seccion: p.seccion ?? seccionDe(p.nombre),
      origen,
      anadido_por: quien,
    }));
  if (!nuevos.length) return 0;
  const { error } = await supabase.from("super_lista").insert(nuevos);
  return error ? null : nuevos.length;
}

export async function marcarComprado(id: string, comprado: boolean): Promise<boolean> {
  const { error } = await supabase.from("super_lista").update({ comprado }).eq("id", id);
  return !error;
}

export async function actualizarItem(id: string, cambios: Partial<Pick<ItemLista, "nombre" | "cantidad" | "seccion">>): Promise<boolean> {
  const { error } = await supabase.from("super_lista").update(cambios).eq("id", id);
  return !error;
}

export async function borrarDeLista(ids: string[]): Promise<boolean> {
  if (!ids.length) return true;
  const { error } = await supabase.from("super_lista").delete().in("id", ids);
  return !error;
}

/**
 * Compra hecha: lo marcado sale de la lista, pasa a la nevera (si
 * se quiere) y queda en el historial.
 */
export async function cerrarCompra(comprados: ItemLista[], aNevera: boolean): Promise<boolean> {
  if (aNevera) {
    const aGuardar = comprados
      .filter((i) => i.seccion !== "drogueria")
      .map((i) => ({ nombre: i.nombre, cantidad: i.cantidad, seccion: i.seccion, ubicacion: ubicacionDe(i.seccion) }));
    if (aGuardar.length) {
      const { error } = await supabase.from("super_nevera").insert(aGuardar);
      if (error) return false;
    }
  }
  const { error } = await supabase.from("super_compras").insert({
    productos: comprados.map((i) => ({ nombre: i.nombre, cantidad: i.cantidad, seccion: i.seccion })),
  });
  if (error) return false;
  return borrarDeLista(comprados.map((i) => i.id));
}

/* ─── Historial de compras, tickets y lo que suele tocar ───── */

export interface ProductoComprado {
  nombre: string;
  cantidad: string | null;
  seccion: Seccion;
  /** Lo que ha costado esa línea del ticket, si se sabe. */
  precio?: number | null;
}

export interface Compra {
  id: string;
  fecha: string;
  productos: ProductoComprado[];
  tienda: string | null;
  total: number | null;
}

/** Lo que la IA lee en la foto de un ticket. */
export interface Ticket {
  tienda: string | null;
  fecha: string | null;
  total: number | null;
  lineas: ProductoComprado[];
}

export async function getCompras(desde: string): Promise<Compra[]> {
  const { data } = await supabase
    .from("super_compras").select("*")
    .gte("fecha", desde).order("fecha").limit(500);
  return ((data ?? []) as Compra[]).map((c) => ({
    ...c, productos: Array.isArray(c.productos) ? c.productos : [], total: c.total === null ? null : Number(c.total),
  }));
}

/**
 * Guarda un ticket revisado: queda en el historial, lo comprado entra en
 * casa (poniendo al día lo que ya estaba) y sale de la lista lo que se
 * ha comprado.
 */
export async function guardarTicket(t: Ticket, lista: ItemLista[], nevera: ItemNevera[]): Promise<boolean> {
  const lineas = t.lineas.filter((l) => l.nombre.trim());
  if (!lineas.length) return false;
  const { error } = await supabase.from("super_compras").insert({
    fecha: t.fecha || new Date().toISOString().slice(0, 10),
    productos: lineas.map((l) => ({ nombre: l.nombre.trim(), cantidad: l.cantidad?.trim() || null, seccion: l.seccion, precio: l.precio ?? null })),
    tienda: t.tienda?.trim() || null,
    total: t.total ?? null,
  });
  if (error) return false;
  const aCasa: ProductoInventario[] = lineas
    .filter((l) => l.seccion !== "drogueria")
    .map((l) => ({ nombre: l.nombre.trim(), cantidad: l.cantidad?.trim() || null, seccion: l.seccion, ubicacion: ubicacionDe(l.seccion), caduca: null, caduca_estimada: false }));
  if (!(await fusionarNevera(aCasa, nevera))) return false;
  const comprados = lista.filter((i) => !i.comprado && lineas.some((l) => mismoProducto(l.nombre, i.nombre)));
  return borrarDeLista(comprados.map((i) => i.id));
}

export interface Habitual {
  nombre: string;
  seccion: Seccion;
  /** Cada cuántos días lo soléis comprar. */
  cadaDias: number;
  /** Cuánto soléis comprar cada vez (lo último que pone el ticket). */
  cantidad: string | null;
  ultima: string;
}

/**
 * Lo que suele tocar: productos comprados al menos 3 veces, a los que ya
 * les toca por su ritmo (o les toca en los próximos 2 días), que no están
 * en la lista ni en casa.
 */
export function habituales(compras: Compra[], lista: ItemLista[], nevera: ItemNevera[], hoy: string): Habitual[] {
  const dia = (f: string) => Date.UTC(Number(f.slice(0, 4)), Number(f.slice(5, 7)) - 1, Number(f.slice(8, 10))) / 86400000;
  const porProducto = new Map<string, { nombre: string; seccion: Seccion; fechas: Set<string>; cantidad: string | null }>();
  for (const c of compras) {
    for (const p of c.productos) {
      if (!p?.nombre) continue;
      const k = clave(p.nombre);
      const previo = porProducto.get(k);
      if (previo) {
        previo.fechas.add(c.fecha);
        previo.cantidad = p.cantidad ?? previo.cantidad;
      } else {
        porProducto.set(k, { nombre: p.nombre, seccion: p.seccion ?? seccionDe(p.nombre), fechas: new Set([c.fecha]), cantidad: p.cantidad ?? null });
      }
    }
  }
  const pendientes = lista.filter((i) => !i.comprado);
  const salida: Habitual[] = [];
  for (const p of porProducto.values()) {
    const fechas = [...p.fechas].sort();
    if (fechas.length < 3) continue;
    const huecos = fechas.slice(1).map((f, i) => dia(f) - dia(fechas[i]));
    const cadaDias = Math.max(1, Math.round(huecos.reduce((a, b) => a + b, 0) / huecos.length));
    const ultima = fechas[fechas.length - 1];
    if (dia(ultima) + cadaDias > dia(hoy) + 2) continue;
    if (pendientes.some((i) => mismoProducto(i.nombre, p.nombre))) continue;
    if (nevera.some((i) => mismoProducto(i.nombre, p.nombre))) continue;
    salida.push({ nombre: p.nombre.charAt(0).toUpperCase() + p.nombre.slice(1), seccion: p.seccion, cadaDias, cantidad: p.cantidad, ultima });
  }
  return salida.sort((a, b) => a.cadaDias - b.cadaDias).slice(0, 12);
}

/* ─── Avisos al móvil (cada uno los suyos) ─────────────────── */

export interface AvisosPersona {
  /** Domingo por la tarde: planificar la semana. */
  semana: boolean;
  /** Cada tarde: qué cenáis y qué sacar del congelador. */
  diario: boolean;
}

export type Avisos = Record<Persona, AvisosPersona>;

export const AVISOS_INICIALES: Avisos = {
  alejandro: { semana: true, diario: true },
  rut: { semana: true, diario: true },
};

export function leerAvisos(valor: unknown): Avisos {
  const v = (valor && typeof valor === "object" ? valor : {}) as Partial<Record<Persona, Partial<AvisosPersona>>>;
  const de = (p: Persona) => ({ semana: v[p]?.semana ?? true, diario: v[p]?.diario ?? true });
  return { alejandro: de("alejandro"), rut: de("rut") };
}

export async function getAvisos(): Promise<Avisos> {
  const { data } = await supabase.from("super_ajustes").select("valor").eq("clave", "avisos").maybeSingle();
  return leerAvisos((data as { valor?: unknown } | null)?.valor);
}

export async function guardarAvisos(avisos: Avisos): Promise<boolean> {
  const { error } = await supabase
    .from("super_ajustes")
    .upsert({ clave: "avisos", valor: avisos, updated_at: new Date().toISOString() }, { onConflict: "clave" });
  return !error;
}

/* ─── Nevera ───────────────────────────────────────────────── */

export async function getNevera(): Promise<ItemNevera[]> {
  const { data } = await supabase
    .from("super_nevera").select("*")
    .order("created_at", { ascending: false }).limit(1000);
  return (data ?? []) as ItemNevera[];
}

export async function anadirANevera(
  productos: { nombre: string; cantidad?: string | null; caduca?: string | null }[],
): Promise<boolean> {
  const filas = productos
    .filter((p) => p.nombre.trim())
    .map((p) => {
      const seccion = seccionDe(p.nombre);
      return { nombre: p.nombre.trim(), cantidad: p.cantidad?.trim() || null, caduca: p.caduca || null, seccion, ubicacion: ubicacionDe(seccion) };
    });
  if (!filas.length) return true;
  const { error } = await supabase.from("super_nevera").insert(filas);
  return !error;
}

/**
 * Lo que sale de las fotos, dentro de la nevera sin duplicar: si ya
 * estaba (mismo producto en el mismo sitio) se pone al día; si no, se
 * añade. Lo que no sale en las fotos no se toca: eso lo decide la
 * pantalla, porque la IA puede no haberlo visto.
 */
export async function fusionarNevera(productos: ProductoInventario[], actuales: ItemNevera[]): Promise<boolean> {
  const nuevos: Omit<ItemNevera, "id" | "created_at">[] = [];
  const usados = new Set<string>();
  for (const p of productos) {
    if (!p.nombre.trim()) continue;
    const previo = actuales.find((i) => !usados.has(i.id) && i.ubicacion === p.ubicacion && mismoProducto(i.nombre, p.nombre));
    const fila = {
      nombre: p.nombre.trim(),
      cantidad: p.cantidad?.trim() || null,
      seccion: p.seccion,
      ubicacion: p.ubicacion,
      caduca: p.caduca || null,
      caduca_estimada: !!p.caduca && p.caduca_estimada,
    };
    if (previo) {
      usados.add(previo.id);
      // Una fecha de etiqueta que ya teníais no se cambia por una estimada
      const conservarFecha = previo.caduca && !previo.caduca_estimada && fila.caduca_estimada;
      const { error } = await supabase.from("super_nevera").update({
        cantidad: fila.cantidad ?? previo.cantidad,
        seccion: fila.seccion,
        caduca: conservarFecha ? previo.caduca : fila.caduca ?? previo.caduca,
        caduca_estimada: conservarFecha ? false : fila.caduca ? fila.caduca_estimada : previo.caduca_estimada,
      }).eq("id", previo.id);
      if (error) return false;
    } else {
      nuevos.push(fila);
    }
  }
  if (!nuevos.length) return true;
  const { error } = await supabase.from("super_nevera").insert(nuevos);
  return !error;
}

export async function actualizarNevera(id: string, cambios: Partial<Pick<ItemNevera, "nombre" | "cantidad" | "caduca" | "ubicacion">>): Promise<boolean> {
  const { error } = await supabase.from("super_nevera").update(cambios).eq("id", id);
  return !error;
}

export async function sacarDeNevera(ids: string[]): Promise<boolean> {
  if (!ids.length) return true;
  const { error } = await supabase.from("super_nevera").delete().in("id", ids);
  return !error;
}

/* ─── Alergias ─────────────────────────────────────────────── */

/** Rut es alérgica a las nueces: se avisa siempre, venga de donde venga la receta. */
const NUECES = /\bnuez\b|\bnueces\b|frutos secos variados|mezcla de frutos secos/i;

export function avisoAlergia(r: Pick<Receta, "ingredientes" | "pasos" | "nombre">): string | null {
  const texto = [r.nombre, ...r.ingredientes.map((i) => i.nombre), ...r.pasos].join(" · ");
  return NUECES.test(texto) ? "Lleva nueces o frutos secos: Rut es alérgica" : null;
}

/* ─── Cocina ───────────────────────────────────────────────── */

export type Equipo = "fuegos" | "horno" | "airfryer" | "microondas" | "batidora" | "picadora";

export const EQUIPOS: Record<Equipo, { label: string; icon: string }> = {
  fuegos:     { label: "Fuegos",           icon: "🔥" },
  horno:      { label: "Horno",            icon: "♨️" },
  airfryer:   { label: "Freidora de aire", icon: "💨" },
  microondas: { label: "Microondas",       icon: "📡" },
  batidora:   { label: "Batidora",         icon: "🌀" },
  picadora:   { label: "Picadora",         icon: "🔪" },
};

export const EQUIPOS_INICIALES: Equipo[] = ["fuegos", "airfryer", "microondas", "batidora", "picadora"];

export async function getEquipos(): Promise<Equipo[]> {
  const { data } = await supabase.from("super_ajustes").select("valor").eq("clave", "equipos").maybeSingle();
  const valor = (data as { valor?: unknown } | null)?.valor;
  return Array.isArray(valor) ? (valor.filter((e) => typeof e === "string" && e in EQUIPOS) as Equipo[]) : EQUIPOS_INICIALES;
}

export async function guardarEquipos(equipos: Equipo[]): Promise<boolean> {
  const { error } = await supabase
    .from("super_ajustes")
    .upsert({ clave: "equipos", valor: equipos, updated_at: new Date().toISOString() }, { onConflict: "clave" });
  return !error;
}

/* ─── Lo que necesita cada uno ─────────────────────────────── */

export type Actividad = "sedentaria" | "ligera" | "moderada" | "alta";

export type Objetivo = "ganar" | "mantener" | "definir";

export interface Perfil {
  persona: Persona;
  sexo: "h" | "m";
  edad: number;
  altura_cm: number;
  peso_kg: number;
  actividad: Actividad;
  objetivo: Objetivo;
  /** Lo que no le gusta tanto y no hace falta ponerle (en su plato). */
  no_le_gusta: string | null;
}

/**
 * Lo que cambia cada objetivo: kcal sobre lo de mantenerse y gramos de
 * proteína por kilo. Para ganar músculo, algo más de todo; para definir,
 * algo menos de energía y más proteína para no perder músculo.
 */
export const OBJETIVOS: Record<Objetivo, { label: string; icon: string; detalle: string; kcal: number; proteinaKg: number }> = {
  ganar:    { label: "Ganar músculo", icon: "💪", detalle: "Comer algo más, con más proteína",      kcal: 1.12, proteinaKg: 1.8 },
  mantener: { label: "Mantenerme",    icon: "⚖️", detalle: "Comer sano, sin subir ni bajar",        kcal: 1,    proteinaKg: 1.4 },
  definir:  { label: "Definir",       icon: "🔥", detalle: "Algo menos de energía, más proteína",   kcal: 0.85, proteinaKg: 2 },
};

export const ACTIVIDAD: Record<Actividad, { label: string; detalle: string; factor: number }> = {
  sedentaria: { label: "Poca",     detalle: "Trabajo sentado y casi sin deporte",     factor: 1.2 },
  ligera:     { label: "Algo",     detalle: "De pie o deporte 1–2 días por semana",   factor: 1.375 },
  moderada:   { label: "Bastante", detalle: "Deporte 3–5 días por semana",            factor: 1.55 },
  alta:       { label: "Mucha",    detalle: "Deporte casi a diario o trabajo físico", factor: 1.725 },
};

export interface Nutrientes {
  kcal: number;
  proteinas: number;
  hidratos: number;
  grasas: number;
  fibra: number;
}

/** Lo que va en comida y cena (el desayuno y lo de entre horas no se cuentan). */
export const PARTE_COMIDA_Y_CENA = 0.65;

/**
 * Lo que necesita al día: Mifflin-St Jeor por la actividad, ajustado a su
 * objetivo (ver OBJETIVOS), grasa al 30 % y el resto hidratos.
 */
export function necesidades(p: Perfil): Nutrientes {
  const basal = 10 * p.peso_kg + 6.25 * p.altura_cm - 5 * p.edad + (p.sexo === "h" ? 5 : -161);
  const o = OBJETIVOS[p.objetivo] ?? OBJETIVOS.mantener;
  const kcal = Math.round((basal * ACTIVIDAD[p.actividad].factor * o.kcal) / 10) * 10;
  const proteinas = Math.round(o.proteinaKg * p.peso_kg);
  const grasas = Math.round((kcal * 0.3) / 9);
  const hidratos = Math.max(0, Math.round((kcal - proteinas * 4 - grasas * 9) / 4));
  return { kcal, proteinas, hidratos, grasas, fibra: p.sexo === "h" ? 30 : 25 };
}

export function parteComidaYCena(n: Nutrientes): Nutrientes {
  const f = PARTE_COMIDA_Y_CENA;
  return {
    kcal: Math.round(n.kcal * f), proteinas: Math.round(n.proteinas * f),
    hidratos: Math.round(n.hidratos * f), grasas: Math.round(n.grasas * f), fibra: Math.round(n.fibra * f),
  };
}

/**
 * Cómo se reparte la olla: cada plato es para 2 raciones y cada uno se
 * sirve según lo que necesita. Devuelve las raciones de cada uno (suman 2).
 * Sin los dos perfiles, mitad y mitad.
 */
export function reparto(perfiles: Perfil[]): Record<Persona, number> {
  const a = perfiles.find((p) => p.persona === "alejandro");
  const r = perfiles.find((p) => p.persona === "rut");
  if (!a || !r) return { alejandro: 1, rut: 1 };
  const ka = necesidades(a).kcal;
  const kr = necesidades(r).kcal;
  const ale = Math.round(((2 * ka) / (ka + kr)) * 10) / 10;
  return { alejandro: ale, rut: Math.round((2 - ale) * 10) / 10 };
}

/** "60 %" de la olla para cada uno, para enseñarlo sin hablar de raciones. */
export function partesDeLaOlla(perfiles: Perfil[]): Record<Persona, number> {
  const r = reparto(perfiles);
  return { alejandro: Math.round(r.alejandro * 50), rut: Math.round(r.rut * 50) };
}

/** Lo que come una persona en esos huecos: `racion` raciones de cada plato (1 = la mitad de la olla). */
export function nutrientesDe(huecos: Hueco[], recetas: Receta[], racion = 1): Nutrientes & { platos: number; sinDatos: number } {
  const porId = new Map(recetas.map((r) => [r.id, r]));
  const total = { kcal: 0, proteinas: 0, hidratos: 0, grasas: 0, fibra: 0, platos: 0, sinDatos: 0 };
  for (const h of huecos) {
    const r = h.receta_id ? porId.get(h.receta_id) : null;
    if (!r) continue;
    total.platos++;
    if (r.kcal_racion === null) { total.sinDatos++; continue; }
    total.kcal += (r.kcal_racion ?? 0) * racion;
    total.proteinas += (r.proteinas_racion ?? 0) * racion;
    total.hidratos += (r.hidratos_racion ?? 0) * racion;
    total.grasas += (r.grasas_racion ?? 0) * racion;
    total.fibra += (r.fibra_racion ?? 0) * racion;
  }
  for (const k of ["kcal", "proteinas", "hidratos", "grasas", "fibra"] as const) total[k] = Math.round(total[k]);
  return total;
}

export async function getPerfiles(): Promise<Perfil[]> {
  const { data } = await supabase.from("super_perfiles").select("*");
  return ((data ?? []) as Perfil[]).map((p) => ({
    ...p, peso_kg: Number(p.peso_kg), objetivo: p.objetivo ?? "mantener", no_le_gusta: p.no_le_gusta ?? null,
  }));
}

export async function guardarPerfil(p: Perfil): Promise<boolean> {
  const { error } = await supabase
    .from("super_perfiles")
    .upsert({ ...p, updated_at: new Date().toISOString() }, { onConflict: "persona" });
  return !error;
}

/* ─── La IA de la cocina ───────────────────────────────────── */

/** Una sesión de batch cooking: qué preparar, en qué orden y cómo guardarlo. */
export interface SesionBatch {
  titular: string;
  duracion_min: number;
  pasos: { minuto: number; tarea: string; para: string }[];
  guardar: { plato: string; como: string; dias: number }[];
  consejo: string;
}

/** El resumen de cómo habéis comido una semana. */
export interface ResumenSemana {
  titular: string;
  bien: string[];
  mejorar: string[];
  consejo: string;
}

/** Una idea de merienda según el objetivo de cada uno. */
export interface Merienda {
  nombre: string;
  detalle: string;
  kcal: number;
  proteinas: number;
}

export interface CompraDelMenu {
  /** Lo que hay que comprar para esos días (esté o no ya en la lista). */
  faltan: string[];
  /** Cuántas cosas se han añadido a la lista que no estaban. */
  anadidos: number;
  /** Lo que el menú usa y ya está en casa. */
  yaTeneis: string[];
}

export type PeticionCocina =
  | { accion: "plan"; huecos: { fecha: string; momento: Momento }[]; deseo?: string; conservar?: boolean }
  | { accion: "proponer"; huecos: { fecha: string; momento: Momento }[]; deseo?: string; evitar?: string[] }
  | { accion: "aplicar"; propuestas: Propuesta[]; compra?: boolean }
  | { accion: "foto"; foto_url: string; texto?: string }
  | { accion: "inventario"; fotos: string[] }
  | { accion: "nevera"; deseo?: string }
  | { accion: "receta"; texto: string }
  | { accion: "importar"; texto: string }
  | { accion: "pasos"; receta_id: string }
  | { accion: "variante"; receta_id: string; idea?: string }
  | { accion: "merienda"; persona: Persona }
  | { accion: "ticket"; foto_url: string }
  | { accion: "batch"; desde: string; hasta: string }
  | { accion: "resumen"; lunes: string };

export type RespuestaCocina =
  | {
      ok: true; recetas?: RecetaNueva[]; receta?: Receta; rellenados?: number; batch?: SesionBatch; resumen?: ResumenSemana; propuestas?: Propuesta[];
      /** Lo que la IA ha visto en las fotos de la nevera. */
      inventario?: ProductoInventario[];
      /** Lo que caduca en tres días y el menú propuesto no usa. */
      sinUsar?: string[];
      /** La compra que ha dejado preparada al guardar el menú. */
      compra?: CompraDelMenu;
      /** Lo que pone el ticket, para revisarlo antes de guardar. */
      ticket?: Ticket;
      meriendas?: Merienda[];
    }
  | { ok: false; error: string };

export async function pedirACocina(p: PeticionCocina, quien: string): Promise<RespuestaCocina> {
  try {
    const r = await fetch("/api/barcelona/cocina", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...p, quien }),
    });
    let datos: RespuestaCocina;
    try {
      datos = (await r.json()) as RespuestaCocina;
    } catch {
      // Sin JSON: casi siempre es que el servidor ha cortado por tiempo
      return { ok: false, error: r.status === 504 ? "La IA ha tardado demasiado. Prueba otra vez." : "No ha salido bien. Prueba otra vez." };
    }
    if (!r.ok && datos.ok) return { ok: false, error: "No ha salido bien. Prueba otra vez." };
    return datos;
  } catch {
    return { ok: false, error: "Sin conexión. Prueba otra vez." };
  }
}
