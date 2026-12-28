import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { supabase } from "@/lib/supabase";
import { getTurnos, sumarDias, fechaCorta, textoTramos, type Turno } from "@/lib/barcelona/trabajo";
import {
  SECCIONES, UBICACIONES, EQUIPOS, EQUIPOS_INICIALES, avisoAlergia, mismoProducto, seccionDe, ubicacionDe,
  calcularCompra, anadirALista, necesidades, partesDeLaOlla, OBJETIVOS,
  type Perfil, type Extras, type Persona, type Ticket, type Merienda, type ProductoComprado,
  type Receta, type RecetaNueva, type ItemNevera, type ItemLista, type Momento, type Hueco, type Equipo,
  type PeticionCocina, type RespuestaCocina, type Seccion, type Unidad, type Ubicacion,
  type SesionBatch, type ResumenSemana, type Propuesta, type ProductoInventario, type CompraDelMenu,
} from "@/lib/barcelona/super";

/* ============================================================
   La IA de la cocina.

   Una sola puerta con estas cosas que sabe hacer:
     · proponer  → platos para unos huecos del menú, sin guardar
     · aplicar   → guarda lo propuesto (y lo que se ha quitado), y si
                   se pide deja hecha la lista de la compra
     · plan      → proponer y guardar de una vez
     · foto      → la receta de un plato que habéis cocinado
     · inventario → lo que hay en casa, a partir de fotos de la
                   nevera, el congelador y la despensa
     · nevera    → tres recetas con lo que hay en casa
     · receta    → una receta a partir de una idea suelta
     · importar  → una receta a partir de un enlace o un texto
                   (TikTok, Pinterest, un blog…)
     · pasos     → la elaboración de una receta que aún no la tiene
     · variante  → otra versión de una receta suya
     · merienda  → ideas de merienda según el objetivo de cada uno
     · ticket    → lo comprado, a partir de la foto del ticket
     · batch     → cómo cocinar de una sentada lo de varios días
     · resumen   → cómo habéis comido una semana, sin sermones

   Siempre responde en JSON con un esquema fijo (structured
   outputs), así la pantalla nunca recibe algo que no sabe leer.

   Va con la cookie de sesión (proxy.ts no la exime): descarga
   páginas de internet y no puede quedar abierta.
   ============================================================ */

export const maxDuration = 60;

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! });
const MODELO = "claude-opus-5-5";

/* ─── Esquemas ─────────────────────────────────────────────── */

const SECCIONES_ENUM = Object.keys(SECCIONES) as Seccion[];
const UNIDADES: Unidad[] = ["g", "ml", "ud", "cda", "cdta", "pizca"];

const INGREDIENTE = {
  type: "object",
  additionalProperties: false,
  required: ["nombre", "cantidad", "unidad", "seccion"],
  properties: {
    nombre: { type: "string", description: "Nombre genérico de súper español, sin marca. Ej: 'Garbanzos cocidos', 'Cebolla'." },
    cantidad: { type: "number", description: "Cantidad para las raciones de la receta. 0 si es al gusto." },
    unidad: { type: "string", enum: UNIDADES },
    seccion: { type: "string", enum: SECCIONES_ENUM },
  },
};

function esquemaReceta(conPasos: boolean) {
  const propiedades: Record<string, unknown> = {
    nombre: { type: "string" },
    descripcion: { type: "string", description: "Una o dos frases que den ganas de hacerla." },
    raciones: { type: "integer" },
    tiempo_min: { type: "integer", description: "Minutos de principio a fin." },
    dificultad: { type: "string", enum: ["facil", "media", "elaborada"] },
    kcal_racion: { type: "integer", description: "Kcal por ración, estimadas con los ingredientes." },
    proteinas_racion: { type: "integer", description: "Gramos de proteína por ración." },
    hidratos_racion: { type: "integer", description: "Gramos de hidratos de carbono por ración." },
    grasas_racion: { type: "integer", description: "Gramos de grasa por ración." },
    fibra_racion: { type: "integer", description: "Gramos de fibra por ración." },
    etiquetas: { type: "array", items: { type: "string" }, description: "2 a 4 etiquetas cortas en minúscula: 'rápida', 'tupper', 'alta en proteína', 'vegetariana', 'para dos'…" },
    ingredientes: { type: "array", items: INGREDIENTE },
  };
  if (conPasos) {
    propiedades.pasos = { type: "array", items: { type: "string" }, description: "Pasos claros y concretos, uno por elemento, con tiempos y fuegos." };
  }
  return {
    type: "object",
    additionalProperties: false,
    required: Object.keys(propiedades),
    properties: propiedades,
  };
}

const RECETA_COMPLETA = esquemaReceta(true);
const RECETA_SIN_PASOS = esquemaReceta(false);

/* ─── Contexto común ───────────────────────────────────────── */

function hoyEnMadrid(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

function temporada(fecha: string): string {
  const mes = Number(fecha.slice(5, 7));
  if (mes >= 3 && mes <= 5) return "primavera (alcachofas, espárragos, guisantes, habas, fresas)";
  if (mes >= 6 && mes <= 8) return "verano (tomate, pimiento, calabacín, berenjena, gazpacho y salmorejo)";
  if (mes >= 9 && mes <= 11) return "otoño (setas, calabaza, puerro, coliflor y los primeros guisos de cuchara)";
  return "invierno (legumbres de cuchara, cocidos, coliflor, puerro, cardo, cítricos)";
}

async function equipos(): Promise<Equipo[]> {
  const { data } = await supabase.from("super_ajustes").select("valor").eq("clave", "equipos").maybeSingle();
  const valor = (data as { valor?: unknown } | null)?.valor;
  return Array.isArray(valor) ? (valor.filter((e) => typeof e === "string" && e in EQUIPOS) as Equipo[]) : EQUIPOS_INICIALES;
}

async function perfiles(): Promise<Perfil[]> {
  const { data } = await supabase.from("super_perfiles").select("*");
  return ((data ?? []) as Perfil[]).map((p) => ({ ...p, peso_kg: Number(p.peso_kg), objetivo: p.objetivo ?? "mantener" }));
}

const NOMBRE: Record<Persona, string> = { alejandro: "Alejandro", rut: "Rut" };

/** El objetivo de cada uno, lo que necesita y cuánto se sirve de cada plato. */
function textoObjetivos(ps: Perfil[]): string {
  if (!ps.length) return "";
  const partes = partesDeLaOlla(ps);
  const lineas = ps.map((p) => {
    const n = necesidades(p);
    const o = OBJETIVOS[p.objetivo] ?? OBJETIVOS.mantener;
    return `- ${NOMBRE[p.persona]}: ${o.label.toUpperCase()}. Unas ${n.kcal} kcal y ${n.proteinas} g de proteína al día${ps.length > 1 ? `; de cada plato se sirve el ${partes[p.persona]} %` : ""}.${p.no_le_gusta ? ` No le gusta tanto: ${p.no_le_gusta} (en su plato no se pone).` : ""}`;
  });
  return `\nSus objetivos (comen lo mismo, cada uno con su cantidad y su toque):\n${lineas.join("\n")}\n`;
}

/** Quiénes son, cómo cocinan y lo que no se negocia. Igual para todas las acciones. */
async function voz(fecha: string): Promise<string> {
  const [hay, ps] = await Promise.all([equipos(), perfiles()]);
  const tienen = hay.map((e) => EQUIPOS[e].label.toLowerCase()).join(", ");
  const faltan = (Object.keys(EQUIPOS) as Equipo[]).filter((e) => !hay.includes(e)).map((e) => EQUIPOS[e].label.toLowerCase());

  return `Eres la cocinera de confianza de Alejandro y Rut, una pareja joven que ya vive junta en Barcelona. Quieren comer sano y rico, sin dietas estrictas ni contar cada gramo.

Cómo viven:
- Alejandro teletrabaja de 9 a 17 y come en casa: su comida no hace falta llevarla.
- Rut trabaja en tienda con turnos que cambian. Los días que trabaja a la hora de comer se lleva la comida en tupper: el tupper es SOLO para ella y solo esos días.
- Normalmente cocinan por la noche la cena y, cuando toca tupper, también la comida del día siguiente.
- Compran en súper de barrio (Mercadona, Bonpreu, Lidl) y en mercado. Presupuesto ajustado: buena relación calidad-precio.
- Van al gimnasio unas tres veces por semana.
${textoObjetivos(ps)}
Su cocina: ${tienen}.${faltan.length ? ` NO tienen ${faltan.join(", ")}: ninguna receta puede necesitarlo.` : ""}${hay.includes("airfryer") ? " Tienen freidora de aire: úsala cuando encaje (patatas, empanados, pollo, verduras asadas), que ahorra aceite y tiempo." : ""}

Lo que buscan: COMIDA DE CASA DE TODA LA VIDA. Sobre todo española, y también los básicos de fuera que come todo el mundo. Sencilla pero no básica: platos reconocibles, con sabor y bien hechos, como los haría una madre. Se vale algún toque que los haga especiales, pero sin convertirlos en otra cosa.
Su estilo, por ejemplo: alubias con chorizo, lentejas estofadas, garbanzos con espinacas, patatas a la riojana, albóndigas en salsa, carne guisada con patatas, macarrones con chorizo, pisto con huevo, tortilla de patatas, judías verdes con patatas, sopa castellana, lomo en salsa, ensaladilla; y de fuera, lo de siempre: espaguetis a la boloñesa o carbonara, lasaña, fajitas o burritos de pollo, hamburguesa casera, pizza casera, arroz tres delicias.
- POLLO: lo comen mucho y les gusta. Ponlo a menudo (unas tres veces por semana entre comidas y cenas) y cada vez de una forma distinta: al ajillo, en pepitoria, al limón, en salsa, empanado, a la plancha con verduras, en fajitas, con arroz, guisado con patatas…
- ARROZ: también les gusta mucho. Arroz con pollo, arroz a la cubana, arroz tres delicias, arroz caldoso, arroz con verduras… al menos un par de veces por semana.
- PATATAS: les encantan en cualquier forma (fritas, a lo pobre, en tortilla, asadas, guisadas, en puré, en la freidora de aire…). Que salgan a menudo, de base o de guarnición.
- TORTILLA DE PATATAS: la hacen de chorizo o de queso de cabra.
- EMPANADO: el pollo o el pavo empanado les encanta. Ponlo de vez en cuando, y si tienen freidora de aire, hecho en ella.
- ENSALADAS: la lechuga no les entusiasma; solo de vez en cuando, para variar. Su ensalada de siempre es de pepino y cebolla, SIN tomate. Para una más completa se le añade atún, aceitunas negras, huevo… El atún es un añadido, no "ensalada de atún".
- TOMATE: no lo ponen en ensalada; lo usan para pan con tomate (pa amb tomàquet) en el desayuno o la merienda. Si sobra tomate, sugiérelo así.
- PIZZAS: además de la masa de pizza, hacen mini pizzas con tortillas de trigo en la sartén. Proponlo como cena rápida cuando haya tortillas.
- MASA DE PIZZA: también la usan como cruasanes: cortada en triángulos, rellena de jamón york y queso, y enrollada. Les encantó; vale como cena o merienda.

Lo que no se negocia:
- Rut es ALÉRGICA A LAS NUECES. Nunca uses nueces ni mezclas de frutos secos, ni como topping ni en salsas.
- NO les gusta y no se propone, ni como ingrediente principal: boniato, verduras raras (kale, pak choi, edamame, tofu, tempeh, quinoa, cuscús…), bowls, platos de fusión o con salsas raras (teriyaki, curry, ramen, poke, sriracha…) y en general las recetas "de influencer". De fuera, solo lo muy conocido y sencillo.
- Comen poco pescado: como mucho una vez por semana, y a la española y sencillo (merluza en salsa verde, bacalao con tomate, atún con tomate…).

Es ${temporada(fecha)}: tira de producto de temporada y de mercado.
Platos equilibrados: proteína, verdura y un hidrato, como se ha comido siempre en casa. Como van al gimnasio, en los platos principales unos 25-35 g de proteína por ración cuando encaje.

Formato: nombres de platos cortos y con gancho, en español de España. Ingredientes con nombres genéricos de súper, sin marcas. Cantidades realistas en estas unidades: g, ml, ud (unidades), cda (cucharada), cdta (cucharadita), pizca. Cantidad 0 = al gusto. Valores nutricionales por ración, estimados con criterio a partir de los ingredientes.`;
}

async function gustos(): Promise<{ texto: string; recetas: Receta[] }> {
  const { data } = await supabase
    .from("super_recetas")
    .select("id, nombre, valoracion, etiquetas, ultima_vez, veces, fijo, dia_fijo, como_la_hacemos")
    .limit(500);
  const recetas = (data ?? []) as Receta[];
  const nombres = (v: string) => recetas.filter((r) => r.valoracion === v).map((r) => r.nombre);
  const encanta = nombres("encanta");
  const bien = nombres("bien");
  const nunca = nombres("nunca");
  const comoLasHacen = recetas
    .filter((r) => r.como_la_hacemos?.trim() && r.valoracion !== "nunca")
    .slice(0, 25)
    .map((r) => `- ${r.nombre}: ${r.como_la_hacemos!.trim().replace(/\s+/g, " ").slice(0, 300)}`);
  const texto = [
    encanta.length ? `Les ENCANTA: ${encanta.join("; ")}.` : "",
    bien.length ? `Les gusta: ${bien.join("; ")}.` : "",
    nunca.length ? `NO quieren volver a comer (ni nada muy parecido): ${nunca.join("; ")}.` : "",
    comoLasHacen.length ? `Cómo hacen ellos algunos platos (respétalo cuando los propongas o hagas versiones):\n${comoLasHacen.join("\n")}` : "",
  ].filter(Boolean).join("\n");
  return { texto: texto || "Todavía no han valorado ningún plato.", recetas };
}

/**
 * Lo que hay en casa, por orden de caducidad. Lo que caduca en tres
 * días (y no está congelado) va marcado con ⚠️: tiene que gastarse ya.
 */
async function textoNevera(): Promise<{ texto: string; items: ItemNevera[]; urgentes: ItemNevera[] }> {
  const { data } = await supabase.from("super_nevera").select("*").limit(300);
  const items = (data ?? []) as ItemNevera[];
  if (!items.length) return { texto: "La nevera está vacía o sin apuntar.", items, urgentes: [] };
  const hoy = hoyEnMadrid();
  const tope = sumarDias(hoy, 3);
  const urgentes = items.filter((i) => i.ubicacion !== "congelador" && i.caduca && i.caduca >= hoy && i.caduca <= tope);
  const lineas = [...items]
    .sort((a, b) => (a.caduca ?? "9999").localeCompare(b.caduca ?? "9999"))
    .map((i) => {
      const donde = i.ubicacion === "congelador" ? " · ❄️ congelado" : i.ubicacion === "despensa" ? " · despensa" : "";
      const fecha = i.caduca ? ` · caduca ${fechaCorta(i.caduca)}${i.caduca_estimada ? " (aprox.)" : ""}` : "";
      return `- ${urgentes.includes(i) ? "⚠️ " : ""}${i.nombre}${i.cantidad ? ` (${i.cantidad})` : ""}${donde}${fecha}`;
    });
  return { texto: lineas.join("\n"), items, urgentes };
}

/* ─── Llamada a Claude ─────────────────────────────────────── */

async function pedir<T>(opciones: {
  system: string;
  usuario: Anthropic.MessageParam["content"];
  esquema: Record<string, unknown>;
  effort: "low" | "medium";
  maxTokens: number;
}): Promise<T | null> {
  try {
    const mensaje = await client.messages.create({
      model: MODELO,
      max_tokens: opciones.maxTokens,
      system: opciones.system,
      output_config: {
        effort: opciones.effort,
        format: { type: "json_schema", schema: opciones.esquema },
      },
      messages: [{ role: "user", content: opciones.usuario }],
    });
    // Rechazo o respuesta cortada: mejor no devolver nada que devolver medio JSON
    if (mensaje.stop_reason === "refusal" || mensaje.stop_reason === "max_tokens") return null;
    const bloque = mensaje.content.find((b) => b.type === "text");
    if (!bloque || bloque.type !== "text") return null;
    return JSON.parse(bloque.text) as T;
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) console.error("cocina: límite de la API");
    else if (err instanceof Anthropic.APIError) console.error(`cocina: API ${err.status}`, err.message);
    else console.error("cocina:", err);
    return null;
  }
}

/** La IA a veces se pasa o se queda corta: se deja todo dentro de lo razonable. */
function sanear(r: RecetaNueva, conPasos: boolean): RecetaNueva {
  const entero = (n: unknown, min: number, max: number) =>
    typeof n === "number" && Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : null;
  return {
    nombre: String(r.nombre ?? "").trim().slice(0, 120) || "Receta sin nombre",
    descripcion: String(r.descripcion ?? "").trim().slice(0, 400) || null,
    raciones: entero(r.raciones, 1, 20) ?? 2,
    tiempo_min: entero(r.tiempo_min, 1, 600),
    dificultad: r.dificultad && ["facil", "media", "elaborada"].includes(r.dificultad) ? r.dificultad : null,
    kcal_racion: entero(r.kcal_racion, 0, 3000),
    proteinas_racion: entero(r.proteinas_racion, 0, 300),
    hidratos_racion: entero(r.hidratos_racion, 0, 500),
    grasas_racion: entero(r.grasas_racion, 0, 300),
    fibra_racion: entero(r.fibra_racion, 0, 100),
    etiquetas: (Array.isArray(r.etiquetas) ? r.etiquetas : []).map((e) => String(e).toLowerCase().trim()).filter(Boolean).slice(0, 5),
    ingredientes: (Array.isArray(r.ingredientes) ? r.ingredientes : [])
      .filter((i) => i && String(i.nombre ?? "").trim())
      .map((i) => ({
        nombre: String(i.nombre).trim().slice(0, 80),
        cantidad: typeof i.cantidad === "number" && i.cantidad > 0 ? Math.round(i.cantidad * 10) / 10 : 0,
        unidad: UNIDADES.includes(i.unidad) ? i.unidad : "ud",
        seccion: SECCIONES_ENUM.includes(i.seccion) ? i.seccion : "otros",
      })),
    pasos: conPasos ? (Array.isArray(r.pasos) ? r.pasos : []).map((p) => String(p).trim()).filter(Boolean) : [],
  };
}

/** Segunda comprobación de la alergia, por si la IA se despista: queda avisado en la nota. */
function conAviso(r: RecetaNueva): RecetaNueva {
  const aviso = avisoAlergia(r);
  if (!aviso) return r;
  return { ...r, nota: [`⚠️ ${aviso}`, r.nota].filter(Boolean).join("\n") };
}

/* ─── menú: proponer y aplicar ─────────────────────────────── */

/** El toque de cada uno, corto y solo si dice algo. */
function extrasValidos(x: unknown): Extras | null {
  if (!x || typeof x !== "object") return null;
  const salida: Extras = {};
  for (const p of ["alejandro", "rut"] as Persona[]) {
    const t = String((x as Record<string, unknown>)[p] ?? "").trim().slice(0, 80);
    if (t && t !== "-" && !/^(nada|ninguno|igual)$/i.test(t)) salida[p] = t;
  }
  return Object.keys(salida).length ? salida : null;
}

const EXTRAS_ESQUEMA = {
  type: "object", additionalProperties: false, required: ["alejandro", "rut"],
  properties: {
    alejandro: { type: "string", description: "Su toque en este plato, máximo 60 caracteres, o vacío." },
    rut: { type: "string", description: "Su toque en este plato, máximo 60 caracteres, o vacío." },
  },
};

const MAX_HUECOS = 14; // una semana por petición: así cabe en el tiempo de Vercel

type HuecoPedido = { fecha: string; momento: Momento };

const clavePlato = (h: { fecha: string; momento: string }) => `${h.fecha}|${h.momento}`;

function lineaTurno(nombre: string, t: Turno | undefined): string {
  if (!t) return `${nombre}: sin horario apuntado`;
  if (t.tipo !== "trabajo") return `${nombre}: ${t.tipo}`;
  return `${nombre}: trabaja ${textoTramos(t.tramos)}`;
}

/** Rut se lleva tupper si ese día trabaja a la hora de comer (algún tramo pisa las 13:30–15:00). */
function rutLlevaTupper(t: Turno | undefined): boolean {
  return t?.tipo === "trabajo" && t.tramos.some((x) => x.inicio < "15:00" && x.fin > "13:30");
}

/** 1 = lunes … 7 = domingo */
function diaDeSemana(fecha: string): number {
  return ((new Date(`${fecha}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
}

function huecosValidos(huecos: HuecoPedido[], tope: number): HuecoPedido[] {
  const vistos = new Set<string>();
  return (Array.isArray(huecos) ? huecos : [])
    .filter((h) => h && /^\d{4}-\d{2}-\d{2}$/.test(h.fecha) && (h.momento === "comida" || h.momento === "cena"))
    .filter((h) => { const k = clavePlato(h); if (vistos.has(k)) return false; vistos.add(k); return true; })
    .slice(0, tope);
}

/**
 * Propone platos para unos huecos, sin guardar nada.
 * Los fijos con día van solos a su día; el resto lo decide la IA.
 */
async function proponer(
  huecos: HuecoPedido[], deseo: string, evitar: string[],
): Promise<{ ok: true; propuestas: Propuesta[]; sinUsar?: string[] } | { ok: false; error: string }> {
  const validos = huecosValidos(huecos, MAX_HUECOS);
  if (!validos.length) return { ok: false, error: "No hay huecos que rellenar." };

  const fechas = [...new Set(validos.map((h) => h.fecha))].sort();
  const desde = fechas[0];
  const hasta = fechas[fechas.length - 1];

  const [g, n, turnosRut, turnosAle, cercano, sistemaBase] = await Promise.all([
    gustos(),
    textoNevera(),
    getTurnos("rut", desde, hasta),
    getTurnos("alejandro", desde, hasta),
    // Lo que ya está en el menú alrededor, para no repetir
    supabase.from("super_plan").select("fecha, momento, receta_id, texto")
      .gte("fecha", sumarDias(desde, -7)).lte("fecha", sumarDias(hasta, 7)),
    voz(desde),
  ]);

  const recetaPorId = new Map(g.recetas.map((r) => [r.id, r]));
  const nombre = (id: string | null) => (id ? recetaPorId.get(id)?.nombre ?? "receta" : "");
  const pedido = new Set(validos.map(clavePlato));
  const cercanos = (cercano.data ?? []) as Hueco[];
  // Lo que se queda tal cual (fuera de los huecos que se piden)
  const fuera = cercanos.filter((h) => !pedido.has(clavePlato(h)));
  // Lo que se va a sustituir: la IA tiene que proponer otra cosa
  const sustituidos = cercanos.filter((h) => pedido.has(clavePlato(h)) && h.receta_id).map((h) => nombre(h.receta_id));

  const propuestas: Propuesta[] = [];
  const asignado = new Set<string>();

  // 1. Los fijos con día preferido, a su día (si no salen ya esa semana)
  for (const r of g.recetas.filter((x) => x.fijo && x.dia_fijo && x.valoracion !== "nunca")) {
    const candidatos = validos
      .filter((h) => diaDeSemana(h.fecha) === r.dia_fijo && !asignado.has(clavePlato(h)))
      .sort((a, b) => (a.momento === "cena" ? 0 : 1) - (b.momento === "cena" ? 0 : 1));
    const h = candidatos[0];
    if (!h) continue;
    const yaSale = fuera.some((x) => x.receta_id === r.id && x.fecha >= sumarDias(h.fecha, -3) && x.fecha <= sumarDias(h.fecha, 3));
    if (yaSale) continue;
    propuestas.push({ fecha: h.fecha, momento: h.momento, receta_id: r.id, receta: null });
    asignado.add(clavePlato(h));
  }

  // 2. El resto, la IA
  const paraIA = validos.filter((h) => !asignado.has(clavePlato(h)));
  if (!paraIA.length) return { ok: true, propuestas };

  const yaEnMenu = fuera
    .map((h) => `${h.fecha} ${h.momento}: ${h.receta_id ? nombre(h.receta_id) : h.texto ?? ""}`)
    .concat(propuestas.map((p) => `${p.fecha} ${p.momento}: ${nombre(p.receta_id)}`))
    .join("\n");

  const reutilizables = g.recetas
    .filter((r) => r.valoracion === "encanta" || r.valoracion === "bien" || (r.fijo && !r.dia_fijo && r.valoracion !== "nunca"))
    .map((r) => `- ${r.id} · ${r.nombre}${r.fijo ? " ⭐ fijo" : ""}${r.valoracion === "encanta" ? " ❤️" : ""}${r.ultima_vez ? ` (última vez ${r.ultima_vez})` : ""}`)
    .join("\n");

  const noRepetir = [...new Set([...evitar, ...sustituidos].map((x) => String(x).trim()).filter(Boolean))].slice(0, 40);

  const dias = [...new Set(paraIA.map((h) => h.fecha))].sort().map((f) => {
    const momentos = paraIA.filter((h) => h.fecha === f).map((h) => h.momento).join(" y ");
    const turnoRut = turnosRut.find((t) => t.fecha === f);
    const comida = paraIA.some((h) => h.fecha === f && h.momento === "comida")
      ? `\n   Comida: ${rutLlevaTupper(turnoRut) ? "Rut trabaja → TUPPER para ella (Alejandro come lo mismo en casa)" : "los dos comen en casa → sin tupper"}`
      : "";
    return `${f} (${fechaCorta(f)}) → hay que poner: ${momentos}\n   ${lineaTurno("Rut", turnoRut)} · ${lineaTurno("Alejandro", turnosAle.find((t) => t.fecha === f))}${comida}`;
  }).join("\n");

  const system = `${sistemaBase}

Ahora organizas su MENÚ de comidas y cenas. Reglas:
- Rellena exactamente los huecos que se piden, ni uno más.
- Las comidas marcadas TUPPER tienen que poder hacerse la noche antes y llevarse (comerse templadas o recalentadas en microondas): etiqueta "tupper". Las demás comidas son en casa: algo sencillo que se haga a mediodía en media hora como mucho, o que salga de la cena de la noche antes.
- Cuando toca tupper, piensa la cena de la noche antes y esa comida como UNA sesión de cocina: entre las dos, una hora como mucho, y mejor si comparten algún ingrediente o elaboración.
- Mira los horarios de cada día: si Rut sale a las 20:30 o más tarde, esa noche todo rápido (cena de 20 minutos como mucho: un revuelto, una tortilla, pollo a la plancha con ensalada, unas fajitas…). Los días que libran los dos, algo con más fundamento para cocinar juntos: un buen guiso, un arroz… ("para dos").
- Variedad: pollo unas tres veces por semana (nunca dos veces seguidas ni preparado igual), arroz al menos dos veces, legumbre 2 o 3 veces, como mucho un pescado y verdura todos los días.
- Sus platos FIJOS (⭐) son los suyos de siempre: ponlos a menudo, cada uno al menos una vez cada dos semanas si no están ya en el menú cerca. Los que les encantan o les gustan, puedes repetirlos más o menos en uno de cada cuatro huecos. En los dos casos, usa el id exacto en "reutilizar" y no repitas nada comido en los últimos 10 días.
- Nunca propongas nada de lo que NO quieren.
- Las recetas nuevas, para 2 raciones y SIN pasos (los pasos se piden aparte cuando los quieran ver).
- NOVEDADES: si ya tienen 8 o más platos suyos para repetir (abajo), usa sobre todo esos y propón solo 1 o 2 recetas nuevas por semana, que sean algo que no han probado nunca, con la etiqueta "nueva". Si tienen menos, puedes proponer más nuevas.

LOS DOS COMEN EL MISMO PLATO. Cada uno se sirve su parte de la olla (la app ya lo calcula). En "extras" pon, para cada uno, un toque corto según su objetivo, o vacío si no hace falta:
- A quien quiere ganar músculo: algo que sume energía y proteína sin cocinar aparte (+ aguacate, + un huevo, + pan, + queso, más arroz o patata…).
- A quien quiere definir: más verdura o ensalada y menos hidrato o salsa, o la proteína a la plancha en vez de rebozada si es fácil.
- A quien quiere mantenerse: normalmente vacío.
- Nunca le pongas a nadie algo que no le gusta.

LO QUE HAY EN CASA (te lo paso abajo, por orden de caducidad):
- Prioriza lo que ya tienen, empezando por lo que caduca antes.
- Lo marcado ⚠️ caduca en tres días o menos: tiene que salir sí o sí en algún plato, y en los primeros días de estos huecos.
- Lo congelado (❄️) úsalo si encaja, sin obligación de gastarlo.
- Que haya que comprar lo mínimo: presupuesto ajustado. Aprovecha un mismo ingrediente en varios platos de la semana antes que comprar otro.
- En las recetas nuevas, llama a lo que ya tienen igual que en la lista de casa, para que la compra lo descuente.

Sus gustos:
${g.texto}`;

  const usuario = `Huecos a rellenar y horarios de cada día:
${dias}

Lo que hay en casa:
${n.texto}

Platos que ya tienen en el menú cerca de estas fechas (no los repitas):
${yaEnMenu || "Ninguno."}
${noRepetir.length ? `\nNo propongas estos platos ni nada casi igual (los acaban de descartar o ya están propuestos): ${noRepetir.join("; ")}\n` : ""}
Platos suyos que puedes repetir (usa el id exacto en "reutilizar"):
${reutilizables || "Ninguno todavía."}
${deseo ? `\nLo que les apetece esta vez: ${deseo}` : ""}`;

  type Salida = {
    reutilizar: { fecha: string; momento: Momento; receta_id: string; extras: Extras }[];
    nuevas: { fecha: string; momento: Momento; receta: RecetaNueva; extras: Extras }[];
  };

  const salida = await pedir<Salida>({
    system,
    usuario,
    effort: "low",
    maxTokens: 16000,
    esquema: {
      type: "object",
      additionalProperties: false,
      required: ["reutilizar", "nuevas"],
      properties: {
        reutilizar: {
          type: "array",
          items: {
            type: "object", additionalProperties: false,
            required: ["fecha", "momento", "receta_id", "extras"],
            properties: {
              fecha: { type: "string", description: "AAAA-MM-DD" },
              momento: { type: "string", enum: ["comida", "cena"] },
              receta_id: { type: "string" },
              extras: EXTRAS_ESQUEMA,
            },
          },
        },
        nuevas: {
          type: "array",
          items: {
            type: "object", additionalProperties: false,
            required: ["fecha", "momento", "receta", "extras"],
            properties: {
              fecha: { type: "string", description: "AAAA-MM-DD" },
              momento: { type: "string", enum: ["comida", "cena"] },
              receta: RECETA_SIN_PASOS,
              extras: EXTRAS_ESQUEMA,
            },
          },
        },
      },
    },
  });

  if (!salida) return { ok: false, error: "La IA no ha podido preparar el menú. Prueba otra vez." };

  // Solo vale lo que se ha pedido, y cada hueco una vez
  const pedidoIA = new Set(paraIA.map(clavePlato));
  for (const r of salida.reutilizar ?? []) {
    const k = clavePlato(r);
    const receta = recetaPorId.get(r.receta_id);
    if (!pedidoIA.has(k) || asignado.has(k) || !receta || receta.valoracion === "nunca") continue;
    asignado.add(k);
    propuestas.push({ fecha: r.fecha, momento: r.momento, receta_id: r.receta_id, receta: null, extras: extrasValidos(r.extras) });
  }
  for (const n of salida.nuevas ?? []) {
    const k = clavePlato(n);
    if (!pedidoIA.has(k) || asignado.has(k) || !n.receta) continue;
    const receta = sanear(n.receta, false);
    // Una receta con nueces no entra en el menú, aunque la IA la proponga
    if (avisoAlergia(receta)) continue;
    asignado.add(k);
    propuestas.push({ fecha: n.fecha, momento: n.momento, receta_id: null, receta: { ...receta, origen: "ia" }, extras: extrasValidos(n.extras) });
  }

  propuestas.sort((a, b) => clavePlato(a).localeCompare(clavePlato(b)));
  return { ok: true, propuestas, sinUsar: await sinUsar(n.urgentes, propuestas) };
}

/**
 * Lo que caduca ya y ningún plato propuesto usa. La IA casi siempre
 * cumple, pero si no, que lo veáis antes de guardar.
 */
async function sinUsar(urgentes: ItemNevera[], propuestas: Propuesta[]): Promise<string[]> {
  if (!urgentes.length) return [];
  const ids = [...new Set(propuestas.map((p) => p.receta_id).filter((x): x is string => !!x))];
  const { data } = ids.length
    ? await supabase.from("super_recetas").select("ingredientes").in("id", ids)
    : { data: [] };
  const ingredientes = [
    ...((data ?? []) as Pick<Receta, "ingredientes">[]).flatMap((r) => r.ingredientes ?? []),
    ...propuestas.flatMap((p) => p.receta?.ingredientes ?? []),
  ].map((i) => i.nombre);
  return urgentes
    .filter((u) => !ingredientes.some((i) => mismoProducto(u.nombre, i)))
    .map((u) => u.nombre);
}

/**
 * La compra de unos platos recién guardados: suma sus ingredientes,
 * resta lo que hay en casa y añade a la lista lo que no estaba.
 */
async function prepararCompra(filas: Omit<Hueco, "id">[], quien: string): Promise<CompraDelMenu | null> {
  const ids = [...new Set(filas.map((f) => f.receta_id).filter((x): x is string => !!x))];
  if (!ids.length) return null;
  const [recetas, nevera, lista] = await Promise.all([
    supabase.from("super_recetas").select("*").in("id", ids),
    supabase.from("super_nevera").select("*").limit(1000),
    supabase.from("super_lista").select("*").limit(1000),
  ]);
  const { productos, yaTeneis } = calcularCompra(
    filas.map((f) => ({ ...f, id: "" })),
    (recetas.data ?? []) as Receta[],
    (nevera.data ?? []) as ItemNevera[],
  );
  const anadidos = await anadirALista(productos, "menu", quien, (lista.data ?? []) as ItemLista[]);
  if (anadidos === null) return null;
  return { faltan: productos.map((p) => p.nombre), anadidos, yaTeneis };
}

/** Guarda propuestas: crea las recetas nuevas, las pone en el menú y limpia lo sustituido. */
async function aplicar(propuestas: Propuesta[], quien: string, conCompra = false, conservar = false): Promise<RespuestaCocina> {
  const vistos = new Set<string>();
  const validas = (Array.isArray(propuestas) ? propuestas : [])
    .filter((p) => p && /^\d{4}-\d{2}-\d{2}$/.test(p.fecha) && (p.momento === "comida" || p.momento === "cena"))
    .filter((p) => (typeof p.receta_id === "string" && p.receta_id) || (p.receta && typeof p.receta === "object"))
    .filter((p) => { const k = clavePlato(p); if (vistos.has(k)) return false; vistos.add(k); return true; })
    .slice(0, 60);
  if (!validas.length) return { ok: false, error: "No hay nada que guardar." };

  // Las recetas que se reutilizan tienen que existir
  const ids = [...new Set(validas.map((p) => p.receta_id).filter((x): x is string => !!x))];
  const existentes = new Set<string>();
  if (ids.length) {
    const { data } = await supabase.from("super_recetas").select("id").in("id", ids);
    for (const r of (data ?? []) as { id: string }[]) existentes.add(r.id);
  }

  const filas: { fecha: string; momento: Momento; receta_id: string; raciones: number; hecho: boolean; texto: null; extras: Extras | null }[] = [];
  for (const p of validas) {
    if (p.receta_id && existentes.has(p.receta_id)) {
      filas.push({ fecha: p.fecha, momento: p.momento, receta_id: p.receta_id, raciones: 2, hecho: false, texto: null, extras: extrasValidos(p.extras) });
    }
  }

  // Lo que llega del navegador se vuelve a sanear y a comprobar
  const nuevas = validas
    .filter((p) => !p.receta_id && p.receta)
    .map((p) => ({ ...p, receta: sanear(p.receta as RecetaNueva, false) }))
    .filter((p) => !avisoAlergia(p.receta));

  if (nuevas.length) {
    const { data, error } = await supabase
      .from("super_recetas")
      .insert(nuevas.map((n) => ({ ...n.receta, origen: "ia", creada_por: quien })))
      .select("id");
    if (error || !data) return { ok: false, error: "No se han podido guardar las recetas nuevas." };
    // Supabase devuelve las filas en el orden en que se insertaron
    nuevas.forEach((n, i) => {
      const id = (data[i] as { id: string } | undefined)?.id;
      if (id) filas.push({ fecha: n.fecha, momento: n.momento, receta_id: id, raciones: 2, hecho: false, texto: null, extras: extrasValidos(n.extras) });
    });
  }

  if (!filas.length) return { ok: false, error: "No se ha podido guardar nada." };

  // Lo que había en esos huecos antes de cambiarlo (cuando se rehace la semana)
  const fechas = filas.map((f) => f.fecha).sort();
  const { data: previos } = await supabase.from("super_plan").select("fecha, momento, receta_id")
    .gte("fecha", fechas[0]).lte("fecha", fechas[fechas.length - 1]);
  const claves = new Set(filas.map(clavePlato));
  const antes = ((previos ?? []) as Hueco[])
    .filter((h) => h.receta_id && claves.has(clavePlato(h)))
    .map((h) => h.receta_id as string);

  const { error } = await supabase.from("super_plan").upsert(filas, { onConflict: "fecha,momento" });
  if (error) return { ok: false, error: "No se ha podido guardar el menú." };

  // Las recetas sustituidas que puso la IA y nadie llegó a cocinar, valorar ni
  // marcar como fijas, fuera: así el recetario no se llena de platos que no quisisteis
  // Con "conservar" (el 🔄 de un plato) no se borra aún: así se puede deshacer
  const viejas = conservar ? [] : [...new Set(antes)].filter((id) => !filas.some((f) => f.receta_id === id));
  if (viejas.length) {
    const { data: siguen } = await supabase.from("super_plan").select("receta_id").in("receta_id", viejas);
    const usadas = new Set(((siguen ?? []) as { receta_id: string }[]).map((x) => x.receta_id));
    const sobran = viejas.filter((id) => !usadas.has(id));
    if (sobran.length) {
      await supabase.from("super_recetas").delete()
        .in("id", sobran).eq("origen", "ia").eq("veces", 0).eq("fijo", false).is("valoracion", null);
    }
  }

  // El menú ya está guardado: si la compra falla, se prepara luego desde la lista
  const compra = conCompra ? await prepararCompra(filas, quien) : null;
  return { ok: true, rellenados: filas.length, ...(compra ? { compra } : {}) };
}

/** Proponer y guardar de una vez: para el 🔄 de un plato y para completar la compra. */
async function plan(huecos: HuecoPedido[], deseo: string, quien: string, conservar = false): Promise<RespuestaCocina> {
  const p = await proponer(huecos, deseo, []);
  if (!p.ok) return p;
  if (!p.propuestas.length) return { ok: false, error: "La IA no ha propuesto nada. Prueba otra vez." };
  return aplicar(p.propuestas, quien, false, conservar);
}

/* ─── un plato desde una foto ──────────────────────────────── */

/** Solo fotos subidas a la propia app: la IA no abre enlaces de fuera. */
function fotoDeLaApp(fotoUrl: string): URL | null {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  try {
    const url = new URL(fotoUrl);
    if (!base || url.origin !== new URL(base).origin || !url.pathname.includes("/storage/v1/object/public/")) return null;
    return url;
  } catch {
    return null;
  }
}

async function desdeFoto(fotoUrl: string, texto: string): Promise<RespuestaCocina> {
  const url = fotoDeLaApp(fotoUrl);
  if (!url) return { ok: false, error: "Esa foto no es de la app." };

  const sistemaBase = await voz(hoyEnMadrid());
  const salida = await pedir<{ encontrada: boolean; receta: RecetaNueva }>({
    system: `${sistemaBase}

Te enseñan la foto de un plato que han cocinado ELLOS en casa. Reconócelo y escribe su receta como la harían en casa: 2 raciones, ingredientes con cantidades, pasos y valores nutricionales por ración estimados a partir de lo que se ve.
- Es su plato: respétalo tal cual aunque no siga las normas de estilo de arriba.
- Si te dicen qué es o cómo lo hicieron, hazles caso por encima de lo que veas.
- Si en la foto no hay comida, pon "encontrada" a false y rellena lo demás con lo mínimo.`,
    usuario: [
      { type: "image", source: { type: "url", url: url.toString() } },
      { type: "text", text: texto.trim() ? `Lo que nos cuentan: ${texto.trim().slice(0, 500)}` : "¿Qué plato es y cómo se hace?" },
    ],
    effort: "low",
    maxTokens: 6000,
    esquema: {
      type: "object", additionalProperties: false,
      required: ["encontrada", "receta"],
      properties: { encontrada: { type: "boolean" }, receta: RECETA_COMPLETA },
    },
  });

  if (!salida) return { ok: false, error: "La IA no ha podido ver la foto. Prueba otra vez." };
  if (!salida.encontrada) return { ok: false, error: "En esa foto no veo ningún plato. Prueba con otra." };
  return {
    ok: true,
    recetas: [conAviso({ ...sanear(salida.receta, true), origen: "nuestra", foto_url: url.toString(), valoracion: "encanta" })],
  };
}

/* ─── inventario: la nevera por fotos ──────────────────────── */

const MAX_FOTOS = 6;
const UBICACIONES_ENUM = Object.keys(UBICACIONES) as Ubicacion[];

async function inventario(fotos: string[]): Promise<RespuestaCocina> {
  const urls = [...new Set(fotos)]
    .map(fotoDeLaApp)
    .filter((u): u is URL => !!u)
    .slice(0, MAX_FOTOS);
  if (!urls.length) return { ok: false, error: "Haz al menos una foto de la nevera." };

  const hoy = hoyEnMadrid();
  type Visto = { nombre: string; cantidad: string; seccion: Seccion; ubicacion: Ubicacion; caduca: string; caduca_estimada: boolean };

  const salida = await pedir<{ productos: Visto[] }>({
    system: `Haces el inventario de la cocina de una pareja a partir de fotos de su nevera, su congelador y su despensa. Hoy es ${hoy}.
Apunta cada producto que se vea, UNA vez (si sale en varias fotos, una sola línea):
- nombre: genérico, como en un súper español y sin marca ("Leche semidesnatada", "Pechuga de pollo", "Yogur natural", "Tomate frito").
- cantidad: aproximada y corta, como se diría en casa ("1 l", "medio paquete", "3 ud", "unos 400 g"). Vacío si no se puede saber.
- seccion: la del súper donde se compra.
- ubicacion: nevera, congelador o despensa, según la foto en la que sale.
- caduca: AAAA-MM-DD. Si se lee en la etiqueta, esa fecha y caduca_estimada false. Si es un fresco sin fecha visible (fruta, verdura, carne o pescado de mercado, algo ya abierto), estímala a partir de hoy con criterio prudente y caduca_estimada true. Lo congelado y lo de despensa sin fecha legible, vacío.
- No apuntes lo que no se distinga bien, los envases claramente vacíos ni lo que no sea comida o bebida.`,
    usuario: [
      ...urls.map((u) => ({ type: "image" as const, source: { type: "url" as const, url: u.toString() } })),
      { type: "text", text: `${urls.length === 1 ? "Esta es la foto" : `Estas son las ${urls.length} fotos`}. Haz el inventario.` },
    ],
    effort: "low",
    maxTokens: 8000,
    esquema: {
      type: "object", additionalProperties: false, required: ["productos"],
      properties: {
        productos: {
          type: "array",
          items: {
            type: "object", additionalProperties: false,
            required: ["nombre", "cantidad", "seccion", "ubicacion", "caduca", "caduca_estimada"],
            properties: {
              nombre: { type: "string" },
              cantidad: { type: "string", description: "Aproximada; vacío si no se sabe." },
              seccion: { type: "string", enum: SECCIONES_ENUM },
              ubicacion: { type: "string", enum: UBICACIONES_ENUM },
              caduca: { type: "string", description: "AAAA-MM-DD, o vacío." },
              caduca_estimada: { type: "boolean" },
            },
          },
        },
      },
    },
  });

  if (!salida) return { ok: false, error: "La IA no ha podido ver las fotos. Prueba otra vez." };

  // Fechas dentro de lo razonable y cada producto una vez por sitio
  const fechaValida = (f: string) => /^\d{4}-\d{2}-\d{2}$/.test(f) && f >= sumarDias(hoy, -30) && f <= sumarDias(hoy, 3650);
  const productos: ProductoInventario[] = [];
  for (const v of salida.productos ?? []) {
    const nombre = String(v.nombre ?? "").trim().slice(0, 80);
    if (!nombre) continue;
    const seccion = v.seccion in SECCIONES ? v.seccion : seccionDe(nombre);
    const ubicacion = UBICACIONES_ENUM.includes(v.ubicacion) ? v.ubicacion : ubicacionDe(seccion);
    if (productos.some((p) => p.ubicacion === ubicacion && mismoProducto(p.nombre, nombre))) continue;
    const caduca = fechaValida(String(v.caduca ?? "")) ? v.caduca : null;
    productos.push({
      nombre,
      cantidad: String(v.cantidad ?? "").trim().slice(0, 40) || null,
      seccion,
      ubicacion,
      caduca,
      caduca_estimada: !!caduca && v.caduca_estimada === true,
    });
  }

  if (!productos.length) return { ok: false, error: "En las fotos no veo nada que apuntar. Prueba con más luz o más cerca." };
  return { ok: true, inventario: productos };
}

/* ─── nevera ───────────────────────────────────────────────── */

async function desdeNevera(deseo: string): Promise<RespuestaCocina> {
  const [g, n, sistemaBase] = await Promise.all([gustos(), textoNevera(), voz(hoyEnMadrid())]);
  if (!n.items.length && !deseo) {
    return { ok: false, error: "Apunta antes lo que tenéis en la nevera, o escribe qué os apetece." };
  }

  const salida = await pedir<{ recetas: RecetaNueva[] }>({
    system: `${sistemaBase}

Ahora te enseñan lo que tienen en la nevera y la despensa. Propón TRES recetas originales y distintas entre sí:
- Aprovecha sobre todo lo que tienen, empezando por lo que caduca antes.
- Puedes suponer básicos de despensa (aceite, sal, especias, ajo, harina, arroz o pasta). Como mucho, 2 o 3 cosas más que haya que comprar.
- Una muy rápida (15 minutos), una con calma y un clásico de casa de los de toda la vida.
- 2 raciones cada una, con pasos.
- Nada de lo que NO quieren.

Sus gustos:
${g.texto}`,
    usuario: `En casa hay:\n${n.texto}${deseo ? `\n\nLo que les apetece: ${deseo}` : ""}`,
    effort: "low",
    maxTokens: 12000,
    esquema: {
      type: "object", additionalProperties: false, required: ["recetas"],
      properties: { recetas: { type: "array", items: RECETA_COMPLETA } },
    },
  });

  if (!salida?.recetas?.length) return { ok: false, error: "La IA no ha podido proponer nada. Prueba otra vez." };
  return { ok: true, recetas: salida.recetas.slice(0, 3).map((r) => conAviso(sanear(r, true))) };
}

/* ─── receta a partir de una idea ──────────────────────────── */

async function desdeIdea(texto: string): Promise<RespuestaCocina> {
  const idea = texto.trim().slice(0, 1500);
  if (!idea) return { ok: false, error: "Escribe qué receta queréis." };
  const [g, sistemaBase] = await Promise.all([gustos(), voz(hoyEnMadrid())]);

  const salida = await pedir<RecetaNueva>({
    system: `${sistemaBase}

Te piden UNA receta. Si la idea es vaga ("algo con pollo", "una cena ligera"), elige un plato español de toda la vida que encaje. Si es un plato concreto, haz la mejor versión casera de ese plato. 2 raciones salvo que digan otra cosa, con pasos.

Sus gustos:
${g.texto}`,
    usuario: idea,
    effort: "low",
    maxTokens: 6000,
    esquema: RECETA_COMPLETA,
  });

  if (!salida) return { ok: false, error: "La IA no ha podido escribir la receta. Prueba otra vez." };
  return { ok: true, recetas: [conAviso({ ...sanear(salida, true), origen: "ia" })] };
}

/* ─── importar desde un enlace ─────────────────────────────── */

const HOSTS_PROHIBIDOS = /^(localhost|127\.|0\.|10\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[|::|.*\.local$|.*\.internal$)/i;

function urlSegura(texto: string): URL | null {
  try {
    const u = new URL(texto);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (HOSTS_PROHIBIDOS.test(u.hostname)) return null;
    // Sin IPs a pelo: una receta siempre vive en un dominio
    if (/^\d+\.\d+\.\d+\.\d+$/.test(u.hostname)) return null;
    return u;
  } catch {
    return null;
  }
}

/** Descarga con redirecciones a mano, comprobando cada salto. */
async function descargar(url: URL, aceptar = "text/html,application/json"): Promise<string | null> {
  let actual = url;
  for (let salto = 0; salto < 4; salto++) {
    let r: Response;
    try {
      r = await fetch(actual, {
        redirect: "manual",
        signal: AbortSignal.timeout(8000),
        headers: {
          "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
          "Accept": aceptar,
          "Accept-Language": "es-ES,es;q=0.9",
        },
      });
    } catch {
      return null;
    }
    if (r.status >= 300 && r.status < 400) {
      const destino = r.headers.get("location");
      const siguiente = destino ? urlSegura(new URL(destino, actual).toString()) : null;
      if (!siguiente) return null;
      actual = siguiente;
      continue;
    }
    if (!r.ok) return null;
    const cuerpo = await r.text();
    return cuerpo.slice(0, 1_500_000);
  }
  return null;
}

function meta(html: string, nombre: string): string | null {
  const patron = new RegExp(`<meta[^>]+(?:property|name)=["']${nombre}["'][^>]*content=["']([^"']*)["']`, "i");
  const inverso = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${nombre}["']`, "i");
  return html.match(patron)?.[1] ?? html.match(inverso)?.[1] ?? null;
}

function desentidad(t: string): string {
  return t
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}

/** Si la página trae su receta en datos estructurados (schema.org), se usa tal cual. */
function recetaEstructurada(html: string): string | null {
  const bloques = [...html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)];
  const esReceta = (o: unknown): o is Record<string, unknown> => {
    if (!o || typeof o !== "object") return false;
    const tipo = (o as Record<string, unknown>)["@type"];
    return tipo === "Recipe" || (Array.isArray(tipo) && tipo.includes("Recipe"));
  };
  for (const b of bloques) {
    try {
      const datos: unknown = JSON.parse(b[1].trim());
      const grafo = (datos && typeof datos === "object" && !Array.isArray(datos))
        ? ((datos as Record<string, unknown>)["@graph"] as unknown[] | undefined) ?? []
        : [];
      const candidatos: unknown[] = Array.isArray(datos) ? datos : [datos, ...grafo];
      const receta = candidatos.find(esReceta);
      if (receta) return JSON.stringify(receta).slice(0, 20_000);
    } catch { /* bloque roto: al siguiente */ }
  }
  return null;
}

function soloTexto(html: string): string {
  return desentidad(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
  ).replace(/\s+/g, " ").trim().slice(0, 15_000);
}

/** Lo que se puede leer de un enlace. TikTok, por su vista previa oficial (oEmbed). */
async function leerEnlace(url: URL): Promise<string | null> {
  const host = url.hostname.replace(/^www\./, "");

  if (host === "tiktok.com" || host.endsWith(".tiktok.com")) {
    const oembed = await descargar(new URL(`https://www.tiktok.com/oembed?url=${encodeURIComponent(url.toString())}`), "application/json");
    if (oembed) {
      try {
        const d = JSON.parse(oembed) as { title?: string; author_name?: string };
        if (d.title) return `Vídeo de TikTok de @${d.author_name ?? "alguien"}. Descripción del vídeo:\n${d.title}`;
      } catch { /* sigue con la página */ }
    }
  }

  const html = await descargar(url);
  if (!html) return null;

  const estructurada = recetaEstructurada(html);
  if (estructurada) return `Receta publicada en ${host} (datos estructurados):\n${estructurada}`;

  const titulo = meta(html, "og:title") ?? html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] ?? "";
  const descripcion = meta(html, "og:description") ?? meta(html, "description") ?? "";
  return `Página de ${host}.\nTítulo: ${desentidad(titulo)}\nDescripción: ${desentidad(descripcion)}\nTexto:\n${soloTexto(html)}`;
}

async function importar(texto: string): Promise<RespuestaCocina> {
  const entrada = texto.trim().slice(0, 8000);
  if (!entrada) return { ok: false, error: "Pega un enlace o el texto de la receta." };

  // Del texto compartido nos quedamos con el enlace, si lo hay
  const suelto = entrada.match(/https?:\/\/[^\s"'<>]+/)?.[0] ?? null;
  let contenido = entrada;
  let enlace: string | null = null;

  if (suelto) {
    const url = urlSegura(suelto);
    if (!url) return { ok: false, error: "Ese enlace no se puede abrir." };
    enlace = url.toString();
    const leido = await leerEnlace(url);
    if (!leido) return { ok: false, error: "No he podido leer ese enlace. Prueba a pegar el texto de la receta." };
    const resto = entrada.replace(suelto, "").trim();
    contenido = resto ? `${leido}\n\nLo que escribieron al compartirlo: ${resto}` : leido;
  }

  const sistemaBase = await voz(hoyEnMadrid());
  const salida = await pedir<{ encontrada: boolean; receta: RecetaNueva; supuesto: string }>({
    system: `${sistemaBase}

Te pasan una receta vista en internet (TikTok, Pinterest, un blog…) o escrita a mano. Conviértela en una ficha clara para su recetario, en español:
- Respeta el plato original. No lo cambies por otro, aunque lleve algo que no encaje con su cocina o sus normas: eso se avisa aparte.
- Si faltan cantidades o pasos (pasa mucho en TikTok), complétalos con criterio de cocinera, para 2 raciones, y explica en "supuesto" qué has tenido que imaginar. Si no has supuesto nada, deja "supuesto" vacío.
- Si necesita algo que no tienen en la cocina, dilo en "supuesto" y, si se puede, explica cómo adaptarlo.
- Si en el contenido no hay ninguna receta reconocible, pon "encontrada" a false y rellena lo demás con lo mínimo.`,
    usuario: contenido,
    effort: "low",
    maxTokens: 8000,
    esquema: {
      type: "object", additionalProperties: false,
      required: ["encontrada", "receta", "supuesto"],
      properties: {
        encontrada: { type: "boolean" },
        receta: RECETA_COMPLETA,
        supuesto: { type: "string" },
      },
    },
  });

  if (!salida) return { ok: false, error: "La IA no ha podido leer la receta. Prueba otra vez." };
  if (!salida.encontrada) return { ok: false, error: "Ahí no he encontrado ninguna receta. Prueba a pegar el texto." };

  return {
    ok: true,
    recetas: [conAviso({
      ...sanear(salida.receta, true),
      origen: enlace ? "enlace" : "nuestra",
      enlace,
      nota: salida.supuesto?.trim() ? `Completado por la IA: ${salida.supuesto.trim()}` : null,
    })],
  };
}

/* ─── pasos de una receta guardada ─────────────────────────── */

async function pasos(recetaId: string): Promise<RespuestaCocina> {
  const { data } = await supabase.from("super_recetas").select("*").eq("id", recetaId).maybeSingle();
  const receta = data as Receta | null;
  if (!receta) return { ok: false, error: "Esa receta ya no existe." };

  const ingredientes = (receta.ingredientes ?? [])
    .map((i) => `- ${i.nombre}: ${i.cantidad ? `${i.cantidad} ${i.unidad}` : "al gusto"}`)
    .join("\n");

  const sistemaBase = await voz(hoyEnMadrid());
  const salida = await pedir<{ pasos: string[] }>({
    system: `${sistemaBase}

Escribe la elaboración de una receta que ya tienen: pasos claros, en orden, uno por elemento, con fuegos, tiempos y el punto exacto que hay que buscar. Usa sus ingredientes y cantidades; no añadas otros salvo básicos de despensa. Entre 4 y 10 pasos. Si es para tupper, termina con cómo guardarla y recalentarla. Un último consejo para que quede de 10.`,
    usuario: `Receta: ${receta.nombre}${receta.descripcion ? `\n${receta.descripcion}` : ""}\nRaciones: ${receta.raciones}\nIngredientes:\n${ingredientes || "(sin apuntar: elige tú los de la versión clásica)"}`,
    effort: "low",
    maxTokens: 4000,
    esquema: {
      type: "object", additionalProperties: false, required: ["pasos"],
      properties: { pasos: { type: "array", items: { type: "string" } } },
    },
  });

  const lista = (salida?.pasos ?? []).map((p) => String(p).trim()).filter(Boolean);
  if (!lista.length) return { ok: false, error: "La IA no ha podido escribir los pasos. Prueba otra vez." };

  const { data: actualizada, error } = await supabase
    .from("super_recetas")
    .update({ pasos: lista, updated_at: new Date().toISOString() })
    .eq("id", recetaId).select().single();
  if (error || !actualizada) return { ok: false, error: "No se han podido guardar los pasos." };
  return { ok: true, receta: actualizada as Receta };
}

/* ─── otra versión de una receta suya ──────────────────────── */

async function variante(recetaId: string, idea: string, quien: string): Promise<RespuestaCocina> {
  const { data } = await supabase.from("super_recetas").select("*").eq("id", recetaId).maybeSingle();
  const original = data as Receta | null;
  if (!original) return { ok: false, error: "Esa receta ya no existe." };

  const ingredientes = (original.ingredientes ?? [])
    .map((i) => `- ${i.nombre}: ${i.cantidad ? `${i.cantidad} ${i.unidad}` : "al gusto"}`).join("\n");
  const [sistemaBase, n] = await Promise.all([voz(hoyEnMadrid()), textoNevera()]);

  const salida = await pedir<RecetaNueva>({
    system: `${sistemaBase}

Te piden OTRA VERSIÓN de un plato suyo: que se reconozca como el mismo plato, pero con un cambio que lo haga distinto (otra proteína, otra forma de cocinarlo, otra salsa o guarnición, otro relleno…). Nada de convertirlo en otra cosa ni de fusión rara.
- Si te dicen qué cambio quieren, haz exactamente eso.
- Si tienen apuntado cómo lo hacen ellos, parte de ahí.
- Si encaja, aprovecha algo de lo que hay en casa.
- 2 raciones, con pasos. El nombre tiene que dejar claro qué cambia ("Lentejas con chorizo… al estilo de la abuela", "Pizza de tortilla de trigo con pollo y barbacoa").`,
    usuario: `Plato: ${original.nombre}${original.descripcion ? `\n${original.descripcion}` : ""}
Ingredientes:
${ingredientes || "(sin apuntar)"}${original.como_la_hacemos ? `\nCómo lo hacen ellos: ${original.como_la_hacemos}` : ""}
${idea.trim() ? `\nEl cambio que quieren: ${idea.trim().slice(0, 300)}` : "\nElige tú el cambio."}

En casa hay:
${n.texto}`,
    effort: "low",
    maxTokens: 6000,
    esquema: RECETA_COMPLETA,
  });

  if (!salida) return { ok: false, error: "La IA no ha podido pensar otra versión. Prueba otra vez." };
  const receta = conAviso(sanear(salida, true));
  if (avisoAlergia(receta)) return { ok: false, error: "La versión que ha salido lleva frutos secos. Prueba otra vez." };

  const { data: creada, error } = await supabase
    .from("super_recetas")
    .insert({ ...receta, origen: "ia", creada_por: quien, variante_de: original.id })
    .select().single();
  if (error || !creada) return { ok: false, error: "No se ha podido guardar la versión nueva." };
  return { ok: true, receta: creada as Receta };
}

/* ─── merienda según el objetivo ───────────────────────────── */

async function merienda(persona: Persona): Promise<RespuestaCocina> {
  const hoy = hoyEnMadrid();
  const [ps, n, sistemaBase, hoyPlan] = await Promise.all([
    perfiles(),
    textoNevera(),
    voz(hoy),
    menuConRecetas(hoy, hoy),
  ]);
  const p = ps.find((x) => x.persona === persona);
  if (!p) return { ok: false, error: "Antes, rellena sus datos en Ajustes (⚙️)." };
  const nec = necesidades(p);
  const o = OBJETIVOS[p.objetivo] ?? OBJETIVOS.mantener;
  const comidas = hoyPlan.huecos
    .map((h) => `${h.momento}: ${h.receta_id ? hoyPlan.recetas.get(h.receta_id)?.nombre ?? "" : h.texto ?? ""}`)
    .filter((x) => x.split(": ")[1]).join(" · ");

  const salida = await pedir<{ meriendas: Merienda[] }>({
    system: `${sistemaBase}

Ahora propones MERIENDAS (o algo de media tarde o de después del gimnasio) para ${NOMBRE[persona]}, que quiere ${o.label.toLowerCase()} (unas ${nec.kcal} kcal y ${nec.proteinas} g de proteína al día).
- TRES ideas distintas, de casa y sencillas (5 minutos, sin cocinar casi): tostadas, bocadillos, yogur con algo, batido con la batidora si la tienen, pan con tomate…
- Que sumen lo que necesita su objetivo: para ganar músculo, una merienda potente (400-600 kcal y 25-35 g de proteína); para definir, ligera y con proteína (150-250 kcal); para mantenerse, algo intermedio.
- Sobre todo con lo que hay en casa.${p.no_le_gusta ? ` A ${NOMBRE[persona]} no le gusta tanto: ${p.no_le_gusta}.` : ""}
- "detalle": cantidades concretas en una frase. kcal y proteínas estimadas.`,
    usuario: `Hoy comen: ${comidas || "sin apuntar"}.

En casa hay:
${n.texto}`,
    effort: "low",
    maxTokens: 3000,
    esquema: {
      type: "object", additionalProperties: false, required: ["meriendas"],
      properties: {
        meriendas: {
          type: "array",
          items: {
            type: "object", additionalProperties: false, required: ["nombre", "detalle", "kcal", "proteinas"],
            properties: {
              nombre: { type: "string" },
              detalle: { type: "string" },
              kcal: { type: "integer" },
              proteinas: { type: "integer" },
            },
          },
        },
      },
    },
  });

  const meriendas = (salida?.meriendas ?? [])
    .filter((m) => m && String(m.nombre ?? "").trim())
    .slice(0, 3)
    .map((m) => ({
      nombre: String(m.nombre).trim().slice(0, 80),
      detalle: String(m.detalle ?? "").trim().slice(0, 240),
      kcal: Math.max(0, Math.min(2000, Math.round(Number(m.kcal) || 0))),
      proteinas: Math.max(0, Math.min(200, Math.round(Number(m.proteinas) || 0))),
    }))
    .filter((m) => !avisoAlergia({ nombre: m.nombre, ingredientes: [], pasos: [m.detalle] }));
  if (!meriendas.length) return { ok: false, error: "La IA no ha podido pensar meriendas. Prueba otra vez." };
  return { ok: true, meriendas };
}

/* ─── ticket de la compra ──────────────────────────────────── */

async function ticket(fotoUrl: string): Promise<RespuestaCocina> {
  const url = fotoDeLaApp(fotoUrl);
  if (!url) return { ok: false, error: "Esa foto no es de la app." };
  const hoy = hoyEnMadrid();

  type Linea = { nombre: string; cantidad: string; precio: number; seccion: Seccion };
  const salida = await pedir<{ es_ticket: boolean; tienda: string; fecha: string; total: number; lineas: Linea[] }>({
    system: `Lees el ticket de la compra de un supermercado español a partir de una foto. Hoy es ${hoy}.
- Una línea por producto comprado. "nombre": genérico y claro, como se diría en casa, sin marca y sin abreviaturas de ticket ("PECH.POLLO FIL" → "Pechuga de pollo", "LECHE S/LACT" → "Leche sin lactosa").
- "cantidad": lo que se ha comprado, corto: el peso si lo pone ("0,532 kg" → "532 g"), las unidades si son varias ("2 ud"), el envase si se deduce ("1 l", "pack 6"). Vacío si es una unidad sin más datos.
- "precio": el importe total de esa línea en euros (con el descuento ya restado si lo hay justo debajo).
- "seccion": la del súper donde se compra.
- No apuntes bolsas, cupones, totales, IVA ni formas de pago.
- "tienda": el nombre del súper; "fecha": AAAA-MM-DD del ticket (vacío si no se lee); "total": el total pagado.
- Si la foto no es un ticket de compra, "es_ticket" false.`,
    usuario: [
      { type: "image", source: { type: "url", url: url.toString() } },
      { type: "text", text: "Lee este ticket." },
    ],
    effort: "low",
    maxTokens: 8000,
    esquema: {
      type: "object", additionalProperties: false, required: ["es_ticket", "tienda", "fecha", "total", "lineas"],
      properties: {
        es_ticket: { type: "boolean" },
        tienda: { type: "string" },
        fecha: { type: "string", description: "AAAA-MM-DD, o vacío." },
        total: { type: "number" },
        lineas: {
          type: "array",
          items: {
            type: "object", additionalProperties: false, required: ["nombre", "cantidad", "precio", "seccion"],
            properties: {
              nombre: { type: "string" },
              cantidad: { type: "string" },
              precio: { type: "number" },
              seccion: { type: "string", enum: SECCIONES_ENUM },
            },
          },
        },
      },
    },
  });

  if (!salida) return { ok: false, error: "La IA no ha podido leer el ticket. Prueba otra vez." };
  if (!salida.es_ticket) return { ok: false, error: "Eso no parece un ticket. Prueba con otra foto, que se vea entero." };

  const euros = (n: unknown) => (typeof n === "number" && Number.isFinite(n) && n >= 0 && n < 10000 ? Math.round(n * 100) / 100 : null);
  const lineas: ProductoComprado[] = (salida.lineas ?? [])
    .filter((l) => l && String(l.nombre ?? "").trim())
    .slice(0, 120)
    .map((l) => {
      const nombre = String(l.nombre).trim().slice(0, 80);
      return {
        nombre,
        cantidad: String(l.cantidad ?? "").trim().slice(0, 40) || null,
        precio: euros(l.precio),
        seccion: SECCIONES_ENUM.includes(l.seccion) ? l.seccion : seccionDe(nombre),
      };
    });
  if (!lineas.length) return { ok: false, error: "No he podido leer ningún producto. Prueba con más luz." };

  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(salida.fecha) && salida.fecha <= hoy && salida.fecha >= sumarDias(hoy, -60) ? salida.fecha : hoy;
  const t: Ticket = { tienda: String(salida.tienda ?? "").trim().slice(0, 60) || null, fecha, total: euros(salida.total), lineas };
  return { ok: true, ticket: t };
}

/* ─── lo del menú de unas fechas, con sus recetas ──────────── */

async function menuConRecetas(desde: string, hasta: string): Promise<{ huecos: Hueco[]; recetas: Map<string, Receta> }> {
  const { data } = await supabase.from("super_plan").select("*").gte("fecha", desde).lte("fecha", hasta).order("fecha");
  const huecos = (data ?? []) as Hueco[];
  const ids = [...new Set(huecos.map((h) => h.receta_id).filter((x): x is string => !!x))];
  const recetas = new Map<string, Receta>();
  if (ids.length) {
    const { data: rs } = await supabase.from("super_recetas").select("*").in("id", ids);
    for (const r of (rs ?? []) as Receta[]) recetas.set(r.id, r);
  }
  return { huecos, recetas };
}

/* ─── batch cooking ────────────────────────────────────────── */

async function batch(desde: string, hasta: string): Promise<RespuestaCocina> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(desde) || !/^\d{4}-\d{2}-\d{2}$/.test(hasta) || hasta < desde) {
    return { ok: false, error: "Fechas incorrectas." };
  }
  const { huecos, recetas } = await menuConRecetas(desde, hasta);
  const conReceta = huecos.filter((h) => h.receta_id && recetas.has(h.receta_id));
  if (!conReceta.length) return { ok: false, error: "No hay platos en el menú para esos días. Planificad antes la semana." };

  const lineas = conReceta.map((h) => {
    const r = recetas.get(h.receta_id!)!;
    const ings = (r.ingredientes ?? []).map((i) => `${i.nombre}${i.cantidad ? ` ${i.cantidad} ${i.unidad}` : ""}`).join(", ");
    return `- ${h.fecha} ${h.momento}: ${r.nombre} (${r.tiempo_min ?? "?"} min). Ingredientes: ${ings}`;
  }).join("\n");

  const sistemaBase = await voz(desde);
  const salida = await pedir<SesionBatch>({
    system: `${sistemaBase}

Ahora organizas una sesión de BATCH COOKING: cocinar de una sentada lo que se pueda adelantar de los platos de esos días.
- Un plan cronológico realista con lo que tienen en su cocina: qué empezar primero, qué se hace en paralelo mientras algo cuece, cuándo ir montando tuppers. "minuto" es cuándo empieza cada tarea desde el inicio.
- Adelanta solo lo que aguanta bien (bases, legumbres, cereales, salsas, proteínas cocinadas, verdura asada o cortada). Lo que hay que hacer al momento, dilo.
- Para cada plato, cómo guardarlo y cuántos días aguanta en nevera; si conviene congelar, dilo.
- Tono cercano, sin tecnicismos. "titular" es una frase corta y animada; "consejo", un truco práctico.`,
    usuario: `Platos del menú entre ${fechaCorta(desde)} y ${fechaCorta(hasta)}:\n${lineas}`,
    effort: "medium",
    maxTokens: 8000,
    esquema: {
      type: "object", additionalProperties: false,
      required: ["titular", "duracion_min", "pasos", "guardar", "consejo"],
      properties: {
        titular: { type: "string" },
        duracion_min: { type: "integer" },
        pasos: {
          type: "array",
          items: {
            type: "object", additionalProperties: false, required: ["minuto", "tarea", "para"],
            properties: {
              minuto: { type: "integer" },
              tarea: { type: "string" },
              para: { type: "string", description: "Para qué plato o platos es." },
            },
          },
        },
        guardar: {
          type: "array",
          items: {
            type: "object", additionalProperties: false, required: ["plato", "como", "dias"],
            properties: {
              plato: { type: "string" },
              como: { type: "string" },
              dias: { type: "integer" },
            },
          },
        },
        consejo: { type: "string" },
      },
    },
  });

  if (!salida?.pasos?.length) return { ok: false, error: "La IA no ha podido organizar la sesión. Prueba otra vez." };
  return { ok: true, batch: salida };
}

/* ─── resumen de la semana ─────────────────────────────────── */

async function resumen(lunes: string): Promise<RespuestaCocina> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(lunes)) return { ok: false, error: "Fecha incorrecta." };
  const domingo = sumarDias(lunes, 6);
  const { huecos, recetas } = await menuConRecetas(lunes, domingo);
  if (!huecos.length) return { ok: false, error: "Esa semana no hay nada en el menú." };

  const lineas = huecos.map((h) => {
    const r = h.receta_id ? recetas.get(h.receta_id) : null;
    if (!r) return `- ${h.fecha} ${h.momento}: ${h.texto ?? "sin apuntar"}`;
    const n = r.kcal_racion !== null
      ? ` · ${r.kcal_racion} kcal, ${r.proteinas_racion ?? "?"} g prot, ${r.hidratos_racion ?? "?"} g hidratos, ${r.grasas_racion ?? "?"} g grasa, ${r.fibra_racion ?? "?"} g fibra`
      : "";
    const ings = (r.ingredientes ?? []).slice(0, 10).map((i) => i.nombre).join(", ");
    return `- ${h.fecha} ${h.momento}${h.hecho ? " (cocinado)" : ""}: ${r.nombre}${n}. Lleva: ${ings}`;
  }).join("\n");

  const sistemaBase = await voz(lunes);
  const salida = await pedir<ResumenSemana>({
    system: `${sistemaBase}

Ahora haces el RESUMEN de cómo han comido una semana (comidas y cenas; el desayuno no se cuenta). Como una amiga que sabe de nutrición, nada de sermones ni tono de dietista:
- "titular": una frase corta y con chispa sobre la semana.
- "bien": 2 o 3 cosas concretas que han hecho bien (variedad, legumbre, verdura, proteína, cocinar en casa…).
- "mejorar": 1 o 2 cosas concretas y fáciles, sin culpas. Si todo está bien, una idea para la semana que viene.
- "consejo": una idea práctica para la próxima semana (un plato de casa que les vendría bien, un truco…).
Básate solo en el menú que te pasan.`,
    usuario: `Menú de la semana del ${fechaCorta(lunes)} al ${fechaCorta(domingo)}:\n${lineas}`,
    effort: "low",
    maxTokens: 3000,
    esquema: {
      type: "object", additionalProperties: false,
      required: ["titular", "bien", "mejorar", "consejo"],
      properties: {
        titular: { type: "string" },
        bien: { type: "array", items: { type: "string" } },
        mejorar: { type: "array", items: { type: "string" } },
        consejo: { type: "string" },
      },
    },
  });

  if (!salida) return { ok: false, error: "La IA no ha podido hacer el resumen. Prueba otra vez." };
  return { ok: true, resumen: salida };
}

/* ─── Entrada ──────────────────────────────────────────────── */

export async function POST(req: NextRequest) {
  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json({ ok: false, error: "Falta la clave de la IA." }, { status: 503 });
  }

  let p: PeticionCocina & { quien?: string };
  try {
    p = (await req.json()) as PeticionCocina & { quien?: string };
  } catch {
    return NextResponse.json({ ok: false, error: "Petición incorrecta." }, { status: 400 });
  }

  const quien = p.quien === "rut" || p.quien === "alejandro" ? p.quien : "ia";
  let respuesta: RespuestaCocina;

  switch (p.accion) {
    case "plan":
      respuesta = await plan(Array.isArray(p.huecos) ? p.huecos : [], String(p.deseo ?? "").slice(0, 500), quien, p.conservar === true);
      break;
    case "proponer": {
      const evitar = Array.isArray(p.evitar) ? p.evitar.map((x) => String(x).slice(0, 120)) : [];
      respuesta = await proponer(Array.isArray(p.huecos) ? p.huecos : [], String(p.deseo ?? "").slice(0, 500), evitar);
      break;
    }
    case "aplicar":
      respuesta = await aplicar(Array.isArray(p.propuestas) ? p.propuestas : [], quien, p.compra === true);
      break;
    case "foto":
      respuesta = await desdeFoto(String(p.foto_url ?? ""), String(p.texto ?? ""));
      break;
    case "inventario":
      respuesta = await inventario(Array.isArray(p.fotos) ? p.fotos.map(String) : []);
      break;
    case "nevera":
      respuesta = await desdeNevera(String(p.deseo ?? "").slice(0, 500));
      break;
    case "receta":
      respuesta = await desdeIdea(String(p.texto ?? ""));
      break;
    case "importar":
      respuesta = await importar(String(p.texto ?? ""));
      break;
    case "pasos":
      respuesta = await pasos(String(p.receta_id ?? ""));
      break;
    case "variante":
      respuesta = await variante(String(p.receta_id ?? ""), String(p.idea ?? ""), quien);
      break;
    case "merienda":
      respuesta = p.persona === "alejandro" || p.persona === "rut"
        ? await merienda(p.persona)
        : { ok: false, error: "¿Para quién es la merienda?" };
      break;
    case "ticket":
      respuesta = await ticket(String(p.foto_url ?? ""));
      break;
    case "batch":
      respuesta = await batch(String(p.desde ?? ""), String(p.hasta ?? ""));
      break;
    case "resumen":
      respuesta = await resumen(String(p.lunes ?? ""));
      break;
    default:
      return NextResponse.json({ ok: false, error: "No sé hacer eso." }, { status: 400 });
  }

  return NextResponse.json(respuesta, { status: respuesta.ok ? 200 : 422 });
}
