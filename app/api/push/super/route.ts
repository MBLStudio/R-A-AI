import { NextRequest, NextResponse } from "next/server";
import webpush from "web-push";
import { supabase } from "@/lib/supabase";
import { PERSONAS, hoyMadrid, sumarDias } from "@/lib/barcelona/trabajo";
import { leerAvisos, mismoProducto, type Hueco, type Receta, type ItemNevera } from "@/lib/barcelona/super";

/* ============================================================
   Avisos del Supermercado, cada uno los suyos (Ajustes ⚙️):
     · Cada tarde a las 17:30 → qué cenáis y qué sacar del
       congelador para mañana.
     · Domingo a las 18:30 → planificar la semana que viene, si
       quedan huecos sin plato.

   Vercel programa en UTC y España cambia de hora: el cron salta
   a las 15:30, 16:30 y 17:30 UTC, y aquí solo se envía lo que
   toca según la hora de Madrid en ese momento.
   ============================================================ */

webpush.setVapidDetails(
  process.env.VAPID_EMAIL!,
  process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!,
  process.env.VAPID_PRIVATE_KEY!
);

function ahoraEnMadrid(): { hora: number; domingo: boolean } {
  const partes = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Madrid", hour: "2-digit", hourCycle: "h23", weekday: "short",
  }).formatToParts(new Date());
  return {
    hora: Number(partes.find((p) => p.type === "hour")?.value),
    domingo: partes.find((p) => p.type === "weekday")?.value === "Sun",
  };
}

type Aviso = { title: string; body: string; tag: string; tab: "hoy" | "menu" };

async function enviar(persona: string, aviso: Aviso): Promise<number> {
  const { data: subs } = await supabase
    .from("push_subscriptions").select("endpoint, p256dh, auth").eq("user_name", persona);
  const envios = (subs ?? []).map(async (sub) => {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify({ title: aviso.title, body: aviso.body, tag: aviso.tag, url: `/${persona}/barcelona/super?tab=${aviso.tab}` })
      );
    } catch (err) {
      const codigo = (err as { statusCode?: number })?.statusCode;
      if (codigo === 410 || codigo === 404) {
        await supabase.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
      }
      throw err;
    }
  });
  const resultados = await Promise.allSettled(envios);
  return resultados.filter((r) => r.status === "fulfilled").length;
}

/** Cada tarde: la cena de hoy y lo que hay que sacar del congelador para mañana. */
async function avisoDiario(hoy: string): Promise<Aviso> {
  const manana = sumarDias(hoy, 1);
  const [{ data: plan }, { data: nevera }] = await Promise.all([
    supabase.from("super_plan").select("*").gte("fecha", hoy).lte("fecha", manana),
    supabase.from("super_nevera").select("nombre, ubicacion").eq("ubicacion", "congelador"),
  ]);
  const huecos = (plan ?? []) as Hueco[];
  const ids = [...new Set(huecos.map((h) => h.receta_id).filter((x): x is string => !!x))];
  const { data: rs } = ids.length
    ? await supabase.from("super_recetas").select("id, nombre, ingredientes").in("id", ids)
    : { data: [] };
  const recetas = new Map(((rs ?? []) as Receta[]).map((r) => [r.id, r]));

  const cena = huecos.find((h) => h.fecha === hoy && h.momento === "cena");
  const nombreCena = cena?.receta_id ? recetas.get(cena.receta_id)?.nombre : cena?.texto;

  // Lo de mañana que está en el congelador
  const congelados = (nevera ?? []) as Pick<ItemNevera, "nombre">[];
  const ingredientesManana = huecos
    .filter((h) => h.fecha === manana && h.receta_id)
    .flatMap((h) => recetas.get(h.receta_id!)?.ingredientes ?? [])
    .map((i) => i.nombre);
  const sacar = congelados
    .filter((c) => ingredientesManana.some((i) => mismoProducto(c.nombre, i)))
    .map((c) => c.nombre.toLowerCase());
  const descongelar = sacar.length ? ` ❄️ Saca del congelador para mañana: ${[...new Set(sacar)].join(", ")}.` : "";

  if (!nombreCena) {
    return {
      title: "¿Qué cenáis hoy? 🍽️",
      body: `No hay cena apuntada. Entra y la IA os propone algo con lo que hay en casa.${descongelar}`,
      tag: "super-diario",
      tab: "menu",
    };
  }
  return { title: "Esta noche cenáis 🌙", body: `${nombreCena}.${descongelar}`, tag: "super-diario", tab: "hoy" };
}

/** Domingo: si la semana que viene tiene huecos sin plato, a planificarla. */
async function avisoSemana(hoy: string): Promise<Aviso | null> {
  const lunes = sumarDias(hoy, 1);
  const domingo = sumarDias(hoy, 7);
  const { data } = await supabase.from("super_plan").select("fecha, momento, receta_id, texto")
    .gte("fecha", lunes).lte("fecha", domingo);
  const puestos = ((data ?? []) as Hueco[]).filter((h) => h.receta_id || h.texto).length;
  const libres = 14 - puestos;
  if (libres <= 0) return null;
  return {
    title: "¿Planificamos la semana? 🗓️",
    body: libres === 14
      ? "La semana que viene está sin menú. En un minuto la IA os la propone con lo que hay en casa y deja hecha la compra."
      : `Quedan ${libres} ${libres === 1 ? "hueco" : "huecos"} sin plato la semana que viene. Un toque y la IA los rellena.`,
    tag: "super-semana",
    tab: "menu",
  };
}

export async function GET(req: NextRequest) {
  if (req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // ?probar=diario o ?probar=semana se salta la hora, para probarlo a mano
  const probar = req.nextUrl.searchParams.get("probar");
  const { hora, domingo } = ahoraEnMadrid();
  const tocaDiario = probar === "diario" || (!probar && hora === 17);
  const tocaSemana = probar === "semana" || (!probar && hora === 18 && domingo);
  if (!tocaDiario && !tocaSemana) return NextResponse.json({ sent: 0, motivo: `son las ${hora} en Madrid` });

  const hoy = hoyMadrid();
  const { data: ajustes } = await supabase.from("super_ajustes").select("valor").eq("clave", "avisos").maybeSingle();
  const avisos = leerAvisos((ajustes as { valor?: unknown } | null)?.valor);

  const aviso = tocaDiario ? await avisoDiario(hoy) : await avisoSemana(hoy);
  if (!aviso) return NextResponse.json({ sent: 0, motivo: "la semana ya está planificada" });

  let sent = 0;
  for (const p of PERSONAS) {
    if (tocaDiario ? !avisos[p.id].diario : !avisos[p.id].semana) continue;
    sent += await enviar(p.id, aviso);
  }
  return NextResponse.json({ sent, aviso: aviso.tag });
}
