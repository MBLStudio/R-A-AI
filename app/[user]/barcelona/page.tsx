"use client";

import { useState, useEffect, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { useUserStore, UserName } from "@/store/userStore";
import { BCN, pintarMomento } from "@/lib/barcelona/types";
import type { Etapa, Momento } from "@/lib/barcelona/types";
import {
  getEtapaActiva, getSnapshot, diasEnCiudad, formatFechaCorta, nombreDia, hoyISO,
} from "@/lib/barcelona/queries";
import { supabase } from "@/lib/supabase";
import { hoyMadrid, sumarDias, textoTramos, type Turno } from "@/lib/barcelona/trabajo";
import { getGastos, gastadoEsteMes, eurosCorto } from "@/lib/barcelona/gastos";
import { Fondo, HojaFondos } from "@/components/barcelona/Fondo";
import { Asistente } from "@/components/barcelona/Asistente";

/* ═══════════════════════════════════════════════════════════
   Proyecto Barcelona — el día a día y los recuerdos.
   Arriba, lo de hoy (cena, turnos, gasto del mes); debajo,
   las piezas que se usan. Barrios, vivienda y el copiloto
   suelto se quitaron en diciembre de 2026: ya viven allí.
   ═══════════════════════════════════════════════════════════ */

interface Fila {
  id: string;
  titulo: string;
  sub: string;
  icon: string;
  color: string;
}

const SECCIONES: { titulo: string; filas: Fila[] }[] = [
  {
    titulo: "El día a día",
    filas: [
      { id: "super",    titulo: "Supermercado", sub: "Menú, nevera, compra y recetas",       icon: "🥗", color: BCN.oliva },
      { id: "trabajo",  titulo: "Trabajo",      sub: "Los horarios de los dos y las ventas", icon: "💼", color: BCN.noche },
      { id: "gastos",   titulo: "Gastos",       sub: "El bote y quién pone qué",             icon: "💶", color: BCN.sol },
      { id: "agenda",   titulo: "Calendario",   sub: "Planes y citas",                       icon: "📅", color: BCN.mar },
    ],
  },
  {
    titulo: "Recuerdos",
    filas: [
      { id: "historia",  titulo: "Nuestra historia", sub: "Lo que ya habéis vivido",          icon: "📖", color: BCN.teja },
      { id: "mapa",      titulo: "Mapa",             sub: "Vuestra Barcelona sobre el plano", icon: "🗺️", color: BCN.marClaro },
    ],
  },
];

export default function BarcelonaPage() {
  const params = useParams();
  const router = useRouter();
  const { activeUser, setUser } = useUserStore();
  const user = params.user as UserName;

  const [etapa, setEtapa] = useState<Etapa | null>(null);
  const [momentos, setMomentos] = useState<Momento[]>([]);
  const [sinEtapa, setSinEtapa] = useState(false);
  const [eligiendoFoto, setEligiendoFoto] = useState(false);
  // Cambia cuando se toca la foto de cabecera, para que se vuelva a leer
  const [versionFoto, setVersionFoto] = useState(0);

  useEffect(() => {
    if (user && user !== activeUser) setUser(user, user);
  }, [user, activeUser, setUser]);

  const cargar = useCallback(async () => {
    const e = await getEtapaActiva();
    if (!e) { setSinEtapa(true); return; }
    const snap = await getSnapshot(e);
    setEtapa(snap.etapa);
    setMomentos(snap.momentos);
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  const dias = etapa ? diasEnCiudad(etapa.fecha_llegada) : null;
  const hoy = hoyISO();
  const proximos = momentos
    .filter((m) => m.estado === "previsto" && m.fecha >= hoy)
    .sort((a, b) => (a.fecha + (a.hora ?? "")).localeCompare(b.fecha + (b.hora ?? "")));

  const ir = (id: string) => router.push(`/${user}/barcelona/${id}`);

  return (
    <div style={{ height: "100dvh", display: "flex", flexDirection: "column", background: BCN.arena, overflow: "hidden" }}>
      <div style={{ flex: 1, overflowY: "auto", WebkitOverflowScrolling: "touch" }}>

        <Cabecera
          etapa={etapa}
          etapaId={etapa?.id ?? null}
          versionFoto={versionFoto}
          dias={dias}
          // Volver de verdad (como el gesto), no apilar otra pantalla encima
          onBack={() => (window.history.length > 1 ? router.back() : router.push(`/${user}`))}
          onAjustes={() => ir("ajustes")}
          onFoto={() => setEligiendoFoto(true)}
        />

        <div style={{
          padding: "0 16px",
          paddingBottom: `calc(40px + env(safe-area-inset-bottom))`,
          maxWidth: 640, margin: "0 auto",
        }}>
          {sinEtapa ? (
            <SinEtapa />
          ) : (
            <>
              {/* Lo de hoy */}
              <Hoy ir={ir} />

              {/* Lo próximo de la agenda, solo si es de esta semana */}
              {proximos.length > 0 && proximos[0].fecha <= sumarDias(hoy, 7) && (
                <Proximo momento={proximos[0]} onClick={() => ir("agenda")} />
              )}

              {/* Secciones */}
              {SECCIONES.map((s, si) => (
                <section key={s.titulo} style={{ marginTop: si === 0 ? 26 : 22 }}>
                  <p style={etiqueta}>{s.titulo}</p>
                  <div style={{ display: "flex", flexDirection: "column", gap: 1, borderRadius: 16, overflow: "hidden", border: `1px solid ${BCN.arenaOsc}` }}>
                    {s.filas.map((f, i) => (
                      <FilaLista
                        key={f.id}
                        fila={f}
                        delay={0.03 * (si * 3 + i)}
                        ultima={i === s.filas.length - 1}
                        onClick={() => ir(f.id)}
                      />
                    ))}
                  </div>
                </section>
              ))}

              {/* El libro */}
              <Libro onClick={() => ir("nuestra-barcelona")} />
            </>
          )}
        </div>
      </div>

      {/* El asistente vive flotando en la esquina */}
      {!sinEtapa && <Asistente etapa={etapa} usuario={user} />}

      <HojaFondos
        abierta={eligiendoFoto}
        etapaId={etapa?.id ?? null}
        onCerrar={() => setEligiendoFoto(false)}
        onCambio={() => setVersionFoto((n) => n + 1)}
      />
    </div>
  );
}

/* ─── Cabecera ─────────────────────────────────────────────── */

function Cabecera({ etapa, etapaId, versionFoto, dias, onBack, onAjustes, onFoto }: {
  etapa: Etapa | null; etapaId: string | null; versionFoto: number; dias: number | null;
  onBack: () => void; onAjustes: () => void; onFoto: () => void;
}) {
  const titulo = etapa?.subtitulo ?? "Catalanes por una temporada";

  return (
    <div style={{ position: "relative", overflow: "hidden", marginBottom: 20 }}>
      <Fondo key={versionFoto} etapaId={etapaId} onGestionar={onFoto} />

      {/* Velo para que el texto se lea sobre cualquier foto */}
      <div style={{
        position: "absolute", inset: 0, pointerEvents: "none",
        background: "linear-gradient(180deg, rgba(20,14,10,0.55) 0%, rgba(20,14,10,0.15) 42%, rgba(20,14,10,0.62) 100%)",
      }} />

      <div style={{
        position: "relative",
        padding: "16px 20px 34px",
        paddingTop: `calc(16px + env(safe-area-inset-top))`,
        minHeight: 230,
        display: "flex", flexDirection: "column",
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <button onClick={onBack} aria-label="Volver" style={botonCabecera}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none">
              <path d="M15 18l-6-6 6-6" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <span style={{ fontSize: 11.5, fontWeight: 700, color: "rgba(255,255,255,0.82)", letterSpacing: "0.15em", textTransform: "uppercase", textShadow: "0 1px 6px rgba(0,0,0,0.3)" }}>
            Proyecto Barcelona
          </span>
          <button onClick={onAjustes} aria-label="Ajustes" style={{ ...botonCabecera, marginLeft: "auto" }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
              <circle cx="12" cy="12" r="3" stroke="white" strokeWidth="2" />
              <path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1" stroke="white" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <div style={{ marginTop: "auto" }}>
          <motion.h1
            initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}
            style={{
              fontFamily: "Georgia, 'Times New Roman', serif", fontSize: 33, fontWeight: 400,
              color: "white", margin: 0, lineHeight: 1.12, letterSpacing: "-0.5px",
              textShadow: "0 2px 16px rgba(0,0,0,0.4)",
            }}
          >
            {titulo}
          </motion.h1>

          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.2 }}
            style={{ marginTop: 10, display: "flex", alignItems: "baseline", gap: 8 }}
          >
            {/* Ya viven allí: nunca una cuenta atrás */}
            {dias === null || dias < 0 ? null : dias === 0 ? (
              <span style={{ ...numeroTexto, fontSize: 17 }}>Hoy empieza todo</span>
            ) : (
              <>
                <span style={numeroGrande}>{dias}</span>
                <span style={numeroTexto}>{dias === 1 ? "día aquí" : "días aquí"}</span>
              </>
            )}
          </motion.div>
        </div>
      </div>

      {/* Ola de separación */}
      <svg viewBox="0 0 400 20" preserveAspectRatio="none" style={{ display: "block", width: "100%", height: 20, position: "relative", marginTop: -1 }}>
        <path d="M0,12 C60,2 120,18 200,10 C280,2 340,16 400,8 L400,20 L0,20 Z" fill={BCN.arena} />
      </svg>
    </div>
  );
}

/* ─── Lo próximo ───────────────────────────────────────────── */

function Proximo({ momento, onClick }: { momento: Momento; onClick: () => void }) {
  const hoy = hoyISO();
  const manana = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const cuando =
    momento.fecha === hoy ? "Hoy" :
    momento.fecha === manana ? "Mañana" :
    `${nombreDia(momento.fecha)} ${formatFechaCorta(momento.fecha)}`;
  const cfg = pintarMomento(momento.tipo, momento.titulo);

  return (
    <motion.button
      initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }}
      whileTap={{ scale: 0.98 }} onClick={onClick}
      style={{
        width: "100%", marginTop: 10, border: `1px solid ${BCN.arenaOsc}`, cursor: "pointer", textAlign: "left",
        borderRadius: 16, padding: "14px 16px", background: "white",
        display: "flex", alignItems: "center", gap: 13,
        boxShadow: "0 2px 10px rgba(44,36,32,0.05)",
      }}
    >
      <div style={{ width: 42, height: 42, borderRadius: 13, background: `${cfg.color}16`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 19, flexShrink: 0 }}>
        {cfg.icon}
      </div>
      <div style={{ minWidth: 0, flex: 1 }}>
        <p style={{ fontSize: 10.5, fontWeight: 800, color: cfg.color, textTransform: "uppercase", letterSpacing: "0.1em", margin: 0 }}>
          {cuando}{momento.hora ? ` · ${momento.hora.slice(0, 5)}` : ""}
        </p>
        <p style={{ fontSize: 15.5, fontWeight: 600, color: BCN.tinta, margin: "3px 0 0", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {momento.titulo}
        </p>
      </div>
      <span style={{ color: BCN.humo, fontSize: 19 }}>›</span>
    </motion.button>
  );
}

/* ─── Hoy ──────────────────────────────────────────────────── */
//
// Lo que se mira cada día, a un toque: qué se cena, quién trabaja
// y cuánto lleváis gastado este mes. Cada casilla lleva a su sitio.

interface DatosHoy {
  cena: string | null;
  turnos: { quien: string; texto: string }[];
  gastado: number;
}

const PERSONAS_HOY = [
  { id: "alejandro", corto: "Ale" },
  { id: "rut", corto: "Rut" },
] as const;

function textoTurno(t: Turno | undefined): string {
  if (!t) return "—";
  if (t.tipo === "trabajo") return textoTramos(t.tramos) || "trabaja";
  if (t.tipo === "libre") return "libra";
  return t.tipo;
}

async function cargarHoy(): Promise<DatosHoy> {
  const hoy = hoyMadrid();
  const [plan, turnos, gastos] = await Promise.all([
    supabase.from("super_plan").select("receta_id, texto").eq("fecha", hoy).eq("momento", "cena").maybeSingle(),
    supabase.from("trabajo_turnos").select("*").eq("fecha", hoy),
    getEtapaActiva().then((e) => (e ? getGastos(e.id) : [])),
  ]);
  let cena: string | null = plan.data?.texto ?? null;
  if (plan.data?.receta_id) {
    const { data } = await supabase.from("super_recetas").select("nombre").eq("id", plan.data.receta_id).maybeSingle();
    cena = data?.nombre ?? cena;
  }
  const lista = (turnos.data ?? []) as Turno[];
  return {
    cena,
    turnos: PERSONAS_HOY.map((p) => ({ quien: p.corto, texto: textoTurno(lista.find((t) => t.user_name === p.id)) })),
    gastado: gastadoEsteMes(gastos),
  };
}

// Lo último que se vio se guarda en el móvil: al abrir sale al
// instante y se actualiza por detrás, sin esperar a la red.
const CLAVE_HOY = "ra-bcn-hoy";

function leerHoyGuardado(): DatosHoy | null {
  try {
    const g = JSON.parse(localStorage.getItem(CLAVE_HOY) ?? "null") as { fecha: string; datos: DatosHoy } | null;
    return g && g.fecha === hoyMadrid() ? g.datos : null;
  } catch { return null; }
}

function Hoy({ ir }: { ir: (id: string) => void }) {
  const [datos, setDatos] = useState<DatosHoy | null>(null);

  useEffect(() => {
    let vivo = true;
    const guardado = leerHoyGuardado();
    if (guardado) Promise.resolve().then(() => { if (vivo) setDatos((d) => d ?? guardado); });
    cargarHoy()
      .then((d) => {
        if (!vivo) return;
        setDatos(d);
        try { localStorage.setItem(CLAVE_HOY, JSON.stringify({ fecha: hoyMadrid(), datos: d })); } catch { /* da igual */ }
      })
      .catch(() => { /* sin red: se queda lo guardado */ });
    return () => { vivo = false; };
  }, []);

  if (!datos) return <div style={{ height: 92, marginTop: 10, borderRadius: 16, background: BCN.arenaOsc, opacity: 0.45 }} />;

  const casilla: React.CSSProperties = {
    flex: 1, minWidth: 0, background: "white", borderRadius: 14, cursor: "pointer", textAlign: "left",
    border: `1px solid ${BCN.arenaOsc}`, padding: "11px 12px",
  };
  const titulo: React.CSSProperties = { fontSize: 10, fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.1em", margin: 0 };
  const valor: React.CSSProperties = { fontSize: 13.5, fontWeight: 600, color: BCN.tinta, margin: "5px 0 0", lineHeight: 1.3 };

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 7 }}>
      <button onClick={() => ir("super")} style={{ ...casilla, display: "flex", alignItems: "center", gap: 12 }}>
        <span style={{ fontSize: 22 }}>{datos.cena ? "🌙" : "🍽️"}</span>
        <span style={{ minWidth: 0, flex: 1 }}>
          <p style={{ ...titulo, color: BCN.oliva }}>Esta noche</p>
          <p style={{ ...valor, fontSize: 15, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {datos.cena ?? "Sin decidir · que os proponga la IA"}
          </p>
        </span>
        <span style={{ color: BCN.humo, fontSize: 19 }}>›</span>
      </button>

      <div style={{ display: "flex", gap: 7 }}>
        <button onClick={() => ir("trabajo")} style={casilla}>
          <p style={{ ...titulo, color: BCN.noche }}>💼 Hoy</p>
          {datos.turnos.map((t) => (
            <p key={t.quien} style={{ ...valor, fontSize: 12.5, margin: "4px 0 0" }}>
              <span style={{ color: BCN.humo, fontWeight: 500 }}>{t.quien}</span> {t.texto}
            </p>
          ))}
        </button>
        <button onClick={() => ir("gastos")} style={casilla}>
          <p style={{ ...titulo, color: BCN.sol }}>💶 Este mes</p>
          <p style={{ fontFamily: "Georgia, serif", fontSize: 24, color: BCN.tinta, margin: "6px 0 0", lineHeight: 1 }}>
            {eurosCorto(datos.gastado)}
          </p>
          <p style={{ fontSize: 10.5, color: BCN.humo, margin: "4px 0 0" }}>gastado entre los dos</p>
        </button>
      </div>
    </motion.div>
  );
}

/* ─── Fila estilo Notion ───────────────────────────────────── */

function FilaLista({ fila, delay, ultima, onClick }: {
  fila: Fila; delay: number; ultima: boolean; onClick: () => void;
}) {
  return (
    <motion.button
      initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }}
      transition={{ delay, duration: 0.3 }}
      whileTap={{ backgroundColor: BCN.arena }}
      onClick={onClick}
      style={{
        width: "100%", background: "white", border: "none", cursor: "pointer", textAlign: "left",
        padding: "14px 15px", display: "flex", alignItems: "center", gap: 13,
        borderBottom: ultima ? "none" : `1px solid ${BCN.arena}`,
      }}
    >
      <div style={{
        width: 34, height: 34, borderRadius: 10, flexShrink: 0,
        background: `${fila.color}18`,
        display: "flex", alignItems: "center", justifyContent: "center", fontSize: 17,
      }}>
        {fila.icon}
      </div>
      <div style={{ minWidth: 0, flex: 1 }}>
        <p style={{ fontSize: 15, fontWeight: 600, color: BCN.tinta, margin: 0, lineHeight: 1.3 }}>
          {fila.titulo}
        </p>
        <p style={{ fontSize: 12.5, color: BCN.humo, margin: "1px 0 0" }}>{fila.sub}</p>
      </div>
      <span style={{ color: BCN.arenaOsc, fontSize: 18 }}>›</span>
    </motion.button>
  );
}


function Libro({ onClick }: { onClick: () => void }) {
  return (
    <motion.button
      initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.36 }}
      whileTap={{ scale: 0.98 }} onClick={onClick}
      style={{
        width: "100%", marginTop: 26, border: "none", cursor: "pointer", textAlign: "left",
        borderRadius: 16, padding: 0, background: "transparent",
        display: "flex", alignItems: "stretch",
        boxShadow: "0 6px 22px rgba(35,48,59,0.26)",
        overflow: "hidden",
      }}
    >
      {/* Lomo del libro */}
      <div style={{
        width: 26, flexShrink: 0,
        background: `linear-gradient(90deg, ${BCN.tejaOsc} 0%, ${BCN.teja} 60%, ${BCN.tejaOsc} 100%)`,
        display: "flex", alignItems: "center", justifyContent: "center",
      }}>
        <div style={{ width: 2, height: "72%", background: "rgba(255,255,255,0.18)", borderRadius: 2 }} />
      </div>

      {/* Portada */}
      <div style={{
        flex: 1, padding: "20px 20px 22px",
        background: `linear-gradient(140deg, ${BCN.noche} 0%, ${BCN.mar} 100%)`,
      }}>
        <p style={{ fontSize: 10, fontWeight: 700, color: BCN.sol, textTransform: "uppercase", letterSpacing: "0.16em", margin: "0 0 9px" }}>
          Vuestro libro
        </p>
        <p style={{ fontFamily: "Georgia, serif", fontSize: 24, color: "white", margin: 0, lineHeight: 1.15 }}>
          Nuestra Barcelona
        </p>
        <p style={{ fontSize: 12.5, color: "rgba(255,255,255,0.6)", margin: "8px 0 0", lineHeight: 1.5 }}>
          Vuestra etapa contada como una historia. Página a página.
        </p>
      </div>
    </motion.button>
  );
}

/* ─── Sin etapa ────────────────────────────────────────────── */

function SinEtapa() {
  return (
    <div style={{ textAlign: "center", padding: "44px 24px" }}>
      <p style={{ fontSize: 44, margin: 0 }}>🇪🇸</p>
      <p style={{ fontFamily: "Georgia, serif", fontSize: 20, color: BCN.tinta, margin: "16px 0 8px" }}>
        Todavía no hay ninguna etapa
      </p>
      <p style={{ fontSize: 14, color: BCN.humo, margin: 0, lineHeight: 1.6 }}>
        Ejecuta <code style={{ background: "white", padding: "2px 6px", borderRadius: 5, border: `1px solid ${BCN.arenaOsc}`, fontSize: 13 }}>supabase-barcelona.sql</code> en Supabase.
      </p>
    </div>
  );
}

/* ─── Estilos ──────────────────────────────────────────────── */

const botonCabecera: React.CSSProperties = {
  width: 36, height: 36, borderRadius: "50%", background: "rgba(255,255,255,0.2)",
  border: "none", cursor: "pointer", display: "flex", alignItems: "center",
  justifyContent: "center", backdropFilter: "blur(8px)", flexShrink: 0,
};

const numeroGrande: React.CSSProperties = {
  fontFamily: "Georgia, 'Times New Roman', serif",
  fontSize: 42, fontWeight: 400, color: "white", lineHeight: 1,
  textShadow: "0 2px 16px rgba(0,0,0,0.35)",
};

const numeroTexto: React.CSSProperties = {
  fontSize: 14, color: "rgba(255,255,255,0.88)", fontWeight: 500,
  textShadow: "0 1px 8px rgba(0,0,0,0.3)",
};

const etiqueta: React.CSSProperties = {
  fontSize: 10.5, fontWeight: 800, color: BCN.humo,
  textTransform: "uppercase", letterSpacing: "0.14em", margin: "0 0 9px 3px",
};
